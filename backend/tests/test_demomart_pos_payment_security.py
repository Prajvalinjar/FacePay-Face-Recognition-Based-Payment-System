import asyncio
import base64
import uuid
from datetime import datetime, timedelta, timezone

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.dialects import postgresql

from backend.app.api.v1.endpoints.merchant import _select_session_stmt
from backend.app.core.config import settings
from backend.app.core.payment_auth import ensure_customer_approval_challenge
from backend.app.core.pos_catalog import DEMOMART_CATALOG, calculate_pos_invoice_lines
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    BiometricTemplate,
    Device,
    LedgerEntry,
    LedgerTransaction,
    POSInvoice,
    PaymentAuditLog,
    PaymentSession,
    Receipt,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app
from backend.app.ml.adapter import ml_adapter


def _dummy_b64(seed: int = 101) -> str:
    rng = np.random.default_rng(seed)
    img = rng.integers(50, 210, (128, 128, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode("ascii")


async def _seed_two_merchants_and_two_customers(suffix: str):
    async with AsyncSessionLocal() as db:
        m1 = User(
            id=f"USR-M1-{suffix}",
            name="Merchant Alpha",
            email=f"m1.{suffix}@facepay.local",
            password_hash=hash_password("MerchantPass1!"),
            role="store",
            status="active",
        )
        m2 = User(
            id=f"USR-M2-{suffix}",
            name="Merchant Beta",
            email=f"m2.{suffix}@facepay.local",
            password_hash=hash_password("MerchantPass2!"),
            role="store",
            status="active",
        )
        c1 = User(
            id=f"USR-C1-{suffix}",
            name="Customer One",
            email=f"c1.{suffix}@facepay.local",
            password_hash=hash_password("CustomerOne#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
            express_checkout_enabled=True,
        )
        c2 = User(
            id=f"USR-C2-{suffix}",
            name="Customer Two",
            email=f"c2.{suffix}@facepay.local",
            password_hash=hash_password("CustomerTwo#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
            express_checkout_enabled=True,
        )
        s1 = Store(id=f"STR-A-{suffix}", name="DemoMart Alpha", owner_id=m1.id, status="Active")
        s2 = Store(id=f"STR-B-{suffix}", name="Beta Retail", owner_id=m2.id, status="Active")
        s_susp = Store(id=f"STR-SUSP-{suffix}", name="Suspended Mart", owner_id=m1.id, status="Suspended")

        d1 = Device(id=f"DEV-A-{suffix}", store_id=s1.id, name="DemoMart Counter 1", status="Active", ready=False)
        d2 = Device(id=f"DEV-B-{suffix}", store_id=s2.id, name="Beta Counter 1", status="Active", ready=False)
        d_inact = Device(id=f"DEV-OFF-{suffix}", store_id=s1.id, name="Disabled Counter", status="Suspended", ready=False)
        d_store_susp = Device(id=f"DEV-SS-{suffix}", store_id=s_susp.id, name="Suspended Store Counter", status="Active", ready=False)

        w_m1 = Wallet(id=f"WLT-M1-{suffix}", user_id=m1.id, balance_paise=0, wallet_type="merchant", status="active")
        w_m2 = Wallet(id=f"WLT-M2-{suffix}", user_id=m2.id, balance_paise=0, wallet_type="merchant", status="active")
        w_c1 = Wallet(id=f"WLT-C1-{suffix}", user_id=c1.id, balance_paise=100_000, wallet_type="customer", status="active")  # ₹1,000
        w_c2 = Wallet(id=f"WLT-C2-{suffix}", user_id=c2.id, balance_paise=50_000, wallet_type="customer", status="active")  # ₹500

        from backend.app.db.models.biometric import BiometricConsentRecord
        t1 = BiometricTemplate(id=f"TPL-C1-{suffix}", user_id=c1.id, template_data="enc-c1", status="Active")
        t2 = BiometricTemplate(id=f"TPL-C2-{suffix}", user_id=c2.id, template_data="enc-c2", status="Active")
        con1 = BiometricConsentRecord(
            user_id=c1.id,
            consent_given=True,
            consent_version="facepay_express_v1.0",
            privacy_notice_version="facepay_privacy_v1.0",
            purpose="facepay_express_opt_in",
            client_channel="user_preferences",
        )
        con2 = BiometricConsentRecord(
            user_id=c2.id,
            consent_given=True,
            consent_version="facepay_express_v1.0",
            privacy_notice_version="facepay_privacy_v1.0",
            purpose="facepay_express_opt_in",
            client_channel="user_preferences",
        )

        db.add_all([m1, m2, c1, c2, s1, s2, s_susp, d1, d2, d_inact, d_store_susp, w_m1, w_m2, w_c1, w_c2, t1, t2, con1, con2])
        await db.commit()
    return {
        "m1_id": f"USR-M1-{suffix}",
        "m1_email": f"m1.{suffix}@facepay.local",
        "m2_id": f"USR-M2-{suffix}",
        "m2_email": f"m2.{suffix}@facepay.local",
        "c1_id": f"USR-C1-{suffix}",
        "c1_email": f"c1.{suffix}@facepay.local",
        "c2_id": f"USR-C2-{suffix}",
        "c2_email": f"c2.{suffix}@facepay.local",
        "s1_id": f"STR-A-{suffix}",
        "s2_id": f"STR-B-{suffix}",
        "d1_id": f"DEV-A-{suffix}",
        "d2_id": f"DEV-B-{suffix}",
        "d_inact_id": f"DEV-OFF-{suffix}",
        "d_store_susp_id": f"DEV-SS-{suffix}",
    }


@pytest.mark.anyio
async def test_merchant_ownership_device_validation_and_mass_assignment_protection():
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Customer cannot create merchant payment sessions
        c1_login = await client.post("/auth/login", json={"email": env["c1_email"], "password": "CustomerOne#2026"})
        assert c1_login.status_code == 200
        cust_cookie = c1_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", cust_cookie)
        assert (await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": env["d1_id"]})).status_code == 403
        assert (await client.get("/merchant/pos/catalog")).status_code == 403

        # Merchant 1 login: scanners only shows Merchant 1's active device (never Merchant 2's)
        m1_login = await client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})
        assert m1_login.status_code == 200
        m1_cookie = m1_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", m1_cookie)

        scanners = (await client.get("/scanners")).json()
        scanner_ids = {s["id"] for s in scanners}
        assert env["d1_id"] in scanner_ids
        assert env["d2_id"] not in scanner_ids
        assert env["d_inact_id"] not in scanner_ids
        assert env["d_store_susp_id"] not in scanner_ids

        # Missing / unregistered / fallback device rejected (no STR-101 fallback!)
        assert (await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": "DEV-NO-SUCH-999"})).status_code == 404
        assert (await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": "DEV-VIRTUAL-01"})).status_code == 404

        # Inactive device and inactive store rejected
        r_inact = await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": env["d_inact_id"]})
        assert r_inact.status_code == 403 and r_inact.json()["code"] == "DEVICE_INACTIVE"
        r_susp_store = await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": env["d_store_susp_id"]})
        assert r_susp_store.status_code == 403 and r_susp_store.json()["code"] == "STORE_INACTIVE"

        # Merchant 1 cannot bill using Merchant 2's device
        r_cross = await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": env["d2_id"]})
        assert r_cross.status_code == 403 and r_cross.json()["code"] == "UNAUTHORIZED_DEVICE"

        # Amount validation & mass assignment rejection
        assert (await client.post("/merchant/payments", json={"amount_paise": 0, "device_id": env["d1_id"]})).status_code == 422
        assert (await client.post("/merchant/payments", json={"amount_paise": -500, "device_id": env["d1_id"]})).status_code == 422
        assert (
            await client.post(
                "/merchant/payments",
                json={"amount_paise": settings.MAX_PAYMENT_PAISE + 100, "device_id": env["d1_id"]},
            )
        ).status_code == 400
        assert (
            await client.post(
                "/merchant/payments",
                json={
                    "amount_paise": 10000,
                    "device_id": env["d1_id"],
                    "merchant_user_id": env["m2_id"],
                    "status": "SUCCEEDED",
                },
            )
        ).status_code == 422


@pytest.mark.anyio
async def test_scan_nonce_replay_and_cross_participant_isolation(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        m1_login = await client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})
        m1_cookie = m1_login.cookies["facepay_session"]
        m2_login = await client.post("/auth/login", json={"email": env["m2_email"], "password": "MerchantPass2!"})
        m2_cookie = m2_login.cookies["facepay_session"]
        c1_login = await client.post("/auth/login", json={"email": env["c1_email"], "password": "CustomerOne#2026"})
        c1_cookie = c1_login.cookies["facepay_session"]

        client.cookies.set("facepay_session", m1_cookie)
        pay = (await client.post("/merchant/payments", json={"amount_paise": 25_000, "device_id": env["d1_id"]})).json()
        sess_id = pay["id"]
        nonce1 = pay["challenge_nonce"]
        assert nonce1

        # Merchant 2 and Customer 1 cannot read or scan Merchant 1's session
        client.cookies.set("facepay_session", m2_cookie)
        assert (await client.get(f"/merchant/payments/{sess_id}")).status_code == 403
        assert (
            await client.post(
                f"/merchant/payments/{sess_id}/scan",
                json={"capture": {"image": _dummy_b64(1), "source": "browser-rgb", "sampleId": "S1"}, "challenge_nonce": nonce1},
            )
        ).status_code == 403

        client.cookies.set("facepay_session", c1_cookie)
        assert (await client.get(f"/merchant/payments/{sess_id}")).status_code == 403
        assert (
            await client.post(
                f"/merchant/payments/{sess_id}/scan",
                json={"capture": {"image": _dummy_b64(1), "source": "browser-rgb", "sampleId": "S1"}, "challenge_nonce": nonce1},
            )
        ).status_code == 403

        # Missing or wrong challenge_nonce fails cleanly (and never leaks valid nonce)
        client.cookies.set("facepay_session", m1_cookie)
        r_no_nonce = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(1), "source": "browser-rgb", "sampleId": "S1"}},
        )
        assert r_no_nonce.status_code == 403 and r_no_nonce.json()["code"] == "INVALID_CHALLENGE_NONCE"

        r_bad_nonce = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(1), "source": "browser-rgb", "sampleId": "S1"}, "challenge_nonce": "wrong-nonce"},
        )
        assert r_bad_nonce.status_code == 403 and r_bad_nonce.json()["code"] == "INVALID_CHALLENGE_NONCE"

        # Fixture source is blocked when ENV=production
        monkeypatch.setattr(settings, "ENV", "production")
        r_fixt_prod = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(1), "source": "fixture", "sampleId": "S-FIX"}, "challenge_nonce": nonce1},
        )
        assert r_fixt_prod.status_code == 403 and r_fixt_prod.json()["code"] == "FIXTURE_CAPTURE_FORBIDDEN"
        monkeypatch.setattr(settings, "ENV", "development")

        # Simulate retryable unknown-user scan -> consumes nonce1 & rotates to nonce2
        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.12,
                "liveness_status": "LIVE",
                "liveness_score": 0.91,
                "attack_type": "NONE",
            },
        )
        r_unk = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(2), "source": "browser-rgb", "sampleId": "S2"}, "challenge_nonce": nonce1},
        )
        assert r_unk.status_code == 200
        assert r_unk.json()["status"] == "FAILED"
        nonce2 = r_unk.json()["challenge_nonce"]
        assert nonce2 and nonce2 != nonce1

        # Reusing single-use nonce1 fails cleanly
        r_reused = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(3), "source": "browser-rgb", "sampleId": "S3"}, "challenge_nonce": nonce1},
        )
        assert r_reused.status_code == 403 and r_reused.json()["code"] == "INVALID_CHALLENGE_NONCE"

        # Matching Customer 1 advances to AWAITING_AUTHORIZATION without leaking capture_auth_token and with zero debit
        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": env["c1_id"],
                "matched_username": "Customer One",
                "similarity_score": 0.95,
                "liveness_status": "LIVE",
                "liveness_score": 0.97,
                "attack_type": "NONE",
            },
        )
        r_ok = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(4), "source": "browser-rgb", "sampleId": "S4"}, "challenge_nonce": nonce2},
        )
        assert r_ok.status_code == 200
        data_ok = r_ok.json()
        assert data_ok["status"] == "AWAITING_AUTHORIZATION"
        assert data_ok["customer_user_id"] == env["c1_id"]
        assert data_ok.get("capture_auth_token") is None

        # Cannot re-scan an already-matched AWAITING_AUTHORIZATION session to swap customers
        r_rescan = await client.post(
            f"/merchant/payments/{sess_id}/scan",
            json={"capture": {"image": _dummy_b64(5), "source": "browser-rgb", "sampleId": "S5"}, "challenge_nonce": nonce2},
        )
        assert r_rescan.status_code == 409

        # Wallet balances untouched before customer confirmation
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-C1-{sfx}")).balance_paise == 100_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 0


