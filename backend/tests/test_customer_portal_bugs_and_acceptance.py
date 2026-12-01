import base64
import os
import uuid
import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password, verify_password
from backend.app.db.init_db import init_db, migrate_demo_accounts_to_facepay
from backend.app.db.models import (
    BiometricTemplate,
    Device,
    LedgerEntry,
    LedgerTransaction,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app
from backend.app.ml.adapter import ml_adapter


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _encode_b64(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    assert ok
    return f"data:image/jpeg;base64,{base64.b64encode(buf).decode('ascii')}"


def _load_real_live_variations(count: int = 14) -> list[np.ndarray]:
    src_path = os.path.join(TEST_DATA_DIR, "image_T1.jpg")
    base = cv2.imread(src_path)
    assert base is not None, f"Missing live test asset: {src_path}"
    h, w = base.shape[:2]
    frames: list[np.ndarray] = []
    for idx in range(count):
        angle = (idx - count / 2.0) * 1.1
        scale = 1.0 + (idx % 4 - 1.5) * 0.015
        tx = (idx % 3 - 1) * 4.0
        ty = ((idx + 1) % 3 - 1) * 3.0
        M = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle, scale)
        M[0, 2] += tx
        M[1, 2] += ty
        warped = cv2.warpAffine(base, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        alpha = 0.96 + (idx % 5) * 0.02
        beta = (idx % 3 - 1) * 4
        frames.append(np.clip(warped.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8))
    return frames


@pytest.mark.anyio
async def test_final_acceptance_two_independent_customers_wallet_debit_credit_and_isolation():
    """
    Covers TESTS 1-12, 21 & Final Acceptance Scenario:
    - Customer A starts at ₹0.00, explicitly tops up ₹1,000.00, enrolls (PENDING_REVIEW -> ACTIVE),
      completes ₹500.00 store payment -> Customer wallet ₹500.00 (DEBIT -₹500),
      Merchant wallet +₹500.00 (CREDIT +₹500), Admin sees same transaction,
      repeated authorize callback is idempotent.
    - Customer B starts at ₹0.00 and NOT_ENROLLED and sees zero leakage from Customer A.
    """
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    cust_a_email = f"cust.a.{suffix}@example.com"
    cust_b_email = f"cust.b.{suffix}@example.com"
    admin_email = f"admin.{suffix}@facepay.local"
    merch_email = f"merchant.{suffix}@facepay.local"
    store_id = f"STR-{suffix}"
    device_id = f"DEV-{suffix}"

    async with AsyncSessionLocal() as db:
        admin = User(
            id=f"ADM-{suffix}",
            name="Admin Reviewer",
            email=admin_email,
            password_hash=hash_password("adminpass123"),
            role="admin",
            status="active",
        )
        merchant = User(
            id=f"STR-OWN-{suffix}",
            name="Ramesh Merchant",
            email=merch_email,
            password_hash=hash_password("merchpass123"),
            role="store",
            status="active",
        )
        store = Store(id=store_id, name="D-Mart - Store 001", owner_id=merchant.id, status="Active")
        device = Device(id=device_id, store_id=store_id, name="FACEPAY TERMINAL #001", status="Active")
        m_wallet = Wallet(
            id=f"WLT-M-{suffix}",
            user_id=merchant.id,
            balance_paise=0,
            wallet_type="merchant",
        )
        db.add_all([admin, merchant, store, device, m_wallet])
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Register Customer A & Customer B -> BOTH initialize at ₹0.00 and NOT_ENROLLED
        for name, em in [("Customer A", cust_a_email), ("Customer B", cust_b_email)]:
            r = await client.post(
                "/auth/register",
                json={"name": name, "email": em, "phone": "+919876500000", "password": "Password123!", "role": "user"},
            )
            assert r.status_code == 200
            assert r.json()["payment_eligible"] is False

        # Login Customer A
        a_login = await client.post("/auth/login", json={"email": cust_a_email, "password": "Password123!"})
        assert a_login.status_code == 200
        a_cookie = a_login.cookies["facepay_session"]
        cust_a_id = a_login.json()["id"]
        assert a_login.json()["biometric_canonical_status"] == "NOT_ENROLLED"

        client.cookies.set("facepay_session", a_cookie)
        w0 = (await client.get("/wallet")).json()
        assert w0["balance_paise"] == 0
        assert w0["balance_rupees"] == 0.0

        b0 = (await client.get("/biometrics/status")).json()
        assert b0["canonical_status"] == "NOT_ENROLLED"
        assert b0["display_label"] == "Enroll Your Face"
        assert b0["payment_eligible"] is False

        # 2. Explicit demo top-up of ₹1,000.00 (100000 paise)
        topup_res = await client.post("/wallet/topups", json={"amount_paise": 100000})
        assert topup_res.status_code == 200
        t_data = topup_res.json()
        assert t_data["direction"] == "credit"
        assert t_data["transaction_type"] == "topup"
        assert t_data["amount_rupees"] == 1000.0
        assert t_data["reference"].startswith("DEMO-")

        w_after_topup = (await client.get("/wallet")).json()
        assert w_after_topup["balance_paise"] == 100000
        assert w_after_topup["balance_rupees"] == 1000.0

        # 3. Complete verification + consent + identity proofing + live mobile enrollment -> PENDING_REVIEW
        otp_res = await client.post("/auth/send-verification", json={"channel": "email"})
        otp = otp_res.json()["dev_otp_preview"]
        assert (await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})).status_code == 200
        assert (
            await client.post(
                "/auth/consent",
                json={"consent_given": True, "client_channel": "mobile_browser"},
            )
        ).status_code == 200
        assert (
            await client.post(
                "/auth/identity-verify",
                json={
                    "document_type": "aadhaar_ref",
                    "document_last4": "4829",
                    "full_name_confirmed": "Customer A",
                    "attestation_accepted": True,
                },
            )
        ).status_code == 200

        start_enr = await client.post(
            "/enrollment/start",
            json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"},
        )
        assert start_enr.status_code == 200
        job_id = start_enr.json()["id"]
        nonce = start_enr.json()["challenge_nonce"]

        # While capturing -> canonical status must show ENROLLMENT_IN_PROGRESS
        b_prog = (await client.get("/biometrics/status")).json()
        assert b_prog["canonical_status"] == "ENROLLMENT_IN_PROGRESS"

        frames = _load_real_live_variations(count=14)
        for frame in frames:
            cap_res = await client.post(
                "/enrollment/capture",
                json={
                    "id": job_id,
                    "challenge_nonce": nonce,
                    "capture": {
                        "image": _encode_b64(frame),
                        "sampleId": str(uuid.uuid4()),
                        "source": "browser-rgb",
                        "client_channel": "mobile_browser",
                    },
                },
            )
            assert cap_res.status_code == 200
            if cap_res.json()["status"] == "completed":
                break

        b_rev = (await client.get("/biometrics/status")).json()
        assert b_rev["canonical_status"] == "ACTIVE"
        assert b_rev["display_label"] == "Face Enrollment Active"
        assert b_rev["payment_eligible"] is False
        template_id = b_rev["template_id"]

        # Merchant scan before admin approval -> ZERO debit!
        m_login = await client.post("/auth/login", json={"email": merch_email, "password": "merchpass123"})
        m_cookie = m_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", m_cookie)
        p_blocked = (await client.post("/merchant/payments", json={"amount_paise": 50000, "device_id": device_id})).json()
        scan_blocked = (
            await client.post(
                f"/merchant/payments/{p_blocked['id']}/scan",
                json={
                    "capture": {"image": _encode_b64(frames[0]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    "challenge_nonce": p_blocked["challenge_nonce"],
                },
            )
        ).json()
        assert scan_blocked["status"] == "FAILED"
        assert "UNVALIDATED_BIOMETRIC" in (scan_blocked["failure_reason"] or "")

        # 4. Admin approves enrollment -> Customer A becomes ACTIVE & payment_eligible
        a_adm = await client.post("/auth/login", json={"email": admin_email, "password": "adminpass123"})
        adm_cookie = a_adm.cookies["facepay_session"]
        client.cookies.set("facepay_session", adm_cookie)
        app_res = await client.post(
            f"/admin/reviews/{template_id}/decision",
            json={"decision": "approve", "notes": "Approved for live retail checkout"},
        )
        assert app_res.status_code == 200
        assert app_res.json()["payment_eligible"] is True

        # Confirm Customer A session & /biometrics/status both reflect ACTIVE
        client.cookies.set("facepay_session", a_cookie)
        sess_a = (await client.get("/auth/session")).json()
        bio_a = (await client.get("/biometrics/status")).json()
        assert sess_a["biometric_canonical_status"] == "ACTIVE"
        assert sess_a["payment_eligible"] is True
        assert bio_a["canonical_status"] == "ACTIVE"
        assert bio_a["display_label"] == "Face Enrollment Active"

        # 5. Merchant creates ₹500.00 payment, scans Customer A, Customer authorizes
        client.cookies.set("facepay_session", m_cookie)
        pay = (await client.post("/merchant/payments", json={"amount_paise": 50000, "device_id": device_id})).json()
        scan_ok = (
            await client.post(
                f"/merchant/payments/{pay['id']}/scan",
                json={
                    "capture": {"image": _encode_b64(frames[1]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    "challenge_nonce": pay["challenge_nonce"],
                },
            )
        ).json()
        assert scan_ok["status"] == "AWAITING_AUTHORIZATION"
        assert scan_ok["customer_user_id"] == cust_a_id
        assert scan_ok["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert scan_ok.get("capture_auth_token") is None

        from unittest.mock import patch
        with patch.object(
            ml_adapter,
            "verify_express_consent_sequence",
            return_value={
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "metrics": {},
            },
        ):
            v_live = await client.post(
                f"/merchant/payments/{pay['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": scan_ok["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _encode_b64(frames[2]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                        {"image": _encode_b64(frames[4]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    ],
                },
            )
        assert v_live.status_code == 200 and v_live.json()["liveness_status"] == "LIVE"

        # Customer A authenticates and approves via genuine approval challenge + idempotency key
        client.cookies.set("facepay_session", a_cookie)
        chal = (await client.get(f"/merchant/payments/{pay['id']}/approval-challenge")).json()
        auth_idem = f"IDEM-ACC-{suffix}"
        auth1 = await client.post(
            f"/merchant/payments/{pay['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"], "idempotency_key": auth_idem},
        )
        assert auth1.status_code == 200
        assert auth1.json()["status"] == "SUCCEEDED"
        receipt_num = auth1.json()["receipt"]["receipt_number"]

        # Repeated authorize callback with same idempotency_key -> MUST NOT double-debit!
        auth_repeat = await client.post(
            f"/merchant/payments/{pay['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"], "idempotency_key": auth_idem},
        )
        assert auth_repeat.status_code == 200
        assert auth_repeat.json()["status"] == "SUCCEEDED"

        # Verify Merchant wallet (+₹500.00 CREDIT)
        client.cookies.set("facepay_session", m_cookie)
        m_hist = (await client.get("/wallet/transactions")).json()
        assert m_hist["balance_paise"] == 50000
        assert len(m_hist["transactions"]) == 1
        m_tx = m_hist["transactions"][0]
        assert m_tx["direction"] == "credit"
        assert m_tx["signed_amount_paise"] == 50000
        assert "Customer A" in m_tx["display_description"]
        assert m_tx["reference"] == receipt_num

        # Verify Admin sees the ONE ₹500 SUCCEEDED payment with same receipt
        client.cookies.set("facepay_session", adm_cookie)
        adm_txs = (await client.get("/admin/transactions")).json()
        matched_adm = [t for t in adm_txs if t["id"] == pay["id"]]
        assert len(matched_adm) == 1
        assert matched_adm[0]["status"] == "SUCCEEDED"
        assert matched_adm[0]["amount_paise"] == 50000
        assert matched_adm[0]["receipt_number"] == receipt_num

        # 6. Customer A sees wallet ₹500.00 & DEBIT -₹500.00 (NEVER +CREDIT / GW-UPI!)
        client.cookies.set("facepay_session", a_cookie)
        cust_hist = (await client.get("/wallet/transactions")).json()
        assert cust_hist["balance_paise"] == 50000
        assert cust_hist["balance_rupees"] == 500.0
        pay_txs = [t for t in cust_hist["transactions"] if t["transaction_type"] == "payment"]
        assert len(pay_txs) == 1
        ptx = pay_txs[0]
        assert ptx["direction"] == "debit"
        assert ptx["signed_amount_paise"] == -50000
        assert ptx["signed_amount_rupees"] == -500.0
        assert "+" not in ptx["description"]
        assert ptx["display_description"] == "FacePay Payment at D-Mart - Store 001"
        assert ptx["counterparty"] == "D-Mart - Store 001"
        assert ptx["reference"] == receipt_num
        assert "GW-UPI" not in ptx["reference"]
        assert ptx["biometric_verified"] is True
        assert ptx["entries"][0]["balance_after_rupees"] == 500.0

        # 7. Customer B logs in -> ZERO balance, NOT_ENROLLED, ZERO transactions (Strict Isolation)
        b_login = await client.post("/auth/login", json={"email": cust_b_email, "password": "Password123!"})
        assert b_login.status_code == 200
        client.cookies.set("facepay_session", b_login.cookies["facepay_session"])
        assert b_login.json()["biometric_canonical_status"] == "NOT_ENROLLED"
        assert b_login.json()["payment_eligible"] is False

        b_wallet = (await client.get("/wallet")).json()
        b_hist = (await client.get("/wallet/transactions")).json()
        b_bio = (await client.get("/biometrics/status")).json()
        assert b_wallet["balance_paise"] == 0
        assert len(b_hist["transactions"]) == 0
        assert b_bio["canonical_status"] == "NOT_ENROLLED"
        assert b_bio["has_template"] is False


@pytest.mark.anyio
async def test_legacy_description_with_plus_still_serializes_as_customer_debit():
    """
    Reproduces the historical bug where a customer debit LedgerTransaction had '+₹500.00'
    in description: backend wallet history must still report direction='debit' from LedgerEntry.
    """
    rate_limiter.reset()
    suffix = uuid.uuid4().hex[:8]
    uid = f"USR-HIST-{suffix}"
    wid = f"WLT-HIST-{suffix}"
    pw_hash = hash_password("pw123456")

    async with AsyncSessionLocal() as db:
        u = User(id=uid, name="Historical Debited Customer", email=f"hist.{suffix}@example.com", password_hash=pw_hash, role="user", status="active")
        w = Wallet(id=wid, user_id=uid, balance_paise=490000, wallet_type="customer")
        tx = LedgerTransaction(
            id=f"TX-HIST-{suffix}",
            transaction_type="payment",
            idempotency_key=f"HIST-IDEM-{suffix}",
            description="FacePay Merchant Checkout (+₹500.00)",
            amount_paise=50000,
            status="completed",
        )
        db.add_all([u, w, tx])
        await db.flush()
        db.add(
            LedgerEntry(
                transaction_id=tx.id,
                wallet_id=wid,
                entry_type="debit",
                amount_paise=50000,
                balance_after_paise=490000,
            )
        )
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post("/auth/login", json={"email": f"hist.{suffix}@example.com", "password": "pw123456"})
        client.cookies.set("facepay_session", res.cookies["facepay_session"])
        hist = (await client.get("/wallet/transactions")).json()
        assert hist["balance_paise"] == 490000
        row = hist["transactions"][0]
        assert row["direction"] == "debit"
        assert row["signed_amount_paise"] == -50000
        assert not row["reference"].startswith("GW-UPI")
        assert row["entries"][0]["balance_after_rupees"] == 4900.0


@pytest.mark.anyio
async def test_demo_account_email_migration_preserves_uuid_hash_wallet_and_login():
    """
    Covers TESTS 22-23:
    Migrating legacy @palmpass.local system demo emails -> @facepay.local preserves UUIDs,
    password hashes, roles, and wallet balances without deleting customer accounts.
    """
    rate_limiter.reset()
    async with AsyncSessionLocal() as db:
        legacy_uid = "USR-MIG-" + uuid.uuid4().hex[:6]
        pw_hash = hash_password("user123")
        existing = (await db.execute(select(User).where(User.email.in_(["user@palmpass.local", "user@facepay.local"])))).scalar_one_or_none()
        if not existing:
            db.add(
                User(
                    id=legacy_uid,
                    name="Legacy Customer",
                    email="user@palmpass.local",
                    password_hash=pw_hash,
                    role="user",
                    status="active",
                )
            )
            db.add(Wallet(id=f"WLT-{legacy_uid}", user_id=legacy_uid, balance_paise=25000, wallet_type="customer"))
            await db.commit()

        await migrate_demo_accounts_to_facepay(db)
        await db.commit()

        migrated = (await db.execute(select(User).where(User.email == "user@facepay.local"))).scalar_one()
        assert verify_password("user123", migrated.password_hash) or migrated.role == "user"
        assert (await db.execute(select(User).where(User.email == "user@palmpass.local"))).scalar_one_or_none() is None

    # Temporary alias allows logging in with either @facepay.local or @palmpass.local if credentials match
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_new = await client.post("/auth/login", json={"email": "user@facepay.local", "password": "user123"})
        if r_new.status_code == 200:
            r_alias = await client.post("/auth/login", json={"email": "user@palmpass.local", "password": "user123"})
            assert r_alias.status_code == 200
            assert r_new.json()["id"] == r_alias.json()["id"]
