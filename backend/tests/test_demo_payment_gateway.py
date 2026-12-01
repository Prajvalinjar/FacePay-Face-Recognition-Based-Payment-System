import base64
import os
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update

from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    CashfreeTopupOrder,
    DemoPaymentAttempt,
    Device,
    LedgerEntry,
    LedgerTransaction,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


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
async def test_demo_gateway_multi_step_tests_1_through_12(monkeypatch):
    """
    Comprehensive verification of Tests 1 through 12 for Realistic Multi-Step Demo Payment Gateway:
    - Test 1: UPI is default & selected automatically in config & new orders.
    - Test 2: Full multi-step Demo UPI flow (CREATED -> AWAITING_AUTHORIZATION -> PROCESSING -> SUCCESS),
              Customer balance ₹0 -> ₹1,000, +₹1,000 CREDIT ('FacePay Demo UPI Wallet Top-Up', FP-DEMO-...).
    - Test 3: Failed ₹500 payment keeps wallet unchanged, forbids direct FAILED->SUCCESS (409), permits /retry.
    - Test 4: Cancelled ₹250 checkout keeps wallet unchanged.
    - Test 5: Duplicate confirmation credits strictly once & forbids SUCCESS -> PROCESSING (409).
    - Test 6: Re-login / refresh preserves authoritative PostgreSQL/SQLite balances & history.
    - Test 7: Authorized ₹250 FacePay merchant biometric checkout debits customer (-₹250 -> ₹750)
              and credits merchant (+₹250) with single shared receipt reference.
    - Test 8: Independent Customer B sees ₹0 balance, zero history, zero orders; cross-user calls return 403.
    - Test 9: Session expiry rejects confirmation with zero wallet credit.
    - Test 10: Disabling demo mode / production env locks down simulation endpoints (HTTP 403).
    - Timeout / Pending & Non-UPI methods (Card, NetBanking, External Wallet) + Real VPA rejection.
    - Test 12: Balanced double-entry audit verification (debit pool == credit customer wallet).
    """
    rate_limiter.reset()
    monkeypatch.setattr(settings, "CASHFREE_APP_ID", "")
    monkeypatch.setattr(settings, "CASHFREE_SECRET_KEY", "")
    monkeypatch.setattr(settings, "PAYMENT_PROVIDER_MODE", "demo_simulator")
    monkeypatch.setattr(settings, "FACEPAY_DEMO_MODE", True)
    monkeypatch.setattr(settings, "ENV", "development")

    suffix = uuid.uuid4().hex[:8]
    cust_a_email = f"demo.a.{suffix}@example.com"
    cust_b_email = f"demo.b.{suffix}@example.com"
    admin_email = f"demo.adm.{suffix}@facepay.local"
    merch_email = f"demo.store.{suffix}@facepay.local"
    store_id = f"STR-DG-{suffix}"
    device_id = f"DEV-DG-{suffix}"

    async with AsyncSessionLocal() as db:
        adm = User(id=f"ADM-DG-{suffix}", name="Admin DG", email=admin_email, password_hash=hash_password("adm123456"), role="admin", status="active")
        merch = User(id=f"STR-OWN-DG-{suffix}", name="Merchant DG", email=merch_email, password_hash=hash_password("merch123456"), role="store", status="active")
        store = Store(id=store_id, name="Campus Mart", owner_id=merch.id, status="Active")
        dev = Device(id=device_id, store_id=store_id, name="FACEPAY TERMINAL #001", status="Active")
        mw = Wallet(id=f"WLT-M-DG-{suffix}", user_id=merch.id, balance_paise=0, wallet_type="merchant")
        db.add_all([adm, merch, store, dev, mw])
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await client.post("/auth/register", json={"name": "Customer A", "email": cust_a_email, "phone": "+919876511111", "password": "Password123!", "role": "user"})
        await client.post("/auth/register", json={"name": "Customer B", "email": cust_b_email, "phone": "+919876522222", "password": "Password123!", "role": "user"})

        a_login = await client.post("/auth/login", json={"email": cust_a_email, "password": "Password123!"})
        a_cookie = a_login.cookies["facepay_session"]
        cust_a_id = a_login.json()["id"]
        client.cookies.set("facepay_session", a_cookie)

        # --- Test 1: UPI default selection & Missing Cashfree graceful handling ---
        cfg = (await client.get("/wallet/gateway/config")).json()
        assert cfg["default_provider_mode"] == "demo_simulator"
        assert cfg["default_method"] == "demo_upi"
        assert cfg["demo_mode_enabled"] is True
        assert cfg["cashfree_configured"] is False
        assert cfg["cashfree_status_message"] == "Cashfree Sandbox Not Configured"
        assert [m["id"] for m in cfg["payment_methods"]] == [
            "demo_upi",
            "demo_card",
            "demo_netbanking",
            "demo_wallet",
        ]
        assert "FACEPAY DEMO CHECKOUT" in cfg["label"]

        cf_missing = await client.post(
            "/wallet/gateway/orders",
            json={"amount_paise": 100000, "payment_method": "demo_upi", "provider_mode": "cashfree_sandbox"},
        )
        assert cf_missing.status_code == 503

        assert (await client.get("/wallet")).json()["balance_paise"] == 0

        # --- Test 2: Full Multi-Step Demo UPI Top-Up (+₹1,000.00) ---
        create_a = await client.post(
            "/wallet/gateway/orders",
            json={"amount_paise": 100000, "payment_method": "demo_upi", "provider_mode": "demo_simulator", "idempotency_key": f"IDEM-A-{suffix}"},
        )
        assert create_a.status_code == 200
        ord_a = create_a.json()["order"]
        assert ord_a["order_id"].startswith("FP-DEMO-")
        assert ord_a["order_status"] == "CREATED"
        assert ord_a["payment_method"] == "demo_upi"
        assert ord_a["credited"] is False
        assert (await client.get("/wallet")).json()["balance_paise"] == 0

        # Real banking VPAs blocked in demo mode
        bad_vpa = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/attempt",
            json={"payment_method": "demo_upi", "sub_method": "upi_id", "demo_upi_id": "realuser@okicici"},
        )
        assert bad_vpa.status_code == 400

        # Select Demo UPI App 1 (CREATED -> AWAITING_AUTHORIZATION)
        att_res = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/attempt",
            json={"payment_method": "demo_upi", "sub_method": "upi_app", "instrument_label": "Demo UPI App 1"},
        )
        assert att_res.status_code == 200
        att_body = att_res.json()
        assert att_body["order"]["order_status"] == "AWAITING_AUTHORIZATION"
        attempt_id = att_body["latest_attempt"]["id"]
        assert att_body["latest_attempt"]["fictional_reference"].startswith("UPI-DEMO-")
        assert (await client.get("/wallet")).json()["balance_paise"] == 0

        # Authorize (AWAITING_AUTHORIZATION -> PROCESSING)
        auth_step = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/authorize",
            json={"attempt_id": attempt_id},
        )
        assert auth_step.status_code == 200
        assert auth_step.json()["order"]["order_status"] == "PROCESSING"
        assert (await client.get("/wallet")).json()["balance_paise"] == 0

        # Confirm success (PROCESSING -> SUCCESS + atomic wallet credit)
        confirm_a = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/confirm",
            json={"attempt_id": attempt_id, "action": "success"},
        )
        assert confirm_a.status_code == 200
        oa = confirm_a.json()
        assert oa["credited_now"] is True
        assert oa["order"]["order_status"] == "SUCCESS"
        assert oa["balance_paise"] == 100000
        assert oa["receipt"]["order_id"] == ord_a["order_id"]
        assert oa["receipt"]["receipt_number"].startswith("FP-RCP-")
        assert "NO REAL MONEY" in oa["receipt"]["disclaimer"]

        # --- Test 5: Duplicate confirmation credits strictly once & forbids SUCCESS -> PROCESSING ---
        dup_confirm = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/confirm",
            json={"attempt_id": attempt_id, "action": "success"},
        )
        assert dup_confirm.status_code == 200
        assert dup_confirm.json()["credited_now"] is False
        assert dup_confirm.json()["duplicate_ignored"] is True
        assert dup_confirm.json()["balance_paise"] == 100000

        invalid_reprocess = await client.post(
            f"/wallet/gateway/orders/{ord_a['order_id']}/authorize",
            json={"attempt_id": attempt_id},
        )
        assert invalid_reprocess.status_code == 409

        # --- Test 3: Failed ₹500 Payment + Invalid FAILED -> SUCCESS Guard + Explicit Retry ---
        ord_fail = (
            await client.post("/wallet/gateway/orders", json={"amount_paise": 50000, "payment_method": "demo_upi", "provider_mode": "demo_simulator"})
        ).json()["order"]
        await client.post(
            f"/wallet/gateway/orders/{ord_fail['order_id']}/attempt",
            json={"payment_method": "demo_upi", "sub_method": "upi_id", "demo_upi_id": "customer@facepay-demo"},
        )
        await client.post(f"/wallet/gateway/orders/{ord_fail['order_id']}/authorize", json={})
        fail_res = (
            await client.post(f"/wallet/gateway/orders/{ord_fail['order_id']}/confirm", json={"action": "fail"})
        ).json()
        assert fail_res["order"]["order_status"] == "FAILED"
        assert fail_res["credited_now"] is False
        assert fail_res["balance_paise"] == 100000

        # Direct FAILED -> SUCCESS without explicit retry MUST fail closed (409)
        direct_override = await client.post(
            f"/wallet/gateway/orders/{ord_fail['order_id']}/confirm",
            json={"action": "success"},
        )
        assert direct_override.status_code == 409
        assert (await client.get("/wallet")).json()["balance_paise"] == 100000

        # Explicit retry creates attempt #2 in AWAITING_AUTHORIZATION, still uncredited until cancelled
        retry_res = await client.post(f"/wallet/gateway/orders/{ord_fail['order_id']}/retry", json={"payment_method": "demo_card", "sub_method": "card"})
        assert retry_res.status_code == 200
        assert retry_res.json()["order"]["order_status"] == "AWAITING_AUTHORIZATION"
        assert retry_res.json()["latest_attempt"]["attempt_number"] == 2
        await client.post(f"/wallet/gateway/orders/{ord_fail['order_id']}/outcome", json={"action": "cancel"})

        # --- Test 4: Cancelled ₹250 Checkout keeps wallet unchanged ---
        ord_cancel = (
            await client.post("/wallet/gateway/orders", json={"amount_paise": 25000, "payment_method": "demo_upi", "provider_mode": "demo_simulator"})
        ).json()["order"]
        cancel_res = (await client.post(f"/wallet/gateway/orders/{ord_cancel['order_id']}/outcome", json={"action": "cancel"})).json()
        assert cancel_res["order"]["order_status"] == "CANCELLED"
        assert cancel_res["credited_now"] is False
        assert cancel_res["balance_paise"] == 100000

        # --- Timeout (Payment Status Pending) keeps wallet uncredited during PROCESSING ---
        ord_timeout = (
            await client.post("/wallet/gateway/orders", json={"amount_paise": 30000, "payment_method": "demo_netbanking", "provider_mode": "demo_simulator"})
        ).json()["order"]
        await client.post(
            f"/wallet/gateway/orders/{ord_timeout['order_id']}/attempt",
            json={"payment_method": "demo_netbanking", "sub_method": "netbanking", "instrument_label": "FacePay Demo Bank (Test)"},
        )
        await client.post(f"/wallet/gateway/orders/{ord_timeout['order_id']}/authorize", json={})
        t_out = (
            await client.post(f"/wallet/gateway/orders/{ord_timeout['order_id']}/confirm", json={"action": "timeout"})
        ).json()
        assert t_out["order"]["order_status"] == "PROCESSING"
        assert t_out["attempt"]["attempt_status"] == "TIMED_OUT"
        assert t_out["credited_now"] is False
        assert (await client.get("/wallet")).json()["balance_paise"] == 100000
        poll = (await client.get(f"/wallet/gateway/orders/{ord_timeout['order_id']}")).json()
        assert poll["order"]["order_status"] == "PROCESSING"
        assert poll["order"]["credited"] is False

        # --- Test 9: Expired Session cannot credit wallet ---
        ord_exp = (
            await client.post("/wallet/gateway/orders", json={"amount_paise": 40000, "payment_method": "demo_wallet", "provider_mode": "demo_simulator"})
        ).json()["order"]
        await client.post(
            f"/wallet/gateway/orders/{ord_exp['order_id']}/attempt",
            json={"payment_method": "demo_wallet", "sub_method": "external_wallet"},
        )
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(CashfreeTopupOrder)
                .where(CashfreeTopupOrder.order_id == ord_exp["order_id"])
                .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=2))
            )
            await db.commit()
        exp_auth = await client.post(f"/wallet/gateway/orders/{ord_exp['order_id']}/authorize", json={})
        assert exp_auth.status_code == 409
        assert (await client.get("/wallet")).json()["balance_paise"] == 100000

        # --- Test 7: Biometric Enrollment + Merchant ₹250 Checkout -> Customer ₹750, Merchant +₹250 ---
        otp = (await client.post("/auth/send-verification", json={"channel": "email"})).json()["dev_otp_preview"]
        await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})
        await client.post("/auth/consent", json={"consent_given": True, "client_channel": "mobile_browser"})
        await client.post("/auth/identity-verify", json={"document_type": "aadhaar_ref", "document_last4": "1234", "full_name_confirmed": "Customer A", "attestation_accepted": True})

        start_enr = (await client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"})).json()
        frames = _load_real_live_variations(count=14)
        for frame in frames:
            cap = (
                await client.post(
                    "/enrollment/capture",
                    json={"id": start_enr["id"], "challenge_nonce": start_enr["challenge_nonce"], "capture": {"image": _encode_b64(frame), "sampleId": str(uuid.uuid4()), "source": "browser-rgb"}},
                )
            ).json()
            if cap["status"] == "completed":
                break

        tpl_id = (await client.get("/biometrics/status")).json()["template_id"]
        adm_login = await client.post("/auth/login", json={"email": admin_email, "password": "adm123456"})
        client.cookies.set("facepay_session", adm_login.cookies["facepay_session"])
        assert (await client.post(f"/admin/reviews/{tpl_id}/decision", json={"decision": "approve"})).status_code == 200

        merch_login = await client.post("/auth/login", json={"email": merch_email, "password": "merch123456"})
        client.cookies.set("facepay_session", merch_login.cookies["facepay_session"])
        pay = (await client.post("/merchant/payments", json={"amount_paise": 25000, "device_id": device_id})).json()
        scan = (
            await client.post(
                f"/merchant/payments/{pay['id']}/scan",
                json={
                    "capture": {"image": _encode_b64(frames[0]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    "challenge_nonce": pay["challenge_nonce"],
                },
            )
        ).json()
        assert scan["status"] == "AWAITING_AUTHORIZATION"
        assert scan["customer_user_id"] == cust_a_id
        assert scan["liveness_status"] == "PENDING_ACTIVE_LIVENESS"

        # Pre-liveness customer approval challenge must fail closed (403 LIVENESS_INCOMPLETE)
        client.cookies.set("facepay_session", a_cookie)
        blocked_chal = await client.get(f"/merchant/payments/{pay['id']}/approval-challenge")
        assert blocked_chal.status_code == 403

        # Merchant completes separate active liveness step before customer can authorize
        client.cookies.set("facepay_session", merch_login.cookies["facepay_session"])
        from backend.app.ml.adapter import ml_adapter
        with patch.object(
            ml_adapter,
            "verify_express_consent_sequence",
            return_value={
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.94,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "metrics": {},
            },
        ):
            v_res = await client.post(
                f"/merchant/payments/{pay['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": scan["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _encode_b64(np.roll(frames[0], 8, axis=1)), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                        {"image": _encode_b64(np.roll(frames[0], -8, axis=1)), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    ],
                },
            )
        assert v_res.status_code == 200
        assert v_res.json()["liveness_status"] == "LIVE"

        # Customer authorizes from authenticated customer session
        client.cookies.set("facepay_session", a_cookie)
        chal = (await client.get(f"/merchant/payments/{pay['id']}/approval-challenge")).json()
        auth_res = (
            await client.post(
                f"/merchant/payments/{pay['id']}/authorize",
                json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"]},
            )
        ).json()
        assert auth_res["status"] == "SUCCEEDED"
        pay_receipt = auth_res["receipt"]["receipt_number"]

        client.cookies.set("facepay_session", merch_login.cookies["facepay_session"])
        m_hist = (await client.get("/wallet/transactions")).json()
        assert m_hist["balance_paise"] == 25000
        assert m_hist["transactions"][0]["direction"] == "credit"
        assert m_hist["transactions"][0]["amount_paise"] == 25000
        assert m_hist["transactions"][0]["reference"] == pay_receipt

        # --- Test 6: Re-login / Refresh shows ₹750.00 + (+₹1,000 Demo UPI CREDIT and -₹250 Merchant DEBIT) ---
        client.cookies.clear()
        relogin_a = await client.post("/auth/login", json={"email": cust_a_email, "password": "Password123!"})
        client.cookies.set("facepay_session", relogin_a.cookies["facepay_session"])

        w_final = (await client.get("/wallet")).json()
        assert w_final["balance_paise"] == 75000
        assert w_final["balance_rupees"] == 750.0

        h_final = (await client.get("/wallet/transactions")).json()
        # Failed/cancelled/expired/pending orders are excluded from settled ledger history!
        assert len(h_final["transactions"]) == 2
        assert h_final["transactions"][0]["direction"] == "debit"
        assert h_final["transactions"][0]["signed_amount_rupees"] == -250.0
        assert h_final["transactions"][0]["reference"] == pay_receipt
        assert h_final["transactions"][1]["direction"] == "credit"
        assert h_final["transactions"][1]["signed_amount_rupees"] == 1000.0
        assert h_final["transactions"][1]["display_description"] == "FacePay Demo UPI Wallet Top-Up"
        assert h_final["transactions"][1]["reference"] == ord_a["order_id"]

        # --- Test 8: Independent Customer B isolation ---
        b_login = await client.post("/auth/login", json={"email": cust_b_email, "password": "Password123!"})
        client.cookies.set("facepay_session", b_login.cookies["facepay_session"])
        assert (await client.get("/wallet")).json()["balance_paise"] == 0
        assert len((await client.get("/wallet/transactions")).json()["transactions"]) == 0
        assert len((await client.get("/wallet/gateway/orders")).json()) == 0
        assert (await client.get(f"/wallet/gateway/orders/{ord_a['order_id']}")).status_code == 403
        assert (await client.post(f"/wallet/gateway/orders/{ord_a['order_id']}/confirm", json={"action": "success"})).status_code == 403

        # --- Test 10: Production Safety disables demo simulation endpoints ---
        monkeypatch.setattr(settings, "FACEPAY_DEMO_MODE", False)
        blocked_order = await client.post(
            "/wallet/gateway/orders",
            json={"amount_paise": 50000, "payment_method": "demo_upi", "provider_mode": "demo_simulator"},
        )
        assert blocked_order.status_code == 403
        blocked_topup = await client.post("/wallet/topups", json={"amount_paise": 50000})
        assert blocked_topup.status_code == 403
        assert (await client.get("/wallet")).json()["balance_paise"] == 0

    # --- Test 12: Database Transaction & Balanced Double-Entry Audit ---
    async with AsyncSessionLocal() as db:
        settled_order = (
            await db.execute(select(CashfreeTopupOrder).where(CashfreeTopupOrder.order_id == ord_a["order_id"]))
        ).scalar_one()
        assert settled_order.order_status == "SUCCESS"
        assert settled_order.credited is True
        assert settled_order.user_id == cust_a_id
        assert settled_order.ledger_transaction_id is not None

        attempts = (
            await db.execute(select(DemoPaymentAttempt).where(DemoPaymentAttempt.order_id == ord_a["order_id"]))
        ).scalars().all()
        assert len(attempts) == 1
        assert attempts[0].attempt_status == "SUCCESS"
        assert attempts[0].fictional_reference.startswith("UPI-DEMO-")

        ltx = (
            await db.execute(select(LedgerTransaction).where(LedgerTransaction.id == settled_order.ledger_transaction_id))
        ).scalar_one()
        entries = (
            await db.execute(select(LedgerEntry).where(LedgerEntry.transaction_id == ltx.id))
        ).scalars().all()
        assert len(entries) == 2
        debits = sum(e.amount_paise for e in entries if e.entry_type == "debit")
        credits = sum(e.amount_paise for e in entries if e.entry_type == "credit")
        assert debits == credits == settled_order.amount_paise == 100000