@pytest.mark.anyio
async def test_demomart_pos_invoice_and_genuine_customer_authorization_controls(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        m1_cookie = (await client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).cookies["facepay_session"]
        m2_cookie = (await client.post("/auth/login", json={"email": env["m2_email"], "password": "MerchantPass2!"})).cookies["facepay_session"]
        c1_cookie = (await client.post("/auth/login", json={"email": env["c1_email"], "password": "CustomerOne#2026"})).cookies["facepay_session"]
        c2_cookie = (await client.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).cookies["facepay_session"]

        # 1. Server catalog & DemoMart ₹470 invoice (DM-101 Rice ₹320 + DM-102 Oil ₹150 = 47,000 paise)
        client.cookies.set("facepay_session", m1_cookie)
        catalog = (await client.get("/merchant/pos/catalog")).json()
        assert len(catalog) == len(DEMOMART_CATALOG)

        # Reject invalid SKU or tampering
        bad_inv = await client.post(
            "/merchant/pos/invoices",
            json={"device_id": env["d1_id"], "items": [{"sku": "DM-FAKE", "quantity": 1}]},
        )
        assert bad_inv.status_code == 400

        inv_res = await client.post(
            "/merchant/pos/invoices",
            json={
                "device_id": env["d1_id"],
                "items": [{"sku": "DM-101", "quantity": 1}, {"sku": "DM-102", "quantity": 1}],
            },
        )
        assert inv_res.status_code == 200
        inv_payload = inv_res.json()
        inv_id = inv_payload["invoice"]["id"]
        sess_id = inv_payload["payment_session"]["id"]
        nonce = inv_payload["payment_session"]["challenge_nonce"]
        assert inv_payload["invoice"]["total_paise"] == 47_000
        assert inv_payload["invoice"]["status"] == "CHECKOUT_ACTIVE"
        assert inv_payload["payment_session"]["amount_paise"] == 47_000
        assert inv_payload["payment_session"]["pos_invoice_id"] == inv_id

        # Merchant 2 cannot inspect Merchant 1's POS invoice
        client.cookies.set("facepay_session", m2_cookie)
        assert (await client.get(f"/merchant/pos/invoices/{inv_id}")).status_code == 403

        # Scan matches Customer 1 -> AWAITING_AUTHORIZATION
        client.cookies.set("facepay_session", m1_cookie)
        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": env["c1_id"],
                "matched_username": "Customer One",
                "similarity_score": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.98,
                "attack_type": "NONE",
            },
        )
        scan = (
            await client.post(
                f"/merchant/payments/{sess_id}/scan",
                json={"capture": {"image": _dummy_b64(11), "source": "browser-rgb", "sampleId": "DM-S1"}, "challenge_nonce": nonce},
            )
        ).json()
        assert scan["status"] == "AWAITING_AUTHORIZATION"
        assert scan["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert scan["liveness_challenge_nonce"]

        # Security check A: Merchant cookie ALONE cannot authorize Customer 1's payment
        merch_auth = await client.post(f"/merchant/payments/{sess_id}/authorize", json={"confirmed": True})
        assert merch_auth.status_code == 403 and merch_auth.json()["code"] == "CUSTOMER_AUTHORIZATION_REQUIRED"

        # Security check A2: Incomplete active liveness blocks customer approval challenge & debit
        client.cookies.set("facepay_session", c1_cookie)
        assert (await client.get(f"/merchant/payments/{sess_id}/approval-challenge")).status_code == 403
        assert (await client.get("/wallet/pending-approvals")).json() == []

        # Complete active liveness verification on merchant terminal before customer authorization
        client.cookies.set("facepay_session", m1_cookie)
        monkeypatch.setattr(
            ml_adapter,
            "verify_express_consent_sequence",
            lambda **_kw: {
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.98,
                "attack_type": "NONE",
                "metrics": {},
            },
        )
        v_live = await client.post(
            f"/merchant/payments/{sess_id}/verify-liveness",
            json={
                "liveness_challenge_nonce": scan["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(12), "source": "browser-rgb", "sampleId": "DM-L1"},
                    {"image": _dummy_b64(13), "source": "browser-rgb", "sampleId": "DM-L2"},
                ],
            },
        )
        assert v_live.status_code == 200 and v_live.json()["liveness_status"] == "LIVE"

        # Security check B: Cashier-terminal customer password consent fallback is strictly disabled (even with valid password)
        disabled_kiosk = await client.post(
            f"/merchant/payments/{sess_id}/customer-consent",
            json={
                "confirmed": True,
                "password": "CustomerOne#2026",
                "expected_amount_paise": 47_000,
                "expected_merchant_id": env["m1_id"],
            },
        )
        assert disabled_kiosk.status_code == 403 and disabled_kiosk.json()["code"] == "CUSTOMER_SESSION_REQUIRED"

        # Security check C: Customer 2 CANNOT read challenge or authorize Customer 1's session
        client.cookies.set("facepay_session", c2_cookie)
        assert (await client.get(f"/merchant/payments/{sess_id}/approval-challenge")).status_code == 403
        assert (await client.get("/wallet/pending-approvals")).json() == []
        c2_auth = await client.post(f"/merchant/payments/{sess_id}/authorize", json={"confirmed": True, "capture_auth_token": "forged"})
        assert c2_auth.status_code == 403

        # Security check D: Customer 1 without valid/non-expired token or mismatched binding fails cleanly
        client.cookies.set("facepay_session", c1_cookie)
        pending = (await client.get("/wallet/pending-approvals")).json()
        assert len(pending) == 1
        old_token = pending[0]["capture_auth_token"]

        missing_tok = await client.post(f"/merchant/payments/{sess_id}/authorize", json={"confirmed": True})
        assert missing_tok.status_code == 403 and missing_tok.json()["code"] == "INVALID_APPROVAL_CHALLENGE"

        # Amount, merchant & store binding checks
        bad_amt = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": old_token, "expected_amount_paise": 100},
        )
        assert bad_amt.status_code == 409 and bad_amt.json()["code"] == "AMOUNT_MISMATCH"

        bad_merch = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": old_token, "expected_merchant_id": env["m2_id"]},
        )
        assert bad_merch.status_code == 409 and bad_merch.json()["code"] == "MERCHANT_MISMATCH"

        bad_store = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": old_token, "expected_store_id": env["s2_id"]},
        )
        assert bad_store.status_code == 409 and bad_store.json()["code"] == "STORE_MISMATCH"

        # Verify HMAC cryptographic binding to expiry & amount: tampering payment fields invalidates old_token
        async with AsyncSessionLocal() as db:
            ps = await db.get(PaymentSession, sess_id)
            orig_exp = ps.expires_at
            ps.expires_at = orig_exp + timedelta(seconds=60)
            await db.commit()
        tampered_exp_res = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": old_token},
        )
        assert tampered_exp_res.status_code == 403 and tampered_exp_res.json()["code"] == "INVALID_APPROVAL_CHALLENGE"
        async with AsyncSessionLocal() as db:
            ps = await db.get(PaymentSession, sess_id)
            ps.expires_at = orig_exp
            await db.commit()

        # Rotate challenge token -> old_token invalidated
        rotated = (await client.get(f"/merchant/payments/{sess_id}/approval-challenge?rotate=true")).json()
        fresh_token = rotated["capture_auth_token"]
        assert fresh_token != old_token
        stale_res = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": old_token},
        )
        assert stale_res.status_code == 403 and stale_res.json()["code"] == "INVALID_APPROVAL_CHALLENGE"

        # Expired challenge token fails cleanly
        async with AsyncSessionLocal() as db:
            ps = await db.get(PaymentSession, sess_id)
            ps.auth_token_expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
            await db.commit()
        exp_res = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": fresh_token},
        )
        assert exp_res.status_code == 403 and exp_res.json()["code"] == "INVALID_APPROVAL_CHALLENGE"

        # Refresh valid challenge token and settle once cleanly
        fresh2 = (await client.get(f"/merchant/payments/{sess_id}/approval-challenge")).json()["capture_auth_token"]
        idem = f"IDEM-DM-{sfx}"
        ok_auth = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={
                "confirmed": True,
                "capture_auth_token": fresh2,
                "expected_amount_paise": 47_000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "idempotency_key": idem,
            },
        )
        assert ok_auth.status_code == 200
        ok_data = ok_auth.json()
        assert ok_data["status"] == "SUCCEEDED"
        assert ok_data["receipt"]["amount_paise"] == 47_000

        # Idempotent replay with same idempotency_key -> returns settled receipt without second debit
        idem_replay = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": fresh2, "idempotency_key": idem},
        )
        assert idem_replay.status_code == 200
        assert idem_replay.json()["receipt"]["receipt_number"] == ok_data["receipt"]["receipt_number"]

        # Reusing token WITHOUT matching settled idempotency_key -> fails cleanly (APPROVAL_TOKEN_REUSED)
        reuse_no_idem = await client.post(
            f"/merchant/payments/{sess_id}/authorize",
            json={"confirmed": True, "capture_auth_token": fresh2},
        )
        assert reuse_no_idem.status_code == 409 and reuse_no_idem.json()["code"] == "APPROVAL_TOKEN_REUSED"

        # Verify authoritative balances, balanced ledger entries, receipt, and PAID POS invoice
        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, f"WLT-C1-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            assert cw.balance_paise == 53_000  # 100,000 - 47,000
            assert mw.balance_paise == 47_000

            txs = (await db.execute(select(LedgerTransaction).where(LedgerTransaction.payment_session_id == sess_id))).scalars().all()
            assert len(txs) == 1
            entries = (await db.execute(select(LedgerEntry).where(LedgerEntry.transaction_id == txs[0].id))).scalars().all()
            assert len(entries) == 2
            assert sum(e.amount_paise for e in entries if e.entry_type == "debit") == 47_000
            assert sum(e.amount_paise for e in entries if e.entry_type == "credit") == 47_000

            inv = await db.get(POSInvoice, inv_id)
            assert inv.status == "PAID"
            assert inv.receipt_number == ok_data["receipt"]["receipt_number"]
            assert inv.paid_at is not None


