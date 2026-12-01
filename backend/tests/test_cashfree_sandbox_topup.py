import base64
import hashlib
import hmac
import json
import os
import time
import uuid
import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import CashfreeTopupOrder, Device, LedgerTransaction, Store, User, Wallet
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app
from backend.app.ml.adapter import ml_adapter
from backend.app.services import cashfree_service


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _sign_cashfree_webhook(secret: str, timestamp: str, raw_body: bytes) -> str:
    digest = hmac.new(secret.encode("utf-8"), timestamp.encode("utf-8") + raw_body, hashlib.sha256).digest()
    return base64.b64encode(digest).decode("ascii")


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


def test_cashfree_sandbox_only_guardrail_rejects_production(monkeypatch):
    monkeypatch.setattr(settings, "CASHFREE_ENV", "production")
    with pytest.raises(Exception) as exc:
        cashfree_service.assert_sandbox_only()
    assert "403" in str(exc.value.status_code)

    monkeypatch.setattr(settings, "CASHFREE_ENV", "sandbox")
    monkeypatch.setattr(settings, "CASHFREE_BASE_URL", "https://api.cashfree.com/pg")
    with pytest.raises(Exception) as exc2:
        cashfree_service.assert_sandbox_only()
    assert "403" in str(exc2.value.status_code)


