import base64
import os
import uuid
from datetime import datetime, timedelta, timezone

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update

from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import BiometricConsentRecord, BiometricTemplate, Device, Enrollment, Store, User, Wallet
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _encode_b64(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    assert ok
    return f"data:image/jpeg;base64,{base64.b64encode(buf).decode('ascii')}"


def _load_real_live_variations(count: int = 12) -> list[np.ndarray]:
    """
    Load real human face photo (image_T1.jpg) and apply subtle micro-pose /
    illumination perturbations simulating a natural front-camera burst on a phone.
    """
    src_path = os.path.join(TEST_DATA_DIR, "image_T1.jpg")
    base = cv2.imread(src_path)
    assert base is not None, f"Missing live test asset: {src_path}"
    h, w = base.shape[:2]
    frames: list[np.ndarray] = []

    for idx in range(count):
        angle = (idx - count / 2.0) * 1.1  # -6 deg to +6 deg micro head tilt
        scale = 1.0 + (idx % 4 - 1.5) * 0.015
        tx = (idx % 3 - 1) * 4.0
        ty = ((idx + 1) % 3 - 1) * 3.0
        M = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle, scale)
        M[0, 2] += tx
        M[1, 2] += ty
        warped = cv2.warpAffine(base, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        alpha = 0.96 + (idx % 5) * 0.02
        beta = (idx % 3 - 1) * 4
        adjusted = np.clip(warped.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8)
        frames.append(adjusted)
    return frames


@pytest.mark.anyio
async def test_health_and_readiness_endpoints():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        health = await client.get("/health")
        assert health.status_code == 200
        h_data = health.json()
        assert h_data["status"] == "healthy"

        ready = await client.get("/health/ready")
        assert ready.status_code == 200
        r_data = ready.json()
        assert r_data["status"] == "ready"
        assert r_data["database"] == "connected"
        assert r_data["models"]["scrfd_detector"] is True
        assert r_data["models"]["arcface_recognizer"] is True
        assert r_data["models"]["pad_ensemble_ready"] is True
        assert r_data["security_flags"]["automatic_wallet_settlement_enabled"] is False
        assert r_data["security_flags"]["remote_auto_activate_eligibility"] is False


@pytest.mark.anyio
async def test_mobile_self_registration_enrollment_review_and_deletion_flow():
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    cust_email = f"mobile.user.{suffix}@facepay.local"
    admin_id = f"ADM-{suffix}"
    store_owner_id = f"STR-OWN-{suffix}"
    store_id = f"STR-{suffix}"
    device_id = f"DEV-{suffix}"

    async with AsyncSessionLocal() as db:
        admin_user = User(
            id=admin_id,
            name="Super Admin Tester",
            email=f"admin.{suffix}@facepay.local",
            password_hash=hash_password("adminpass123"),
            role="admin",
            status="active",
        )
        store_owner = User(
            id=store_owner_id,
            name="Merchant Mobile Store",
            email=f"merchant.{suffix}@facepay.local",
            password_hash=hash_password("merchantpass123"),
            role="store",
            status="active",
        )
        store = Store(id=store_id, name="Mobile Test Cafe", owner_id=store_owner_id, status="Active")
        device = Device(id=device_id, store_id=store_id, name="Counter Kiosk 01", status="Active")
        m_wallet = Wallet(
            id=f"WLT-M-{suffix}",
            user_id=store_owner_id,
            balance_paise=10000,
            wallet_type="merchant",
        )
        db.add_all([admin_user, store_owner, store, device, m_wallet])
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Self-register a new customer account
        reg = await client.post(
            "/auth/register",
            json={
                "name": "Aarav Mobile Tester",
                "email": cust_email,
                "phone": "+919876543210",
                "password": "StrongPassword123!",
                "role": "user",
            },
        )
        assert reg.status_code == 200
        reg_data = reg.json()
        assert reg_data["pending"] is False
        assert reg_data["verification_required"] is True
        assert reg_data["payment_eligible"] is False

        # Login as newly registered customer
        login_res = await client.post("/auth/login", json={"email": cust_email, "password": "StrongPassword123!"})
        assert login_res.status_code == 200
        cust_cookie = login_res.cookies["facepay_session"]
        client.cookies.set("facepay_session", cust_cookie)

        session_data = login_res.json()
        cust_id = session_data["id"]
        assert session_data["email_verified"] is False
        assert session_data["identity_verified"] is False
        assert session_data["privacy_notice_accepted"] is False
        assert session_data["payment_eligible"] is False

        # Seed funds in customer demo wallet so we can verify zero-debit block and later live checkout
        async with AsyncSessionLocal() as db:
            w_res = await db.execute(select(Wallet).where(Wallet.user_id == cust_id))
            cw = w_res.scalar_one()
            cw.balance_paise = 50000
            await db.commit()

        # 2. Enrollment MUST be blocked before verification/consent/identity proofing
        blocked_start = await client.post(
            "/enrollment/start",
            json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"},
        )
        assert blocked_start.status_code == 403

        # 3. Contact verification OTP flow
        send_otp = await client.post("/auth/send-verification", json={"channel": "email"})
        assert send_otp.status_code == 200
        otp_code = send_otp.json().get("dev_otp_preview")
        assert otp_code and len(otp_code) == 6

        bad_otp = await client.post("/auth/verify-contact", json={"channel": "email", "code": "000000"})
        assert bad_otp.status_code == 400

        good_otp = await client.post("/auth/verify-contact", json={"channel": "email", "code": otp_code})
        assert good_otp.status_code == 200
        assert good_otp.json()["email_verified"] is True

        # Enrollment still blocked until consent + identity proofing
        still_blocked = await client.post(
            "/enrollment/start",
            json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"},
        )
        assert still_blocked.status_code == 403

        # 4. Privacy notice & explicit biometric consent
        consent_res = await client.post(
            "/auth/consent",
            json={
                "consent_given": True,
                "privacy_notice_version": "facepay_privacy_v1.0",
                "consent_version": "facepay_biometric_v1.0",
                "purpose": "mobile_self_enrollment",
                "client_channel": "mobile_browser",
            },
        )
        assert consent_res.status_code == 200
        assert consent_res.json()["privacy_notice_accepted"] is True

        # 5. Identity proofing step (last-4 ref only; payment eligibility stays False)
        id_res = await client.post(
            "/auth/identity-verify",
            json={
                "document_type": "aadhaar_ref",
                "document_last4": "4829",
                "full_name_confirmed": "Aarav Mobile Tester",
                "attestation_accepted": True,
            },
        )
        assert id_res.status_code == 200
        assert id_res.json()["identity_verified"] is True
        assert id_res.json()["payment_eligible"] is False

        # 6. Start mobile browser enrollment session (receives nonce + expiry)
        start_res = await client.post(
            "/enrollment/start",
            json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"},
        )
        assert start_res.status_code == 200
        job = start_res.json()
        job_id = job["id"]
        nonce = job["challenge_nonce"]
        assert nonce and len(nonce) > 10
        assert job["expires_at"] is not None

        # Nonce mismatch must be rejected with 403
        live_frames = _load_real_live_variations(count=14)
        bad_nonce_res = await client.post(
            "/enrollment/capture",
            json={
                "id": job_id,
                "challenge_nonce": "wrong-nonce-value",
                "capture": {
                    "image": _encode_b64(live_frames[0]),
                    "sampleId": str(uuid.uuid4()),
                    "source": "browser-rgb",
                    "client_channel": "mobile_browser",
                },
            },
        )
        assert bad_nonce_res.status_code == 403

        # Printed/screen spoof photo must NOT advance accepted_samples in browser-rgb mode
        spoof_img = cv2.imread(os.path.join(TEST_DATA_DIR, "image_F1.jpg"))
        assert spoof_img is not None
        spoof_cap = await client.post(
            "/enrollment/capture",
            json={
                "id": job_id,
                "challenge_nonce": nonce,
                "capture": {
                    "image": _encode_b64(spoof_img),
                    "sampleId": str(uuid.uuid4()),
                    "source": "browser-rgb",
                    "client_channel": "mobile_browser",
                },
            },
        )
        assert spoof_cap.status_code == 200
        assert spoof_cap.json()["count"] == 0

        # Submit live real-face frames (requires 10 accepted diverse samples)
        final_job = None
        for idx, frame in enumerate(live_frames):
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
            final_job = cap_res.json()
            if final_job["status"] == "completed":
                break

        assert final_job is not None
        assert final_job["status"] == "completed", f"Enrollment did not complete: {final_job}"
        assert final_job["template_status"] == "Active"
        assert "Face Enrollment Successful" in (final_job.get("message") or "")
        assert final_job["payment_eligible"] is False

        # Customer biometric status confirms demo-active template with protected payment_eligible=False
        bio_status = await client.get("/biometrics/status")
        assert bio_status.status_code == 200
        bs = bio_status.json()
        assert bs["has_template"] is True
        assert bs["status"] == "Active"
        assert bs["canonical_status"] == "ACTIVE"
        assert bs["payment_eligible"] is False
        assert bs["capture_channel"] == "mobile_browser"
        assert bs["retention_expires_at"] is not None
        template_id = bs["template_id"]

        # 7. Merchant scan MUST block payment while user.payment_eligible is False (Zero wallet debit)
        m_login = await client.post(
            "/auth/login",
            json={"email": f"merchant.{suffix}@facepay.local", "password": "merchantpass123"},
        )
        assert m_login.status_code == 200
        client.cookies.set("facepay_session", m_login.cookies["facepay_session"])

        p1 = (await client.post("/merchant/payments", json={"amount_paise": 15000, "device_id": device_id})).json()
        blocked_scan = await client.post(
            f"/merchant/payments/{p1['id']}/scan",
            json={
                "capture": {
                    "image": _encode_b64(live_frames[0]),
                    "source": "browser-rgb",
                    "sampleId": str(uuid.uuid4()),
                },
                "challenge_nonce": p1["challenge_nonce"],
            },
        )
        assert blocked_scan.status_code == 200
        b_data = blocked_scan.json()
        assert b_data["status"] == "FAILED"
        assert "UNVALIDATED_BIOMETRIC" in (b_data["failure_reason"] or "")

        # Verify wallet balances remain untouched
        async with AsyncSessionLocal() as db:
            cw = (await db.execute(select(Wallet).where(Wallet.user_id == cust_id))).scalar_one()
            mw = (await db.execute(select(Wallet).where(Wallet.user_id == store_owner_id))).scalar_one()
            assert cw.balance_paise == 50000
            assert mw.balance_paise == 10000

        # 8. Admin reviews queue & approves customer template
        a_login = await client.post(
            "/auth/login",
            json={"email": f"admin.{suffix}@facepay.local", "password": "adminpass123"},
        )
        assert a_login.status_code == 200
        client.cookies.set("facepay_session", a_login.cookies["facepay_session"])

        reviews_res = await client.get("/admin/reviews")
        assert reviews_res.status_code == 200
        reviews = reviews_res.json()
        assert any(r["template_id"] == template_id for r in reviews)

        approve_res = await client.post(
            f"/admin/reviews/{template_id}/decision",
            json={"decision": "approve", "notes": "Verified ID reference & liveness telemetry"},
        )
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "Active"
        assert approve_res.json()["payment_eligible"] is True

        # 9. Now merchant FacePay checkout succeeds with real live face & customer-authenticated debit
        client.cookies.set("facepay_session", m_login.cookies["facepay_session"])
        p2 = (await client.post("/merchant/payments", json={"amount_paise": 15000, "device_id": device_id})).json()
        ok_scan = await client.post(
            f"/merchant/payments/{p2['id']}/scan",
            json={
                "capture": {
                    "image": _encode_b64(live_frames[1]),
                    "source": "browser-rgb",
                    "sampleId": str(uuid.uuid4()),
                },
                "challenge_nonce": p2["challenge_nonce"],
            },
        )
        assert ok_scan.status_code == 200
        scan_ok = ok_scan.json()
        assert scan_ok["status"] == "AWAITING_AUTHORIZATION"
        assert scan_ok["customer_user_id"] == cust_id
        assert scan_ok["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert scan_ok["liveness_challenge_nonce"]

        # Incomplete active liveness MUST block customer approval challenge & debit
        client.cookies.set("facepay_session", cust_cookie)
        blocked_chal = await client.get(f"/merchant/payments/{p2['id']}/approval-challenge")
        assert blocked_chal.status_code == 403 and blocked_chal.json()["code"] == "LIVENESS_INCOMPLETE"

        # Merchant completes randomized active liveness sequence before customer can authorize
        client.cookies.set("facepay_session", m_login.cookies["facepay_session"])
        from unittest.mock import patch
        from backend.app.ml.adapter import ml_adapter
        with patch.object(
            ml_adapter,
            "verify_express_consent_sequence",
            return_value={
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.95,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "metrics": {},
            },
        ):
            live_res = await client.post(
                f"/merchant/payments/{p2['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": scan_ok["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _encode_b64(live_frames[0]), "source": "browser-rgb", "sampleId": "LV-1"},
                        {"image": _encode_b64(live_frames[2]), "source": "browser-rgb", "sampleId": "LV-2"},
                    ],
                },
            )
        assert live_res.status_code == 200 and live_res.json()["liveness_status"] == "LIVE"

        client.cookies.set("facepay_session", cust_cookie)
        chal = (await client.get(f"/merchant/payments/{p2['id']}/approval-challenge")).json()
        auth_res = await client.post(
            f"/merchant/payments/{p2['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"]},
        )
        assert auth_res.status_code == 200
        assert auth_res.json()["status"] == "SUCCEEDED"

        async with AsyncSessionLocal() as db:
            cw = (await db.execute(select(Wallet).where(Wallet.user_id == cust_id))).scalar_one()
            mw = (await db.execute(select(Wallet).where(Wallet.user_id == store_owner_id))).scalar_one()
            assert cw.balance_paise == 35000
            assert mw.balance_paise == 25000

        # 10. Customer self-deletion removes templates & revokes eligibility & consent
        client.cookies.set("facepay_session", cust_cookie)
        del_res = await client.delete("/biometrics/my-data")
        assert del_res.status_code == 200
        assert del_res.json()["deleted"] is True
        assert del_res.json()["payment_eligible"] is False

        status_after = (await client.get("/biometrics/status")).json()
        assert status_after["has_template"] is False
        assert status_after["status"] == "NotEnrolled"
        assert status_after["payment_eligible"] is False

        async with AsyncSessionLocal() as db:
            consent_rows = (
                await db.execute(select(BiometricConsentRecord).where(BiometricConsentRecord.user_id == cust_id))
            ).scalars().all()
            assert consent_rows and all(c.revoked_at is not None for c in consent_rows)