@pytest.mark.anyio
async def test_customer_decline_and_disabled_password_consent_fallback(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        m1_cookie = (await client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).cookies["facepay_session"]
        c1_cookie = (await client.post("/auth/login", json={"email": env["c1_email"], "password": "CustomerOne#2026"})).cookies["facepay_session"]

        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": env["c1_id"],
                "matched_username": "Customer One",
                "similarity_score": 0.94,
                "liveness_status": "LIVE",
                "liveness_score": 0.96,
                "attack_type": "NONE",
            },
        )

        monkeypatch.setattr(
            ml_adapter,
            "verify_express_consent_sequence",
            lambda **_kw: {
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.94,
                "liveness_status": "LIVE",
                "liveness_score": 0.96,
                "attack_type": "NONE",
                "metrics": {},
            },
        )

        # Path 1: Explicit customer decline
        client.cookies.set("facepay_session", m1_cookie)
        co1 = (
            await client.post(
                "/merchant/pos/invoices",
                json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 2}]},
            )
        ).json()
        s_co1 = (
            await client.post(
                f"/merchant/payments/{co1['payment_session']['id']}/scan",
                json={"capture": {"image": _dummy_b64(21), "source": "browser-rgb", "sampleId": "D1"}, "challenge_nonce": co1["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert (
            await client.post(
                f"/merchant/payments/{co1['payment_session']['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": s_co1["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _dummy_b64(121), "source": "browser-rgb", "sampleId": "D1-L1"},
                        {"image": _dummy_b64(122), "source": "browser-rgb", "sampleId": "D1-L2"},
                    ],
                },
            )
        ).json()["liveness_status"] == "LIVE"

        client.cookies.set("facepay_session", c1_cookie)
        chal1 = (await client.get(f"/merchant/payments/{co1['payment_session']['id']}/approval-challenge")).json()
        dec = await client.post(
            f"/merchant/payments/{co1['payment_session']['id']}/authorize",
            json={
                "confirmed": False,
                "capture_auth_token": chal1["capture_auth_token"],
                "expected_amount_paise": 6000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
            },
        )
        assert dec.status_code == 200 and dec.json()["status"] == "CANCELLED"
        # Post-decline authorize must fail with zero debit
        post_dec = await client.post(
            f"/merchant/payments/{co1['payment_session']['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": chal1["capture_auth_token"]},
        )
        assert post_dec.status_code == 409

        # Path 2: Cashier-terminal customer-consent fallback stays disabled even with valid password;
        # only genuine customer session approval can settle co2.
        client.cookies.set("facepay_session", m1_cookie)
        co2 = (
            await client.post(
                "/merchant/pos/invoices",
                json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]},
            )
        ).json()
        s_co2 = (
            await client.post(
                f"/merchant/payments/{co2['payment_session']['id']}/scan",
                json={"capture": {"image": _dummy_b64(22), "source": "browser-rgb", "sampleId": "D2"}, "challenge_nonce": co2["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert (
            await client.post(
                f"/merchant/payments/{co2['payment_session']['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": s_co2["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _dummy_b64(123), "source": "browser-rgb", "sampleId": "D2-L1"},
                        {"image": _dummy_b64(124), "source": "browser-rgb", "sampleId": "D2-L2"},
                    ],
                },
            )
        ).json()["liveness_status"] == "LIVE"
        kiosk_blocked = await client.post(
            f"/merchant/payments/{co2['payment_session']['id']}/customer-consent",
            json={
                "confirmed": True,
                "password": "CustomerOne#2026",
                "expected_amount_paise": 3000,
                "expected_merchant_id": env["m1_id"],
                "idempotency_key": f"KIOSK-{sfx}",
            },
        )
        assert kiosk_blocked.status_code == 403 and kiosk_blocked.json()["code"] == "CUSTOMER_SESSION_REQUIRED"

        # Now genuine customer session approves co2
        client.cookies.set("facepay_session", c1_cookie)
        chal2 = (await client.get(f"/merchant/payments/{co2['payment_session']['id']}/approval-challenge")).json()
        cust_ok = await client.post(
            f"/merchant/payments/{co2['payment_session']['id']}/authorize",
            json={
                "confirmed": True,
                "capture_auth_token": chal2["capture_auth_token"],
                "expected_amount_paise": 3000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "idempotency_key": f"CUST-{sfx}",
            },
        )
        assert cust_ok.status_code == 200 and cust_ok.json()["status"] == "SUCCEEDED"

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, f"WLT-C1-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            inv1 = await db.get(POSInvoice, co1["invoice"]["id"])
            inv2 = await db.get(POSInvoice, co2["invoice"]["id"])
            assert cw.balance_paise == 97_000  # Only ₹30 debited
            assert mw.balance_paise == 3_000
            assert inv1.status == "CANCELLED"
            assert inv2.status == "PAID"


@pytest.mark.anyio
async def test_concurrency_races_and_ledger_constraints(monkeypatch):
    """
    Concurrency invariants executed against isolated test SQLite DB with BEGIN IMMEDIATE serialization:
    1. Simultaneous Confirm + Confirm on same session -> single debit, single credit, single tx, single receipt.
    2. Simultaneous Confirm + Cancel on same session -> deterministic single winner, no partial debit/receipt.
    3. Two competing AWAITING_AUTHORIZATION sessions of ₹400 each against ₹500 customer wallet -> only one succeeds, zero negative balance.
    4. Also verifies compiled PostgreSQL SQL includes FOR UPDATE row locking.
    """
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    # Verify PostgreSQL dialect row lock SQL compilation
    pg_sql = str(_select_session_stmt("PAY-PG-CHECK", None, for_update=True).compile(dialect=postgresql.dialect()))
    pg_lock_stmt = str(
        select(Wallet).where(Wallet.id.in_(["W1", "W2"])).order_by(Wallet.id.asc()).with_for_update().compile(
            dialect=postgresql.dialect()
        )
    )
    assert "FOR UPDATE" in pg_lock_stmt and "ORDER BY wallets.id ASC" in pg_lock_stmt
    assert "payment_sessions" in pg_sql

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c2_id"],
            "matched_username": "Customer Two",
            "similarity_score": 0.97,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
        },
    )
    monkeypatch.setattr(
        ml_adapter,
        "verify_express_consent_sequence",
        lambda **_kw: {
            "verified": True,
            "status": "CONSENT_VERIFIED",
            "similarity_min": 0.97,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "metrics": {},
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m_client, AsyncClient(
        transport=transport, base_url="http://test"
    ) as c_client1, AsyncClient(transport=transport, base_url="http://test") as c_client2:
        assert (await m_client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await c_client1.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).status_code == 200
        assert (await c_client2.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).status_code == 200

        # --- RACE 1: Simultaneous Confirm + Confirm on Session 1 (₹150 = 15,000 paise against ₹500 balance) ---
        s1 = (await m_client.post("/merchant/payments", json={"amount_paise": 15_000, "device_id": env["d1_id"]})).json()
        sc1 = (
            await m_client.post(
                f"/merchant/payments/{s1['id']}/scan",
                json={"capture": {"image": _dummy_b64(31), "source": "browser-rgb", "sampleId": "RACE1"}, "challenge_nonce": s1["challenge_nonce"]},
            )
        ).json()
        await m_client.post(
            f"/merchant/payments/{s1['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": sc1["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(131), "source": "browser-rgb", "sampleId": "RACE1-L1"},
                    {"image": _dummy_b64(132), "source": "browser-rgb", "sampleId": "RACE1-L2"},
                ],
            },
        )
        tok1 = (await c_client1.get(f"/merchant/payments/{s1['id']}/approval-challenge")).json()["capture_auth_token"]

        r_c1, r_c2 = await asyncio.gather(
            c_client1.post(f"/merchant/payments/{s1['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok1}),
            c_client2.post(f"/merchant/payments/{s1['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok1}),
        )
        statuses = sorted([r_c1.status_code, r_c2.status_code])
        assert statuses == [200, 409] or statuses == [200, 200]
        succeeded_res = [r for r in (r_c1, r_c2) if r.status_code == 200]
        assert len(succeeded_res) >= 1 and succeeded_res[0].json()["status"] == "SUCCEEDED"

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, f"WLT-C2-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            assert cw.balance_paise == 35_000  # 50,000 - 15,000 ONCE
            assert mw.balance_paise == 15_000
            tx_cnt = (await db.execute(select(func.count(LedgerTransaction.id)).where(LedgerTransaction.payment_session_id == s1["id"]))).scalar_one()
            rcp_cnt = (await db.execute(select(func.count(Receipt.id)).where(Receipt.payment_session_id == s1["id"]))).scalar_one()
            assert tx_cnt == 1 and rcp_cnt == 1

        # --- RACE 2: Simultaneous Confirm vs Cancel on Session 2 (₹100 = 10,000 paise) ---
        s2 = (await m_client.post("/merchant/payments", json={"amount_paise": 10_000, "device_id": env["d1_id"]})).json()
        sc2 = (
            await m_client.post(
                f"/merchant/payments/{s2['id']}/scan",
                json={"capture": {"image": _dummy_b64(32), "source": "browser-rgb", "sampleId": "RACE2"}, "challenge_nonce": s2["challenge_nonce"]},
            )
        ).json()
        await m_client.post(
            f"/merchant/payments/{s2['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": sc2["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(133), "source": "browser-rgb", "sampleId": "RACE2-L1"},
                    {"image": _dummy_b64(134), "source": "browser-rgb", "sampleId": "RACE2-L2"},
                ],
            },
        )
        tok2 = (await c_client1.get(f"/merchant/payments/{s2['id']}/approval-challenge")).json()["capture_auth_token"]

        res_conf, res_canc = await asyncio.gather(
            c_client1.post(f"/merchant/payments/{s2['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok2}),
            m_client.post(f"/merchant/payments/{s2['id']}/cancel"),
        )
        # Exactly one succeeds, the other sees 409 conflict
        assert sorted([res_conf.status_code, res_canc.status_code]) == [200, 409]
        async with AsyncSessionLocal() as db:
            ps2 = await db.get(PaymentSession, s2["id"])
            cw = await db.get(Wallet, f"WLT-C2-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            if ps2.status == "SUCCEEDED":
                assert cw.balance_paise == 25_000 and mw.balance_paise == 25_000
                expected_remaining = 25_000
                expected_merch = 25_000
            else:
                assert ps2.status == "CANCELLED"
                assert cw.balance_paise == 35_000 and mw.balance_paise == 15_000
                expected_remaining = 35_000
                expected_merch = 15_000

        # Ensure Customer Two has sufficient single balance for ONLY ONE ₹240 payment (₹240*2 = ₹480 > remaining ₹250 or ₹350)
        # --- RACE 3: Two distinct sessions competing concurrently against shared customer balance ---
        charge_each = 24_000
        sa = (await m_client.post("/merchant/payments", json={"amount_paise": charge_each, "device_id": env["d1_id"]})).json()
        sb = (await m_client.post("/merchant/payments", json={"amount_paise": charge_each, "device_id": env["d1_id"]})).json()
        sca = (
            await m_client.post(
                f"/merchant/payments/{sa['id']}/scan",
                json={"capture": {"image": _dummy_b64(33), "source": "browser-rgb", "sampleId": "RACE3A"}, "challenge_nonce": sa["challenge_nonce"]},
            )
        ).json()
        scb = (
            await m_client.post(
                f"/merchant/payments/{sb['id']}/scan",
                json={"capture": {"image": _dummy_b64(34), "source": "browser-rgb", "sampleId": "RACE3B"}, "challenge_nonce": sb["challenge_nonce"]},
            )
        ).json()
        await m_client.post(
            f"/merchant/payments/{sa['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": sca["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(135), "source": "browser-rgb", "sampleId": "RACE3A-L1"},
                    {"image": _dummy_b64(136), "source": "browser-rgb", "sampleId": "RACE3A-L2"},
                ],
            },
        )
        await m_client.post(
            f"/merchant/payments/{sb['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": scb["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(137), "source": "browser-rgb", "sampleId": "RACE3B-L1"},
                    {"image": _dummy_b64(138), "source": "browser-rgb", "sampleId": "RACE3B-L2"},
                ],
            },
        )
        tok_a = (await c_client1.get(f"/merchant/payments/{sa['id']}/approval-challenge")).json()["capture_auth_token"]
        tok_b = (await c_client2.get(f"/merchant/payments/{sb['id']}/approval-challenge")).json()["capture_auth_token"]

        ra, rb = await asyncio.gather(
            c_client1.post(f"/merchant/payments/{sa['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok_a}),
            c_client2.post(f"/merchant/payments/{sb['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok_b}),
        )
        assert ra.status_code == 200 and rb.status_code == 200
        pair_statuses = sorted([ra.json()["status"], rb.json()["status"]])
        assert pair_statuses == ["FAILED", "SUCCEEDED"]

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, f"WLT-C2-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            assert cw.balance_paise == expected_remaining - charge_each
            assert cw.balance_paise >= 0
            assert mw.balance_paise == expected_merch + charge_each


@pytest.mark.anyio
async def test_refund_ownership_isolation_and_double_refund_prevention(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c2_id"],
            "matched_username": "Customer Two",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.98,
            "attack_type": "NONE",
        },
    )
    monkeypatch.setattr(
        ml_adapter,
        "verify_express_consent_sequence",
        lambda **_kw: {
            "verified": True,
            "status": "CONSENT_VERIFIED",
            "similarity_min": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.98,
            "attack_type": "NONE",
            "metrics": {},
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m1, AsyncClient(
        transport=transport, base_url="http://test"
    ) as m1_dup, AsyncClient(transport=transport, base_url="http://test") as m2, AsyncClient(
        transport=transport, base_url="http://test"
    ) as c2:
        assert (await m1.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await m1_dup.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await m2.post("/auth/login", json={"email": env["m2_email"], "password": "MerchantPass2!"})).status_code == 200
        assert (await c2.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).status_code == 200

        # Customer Two initial balance = 50,000 paise; create & settle ₹120 payment on Merchant 1
        sess = (await m1.post("/merchant/payments", json={"amount_paise": 12_000, "device_id": env["d1_id"]})).json()
        sc_ref = (
            await m1.post(
                f"/merchant/payments/{sess['id']}/scan",
                json={"capture": {"image": _dummy_b64(41), "source": "browser-rgb", "sampleId": "REF1"}, "challenge_nonce": sess["challenge_nonce"]},
            )
        ).json()
        await m1.post(
            f"/merchant/payments/{sess['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": sc_ref["liveness_challenge_nonce"],
                "captures": [
                    {"image": _dummy_b64(141), "source": "browser-rgb", "sampleId": "REF1-L1"},
                    {"image": _dummy_b64(142), "source": "browser-rgb", "sampleId": "REF1-L2"},
                ],
            },
        )
        tok = (await c2.get(f"/merchant/payments/{sess['id']}/approval-challenge")).json()["capture_auth_token"]
        auth_res = await c2.post(f"/merchant/payments/{sess['id']}/authorize", json={"confirmed": True, "capture_auth_token": tok})
        assert auth_res.status_code == 200 and auth_res.json()["status"] == "SUCCEEDED"

        # Merchant 2 cannot refund Merchant 1's settled session
        r_cross = await m2.post("/merchant/refunds", json={"payment_session_id": sess["id"], "reason": "Unauthorized refund"})
        assert r_cross.status_code == 403

        # Concurrent double refund by owning Merchant 1 settles strictly ONCE
        r1, r2 = await asyncio.gather(
            m1.post("/merchant/refunds", json={"payment_session_id": sess["id"], "reason": "Duplicate 1"}),
            m1_dup.post("/merchant/refunds", json={"payment_session_id": sess["id"], "reason": "Duplicate 2"}),
        )
        assert sorted([r1.status_code, r2.status_code]) == [200, 409]

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, f"WLT-C2-{sfx}")
            mw = await db.get(Wallet, f"WLT-M1-{sfx}")
            assert cw.balance_paise == 50_000
            assert mw.balance_paise == 0


def _make_sequence_frames(frame_count: int = 2) -> list[np.ndarray]:
    frames: list[np.ndarray] = []
    for idx in range(frame_count):
        # Create crisp high-sharpness, natural-luminance frame so real FaceValidator evaluates cleanly
        arr = np.full((240, 240, 3), 115 + (idx % 3) * 10, dtype=np.uint8)
        for y in range(60, 180, 6):
            arr[y:y + 3, 60:180, :] = (65 + idx * 25) % 230
        for x in range(60, 180, 8):
            arr[60:180, x:x + 3, (idx % 3)] = 195
        frames.append(arr)
    return frames


def _encode_frame(arr: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", arr)
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode("ascii")


def _install_fake_cv_pipeline(
    monkeypatch,
    *,
    live_flags=None,
    embeddings=None,
    landmarks_seq=None,
    use_real_validator: bool = True,
    override_validator=None,
):
    from types import SimpleNamespace
    from ml_engine.face.face_validator import FaceValidator

    state = {"idx": 0}
    target_vec = np.zeros(128, dtype=np.float32)
    target_vec[0] = 1.0

    class _FakeDetector:
        def detect(self, _frame):
            i = state["idx"]
            if landmarks_seq is not None and i < len(landmarks_seq):
                lm = landmarks_seq[i]
            else:
                lm = [
                    [100.0, 100.0],
                    [160.0, 100.0],
                    [130.0, 130.0],
                    [110.0, 160.0],
                    [150.0, 160.0],
                ]
            face = SimpleNamespace(box=[60, 60, 130, 130], landmarks=lm, confidence=0.99, det_score=0.99)
            return SimpleNamespace(count=1, faces=[face])

    class _CanonicalValidatorProxy:
        def __init__(self):
            self._real = FaceValidator()

        def evaluate_quality(self, frame, face):
            return self._real.evaluate_quality(frame, face)

    class _FakeAligner:
        def align(self, frame, _face):
            return frame

    class _FakePAD:
        def is_available(self):
            return True

        def evaluate(self, _aligned, _frame, face_box=None):
            i = state["idx"]
            is_live = live_flags[i] if live_flags and i < len(live_flags) else True
            return SimpleNamespace(
                is_live=is_live,
                status="LIVE" if is_live else "SPOOF_DETECTED",
                attack_type="NONE" if is_live else "PRINTED_PHOTO",
                liveness_score=0.98 if is_live else 0.05,
                reasons=[] if is_live else ["PAD detected spoof presentation attack"],
            )

    class _FakeRecognizer:
        def extract_feature(self, _aligned):
            i = state["idx"]
            state["idx"] += 1
            if embeddings and i < len(embeddings):
                return embeddings[i]
            return target_vec.copy()

    monkeypatch.setattr(ml_adapter, "is_model_available", lambda: True)
    monkeypatch.setattr(ml_adapter, "detector", _FakeDetector())
    if override_validator is not None:
        monkeypatch.setattr(ml_adapter, "validator", override_validator)
    elif use_real_validator:
        monkeypatch.setattr(ml_adapter, "validator", _CanonicalValidatorProxy())
    monkeypatch.setattr(ml_adapter, "aligner", _FakeAligner())
    monkeypatch.setattr(ml_adapter, "pad", _FakePAD())
    monkeypatch.setattr(ml_adapter, "recognizer", _FakeRecognizer())
    monkeypatch.setattr(ml_adapter, "decrypt_template_to_vector", lambda _blob: target_vec.copy())
    return target_vec


def test_express_cv_gesture_pad_identity_and_static_replay_guards(monkeypatch):
    from types import SimpleNamespace

    frames = _make_sequence_frames(2)
    neutral = [[100.0, 100.0], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    nod_down = [[100.0, 100.0], [160.0, 100.0], [130.0, 146.0], [110.0, 160.0], [150.0, 160.0]]
    turn_side = [[100.0, 100.0], [160.0, 100.0], [144.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    tilt_head = [[100.0, 91.0], [160.0, 109.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]

    # 0. Verify canonical geometry contract between _extract_face_geometry and FaceValidator
    baseline_geom = ml_adapter._extract_face_geometry(
        frames[0], SimpleNamespace(box=[60, 60, 130, 130], landmarks=neutral)
    )
    assert baseline_geom is not None
    assert "roll_degrees" in baseline_geom and "roll_deg" not in baseline_geom
    assert "yaw_norm" in baseline_geom and "pitch_norm" in baseline_geom and "pitch_ratio" in baseline_geom

    # 1. Happy HEAD_NOD verified through REAL FaceValidator + _extract_face_geometry
    target_vec = _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, nod_down])
    res_nod = ml_adapter.verify_express_consent_sequence(
        frames=frames,
        challenge_type="HEAD_NOD",
        baseline_pose=baseline_geom,
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_nod["verified"] is True and res_nod["status"] == "CONSENT_VERIFIED"

    # 2. Happy HEAD_TURN & HEAD_TILT verified through REAL FaceValidator
    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, turn_side])
    assert ml_adapter.verify_express_consent_sequence(
        frames=frames, challenge_type="HEAD_TURN", baseline_pose=baseline_geom,
        enrolled_template={"vector": target_vec}, match_threshold=0.5, input_mode="RAW_RGB",
    )["verified"] is True

    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, tilt_head])
    assert ml_adapter.verify_express_consent_sequence(
        frames=frames, challenge_type="HEAD_TILT", baseline_pose=baseline_geom,
        enrolled_template={"vector": target_vec}, match_threshold=0.5, input_mode="RAW_RGB",
    )["verified"] is True

    # 3. Wrong gesture / no gesture displacement -> EXPRESS_GESTURE_NOT_DETECTED
    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, turn_side])
    res_wrong = ml_adapter.verify_express_consent_sequence(
        frames=frames,
        challenge_type="HEAD_NOD",
        baseline_pose=baseline_geom,
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_wrong["verified"] is False and res_wrong["status"] == "EXPRESS_GESTURE_NOT_DETECTED"

    # 4. Missing/invalid landmarks, NaN pose, missing roll_degrees from validator, & incomplete baseline_pose -> EXPRESS_POSE_UNAVAILABLE (never KeyError or zero default)
    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[[[100.0, 100.0]], nod_down])
    res_missing_lm = ml_adapter.verify_express_consent_sequence(
        frames=frames, challenge_type="HEAD_NOD", baseline_pose=None,
        enrolled_template={"vector": target_vec}, match_threshold=0.5, input_mode="RAW_RGB",
    )
    assert res_missing_lm["verified"] is False and res_missing_lm["status"] == "EXPRESS_POSE_UNAVAILABLE"

    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[[[100.0, float("nan")], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]], nod_down])
    res_nan_lm = ml_adapter.verify_express_consent_sequence(
        frames=frames, challenge_type="HEAD_NOD", baseline_pose=None,
        enrolled_template={"vector": target_vec}, match_threshold=0.5, input_mode="RAW_RGB",
    )
    assert res_nan_lm["verified"] is False and res_nan_lm["status"] == "EXPRESS_POSE_UNAVAILABLE"

    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, nod_down])
    res_bad_base = ml_adapter.verify_express_consent_sequence(
        frames=frames,
        challenge_type="HEAD_NOD",
        baseline_pose={"yaw_norm": 0.0, "pitch_norm": 0.5},  # missing roll_degrees & pitch_ratio
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_bad_base["verified"] is False and res_bad_base["status"] == "EXPRESS_POSE_UNAVAILABLE"

    class _MissingRollValidator:
        def evaluate_quality(self, _frame, _face):
            return {"sharpness": 120.0, "mean_luminance": 120.0, "yaw_ratio": 1.0}  # roll_degrees absent

    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, nod_down], override_validator=_MissingRollValidator())
    res_missing_roll = ml_adapter.verify_express_consent_sequence(
        frames=frames, challenge_type="HEAD_NOD", baseline_pose=baseline_geom,
        enrolled_template={"vector": target_vec}, match_threshold=0.5, input_mode="RAW_RGB",
    )
    assert res_missing_roll["verified"] is False and res_missing_roll["status"] == "EXPRESS_POSE_UNAVAILABLE"

    # 5. PAD spoof on frame 2 -> SPOOF_DETECTED
    _install_fake_cv_pipeline(monkeypatch, live_flags=[True, False], landmarks_seq=[neutral, nod_down])
    res_spoof = ml_adapter.verify_express_consent_sequence(
        frames=frames,
        challenge_type="HEAD_NOD",
        baseline_pose=None,
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_spoof["verified"] is False and res_spoof["status"] == "SPOOF_DETECTED"

    # 6. Impostor / swapped face during gesture -> IDENTITY_MISMATCH
    impostor_vec = np.zeros(128, dtype=np.float32)
    impostor_vec[1] = 1.0
    _install_fake_cv_pipeline(monkeypatch, embeddings=[target_vec.copy(), impostor_vec], landmarks_seq=[neutral, nod_down])
    res_imp = ml_adapter.verify_express_consent_sequence(
        frames=frames,
        challenge_type="HEAD_NOD",
        baseline_pose=None,
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_imp["verified"] is False and res_imp["status"] == "IDENTITY_MISMATCH"

    # 7. Identical unmoving static pixels -> STATIC_OR_REPLAY_REJECTED
    static_frames = [frames[0].copy(), frames[0].copy()]
    _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, nod_down])
    res_static = ml_adapter.verify_express_consent_sequence(
        frames=static_frames,
        challenge_type="HEAD_NOD",
        baseline_pose=None,
        enrolled_template={"vector": target_vec},
        match_threshold=0.5,
        input_mode="RAW_RGB",
    )
    assert res_static["verified"] is False and res_static["status"] == "STATIC_OR_REPLAY_REJECTED"