@pytest.mark.anyio
async def test_cashfree_sandbox_successful_topup_idempotent_webhook_failure_and_merchant_debit(monkeypatch):
    """
    Covers Requirement #14:
    1) Successful Cashfree sandbox top-up (+₹1,000.00) with server-side verification & webhook idempotency.
    2) Failed/dropped Cashfree sandbox top-up (₹500.00) -> ZERO wallet credit.
    3) Authorized merchant face-payment debit (-₹350.00) using funded simulated wallet.
    4) Offline demo top-up fallback still operational.
    """
    rate_limiter.reset()
    test_secret = "cfsk_ma_test_secret_unit_123456"
    monkeypatch.setattr(settings, "CASHFREE_ENV", "sandbox")
    monkeypatch.setattr(settings, "CASHFREE_BASE_URL", "https://sandbox.cashfree.com/pg")
    monkeypatch.setattr(settings, "CASHFREE_APP_ID", "TEST_APP_ID_123")
    monkeypatch.setattr(settings, "CASHFREE_SECRET_KEY", test_secret)

    # Track mock responses from official Cashfree Sandbox API calls
    order_behaviors = {}

    async def mock_create_order(**kwargs):
        oid = kwargs["order_id"]
        order_behaviors[oid] = {"status": "ACTIVE", "amount": round(kwargs["amount_paise"] / 100.0, 2)}
        return {
            "cf_order_id": f"2149{uuid.uuid4().hex[:6]}",
            "order_id": oid,
            "order_amount": round(kwargs["amount_paise"] / 100.0, 2),
            "order_currency": "INR",
            "order_status": "ACTIVE",
            "payment_session_id": f"session_sandbox_{oid}",
        }

    async def mock_fetch_order(oid: str):
        st = order_behaviors[oid]
        return {
            "cf_order_id": "2149460581",
            "order_id": oid,
            "order_amount": st["amount"],
            "order_currency": "INR",
            "order_status": st["status"],
        }

    async def mock_fetch_payments(oid: str):
        st = order_behaviors[oid]
        if st["status"] == "PAID":
            return [
                {
                    "cf_payment_id": f"5100{oid[-6:]}",
                    "payment_status": "SUCCESS",
                    "payment_amount": st["amount"],
                    "payment_group": "upi",
                    "bank_reference": f"UTR{oid[-6:]}",
                    "payment_message": "00::Transaction success",
                }
            ]
        return [
            {
                "cf_payment_id": f"5199{oid[-6:]}",
                "payment_status": st["status"],
                "payment_amount": st["amount"],
                "payment_group": "upi",
                "payment_message": "User cancelled or bank declined sandbox transaction",
            }
        ]

    monkeypatch.setattr(cashfree_service, "create_sandbox_order", mock_create_order)
    monkeypatch.setattr(cashfree_service, "fetch_sandbox_order", mock_fetch_order)
    monkeypatch.setattr(cashfree_service, "fetch_sandbox_order_payments", mock_fetch_payments)

    suffix = uuid.uuid4().hex[:8]
    cust_email = f"cf.cust.{suffix}@example.com"
    other_email = f"cf.other.{suffix}@example.com"
    admin_email = f"cf.adm.{suffix}@facepay.local"
    merch_email = f"cf.store.{suffix}@facepay.local"
    store_id = f"STR-CF-{suffix}"
    device_id = f"DEV-CF-{suffix}"

    async with AsyncSessionLocal() as db:
        adm = User(id=f"ADM-CF-{suffix}", name="CF Admin", email=admin_email, password_hash=hash_password("adm123456"), role="admin", status="active")
        merch = User(id=f"STR-OWN-CF-{suffix}", name="CF Merchant", email=merch_email, password_hash=hash_password("merch123456"), role="store", status="active")
        store = Store(id=store_id, name="D-Mart - Store 001", owner_id=merch.id, status="Active")
        dev = Device(id=device_id, store_id=store_id, name="FACEPAY TERMINAL #001", status="Active")
        mw = Wallet(id=f"WLT-M-CF-{suffix}", user_id=merch.id, balance_paise=0, wallet_type="merchant")
        db.add_all([adm, merch, store, dev, mw])
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Register Customer & Other user (₹0.00 initial simulated balance)
        await client.post("/auth/register", json={"name": "Cashfree Customer", "email": cust_email, "phone": "+919876500001", "password": "Password123!", "role": "user"})
        await client.post("/auth/register", json={"name": "Other User", "email": other_email, "phone": "+919876500002", "password": "Password123!", "role": "user"})

        cust_login = await client.post("/auth/login", json={"email": cust_email, "password": "Password123!"})
        cust_cookie = cust_login.cookies["facepay_session"]
        cust_id = cust_login.json()["id"]
        client.cookies.set("facepay_session", cust_cookie)

        cfg = (await client.get("/wallet/cashfree/config")).json()
        assert cfg["configured"] is True
        assert cfg["mode"] == "sandbox"
        assert "NO REAL MONEY" in cfg["label"]
        assert "TEST_APP_ID_123" not in json.dumps(cfg)

        # --- TEST A: SUCCESSFUL CASHFREE SANDBOX TOP-UP (+₹1,000.00) ---
        create_ok = await client.post("/wallet/cashfree/orders", json={"amount_paise": 100000, "return_origin": "http://localhost:3000"})
        assert create_ok.status_code == 200
        ok_order = create_ok.json()
        order_id_ok = ok_order["order_id"]
        assert ok_order["mode"] == "sandbox"
        assert ok_order["payment_session_id"].startswith("session_sandbox_")

        # Other user MUST be forbidden from verifying someone else's order
        other_login = await client.post("/auth/login", json={"email": other_email, "password": "Password123!"})
        client.cookies.set("facepay_session", other_login.cookies["facepay_session"])
        forb = await client.post(f"/wallet/cashfree/orders/{order_id_ok}/verify")
        assert forb.status_code == 403

        # Simulate Cashfree Sandbox checkout completing as PAID
        order_behaviors[order_id_ok]["status"] = "PAID"
        client.cookies.set("facepay_session", cust_cookie)

        ver1 = await client.post(f"/wallet/cashfree/orders/{order_id_ok}/verify")
        assert ver1.status_code == 200
        v1_data = ver1.json()
        assert v1_data["credited_now"] is True
        assert v1_data["balance_paise"] == 100000
        assert v1_data["order"]["order_status"] == "PAID"
        assert v1_data["order"]["credited"] is True
        assert v1_data["order"]["cf_payment_id"] is not None

        # Duplicate Protection #1: Repeat /verify call -> MUST NOT double-credit!
        ver2 = await client.post(f"/wallet/cashfree/orders/{order_id_ok}/verify")
        assert ver2.status_code == 200
        assert ver2.json()["credited_now"] is False
        assert ver2.json()["balance_paise"] == 100000

        # Duplicate Protection #2: Invalid webhook signature -> HTTP 401
        bad_wh = await client.post(
            "/webhooks/cashfree",
            content=b'{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"' + order_id_ok.encode() + b'"}}}',
            headers={"x-webhook-timestamp": str(int(time.time() * 1000)), "x-webhook-signature": "invalid-sig"},
        )
        assert bad_wh.status_code == 401

        # Duplicate Protection #3: Valid signed webhook for ALREADY-CREDITED order -> MUST NOT double-credit!
        wh_payload = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id_ok, "order_amount": 1000.0, "order_currency": "INR"},
                "payment": {"cf_payment_id": "5100999", "payment_status": "SUCCESS", "payment_group": "upi", "bank_reference": "UTR999"},
            },
        }).encode("utf-8")
        wh_ts = str(int(time.time() * 1000))
        wh_sig = _sign_cashfree_webhook(test_secret, wh_ts, wh_payload)
        wh_dup = await client.post(
            "/webhooks/cashfree",
            content=wh_payload,
            headers={"Content-Type": "application/json", "x-webhook-timestamp": wh_ts, "x-webhook-signature": wh_sig},
        )
        assert wh_dup.status_code == 200
        assert wh_dup.json()["credited_now"] is False
        assert wh_dup.json()["duplicate_ignored"] is True
        assert (await client.get("/wallet")).json()["balance_paise"] == 100000

        # --- TEST B: FAILED / DROPPED CASHFREE SANDBOX TOP-UP (₹500.00) -> ZERO CREDIT ---
        create_fail = await client.post("/wallet/cashfree/orders", json={"amount_paise": 50000})
        assert create_fail.status_code == 200
        order_id_fail = create_fail.json()["order_id"]

        order_behaviors[order_id_fail]["status"] = "FAILED"
        ver_fail = await client.post(f"/wallet/cashfree/orders/{order_id_fail}/verify")
        assert ver_fail.status_code == 200
        vf_data = ver_fail.json()
        assert vf_data["credited_now"] is False
        assert vf_data["order"]["credited"] is False
        assert vf_data["order"]["order_status"] == "FAILED"
        assert vf_data["balance_paise"] == 100000

        # Also test failed webhook -> ZERO credit!
        fail_wh_payload = json.dumps({
            "type": "PAYMENT_FAILED_WEBHOOK",
            "data": {
                "order": {"order_id": order_id_fail, "order_amount": 500.0, "order_currency": "INR"},
                "payment": {"cf_payment_id": "5199001", "payment_status": "FAILED", "payment_message": "Bank declined"},
            },
        }).encode("utf-8")
        wh_ts2 = str(int(time.time() * 1000))
        wh_sig2 = _sign_cashfree_webhook(test_secret, wh_ts2, fail_wh_payload)
        wh_fail = await client.post(
            "/webhooks/cashfree",
            content=fail_wh_payload,
            headers={"Content-Type": "application/json", "x-webhook-timestamp": wh_ts2, "x-webhook-signature": wh_sig2},
        )
        assert wh_fail.status_code == 200
        assert wh_fail.json()["credited_now"] is False
        assert (await client.get("/wallet")).json()["balance_paise"] == 100000

        # --- TEST C: AUTHORIZED MERCHANT FACE-PAYMENT DEBIT (-₹350.00) USING FUNDED SIMULATED WALLET ---
        otp = (await client.post("/auth/send-verification", json={"channel": "email"})).json()["dev_otp_preview"]
        await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})
        await client.post("/auth/consent", json={"consent_given": True, "client_channel": "mobile_browser"})
        await client.post("/auth/identity-verify", json={"document_type": "aadhaar_ref", "document_last4": "4829", "full_name_confirmed": "Cashfree Customer", "attestation_accepted": True})

        start_enr = await client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"})
        job_id = start_enr.json()["id"]
        nonce = start_enr.json()["challenge_nonce"]
        frames = _load_real_live_variations(count=14)
        for frame in frames:
            cap = await client.post(
                "/enrollment/capture",
                json={"id": job_id, "challenge_nonce": nonce, "capture": {"image": _encode_b64(frame), "sampleId": str(uuid.uuid4()), "source": "browser-rgb"}},
            )
            if cap.json()["status"] == "completed":
                break

        tpl_id = (await client.get("/biometrics/status")).json()["template_id"]
        adm_login = await client.post("/auth/login", json={"email": admin_email, "password": "adm123456"})
        client.cookies.set("facepay_session", adm_login.cookies["facepay_session"])
        assert (await client.post(f"/admin/reviews/{tpl_id}/decision", json={"decision": "approve"})).status_code == 200

        m_login = await client.post("/auth/login", json={"email": merch_email, "password": "merch123456"})
        client.cookies.set("facepay_session", m_login.cookies["facepay_session"])
        pay = (await client.post("/merchant/payments", json={"amount_paise": 35000, "device_id": device_id})).json()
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
        assert scan["customer_user_id"] == cust_id
        assert scan["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert scan["liveness_challenge_nonce"]

        monkeypatch.setattr(
            ml_adapter,
            "verify_express_consent_sequence",
            lambda **_kw: {
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.96,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "metrics": {},
            },
        )
        v_live = await client.post(
            f"/merchant/payments/{pay['id']}/verify-liveness",
            json={
                "liveness_challenge_nonce": scan["liveness_challenge_nonce"],
                "captures": [
                    {"image": _encode_b64(frames[2]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                    {"image": _encode_b64(frames[4]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                ],
            },
        )
        assert v_live.status_code == 200 and v_live.json()["liveness_status"] == "LIVE"

        client.cookies.set("facepay_session", cust_cookie)
        chal = (await client.get(f"/merchant/payments/{pay['id']}/approval-challenge")).json()
        auth_ok = await client.post(
            f"/merchant/payments/{pay['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"]},
        )
        assert auth_ok.status_code == 200
        assert auth_ok.json()["status"] == "SUCCEEDED"

        # Verify simulated wallet balance decreased to ₹650.00 (100000 - 35000 = 65000) and history reflects both entries!
        client.cookies.set("facepay_session", cust_cookie)
        hist = (await client.get("/wallet/transactions")).json()
        assert hist["balance_paise"] == 65000
        assert len(hist["transactions"]) == 2
        assert hist["transactions"][0]["direction"] == "debit"
        assert hist["transactions"][0]["amount_paise"] == 35000
        assert hist["transactions"][1]["direction"] == "credit"
        assert order_id_ok in hist["transactions"][1]["reference"]

        # Verify offline simulated demo fallback top-up still works (+₹100.00 -> ₹750.00)
        demo_fallback = await client.post("/wallet/topups", json={"amount_paise": 10000})
        assert demo_fallback.status_code == 200
        assert (await client.get("/wallet")).json()["balance_paise"] == 75000
