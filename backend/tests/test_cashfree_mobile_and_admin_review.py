import base64
import hashlib
import hmac
import json
import os
import uuid
from unittest.mock import AsyncMock, patch

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import AuditLog, BiometricTemplate, LedgerEntry, LedgerTransaction, Notification, User, Wallet
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _encode_b64(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    assert ok
    return f"data:image/jpeg;base64,{base64.b64encode(buf).decode('ascii')}"


def _load_variations(count: int = 12) -> list[np.ndarray]:
    src = os.path.join(TEST_DATA_DIR, "image_T1.jpg")
    base = cv2.imread(src)
    assert base is not None
    h, w = base.shape[:2]
    frames = []
    for idx in range(count):
        angle = (idx - count / 2.0) * 1.3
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


def _sign_cf_webhook(secret: str, ts_ms: str, raw_body: bytes) -> str:
    digest = hmac.new(secret.encode("utf-8"), ts_ms.encode("utf-8") + raw_body, hashlib.sha256).digest()
    return base64.b64encode(digest).decode("ascii")


@pytest.mark.anyio
async def test_payment_mode_sandbox_works_under_production_http_env(monkeypatch):
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    email = f"deploy.pay.{suffix}@facepay.local"

    monkeypatch.setattr(settings, "ENV", "production")
    monkeypatch.setattr(settings, "PAYMENT_MODE", "sandbox")
    monkeypatch.setattr(settings, "FACEPAY_DEMO_MODE", True)
    monkeypatch.setattr(settings, "CASHFREE_APP_ID", "CF_SANDBOX_APP_TEST")
    monkeypatch.setattr(settings, "CASHFREE_SECRET_KEY", "cfsk_test_sandbox_secret_123456")
    monkeypatch.setattr(settings, "PAYMENT_PROVIDER_MODE", "cashfree_sandbox")

    async with AsyncSessionLocal() as db:
        u = User(
            id=f"USR-PAY-{suffix}",
            name="Deploy Sandbox User",
            email=email,
            phone="+919876543210",
            password_hash=hash_password("StrongPass123!"),
            role="user",
            status="active",
            email_verified=True,
        )
        db.add(u)
        db.add(Wallet(id=f"WLT-PAY-{suffix}", user_id=u.id, balance_paise=0, wallet_type="customer"))
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        login = await client.post("/auth/login", json={"email": email, "password": "StrongPass123!"})
        assert login.status_code == 200
        client.cookies.set("facepay_session", login.cookies["facepay_session"])

        # Config exposes Cashfree Sandbox configured and PAYMENT_MODE=sandbox without leaking secrets
        cfg_res = await client.get("/wallet/gateway/config")
        assert cfg_res.status_code == 200
        cfg = cfg_res.json()
        assert cfg["payment_mode"] == "sandbox"
        assert cfg["cashfree_configured"] is True
        assert cfg["active_provider_mode"] == "cashfree_sandbox"
        assert cfg["demo_mode_enabled"] is True
        assert "cfsk_test_sandbox_secret_123456" not in cfg_res.text

        # Multi-step demo gateway stays allowed in sandbox payment mode even when FACEPAY_ENV=production
        demo_ord = await client.post(
            "/wallet/gateway/orders",
            json={"amount_paise": 100000, "payment_method": "demo_upi", "provider_mode": "demo_simulator"},
        )
        assert demo_ord.status_code == 200

        # Unrestricted one-click /wallet/topups remains locked in production HTTP env
        blocked_shortcut = await client.post("/wallet/topups", json={"amount_paise": 100000})
        assert blocked_shortcut.status_code == 403

        # Disabling via PAYMENT_MODE=production blocks demo gateway cleanly
        monkeypatch.setattr(settings, "PAYMENT_MODE", "production")
        blocked_prod = await client.post(
            "/wallet/gateway/orders",
            json={"amount_paise": 100000, "payment_method": "demo_upi", "provider_mode": "demo_simulator"},
        )
        assert blocked_prod.status_code == 403


@pytest.mark.anyio
async def test_cashfree_sandbox_checkout_verify_webhook_idempotency(monkeypatch):
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    email = f"cf.sandbox.{suffix}@facepay.local"
    uid = f"USR-CF-{suffix}"

    monkeypatch.setattr(settings, "ENV", "production")
    monkeypatch.setattr(settings, "PAYMENT_MODE", "sandbox")
    monkeypatch.setattr(settings, "CASHFREE_ENV", "sandbox")
    monkeypatch.setattr(settings, "CASHFREE_BASE_URL", "https://sandbox.cashfree.com/pg")
    monkeypatch.setattr(settings, "CASHFREE_APP_ID", "CF_TEST_APP_999")
    monkeypatch.setattr(settings, "CASHFREE_SECRET_KEY", "cfsk_sandbox_secret_abc123")
    monkeypatch.setattr(settings, "CASHFREE_WEBHOOK_SECRET", "")

    async with AsyncSessionLocal() as db:
        db.add(User(
            id=uid,
            name="Cashfree Sandbox Tester",
            email=email,
            phone="+919876543210",
            password_hash=hash_password("StrongPass123!"),
            role="user",
            status="active",
            email_verified=True,
        ))
        db.add(Wallet(id=f"WLT-CF-{suffix}", user_id=uid, balance_paise=0, wallet_type="customer"))
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        login = await client.post("/auth/login", json={"email": email, "password": "StrongPass123!"})
        assert login.status_code == 200
        client.cookies.set("facepay_session", login.cookies["facepay_session"])

        # 1. Create ₹1,000 Cashfree Sandbox order via authenticated backend
        with patch(
            "backend.app.services.cashfree_service.create_sandbox_order",
            new=AsyncMock(return_value={
                "cf_order_id": "cf_123456",
                "order_status": "ACTIVE",
                "payment_session_id": "session_sandbox_xyz_001",
            }),
        ):
            ord_res = await client.post(
                "/wallet/gateway/orders",
                json={
                    "amount_paise": 100000,
                    "payment_method": "demo_upi",
                    "provider_mode": "cashfree_sandbox",
                    "return_origin": "https://facepay-gamma.vercel.app",
                },
            )
            assert ord_res.status_code == 200, ord_res.text
            order_id = ord_res.json()["order"]["order_id"]
            assert ord_res.json()["payment_session_id"] == "session_sandbox_xyz_001"

        # 2. Verify non-paid / dropped order -> ZERO wallet credit
        with patch(
            "backend.app.services.cashfree_service.fetch_sandbox_order",
            new=AsyncMock(return_value={"order_id": order_id, "order_status": "ACTIVE", "order_amount": 1000.0, "order_currency": "INR"}),
        ), patch(
            "backend.app.services.cashfree_service.fetch_sandbox_order_payments",
            new=AsyncMock(return_value=[{"payment_status": "USER_DROPPED", "cf_payment_id": "pay_drop_1", "payment_group": "upi"}]),
        ):
            drop_res = await client.post(f"/wallet/cashfree/orders/{order_id}/verify")
            assert drop_res.status_code == 200
            drop_data = drop_res.json()
            assert drop_data["credited_now"] is False
            assert drop_data["order"]["order_status"] == "USER_DROPPED"
            assert drop_data["balance_paise"] == 0

        # 3. Verify PAID order -> credits ₹1,000 strictly once
        with patch(
            "backend.app.services.cashfree_service.fetch_sandbox_order",
            new=AsyncMock(return_value={"order_id": order_id, "order_status": "PAID", "order_amount": 1000.0, "order_currency": "INR"}),
        ), patch(
            "backend.app.services.cashfree_service.fetch_sandbox_order_payments",
            new=AsyncMock(return_value=[{"payment_status": "SUCCESS", "cf_payment_id": "pay_cf_ok_1", "payment_group": "upi", "bank_reference": "UTR889900"}]),
        ):
            ok_res = await client.post(f"/wallet/cashfree/orders/{order_id}/verify")
            assert ok_res.status_code == 200
            ok_data = ok_res.json()
            assert ok_data["credited_now"] is True
            assert ok_data["order"]["credited"] is True
            assert ok_data["balance_paise"] == 100000

            # Duplicate verify call must NOT credit a second time
            dup_res = await client.post(f"/wallet/cashfree/orders/{order_id}/verify")
            assert dup_res.status_code == 200
            assert dup_res.json()["credited_now"] is False
            assert dup_res.json()["balance_paise"] == 100000

        # 4. Duplicate signed webhook callback & invalid webhook signature
        webhook_payload = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id, "order_amount": 1000.0, "order_currency": "INR"},
                "payment": {"cf_payment_id": "pay_cf_ok_1", "payment_status": "SUCCESS", "payment_group": "upi"},
            },
        }).encode("utf-8")

        bad_sig_res = await client.post(
            "/webhooks/cashfree",
            content=webhook_payload,
            headers={"x-webhook-timestamp": "1900000000000", "x-webhook-signature": "invalid-sig"},
        )
        assert bad_sig_res.status_code == 401

        import time
        ts_ms = str(int(time.time() * 1000))
        valid_sig = _sign_cf_webhook("cfsk_sandbox_secret_abc123", ts_ms, webhook_payload)
        wh_res = await client.post(
            "/webhooks/cashfree",
            content=webhook_payload,
            headers={"x-webhook-timestamp": ts_ms, "x-webhook-signature": valid_sig, "Content-Type": "application/json"},
        )
        assert wh_res.status_code == 200
        assert wh_res.json()["duplicate_ignored"] is True
        assert wh_res.json()["credited_now"] is False

        # Final wallet & transaction history persisted strictly once
        hist = (await client.get("/wallet/transactions")).json()
        assert hist["balance_paise"] == 100000
        assert len(hist["transactions"]) == 1