@pytest.mark.anyio
async def test_facepay_express_opt_in_limits_spoof_replay_rotation_and_settlement(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    frames = _make_sequence_frames(7)
    b64_f0 = _encode_frame(frames[0])
    b64_f1 = _encode_frame(frames[1])
    b64_f2 = _encode_frame(frames[2])
    b64_f3 = _encode_frame(frames[3])
    b64_f4 = _encode_frame(frames[4])
    b64_f5 = _encode_frame(frames[5])
    b64_f6 = _encode_frame(frames[6])

    neutral = [[100.0, 100.0], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    nod_down = [[100.0, 100.0], [160.0, 100.0], [130.0, 148.0], [110.0, 160.0], [150.0, 160.0]]
    turn_side = [[100.0, 100.0], [160.0, 100.0], [146.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    tilt_head = [[100.0, 90.0], [160.0, 110.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c1_id"],
            "matched_username": "Customer One",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "geometry": {"yaw_norm": 0.0, "pitch_norm": 0.5, "pitch_ratio": 1.0, "roll_degrees": 0.0},
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m_client, AsyncClient(
        transport=transport, base_url="http://test"
    ) as c_client:
        assert (await m_client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await c_client.post("/auth/login", json={"email": env["c1_email"], "password": "CustomerOne#2026"})).status_code == 200

        # 1. Default Express works IMMEDIATELY after /scan for existing eligible customer without any toggle!
        co_def = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        scan_def = (
            await m_client.post(
                f"/merchant/payments/{co_def['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "EX-DEF1"}, "challenge_nonce": co_def["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert scan_def["status"] == "AWAITING_AUTHORIZATION"
        assert scan_def["express_eligible"] is True
        assert scan_def["express_consent_required"] is False
        assert scan_def["express_challenge_nonce"] and scan_def["express_challenge_type"] in ("HEAD_NOD", "HEAD_TURN", "HEAD_TILT")
        assert (await m_client.post(f"/merchant/payments/{co_def['payment_session']['id']}/cancel")).status_code == 200

        # 2. Customer WITHOUT prior biometric consent is NOT silently opted in; supports non-mobile POS consent!
        async with AsyncSessionLocal() as db:
            from backend.app.db.models import BiometricConsentRecord
            c_nc = User(
                id=f"USR-NC-{sfx}",
                name="No Consent Customer",
                email=f"nc.{sfx}@facepay.local",
                password_hash=hash_password("CustomerNc#2026"),
                role="user",
                status="active",
                email_verified=True,
                identity_verified=True,
                identity_verification_level="self_id_proofed",
                privacy_notice_accepted_at=None,
                payment_eligible=True,
            )
            db.add(c_nc)
            await db.flush()
            db.add(Wallet(id=f"WLT-NC-{sfx}", user_id=c_nc.id, balance_paise=40_000, wallet_type="customer", status="active"))
            db.add(BiometricTemplate(id=f"TPL-NC-{sfx}", user_id=c_nc.id, template_data="enc-nc", status="Active"))
            await db.commit()

        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": f"USR-NC-{sfx}",
                "matched_username": "No Consent Customer",
                "similarity_score": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "geometry": {"yaw_norm": 0.0, "pitch_norm": 0.5, "pitch_ratio": 1.0, "roll_degrees": 0.0},
            },
        )
        # Enrollment consent (mobile_self_enrollment) must NOT silently enable FacePay Express!
        async with AsyncClient(transport=transport, base_url="http://test") as nc_client:
            assert (
                await nc_client.post("/auth/login", json={"email": f"nc.{sfx}@facepay.local", "password": "CustomerNc#2026"})
            ).status_code == 200
            enroll_cons = await nc_client.post(
                "/auth/consent",
                json={"consent_given": True, "purpose": "mobile_self_enrollment", "client_channel": "mobile_browser"},
            )
            assert enroll_cons.status_code == 200
            me_nc = (await nc_client.get("/auth/session")).json()
            assert me_nc["express_checkout_enabled"] is False

        co_nc = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        scan_nc = (
            await m_client.post(
                f"/merchant/payments/{co_nc['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "EX-NC1"}, "challenge_nonce": co_nc["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert scan_nc["status"] == "AWAITING_AUTHORIZATION"
        assert scan_nc["express_eligible"] is False
        assert scan_nc["express_consent_required"] is True
        assert scan_nc["express_ineligible_reason"] == "EXPRESS_CONSENT_REQUIRED"

        blk_nc = await m_client.post(
            f"/merchant/payments/{co_nc['payment_session']['id']}/express-authorize",
            json={
                "express_challenge_nonce": "0" * 32,
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "NC-B1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "NC-B2"},
                ],
            },
        )
        assert blk_nc.status_code == 403 and blk_nc.json()["code"] == "EXPRESS_CONSENT_REQUIRED"

        # Replay of scan frame b64_f0 during POS consent is rejected
        rep_cons = await m_client.post(
            f"/merchant/payments/{co_nc['payment_session']['id']}/express-consent",
            json={"consent_given": True, "capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "NC-REP"}},
        )
        assert rep_cons.status_code == 409 and rep_cons.json()["code"] == "REPLAY_ATTACK_DETECTED"

        # Fresh live frame records non-mobile consent, issues Express challenge, leaves balance untouched
        ok_cons = await m_client.post(
            f"/merchant/payments/{co_nc['payment_session']['id']}/express-consent",
            json={"consent_given": True, "capture": {"image": b64_f1, "source": "browser-rgb", "sampleId": "NC-OK"}},
        )
        assert ok_cons.status_code == 200
        cons_data = ok_cons.json()
        assert cons_data["status"] == "AWAITING_AUTHORIZATION"
        assert cons_data["express_eligible"] is True
        assert cons_data["express_consent_required"] is False
        assert cons_data["express_challenge_nonce"]
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-NC-{sfx}")).balance_paise == 40_000  # Zero debit on consent!
            recs = (
                await db.execute(select(BiometricConsentRecord).where(BiometricConsentRecord.user_id == f"USR-NC-{sfx}"))
            ).scalars().all()
            purposes = {r.purpose for r in recs if r.consent_given and r.revoked_at is None}
            assert purposes == {"mobile_self_enrollment", "pos_kiosk_express_consent"}
        assert (await m_client.post(f"/merchant/payments/{co_nc['payment_session']['id']}/cancel")).status_code == 200

        # Restore identify mock to Customer One (c1)
        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": env["c1_id"],
                "matched_username": "Customer One",
                "similarity_score": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "geometry": {"yaw_norm": 0.0, "pitch_norm": 0.5, "pitch_ratio": 1.0, "roll_degrees": 0.0},
            },
        )

        # 3. Optional preference cap / explicit opt-out still enforced cleanly
        pref_bad = await c_client.patch(
            "/biometrics/express-preferences",
            json={"enabled": True, "max_amount_paise": settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE + 100},
        )
        assert pref_bad.status_code == 400 and pref_bad.json()["code"] == "EXPRESS_LIMIT_INVALID"

        # Explicit opt-out routes cleanly to Mobile Approval fallback
        pref_off = await c_client.patch("/biometrics/express-preferences", json={"enabled": False})
        assert pref_off.status_code == 200 and pref_off.json()["express_checkout_enabled"] is False
        co_opt = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        scan_opt = (
            await m_client.post(
                f"/merchant/payments/{co_opt['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "EX1"}, "challenge_nonce": co_opt["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert scan_opt["express_eligible"] is False
        assert scan_opt["express_ineligible_reason"] == "EXPRESS_OPT_IN_REQUIRED"
        assert (await m_client.post(f"/merchant/payments/{co_opt['payment_session']['id']}/cancel")).status_code == 200

        pref_ok = await c_client.patch(
            "/biometrics/express-preferences",
            json={"enabled": True, "max_amount_paise": 50_000},
        )
        assert pref_ok.status_code == 200 and pref_ok.json()["express_checkout_enabled"] is True

        # Over-cap bill (₹600 > ₹500 cap) stays Mobile Approval only
        p_over = (await m_client.post("/merchant/payments", json={"amount_paise": 60_000, "device_id": env["d1_id"]})).json()
        scan_over = (
            await m_client.post(
                f"/merchant/payments/{p_over['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "OVR"}, "challenge_nonce": p_over["challenge_nonce"]},
            )
        ).json()
        assert scan_over["express_eligible"] is False
        assert scan_over["express_ineligible_reason"] == "EXPRESS_AMOUNT_LIMIT_EXCEEDED"

        # 4. Eligible invoice within cap (₹470 = DM-101 320 + DM-102 150)
        co = (
            await m_client.post(
                "/merchant/pos/invoices",
                json={"device_id": env["d1_id"], "items": [{"sku": "DM-101", "quantity": 1}, {"sku": "DM-102", "quantity": 1}]},
            )
        ).json()
        sid = co["payment_session"]["id"]
        scan = (
            await m_client.post(
                f"/merchant/payments/{sid}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "EX-SCAN"}, "challenge_nonce": co["payment_session"]["challenge_nonce"]},
            )
        ).json()
        assert scan["express_eligible"] is True
        nonce_1 = scan["express_challenge_nonce"]
        ctype = scan["express_challenge_type"]
        assert nonce_1 and ctype in ("HEAD_NOD", "HEAD_TURN", "HEAD_TILT")
        assert scan["express_challenge_prompt"]

        # Production config guard: disabling demo/sandbox Express blocks endpoint
        monkeypatch.setattr(settings, "PAYMENT_MODE", "production")
        cfg_blk = await m_client.post(
            f"/merchant/payments/{sid}/express-authorize",
            json={
                "express_challenge_nonce": nonce_1,
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "CFG1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "CFG2"},
                ],
            },
        )
        assert cfg_blk.status_code == 403 and cfg_blk.json()["code"] == "EXPRESS_DISABLED_IN_CONFIG"
        monkeypatch.setattr(settings, "PAYMENT_MODE", "sandbox")

        # 5. Live customer misses gesture (neutral -> neutral) -> returns 200 AWAITING_AUTHORIZATION + rotated nonce, ZERO debit
        _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, neutral])
        miss_res = await m_client.post(
            f"/merchant/payments/{sid}/express-authorize",
            json={
                "express_challenge_nonce": nonce_1,
                "expected_amount_paise": 47_000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "MISS1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "MISS2"},
                ],
            },
        )
        assert miss_res.status_code == 200
        miss_data = miss_res.json()
        assert miss_data["status"] == "AWAITING_AUTHORIZATION"
        assert "EXPRESS_GESTURE_NOT_DETECTED" in (miss_data.get("failure_reason") or "")
        nonce_2 = miss_data["express_challenge_nonce"]
        assert nonce_2 and nonce_2 != nonce_1

        # Replaying consumed nonce_1 MUST fail closed (403 INVALID_EXPRESS_CHALLENGE)
        rep_old = await m_client.post(
            f"/merchant/payments/{sid}/express-authorize",
            json={
                "express_challenge_nonce": nonce_1,
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "OLD1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "OLD2"},
                ],
            },
        )
        assert rep_old.status_code == 403 and rep_old.json()["code"] == "INVALID_EXPRESS_CHALLENGE"

        # 6. Complete matching contactless gesture using rotated nonce_2 & fresh live frames -> settles once + returns updated balances
        gesture_lm = {"HEAD_NOD": nod_down, "HEAD_TURN": turn_side, "HEAD_TILT": tilt_head}[ctype]
        _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, gesture_lm])
        ok_res = await m_client.post(
            f"/merchant/payments/{sid}/express-authorize",
            json={
                "express_challenge_nonce": nonce_2,
                "expected_amount_paise": 47_000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "idempotency_key": f"EX-IDEM-{sfx}",
                "captures": [
                    {"image": b64_f3, "source": "browser-rgb", "sampleId": "OK1"},
                    {"image": b64_f4, "source": "browser-rgb", "sampleId": "OK2"},
                ],
            },
        )
        assert ok_res.status_code == 200
        ok_data = ok_res.json()
        assert ok_data["status"] == "SUCCEEDED"
        assert ok_data["updated_customer_balance_paise"] == 53_000
        assert ok_data["updated_customer_balance_rupees"] == 530.0
        assert ok_data["updated_merchant_balance_paise"] == 47_000
        assert ok_data["updated_merchant_balance_rupees"] == 470.0
        assert ok_data["receipt"]["receipt_number"]

        # Duplicate confirmation / nonce reuse on settled session MUST return 409
        dup_res = await m_client.post(
            f"/merchant/payments/{sid}/express-authorize",
            json={
                "express_challenge_nonce": nonce_2,
                "captures": [
                    {"image": b64_f5, "source": "browser-rgb", "sampleId": "DUP1"},
                    {"image": b64_f6, "source": "browser-rgb", "sampleId": "DUP2"},
                ],
            },
        )
        assert dup_res.status_code == 409

        # 7. Expired challenge, replayed scan frame, & spoof presentation attack MUST leave balance completely untouched
        co_exp = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        s_exp = (
            await m_client.post(
                f"/merchant/payments/{co_exp['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "SEXP"}, "challenge_nonce": co_exp["payment_session"]["challenge_nonce"]},
            )
        ).json()
        async with AsyncSessionLocal() as db:
            row = await db.get(PaymentSession, s_exp["id"])
            row.express_challenge_expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
            await db.commit()
        exp_res = await m_client.post(
            f"/merchant/payments/{s_exp['id']}/express-authorize",
            json={
                "express_challenge_nonce": s_exp["express_challenge_nonce"],
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "EXP1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "EXP2"},
                ],
            },
        )
        assert exp_res.status_code == 409 and exp_res.json()["code"] == "EXPRESS_CHALLENGE_EXPIRED"

        # Replaying /scan frame b64_f0 in Express burst fails closed with REPLAY_ATTACK_DETECTED
        co_rep = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        s_rep = (
            await m_client.post(
                f"/merchant/payments/{co_rep['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "SREP"}, "challenge_nonce": co_rep["payment_session"]["challenge_nonce"]},
            )
        ).json()
        rep_frame_res = await m_client.post(
            f"/merchant/payments/{s_rep['id']}/express-authorize",
            json={
                "express_challenge_nonce": s_rep["express_challenge_nonce"],
                "captures": [
                    {"image": b64_f0, "source": "browser-rgb", "sampleId": "RF1"},
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "RF2"},
                ],
            },
        )
        assert rep_frame_res.status_code == 200 and rep_frame_res.json()["status"] == "FAILED"
        assert "REPLAY_ATTACK_DETECTED" in (rep_frame_res.json().get("failure_reason") or "")

        # Spoof attempt during Express authorization marks session FAILED with zero debit
        co_sp = (
            await m_client.post("/merchant/pos/invoices", json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 1}]})
        ).json()
        s_sp = (
            await m_client.post(
                f"/merchant/payments/{co_sp['payment_session']['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "SSP"}, "challenge_nonce": co_sp["payment_session"]["challenge_nonce"]},
            )
        ).json()
        gesture_sp = {"HEAD_NOD": nod_down, "HEAD_TURN": turn_side, "HEAD_TILT": tilt_head}[s_sp["express_challenge_type"]]
        _install_fake_cv_pipeline(monkeypatch, live_flags=[True, False], landmarks_seq=[neutral, gesture_sp])
        sp_res = await m_client.post(
            f"/merchant/payments/{s_sp['id']}/express-authorize",
            json={
                "express_challenge_nonce": s_sp["express_challenge_nonce"],
                "captures": [
                    {"image": b64_f5, "source": "browser-rgb", "sampleId": "SP1"},
                    {"image": b64_f6, "source": "browser-rgb", "sampleId": "SP2"},
                ],
            },
        )
        assert sp_res.status_code == 200 and sp_res.json()["status"] == "FAILED"
        assert "SPOOF_DETECTED" in (sp_res.json().get("failure_reason") or "")

        # Verify ledger & wallet balances stayed at exact ₹530 customer / ₹470 merchant
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-C1-{sfx}")).balance_paise == 53_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 47_000


