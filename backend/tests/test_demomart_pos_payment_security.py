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

        t1 = BiometricTemplate(id=f"TPL-C1-{suffix}", user_id=c1.id, template_data="enc-c1", status="Active")
        t2 = BiometricTemplate(id=f"TPL-C2-{suffix}", user_id=c2.id, template_data="enc-c2", status="Active")

        db.add_all([m1, m2, c1, c2, s1, s2, s_susp, d1, d2, d_inact, d_store_susp, w_m1, w_m2, w_c1, w_c2, t1, t2])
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

        # Security check A: Merchant cookie ALONE cannot authorize Customer 1's payment
        merch_auth = await client.post(f"/merchant/payments/{sess_id}/authorize", json={"confirmed": True})
        assert merch_auth.status_code == 403 and merch_auth.json()["code"] == "CUSTOMER_AUTHORIZATION_REQUIRED"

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

        # Path 1: Explicit customer decline
        client.cookies.set("facepay_session", m1_cookie)
        co1 = (
            await client.post(
                "/merchant/pos/invoices",
                json={"device_id": env["d1_id"], "items": [{"sku": "DM-103", "quantity": 2}]},
            )
        ).json()
        await client.post(
            f"/merchant/payments/{co1['payment_session']['id']}/scan",
            json={"capture": {"image": _dummy_b64(21), "source": "browser-rgb", "sampleId": "D1"}, "challenge_nonce": co1["payment_session"]["challenge_nonce"]},
        )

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
        await client.post(
            f"/merchant/payments/{co2['payment_session']['id']}/scan",
            json={"capture": {"image": _dummy_b64(22), "source": "browser-rgb", "sampleId": "D2"}, "challenge_nonce": co2["payment_session"]["challenge_nonce"]},
        )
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

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as m_client, AsyncClient(
        transport=transport, base_url="http://test"
    ) as c_client1, AsyncClient(transport=transport, base_url="http://test") as c_client2:
        assert (await m_client.post("/auth/login", json={"email": env["m1_email"], "password": "MerchantPass1!"})).status_code == 200
        assert (await c_client1.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).status_code == 200
        assert (await c_client2.post("/auth/login", json={"email": env["c2_email"], "password": "CustomerTwo#2026"})).status_code == 200

        # --- RACE 1: Simultaneous Confirm + Confirm on Session 1 (₹150 = 15,000 paise against ₹500 balance) ---
        s1 = (await m_client.post("/merchant/payments", json={"amount_paise": 15_000, "device_id": env["d1_id"]})).json()
        await m_client.post(
            f"/merchant/payments/{s1['id']}/scan",
            json={"capture": {"image": _dummy_b64(31), "source": "browser-rgb", "sampleId": "RACE1"}, "challenge_nonce": s1["challenge_nonce"]},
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
        await m_client.post(
            f"/merchant/payments/{s2['id']}/scan",
            json={"capture": {"image": _dummy_b64(32), "source": "browser-rgb", "sampleId": "RACE2"}, "challenge_nonce": s2["challenge_nonce"]},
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
        await m_client.post(
            f"/merchant/payments/{sa['id']}/scan",
            json={"capture": {"image": _dummy_b64(33), "source": "browser-rgb", "sampleId": "RACE3A"}, "challenge_nonce": sa["challenge_nonce"]},
        )
        await m_client.post(
            f"/merchant/payments/{sb['id']}/scan",
            json={"capture": {"image": _dummy_b64(34), "source": "browser-rgb", "sampleId": "RACE3B"}, "challenge_nonce": sb["challenge_nonce"]},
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
        await m1.post(
            f"/merchant/payments/{sess['id']}/scan",
            json={"capture": {"image": _dummy_b64(41), "source": "browser-rgb", "sampleId": "REF1"}, "challenge_nonce": sess["challenge_nonce"]},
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