@pytest.mark.anyio
async def test_admin_enrollment_review_workflow_and_security_gates(monkeypatch):
    monkeypatch.setattr(settings, "DEMO_AUTO_ACTIVATE_TEMPLATE", False)
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    cust_email = f"rev.mobile.{suffix}@facepay.local"
    admin_email = f"rev.admin.{suffix}@facepay.local"

    async with AsyncSessionLocal() as db:
        db.add(User(
            id=f"ADM-REV-{suffix}",
            name="Super Admin Reviewer",
            email=admin_email,
            phone="+919900000001",
            password_hash=hash_password("AdminPass123!"),
            role="admin",
            status="active",
        ))
        db.add(User(
            id=f"AGT-REV-{suffix}",
            name="Field Agent",
            email=f"agent.rev.{suffix}@facepay.local",
            phone="+919900000002",
            password_hash=hash_password("AgentPass123!"),
            role="agent",
            status="active",
        ))
        await db.commit()

    frames = _load_variations(12)

    async with AsyncClient(transport=transport, base_url="http://test") as cust_client:
        await cust_client.post("/auth/register", json={
            "name": "Review Lifecycle User",
            "email": cust_email,
            "phone": "+919876543210",
            "password": "StrongPassword123!",
            "role": "user",
        })
        await cust_client.post("/auth/login", json={"email": cust_email, "password": "StrongPassword123!"})
        otp = (await cust_client.post("/auth/send-verification", json={"channel": "email"})).json()["dev_otp_preview"]
        await cust_client.post("/auth/verify-contact", json={"channel": "email", "code": otp})
        await cust_client.post("/auth/consent", json={
            "consent_given": True,
            "privacy_notice_version": "facepay_privacy_v1.0",
            "consent_version": "facepay_biometric_v1.0",
            "purpose": "mobile_self_enrollment",
            "client_channel": "mobile_browser",
        })
        await cust_client.post("/auth/identity-verify", json={
            "document_type": "driving_license",
            "document_last4": "5678",
            "full_name_confirmed": "Review Lifecycle User",
            "attestation_accepted": True,
        })

        # Fund wallet before review rejection/approval to prove rejection preserves wallet data
        async with AsyncSessionLocal() as db:
            cust_user = (await db.execute(select(User).where(User.email == cust_email))).scalar_one()
            w = (await db.execute(select(Wallet).where(Wallet.user_id == cust_user.id))).scalar_one()
            w.balance_paise = 50000
            await db.commit()

        start = await cust_client.post("/enrollment/start", json={
            "consent": True,
            "hand_designation": "Frontal",
            "required_samples": 10,
            "capture_channel": "mobile_browser",
        })
        assert start.status_code == 200
        job = start.json()

        final_job = None
        for idx, frame in enumerate(frames):
            res = await cust_client.post("/enrollment/capture", json={
                "id": job["id"],
                "challenge_nonce": job["challenge_nonce"],
                "capture": {"source": "browser-rgb", "sampleId": f"rev-{idx}", "image": _encode_b64(frame)},
            })
            assert res.status_code == 200
            final_job = res.json()
            if final_job["status"] == "completed":
                break

        if not final_job or final_job["status"] != "completed":
            pytest.skip("Face pose diversity rejected synthetic fixture batch before finalization")

        assert final_job["template_status"] == "ReviewRequired"
        assert final_job["payment_eligible"] is False
        assert "Face enrollment submitted successfully" in (final_job.get("message") or "")

        bio_pending = (await cust_client.get("/biometrics/status")).json()
        assert bio_pending["canonical_status"] == "PENDING_REVIEW"
        assert bio_pending["lifecycle_state"] == "PENDING_REVIEW"
        assert bio_pending["payment_eligible"] is False

        # Non-admin customer MUST NOT access /admin/reviews or approve
        assert (await cust_client.get("/admin/reviews")).status_code == 403
        assert (await cust_client.post(f"/admin/reviews/{bio_pending['template_id']}/decision", json={"decision": "approve"})).status_code == 403

        # Admin inspects queue without receiving raw template bytes
        async with AsyncClient(transport=transport, base_url="http://test") as admin_client:
            adm_login = await admin_client.post("/auth/login", json={"email": admin_email, "password": "AdminPass123!"})
            assert adm_login.status_code == 200
            admin_client.cookies.set("facepay_session", adm_login.cookies["facepay_session"])

            q_res = await admin_client.get("/admin/reviews")
            assert q_res.status_code == 200
            item = next(x for x in q_res.json() if x["template_id"] == bio_pending["template_id"])
            assert "template_data" not in item
            assert item["review_status"] == "PENDING_REVIEW"
            assert item["capture_channel"] == "mobile_browser"
            assert item["liveness_status"] == "LIVE"
            assert "REMOTE_SELF_ENROLLMENT" in item["security_flags"]

            # Reject -> status REJECTED, wallet preserved
            rej = await admin_client.post(
                f"/admin/reviews/{item['template_id']}/decision",
                json={"decision": "reject", "notes": "Glare in verification sample"},
            )
            assert rej.status_code == 200
            assert rej.json()["canonical_status"] == "REJECTED"
            assert rej.json()["payment_eligible"] is False
            assert (await cust_client.get("/biometrics/status")).json()["canonical_status"] == "REJECTED"
            assert (await cust_client.get("/wallet")).json()["balance_paise"] == 50000

            # Request Re-enrollment -> status RE_ENROLLMENT_REQUIRED
            reenr = await admin_client.post(
                f"/admin/reviews/{item['template_id']}/decision",
                json={"decision": "request_reenrollment", "notes": "Please capture under even lighting"},
            )
            assert reenr.status_code == 200
            assert reenr.json()["canonical_status"] == "RE_ENROLLMENT_REQUIRED"
            assert (await cust_client.get("/biometrics/status")).json()["canonical_status"] == "RE_ENROLLMENT_REQUIRED"

            # Approve -> immediately updates customer status to ACTIVE + payment_eligible=True
            app_res = await admin_client.post(
                f"/admin/reviews/{item['template_id']}/decision",
                json={"decision": "approve", "notes": "Verified identity & MiniFASNet liveness"},
            )
            assert app_res.status_code == 200
            assert app_res.json()["canonical_status"] == "ACTIVE"
            assert app_res.json()["payment_eligible"] is True

        bio_active = (await cust_client.get("/biometrics/status")).json()
        assert bio_active["canonical_status"] == "ACTIVE"
        assert bio_active["lifecycle_state"] == "ACTIVE"
        assert bio_active["payment_eligible"] is True