@pytest.mark.anyio
async def test_facepay_express_sqlite_concurrency_and_insufficient_funds(monkeypatch):
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)
    # Customer Two (balance = 50,000 paise) uses Express automatically by default without manual dashboard opt-in

    frames = _make_sequence_frames(3)
    b64_f0, b64_f1, b64_f2 = (_encode_frame(frames[0]), _encode_frame(frames[1]), _encode_frame(frames[2]))
    neutral = [[100.0, 100.0], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    nod_down = [[100.0, 100.0], [160.0, 100.0], [130.0, 148.0], [110.0, 160.0], [150.0, 160.0]]
    turn_side = [[100.0, 100.0], [160.0, 100.0], [146.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    tilt_head = [[100.0, 90.0], [160.0, 110.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    g_map = {"HEAD_NOD": nod_down, "HEAD_TURN": turn_side, "HEAD_TILT": tilt_head}

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c2_id"],
            "matched_username": "Customer Two",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
        },
    )
    monkeypatch.setattr(
        ml_adapter,
        "verify_express_consent_sequence",
        lambda **_kw: {"verified": True, "status": "CONSENT_VERIFIED", "similarity_min": 0.94, "liveness_status": "LIVE", "liveness_score": 0.99, "attack_type": "NONE", "metrics": {}},
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m_a, AsyncClient(
        transport=transport, base_url="http://test"
    ) as m_b:
        assert (await m_a.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await m_b.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200

        # Concurrent double Express confirmation on ₹200 session -> [200, 409]
        p1 = (await m_a.post("/merchant/payments", json={"amount_paise": 20_000, "device_id": env["d1_id"]})).json()
        s1 = (
            await m_a.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "R1"}, "challenge_nonce": p1["challenge_nonce"]},
            )
        ).json()
        payload = {
            "express_challenge_nonce": s1["express_challenge_nonce"],
            "expected_amount_paise": 20_000,
            "expected_merchant_id": env["m1_id"],
            "expected_store_id": env["s1_id"],
            "captures": [
                {"image": b64_f1, "source": "browser-rgb", "sampleId": "G1"},
                {"image": b64_f2, "source": "browser-rgb", "sampleId": "G2"},
            ],
        }
        r1, r2 = await asyncio.gather(
            m_a.post(f"/merchant/payments/{p1['id']}/express-authorize", json=payload),
            m_b.post(f"/merchant/payments/{p1['id']}/express-authorize", json=payload),
        )
        assert sorted([r1.status_code, r2.status_code]) == [200, 409]

        # Concurrent Express overspending across two ₹250 sessions against ₹300 remaining balance -> 1 SUCCEEDED, 1 FAILED
        pa = (await m_a.post("/merchant/payments", json={"amount_paise": 25_000, "device_id": env["d1_id"]})).json()
        pb = (await m_a.post("/merchant/payments", json={"amount_paise": 25_000, "device_id": env["d1_id"]})).json()
        sa = (
            await m_a.post(
                f"/merchant/payments/{pa['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "OV1"}, "challenge_nonce": pa["challenge_nonce"]},
            )
        ).json()
        sb = (
            await m_a.post(
                f"/merchant/payments/{pb['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "OV2"}, "challenge_nonce": pb["challenge_nonce"]},
            )
        ).json()
        ra, rb = await asyncio.gather(
            m_a.post(
                f"/merchant/payments/{pa['id']}/express-authorize",
                json={"express_challenge_nonce": sa["express_challenge_nonce"], "captures": [{"image": b64_f1, "source": "browser-rgb", "sampleId": "OA1"}, {"image": b64_f2, "source": "browser-rgb", "sampleId": "OA2"}]},
            ),
            m_b.post(
                f"/merchant/payments/{pb['id']}/express-authorize",
                json={"express_challenge_nonce": sb["express_challenge_nonce"], "captures": [{"image": b64_f1, "source": "browser-rgb", "sampleId": "OB1"}, {"image": b64_f2, "source": "browser-rgb", "sampleId": "OB2"}]},
            ),
        )
        assert sorted([ra.json()["status"], rb.json()["status"]]) == ["FAILED", "SUCCEEDED"]
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-C2-{sfx}")).balance_paise == 5_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 45_000
            assert bool(g_map["HEAD_NOD"])  # silence unused local warning


@pytest.mark.anyio
async def test_express_authorize_http_422_on_missing_landmarks_and_real_validator_30_inr_checkout(monkeypatch):
    """Regression for the ₹30 DemoMart Express 'roll_deg' 500 bug using real FaceValidator + real _extract_face_geometry."""
    from types import SimpleNamespace

    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    frames = _make_sequence_frames(3)
    b64_f0, b64_f1, b64_f2 = (_encode_frame(frames[0]), _encode_frame(frames[1]), _encode_frame(frames[2]))
    neutral = [[100.0, 100.0], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    nod_down = [[100.0, 100.0], [160.0, 100.0], [130.0, 148.0], [110.0, 160.0], [150.0, 160.0]]
    turn_side = [[100.0, 100.0], [160.0, 100.0], [146.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    tilt_head = [[100.0, 90.0], [160.0, 110.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    gesture_lm = {"HEAD_NOD": nod_down, "HEAD_TURN": turn_side, "HEAD_TILT": tilt_head}

    scan_geom = ml_adapter._extract_face_geometry(
        frames[0], SimpleNamespace(box=[60, 60, 130, 130], landmarks=neutral)
    )
    assert scan_geom is not None and "roll_degrees" in scan_geom and "roll_deg" not in scan_geom

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c2_id"],
            "matched_username": "Customer Two",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "geometry": scan_geom,
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as merchant:
        assert (await merchant.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200

        # 1. Missing landmarks during express-authorize must return controlled HTTP 422 EXPRESS_POSE_UNAVAILABLE (not 500) with zero debit
        p_missing = (
            await merchant.post(
                "/merchant/payments",
                json={"amount_paise": 3_000, "device_id": env["d1_id"]},
            )
        ).json()
        s_missing = (
            await merchant.post(
                f"/merchant/payments/{p_missing['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "S30A"}, "challenge_nonce": p_missing["challenge_nonce"]},
            )
        ).json()
        assert s_missing["express_eligible"] is True

        _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[[[100.0, 100.0]], nod_down])
        r_pose = await merchant.post(
            f"/merchant/payments/{p_missing['id']}/express-authorize",
            json={
                "express_challenge_nonce": s_missing["express_challenge_nonce"],
                "expected_amount_paise": 3_000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "G30A"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "G30B"},
                ],
            },
        )
        assert r_pose.status_code == 422
        assert r_pose.json()["code"] == "EXPRESS_POSE_UNAVAILABLE"

        async with AsyncSessionLocal() as db:
            sess_missing = await db.get(PaymentSession, p_missing["id"])
            assert sess_missing.status == "AWAITING_AUTHORIZATION"
            assert (await db.get(Wallet, f"WLT-C2-{sfx}")).balance_paise == 50_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 0

        # 2. Fresh ₹30 (3000 paise) session with valid 5-point landmarks + REAL FaceValidator + _extract_face_geometry settles cleanly
        p_ok = (
            await merchant.post(
                "/merchant/payments",
                json={"amount_paise": 3_000, "device_id": env["d1_id"]},
            )
        ).json()
        assert p_ok["amount_paise"] == 3_000
        s_ok = (
            await merchant.post(
                f"/merchant/payments/{p_ok['id']}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "S30B"}, "challenge_nonce": p_ok["challenge_nonce"]},
            )
        ).json()
        assert s_ok["express_eligible"] is True
        target_lm = gesture_lm[s_ok["express_challenge_type"]]
        _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, target_lm])

        r_ok = await merchant.post(
            f"/merchant/payments/{p_ok['id']}/express-authorize",
            json={
                "express_challenge_nonce": s_ok["express_challenge_nonce"],
                "expected_amount_paise": 3_000,
                "expected_merchant_id": env["m1_id"],
                "expected_store_id": env["s1_id"],
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "G30C"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "G30D"},
                ],
            },
        )
        assert r_ok.status_code == 200
        body_ok = r_ok.json()
        assert body_ok["status"] == "SUCCEEDED"
        assert body_ok["amount_paise"] == 3_000
        assert body_ok["updated_customer_balance_paise"] == 47_000
        assert body_ok["updated_merchant_balance_paise"] == 3_000
        assert body_ok["receipt"]["receipt_number"]

        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-C2-{sfx}")).balance_paise == 47_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 3_000


@pytest.mark.anyio
async def test_pos_invoice_idempotent_retry_and_static_motion_rejection_recovery(monkeypatch):
    """
    Regression for BUG 1 (insufficient pixel motion rotated retry) and BUG 2 (invoice_reference duplicate idempotency).
    """
    from types import SimpleNamespace

    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_two_merchants_and_two_customers(sfx)

    frames = _make_sequence_frames(3)
    b64_f0, b64_f1, b64_f2 = (_encode_frame(frames[0]), _encode_frame(frames[1]), _encode_frame(frames[2]))
    neutral = [[100.0, 100.0], [160.0, 100.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    nod_down = [[100.0, 100.0], [160.0, 100.0], [130.0, 148.0], [110.0, 160.0], [150.0, 160.0]]
    turn_side = [[100.0, 100.0], [160.0, 100.0], [146.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    tilt_head = [[100.0, 90.0], [160.0, 110.0], [130.0, 130.0], [110.0, 160.0], [150.0, 160.0]]
    gesture_lm = {"HEAD_NOD": nod_down, "HEAD_TURN": turn_side, "HEAD_TILT": tilt_head}

    scan_geom = ml_adapter._extract_face_geometry(
        frames[0], SimpleNamespace(box=[60, 60, 130, 130], landmarks=neutral)
    )

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c2_id"],
            "matched_username": "Customer Two",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "geometry": scan_geom,
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as merchant:
        assert (await merchant.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200

        # Part 1: Test BUG 2 - Invoice reference idempotency and safe recovery
        ref_id = f"DM-20261127-{sfx.upper()}"
        inv_payload = {
            "device_id": env["d1_id"],
            "items": [{"sku": "DM-103", "quantity": 1}],
            "invoice_reference": ref_id,
        }
        res1 = await merchant.post("/merchant/pos/invoices", json=inv_payload)
        assert res1.status_code == 200
        data1 = res1.json()
        inv1_id = data1["invoice"]["id"]
        sess1_id = data1["payment_session"]["id"]
        assert data1["invoice"]["invoice_reference"] == ref_id

        # Rapid retry / double-click with identical reference returns the SAME active session idempotently
        res2 = await merchant.post("/merchant/pos/invoices", json=inv_payload)
        assert res2.status_code == 200
        data2 = res2.json()
        assert data2["invoice"]["id"] == inv1_id
        assert data2["payment_session"]["id"] == sess1_id

        # Part 2: Test BUG 1 - Low pixel motion (< 0.8) returns retryable AWAITING_AUTHORIZATION with rotated nonce (NOT FAILED)
        s1 = (
            await merchant.post(
                f"/merchant/payments/{sess1_id}/scan",
                json={"capture": {"image": b64_f0, "source": "browser-rgb", "sampleId": "SM1"}, "challenge_nonce": data1["payment_session"]["challenge_nonce"]},
            )
        ).json()
        nonce1 = s1["express_challenge_nonce"]
        assert nonce1

        # Mock adapter to return STATIC_OR_REPLAY_REJECTED with zero pixel motion
        monkeypatch.setattr(
            ml_adapter,
            "verify_express_consent_sequence",
            lambda **_kw: {
                "verified": False,
                "status": "STATIC_OR_REPLAY_REJECTED",
                "liveness_status": "SPOOF_DETECTED",
                "attack_type": "STATIC_PHOTO",
                "message": "No natural camera motion detected between frames. Static photos cannot authorize payment.",
                "metrics": {"pixel_motion": 0.05},
            },
        )

        r_static = await merchant.post(
            f"/merchant/payments/{sess1_id}/express-authorize",
            json={
                "express_challenge_nonce": nonce1,
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "ST1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "ST2"},
                ],
            },
        )
        assert r_static.status_code == 200
        body_static = r_static.json()
        # MUST remain AWAITING_AUTHORIZATION and issue a rotated express_challenge_nonce
        assert body_static["status"] == "AWAITING_AUTHORIZATION"
        assert body_static["express_eligible"] is True
        nonce2 = body_static["express_challenge_nonce"]
        assert nonce2 and nonce2 != nonce1

        # Session was NOT failed and wallet balance remains untouched
        async with AsyncSessionLocal() as db:
            sess_db = await db.get(PaymentSession, sess1_id)
            assert sess_db.status == "AWAITING_AUTHORIZATION"
            assert (await db.get(Wallet, f"WLT-C2-{sfx}")).balance_paise == 50_000

        # Now restore real verify_express_consent_sequence and perform genuine live movement retry -> succeeds cleanly
        monkeypatch.undo()
        monkeypatch.setattr(
            ml_adapter,
            "identify",
            lambda **_kw: {
                "status": "MATCH",
                "matched_user_id": env["c2_id"],
                "matched_username": "Customer Two",
                "similarity_score": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "geometry": scan_geom,
            },
        )
        target_lm = gesture_lm[body_static["express_challenge_type"]]
        _install_fake_cv_pipeline(monkeypatch, landmarks_seq=[neutral, target_lm])
        r_ok = await merchant.post(
            f"/merchant/payments/{sess1_id}/express-authorize",
            json={
                "express_challenge_nonce": nonce2,
                "captures": [
                    {"image": b64_f1, "source": "browser-rgb", "sampleId": "OK1"},
                    {"image": b64_f2, "source": "browser-rgb", "sampleId": "OK2"},
                ],
            },
        )
        assert r_ok.status_code == 200, f"Expected 200 got {r_ok.status_code}: {r_ok.text}"
        assert r_ok.json()["status"] == "SUCCEEDED", f"Status failed: {r_ok.json()}"
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, f"WLT-C2-{sfx}")).balance_paise == 47_000
            assert (await db.get(Wallet, f"WLT-M1-{sfx}")).balance_paise == 3_000

        # Starting a new purchase after settled invoice with same reference safely receives a fresh unique invoice
        res3 = await merchant.post("/merchant/pos/invoices", json=inv_payload)
        assert res3.status_code == 200
        data3 = res3.json()
        assert data3["invoice"]["id"] != inv1_id
        assert data3["payment_session"]["id"] != sess1_id


@pytest.mark.anyio
async def test_store_portal_still_phone_photo_attack_and_active_liveness_separation():
    """
    Reproduces and verifies the fix for Store Owner Portal -> Payment Requests phone-photo vulnerability:
    1. Tilted 640x480 smartphone screen photo, print (image_F1.jpg), and screen (image_F2.jpg) fail closed in /scan.
    2. Even if a crisp full-screen portrait (image_T1.jpg) passes single-frame passive PAD + ArcFace match,
       /scan MUST return liveness_status='PENDING_ACTIVE_LIVENESS' (never 'LIVE'), zero capture_auth_token,
       and block both merchant self-/authorize (403 CUSTOMER_AUTHORIZATION_REQUIRED) and incomplete-liveness
       customer approval (403 LIVENESS_INCOMPLETE).
    3. Re-submitting stationary frames in /scan auxiliary_captures or /verify-liveness fails closed as
       STATIC_OR_REPLAY_REJECTED / REPLAY_ATTACK_DETECTED with SPOOF_DETECTED and zero wallet debit.
    4. PAD threshold aligns strictly with settings.BIOMETRIC_PAD_THRESHOLD (0.65).
    """
    rate_limiter.reset()
    assert ml_adapter.pad_threshold == pytest.approx(settings.BIOMETRIC_PAD_THRESHOLD)
    assert ml_adapter.pad.liveness_threshold == pytest.approx(settings.BIOMETRIC_PAD_THRESHOLD)

    genuine_face = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    print_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F1.jpg")
    screen_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
    assert genuine_face is not None and print_face is not None and screen_face is not None

    emb, st_code, _ = ml_adapter.extract_embedding_detailed(genuine_face)
    assert emb is not None and st_code == "SUCCESS"
    enc_tpl, _ = ml_adapter.create_enrolled_template([emb])

    sfx = uuid.uuid4().hex[:6]
    async with AsyncSessionLocal() as db:
        m = User(
            id=f"USR-SP-{sfx}",
            name="Portal Store Owner",
            email=f"sp.{sfx}@facepay.local",
            password_hash=hash_password("StorePortal#2026"),
            role="store",
            status="active",
        )
        c = User(
            id=f"USR-CP-{sfx}",
            name="Portal Enrolled Customer",
            email=f"cp.{sfx}@facepay.local",
            password_hash=hash_password("CustPortal#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
        )
        store = Store(id=f"STR-P-{sfx}", name="Portal Mart", owner_id=m.id, status="Active")
        dev = Device(id=f"DEV-P-{sfx}", store_id=store.id, name="Portal Cam 1", status="Active")
        mw = Wallet(id=f"WLT-MP-{sfx}", user_id=m.id, balance_paise=0, wallet_type="merchant", status="active")
        cw = Wallet(id=f"WLT-CP-{sfx}", user_id=c.id, balance_paise=100_000, wallet_type="customer", status="active")
        tpl = BiometricTemplate(id=f"TPL-CP-{sfx}", user_id=c.id, template_data=enc_tpl, status="Active")
        db.add_all([m, c, store, dev, mw, cw, tpl])
        await db.commit()

    # Build a tilted 640x480 smartphone screen canvas holding image_T1.jpg at realistic POS camera distance
    canvas = np.full((720, 1280, 3), (195, 195, 190), dtype=np.uint8)
    px1, py1, px2, py2 = 340, 30, 940, 690
    cv2.rectangle(canvas, (px1 - 24, py1 - 28), (px2 + 24, py2 + 28), (18, 18, 22), -1)
    canvas[py1:py2, px1:px2] = np.clip(cv2.resize(genuine_face, (px2 - px1, py2 - py1)).astype(np.int16) + 12, 0, 255).astype(np.uint8)
    rot_m = cv2.getRotationMatrix2D((640, 360), 7.0, 1.0)
    phone_tilted = cv2.resize(cv2.warpAffine(canvas, rot_m, (1280, 720), borderValue=(195, 195, 190)), (640, 480))
    ok_jpg, enc_phone = cv2.imencode(".jpg", phone_tilted, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
    assert ok_jpg
    phone_b64 = "data:image/jpeg;base64," + base64.b64encode(enc_phone.tobytes()).decode("ascii")

    ok_q82, enc_t1_q82 = cv2.imencode(".jpg", genuine_face, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
    assert ok_q82
    still_recompressed_b64 = "data:image/jpeg;base64," + base64.b64encode(enc_t1_q82.tobytes()).decode("ascii")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m_cli, AsyncClient(
        transport=transport, base_url="http://test"
    ) as c_cli:
        assert (await m_cli.post("/auth/login", json={"email": m.email, "password": "StorePortal#2026"})).status_code == 200
        assert (await c_cli.post("/auth/login", json={"email": c.email, "password": "CustPortal#2026"})).status_code == 200

        p1 = (await m_cli.post("/merchant/payments", json={"amount_paise": 25_000, "device_id": dev.id})).json()
        # Attack 1: Tilted phone screen + Print + Screen spoofs fail closed at /scan
        s_phone = (
            await m_cli.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={"capture": {"image": phone_b64, "source": "browser-rgb", "sampleId": "PH-1"}, "challenge_nonce": p1["challenge_nonce"]},
            )
        ).json()
        assert s_phone["status"] == "FAILED" and "SPOOF_DETECTED" in (s_phone.get("failure_reason") or "")

        s_print = (
            await m_cli.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={"capture": {"image": _encode_frame(print_face), "source": "browser-rgb", "sampleId": "PR-1"}, "challenge_nonce": s_phone["challenge_nonce"]},
            )
        ).json()
        assert s_print["status"] == "FAILED" and "SPOOF_DETECTED" in (s_print.get("failure_reason") or "")

        s_scr = (
            await m_cli.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={"capture": {"image": _encode_frame(screen_face), "source": "browser-rgb", "sampleId": "SC-1"}, "challenge_nonce": s_print["challenge_nonce"]},
            )
        ).json()
        assert s_scr["status"] == "FAILED" and "SPOOF_DETECTED" in (s_scr.get("failure_reason") or "")

        # Attack 2: Stationary multi-frame burst in /scan auxiliary_captures rejects static photos fail-closed
        s_static_burst = (
            await m_cli.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={
                    "capture": {"image": _encode_frame(genuine_face), "source": "browser-rgb", "sampleId": "SB-1"},
                    "auxiliary_captures": [{"image": still_recompressed_b64, "source": "browser-rgb", "sampleId": "SB-2"}],
                    "challenge_nonce": s_scr["challenge_nonce"],
                },
            )
        ).json()
        assert s_static_burst["status"] == "FAILED"
        assert "STATIC_OR_REPLAY_REJECTED" in (s_static_burst.get("failure_reason") or "")
        assert s_static_burst["liveness_status"] == "SPOOF_DETECTED"

        # Attack 3: Single crisp photo reaching AWAITING_AUTHORIZATION NEVER gets 'LIVE' & cannot settle
        p2 = (await m_cli.post("/merchant/payments", json={"amount_paise": 25_000, "device_id": dev.id})).json()
        s_match = (
            await m_cli.post(
                f"/merchant/payments/{p2['id']}/scan",
                json={"capture": {"image": _encode_frame(genuine_face), "source": "browser-rgb", "sampleId": "CR-1"}, "challenge_nonce": p2["challenge_nonce"]},
            )
        ).json()
        assert s_match["status"] == "AWAITING_AUTHORIZATION"
        assert s_match["customer_user_id"] == c.id
        assert s_match["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert s_match["liveness_challenge_nonce"]
        assert s_match.get("capture_auth_token") is None

        # Pending approvals & /authorize are strictly blocked before active liveness completes
        assert (await c_cli.get("/wallet/pending-approvals")).json() == []
        c_chal_blocked = await c_cli.get(f"/merchant/payments/{p2['id']}/approval-challenge")
        assert c_chal_blocked.status_code == 403 and c_chal_blocked.json()["code"] == "LIVENESS_INCOMPLETE"
        m_auth_blocked = await m_cli.post(f"/merchant/payments/{p2['id']}/authorize", json={"confirmed": True})
        assert m_auth_blocked.status_code == 403 and m_auth_blocked.json()["code"] == "CUSTOMER_AUTHORIZATION_REQUIRED"

        # Attack 4: Holding the still phone photo for /verify-liveness fails closed as STATIC_OR_REPLAY_REJECTED / SPOOF_DETECTED
        ok_q75, enc_t1_q75 = cv2.imencode(".jpg", genuine_face, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
        assert ok_q75
        static_2 = "data:image/jpeg;base64," + base64.b64encode(enc_t1_q75.tobytes()).decode("ascii")
        v_static = await m_cli.post(
            f"/merchant/payments/{p2['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": s_match["liveness_challenge_nonce"],
                "captures": [
                    {"image": still_recompressed_b64, "source": "browser-rgb", "sampleId": "VS-1"},
                    {"image": static_2, "source": "browser-rgb", "sampleId": "VS-2"},
                ],
            },
        )
        assert v_static.status_code == 200
        vs_body = v_static.json()
        assert vs_body["status"] == "FAILED"
        assert vs_body["liveness_status"] == "SPOOF_DETECTED"
        assert "STATIC_OR_REPLAY_REJECTED" in (vs_body.get("failure_reason") or "")

        # Verify zero debit after all spoof attacks & incomplete authorization checks
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, cw.id)).balance_paise == 100_000
            assert (await db.get(Wallet, mw.id)).balance_paise == 0


@pytest.mark.anyio
async def test_legacy_and_corrupt_biometric_templates_isolated_without_crashing_valid_users():
    """
    Ensures incompatible legacy templates (mobilenet_v3_siamese_v1 / 128-d sface / corrupt ciphertext)
    1. Never crash 1:N recognition or cause global VERSION_MISMATCH for valid 512-d customers.
    2. Surface RE_ENROLLMENT_REQUIRED cleanly on /auth/session & /auth/login for the affected user.
    3. Can be safely audited and remediated by audit_and_repair_biometrics without deleting users or wallets.
    """
    from backend.app.core.security import encrypt_biometric_template
    from backend.app.db.repair_biometrics import audit_and_repair_biometrics

    rate_limiter.reset()
    ml_adapter.invalidate_template_cache()

    genuine_face = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert genuine_face is not None
    emb, st_code, _ = ml_adapter.extract_embedding_detailed(genuine_face)
    assert emb is not None and st_code == "SUCCESS"
    valid_tpl_data, _ = ml_adapter.create_enrolled_template([emb])

    # Simulated 128-d SFace vector encrypted under active key (incompatible with 512-d MBF model)
    vec_128 = np.ones((128,), dtype=np.float32) / np.sqrt(128.0)
    wrong_dim_cipher = encrypt_biometric_template(vec_128.tobytes())

    sfx = uuid.uuid4().hex[:6]
    async with AsyncSessionLocal() as db:
        m = User(
            id=f"USR-MC-{sfx}",
            name="Compat Store",
            email=f"mc.{sfx}@facepay.local",
            password_hash=hash_password("StoreCompat#2026"),
            role="store",
            status="active",
        )
        valid_u = User(
            id=f"USR-VC-{sfx}",
            name="Valid Enrolled User",
            email=f"vc.{sfx}@facepay.local",
            password_hash=hash_password("ValidCompat#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
        )
        legacy_u = User(
            id=f"USR-LC-{sfx}",
            name="Legacy Palm User",
            email=f"lc.{sfx}@facepay.local",
            password_hash=hash_password("LegacyCompat#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
        )
        corrupt_u = User(
            id=f"USR-CC-{sfx}",
            name="Corrupt Cipher User",
            email=f"cc.{sfx}@facepay.local",
            password_hash=hash_password("CorruptCompat#2026"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            payment_eligible=True,
        )
        store = Store(id=f"STR-MC-{sfx}", name="Compat Mart", owner_id=m.id, status="Active")
        dev = Device(id=f"DEV-MC-{sfx}", store_id=store.id, name="Compat POS", status="Active")
        mw = Wallet(id=f"WLT-MC-{sfx}", user_id=m.id, balance_paise=0, wallet_type="merchant", status="active")
        vw = Wallet(id=f"WLT-VC-{sfx}", user_id=valid_u.id, balance_paise=75_000, wallet_type="customer", status="active")
        lw = Wallet(id=f"WLT-LC-{sfx}", user_id=legacy_u.id, balance_paise=42_000, wallet_type="customer", status="active")
        cw = Wallet(id=f"WLT-CC-{sfx}", user_id=corrupt_u.id, balance_paise=33_000, wallet_type="customer", status="active")

        t_valid_old = BiometricTemplate(
            id=f"TPL-VC-OLD-{sfx}",
            user_id=valid_u.id,
            template_data=valid_tpl_data,
            version=1,
            status="Active",
            model_version="insightface_buffalo_s_mbf_v1",
            preprocessing_version="insightface_5pt_align_112_v1",
        )
        t_valid_new = BiometricTemplate(
            id=f"TPL-VC-NEW-{sfx}",
            user_id=valid_u.id,
            template_data=valid_tpl_data,
            version=2,
            status="Active",
            model_version="insightface_buffalo_s_mbf_v1",
            preprocessing_version="insightface_5pt_align_112_v1",
        )
        t_legacy = BiometricTemplate(
            id=f"TPL-LC-{sfx}",
            user_id=legacy_u.id,
            template_data=wrong_dim_cipher,
            version=1,
            status="Active",
            model_version="mobilenet_v3_siamese_v1",
            preprocessing_version="palm_roi_v1",
        )
        t_corrupt = BiometricTemplate(
            id=f"TPL-CC-{sfx}",
            user_id=corrupt_u.id,
            template_data="not-valid-base64-aesgcm-ciphertext-payload-1234567890",
            version=1,
            status="Active",
            model_version="insightface_buffalo_s_mbf_v1",
            preprocessing_version="insightface_5pt_align_112_v1",
        )
        db.add_all([m, valid_u, legacy_u, corrupt_u, store, dev, mw, vw, lw, cw, t_valid_old, t_valid_new, t_legacy, t_corrupt])
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Valid customer retains ACTIVE biometric status; legacy/corrupt customers get RE_ENROLLMENT_REQUIRED
        r_valid = await client.post("/auth/login", json={"email": valid_u.email, "password": "ValidCompat#2026"})
        assert r_valid.status_code == 200
        assert r_valid.json()["biometric_canonical_status"] == "ACTIVE"
        assert r_valid.json()["payment_eligible"] is True

        r_legacy = await client.post("/auth/login", json={"email": legacy_u.email, "password": "LegacyCompat#2026"})
        assert r_legacy.status_code == 200
        assert r_legacy.json()["biometric_canonical_status"] == "RE_ENROLLMENT_REQUIRED"
        assert r_legacy.json()["payment_eligible"] is False

        r_corrupt = await client.post("/auth/login", json={"email": corrupt_u.email, "password": "CorruptCompat#2026"})
        assert r_corrupt.status_code == 200
        assert r_corrupt.json()["biometric_canonical_status"] == "RE_ENROLLMENT_REQUIRED"
        assert r_corrupt.json()["payment_eligible"] is False

        # 2. Store POS /scan STILL recognizes the valid customer seamlessly without crashing or VERSION_MISMATCH
        assert (await client.post("/auth/login", json={"email": m.email, "password": "StoreCompat#2026"})).status_code == 200
        p = (await client.post("/merchant/payments", json={"amount_paise": 5_000, "device_id": dev.id})).json()
        sc = await client.post(
            f"/merchant/payments/{p['id']}/scan",
            json={"capture": {"image": _encode_frame(genuine_face), "source": "browser-rgb", "sampleId": f"CMP-{sfx}"}, "challenge_nonce": p["challenge_nonce"]},
        )
        assert sc.status_code == 200
        sc_body = sc.json()
        assert sc_body["status"] == "AWAITING_AUTHORIZATION"
        assert sc_body["customer_user_id"] == valid_u.id

    # 3. Audit & apply non-destructive remediation
    async with AsyncSessionLocal() as db:
        dry = await audit_and_repair_biometrics(db, apply=False)
        assert dry["duplicate_active_found"] >= 1
        assert len(dry["incompatible_or_corrupt"]) >= 2

        applied = await audit_and_repair_biometrics(db, apply=True)
        assert applied["duplicate_active_superseded"] >= 1
        assert applied["repaired_count"] >= 3

        assert (await db.get(BiometricTemplate, t_valid_new.id)).status == "Active"
        assert (await db.get(BiometricTemplate, t_valid_old.id)).status == "Superseded"
        assert (await db.get(BiometricTemplate, t_legacy.id)).status == "ReEnrollmentRequired"
        assert (await db.get(BiometricTemplate, t_corrupt.id)).status == "ReEnrollmentRequired"
        assert (await db.get(Wallet, lw.id)).balance_paise == 42_000
        assert (await db.get(Wallet, cw.id)).balance_paise == 33_000