@pytest.mark.anyio
async def test_enrollment_session_expiry_and_rate_limiter():
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    uid = f"USR-EXP-{suffix}"

    async with AsyncSessionLocal() as db:
        u = User(
            id=uid,
            name="Expiry Tester",
            email=f"{uid}@facepay.local",
            password_hash=hash_password("pw123456"),
            role="user",
            status="active",
        )
        db.add(u)
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post("/auth/login", json={"email": f"{uid}@facepay.local", "password": "pw123456"})
        assert res.status_code == 200
        client.cookies.set("facepay_session", res.cookies["facepay_session"])

        start = await client.post("/enrollment/start", json={"consent": True, "required_samples": 10})
        assert start.status_code == 200
        job_id = start.json()["id"]
        nonce = start.json()["challenge_nonce"]

        # Expire the enrollment record in DB
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(Enrollment)
                .where(Enrollment.id == job_id)
                .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=2))
            )
            await db.commit()

        img = cv2.imread(os.path.join(TEST_DATA_DIR, "image_T1.jpg"))
        cap = await client.post(
            "/enrollment/capture",
            json={
                "id": job_id,
                "challenge_nonce": nonce,
                "capture": {"image": _encode_b64(img), "sampleId": str(uuid.uuid4()), "source": "browser-rgb"},
            },
        )
        assert cap.status_code == 200
        assert cap.json()["status"] == "expired"

        # Rate limiter triggers HTTP 429 after window burst
        hit_429 = False
        for _ in range(35):
            r = await client.post("/auth/login", json={"email": f"{uid}@facepay.local", "password": "wrong"})
            if r.status_code == 429:
                hit_429 = True
                assert "Retry-After" in r.headers
                break
        assert hit_429, "Expected rate limiter to enforce 429 on rapid failed auth bursts"
        rate_limiter.reset()
