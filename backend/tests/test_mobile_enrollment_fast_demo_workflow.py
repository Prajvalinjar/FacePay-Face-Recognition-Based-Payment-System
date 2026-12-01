import base64
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update

from backend.app.api.v1.endpoints.enrollment import _enrollment_frames, _enrollment_liveness
from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import BiometricTemplate, Device, Enrollment, Store, User, Wallet
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _encode_mobile_b64(img: np.ndarray, width: int = 400, quality: int = 72) -> str:
    h, w = img.shape[:2]
    scale = min(1.0, width / float(w))
    resized = cv2.resize(img, (int(round(w * scale)), int(round(h * scale))))
    ok, buf = cv2.imencode(".jpg", resized, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    assert ok
    return f"data:image/jpeg;base64,{base64.b64encode(buf).decode('ascii')}"


def _load_mobile_variations(count: int = 16) -> list[np.ndarray]:
    src = os.path.join(TEST_DATA_DIR, "image_T1.jpg")
    base = cv2.imread(src)
    assert base is not None
    h, w = base.shape[:2]
    frames = []
    for i in range(count):
        angle = np.sin(i * 0.7) * 7.0
        scale = 1.0 + np.cos(i * 0.5) * 0.03
        tx = np.sin(i * 0.9) * 7.0
        ty = np.cos(i * 0.6) * 5.0
        mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle, scale)
        mat[0, 2] += tx
        mat[1, 2] += ty
        warped = cv2.warpAffine(base, mat, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        alpha = 0.93 + (i % 6) * 0.025
        beta = (i % 5 - 2) * 4
        frames.append(np.clip(warped.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8))
    return frames


async def _register_and_onboard(client: AsyncClient, suffix: str) -> str:
    email = f"demo.fast.{suffix}@facepay.local"
    reg = await client.post(
        "/auth/register",
        json={
            "name": f"Fast Demo {suffix}",
            "email": email,
            "phone": "+919876543210",
            "password": "StrongPassword123!",
            "role": "user",
        },
    )
    assert reg.status_code == 200, reg.text
    login = await client.post("/auth/login", json={"email": email, "password": "StrongPassword123!"})
    assert login.status_code == 200, login.text
    uid = login.json()["id"]

    otp = (await client.post("/auth/send-verification", json={"channel": "email"})).json()["dev_otp_preview"]
    assert (await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})).status_code == 200
    assert (
        await client.post(
            "/auth/consent",
            json={
                "consent_given": True,
                "privacy_notice_version": "facepay_privacy_v1.0",
                "consent_version": "facepay_biometric_v1.0",
                "purpose": "mobile_self_enrollment",
                "client_channel": "mobile_browser",
            },
        )
    ).status_code == 200
    assert (
        await client.post(
            "/auth/identity-verify",
            json={
                "document_type": "aadhaar_ref",
                "document_last4": "4242",
                "full_name_confirmed": f"Fast Demo {suffix}",
                "attestation_accepted": True,
            },
        )
    ).status_code == 200
    return uid


@pytest.mark.anyio
async def test_demo_mobile_batch_enrollment_auto_activates_with_protected_payments():
    """
    Valid mobile self-enrollment in demo mode:
    - Uses default 12-sample requirement (faster than 25)
    - Uses verified incremental /enrollment/batch (never resets accepted samples or finalizes early)
    - Rejects spoofs with clear explanation while keeping valid samples
    - Automatically activates template ('Active' / 'Face Enrollment Successful')
    - Keeps payment_eligible=False and biometric checkout fail-closed
    - Never exposes raw biometric templates in any API response
    """
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]

    async with AsyncSessionLocal() as db:
        merch_id = f"OWN-FAST-{suffix}"
        store_id = f"STR-FAST-{suffix}"
        dev_id = f"DEV-FAST-{suffix}"
        db.add_all([
            User(
                id=merch_id,
                name="Fast Cafe Owner",
                email=f"merch.fast.{suffix}@facepay.local",
                password_hash=hash_password("merchpass123"),
                role="store",
                status="active",
            ),
            Store(id=store_id, name="Fast Cafe", owner_id=merch_id, status="Active"),
            Device(id=dev_id, store_id=store_id, name="Counter 1", status="Active"),
            Wallet(id=f"WLT-M-{suffix}", user_id=merch_id, balance_paise=0, wallet_type="merchant"),
        ])
        await db.commit()

    frames = _load_mobile_variations(16)
    spoof_img = cv2.imread(os.path.join(TEST_DATA_DIR, "image_F1.jpg"))
    assert spoof_img is not None

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        uid = await _register_and_onboard(client, suffix)
        cust_cookie = client.cookies["facepay_session"]

        async with AsyncSessionLocal() as db:
            cw = (await db.execute(select(Wallet).where(Wallet.user_id == uid))).scalar_one()
            cw.balance_paise = 50000
            await db.commit()

        start_res = await client.post(
            "/enrollment/start",
            json={"consent": True, "capture_channel": "mobile_browser"},
        )
        assert start_res.status_code == 200
        job = start_res.json()
        assert job["required"] == 12
        job_id = job["id"]
        nonce = job["challenge_nonce"]

        # Guard: invalid batch sizes, wrong nonce rejected
        assert (await client.post("/enrollment/batch", json={"id": job_id, "challenge_nonce": nonce, "captures": []})).status_code == 422
        assert (
            await client.post(
                "/enrollment/batch",
                json={
                    "id": job_id,
                    "challenge_nonce": "bad-nonce",
                    "captures": [{"source": "browser-rgb", "sampleId": "bad", "image": _encode_mobile_b64(frames[0])}],
                },
            )
        ).status_code == 403

        # Mixed batch with spoof + 2 live frames -> spoof rejected cleanly, ONLY 2 live frames accepted, never early-finalized!
        mix_res = await client.post(
            "/enrollment/batch",
            json={
                "id": job_id,
                "challenge_nonce": nonce,
                "captures": [
                    {"source": "browser-rgb", "sampleId": "sp-1", "image": _encode_mobile_b64(spoof_img)},
                    {"source": "browser-rgb", "sampleId": "lv-0", "image": _encode_mobile_b64(frames[0])},
                    {"source": "browser-rgb", "sampleId": "lv-1", "image": _encode_mobile_b64(frames[1])},
                ],
            },
        )
        assert mix_res.status_code == 200, mix_res.text
        mj = mix_res.json()
        assert mj["status"] == "capturing"
        assert mj["count"] == 2
        assert mj["accepted_in_batch"] == 2
        assert mj["rejected_in_batch"] == 1
        assert "SPOOF" in (mj.get("last_rejection") or "")

        # Sliding timeout extension preserves session if < 90s remaining (but already-expired stays expired)
        async with AsyncSessionLocal() as db:
            await db.execute(
                update(Enrollment)
                .where(Enrollment.id == job_id)
                .values(expires_at=datetime.now(timezone.utc) + timedelta(seconds=25))
            )
            await db.commit()

        # Batch 2 (3 live frames): count must accumulate to 5, STILL not finalized prematurely!
        b2 = await client.post(
            "/enrollment/batch",
            json={
                "id": job_id,
                "challenge_nonce": nonce,
                "captures": [
                    {"source": "browser-rgb", "sampleId": f"lv-{i}", "image": _encode_mobile_b64(frames[i])}
                    for i in range(2, 5)
                ],
            },
        )
        assert b2.status_code == 200
        assert b2.json()["status"] == "capturing"
        assert b2.json()["count"] == 5

        async with AsyncSessionLocal() as db:
            enr_mid = await db.get(Enrollment, job_id)
            assert enr_mid is not None
            exp_mid = enr_mid.expires_at if enr_mid.expires_at.tzinfo else enr_mid.expires_at.replace(tzinfo=timezone.utc)
            assert (exp_mid - datetime.now(timezone.utc)).total_seconds() > 60

        # Remaining batches complete cleanly at 12 samples -> auto-activated template, payment_eligible still False!
        final_job = None
        for start_i in (5, 8, 11):
            batch_caps = [
                {"source": "browser-rgb", "sampleId": f"lv-{i}", "image": _encode_mobile_b64(frames[i])}
                for i in range(start_i, min(start_i + 3, len(frames)))
            ]
            res = await client.post(
                "/enrollment/batch",
                json={"id": job_id, "challenge_nonce": nonce, "captures": batch_caps},
            )
            assert res.status_code == 200
            final_job = res.json()
            if final_job["status"] == "completed":
                break

        assert final_job is not None
        assert final_job["status"] == "completed"
        assert final_job["count"] == 12
        assert final_job["template_status"] == "Active"
        assert final_job["payment_eligible"] is False
        assert "Face Enrollment Successful" in (final_job.get("message") or "")
        assert "template_data" not in final_job

        bio = (await client.get("/biometrics/status")).json()
        assert bio["canonical_status"] == "ACTIVE"
        assert bio["payment_eligible"] is False
        assert "template_data" not in bio

        # Payment MUST STILL fail closed with zero wallet debit until explicit authorization
        m_login = await client.post(
            "/auth/login",
            json={"email": f"merch.fast.{suffix}@facepay.local", "password": "merchpass123"},
        )
        assert m_login.status_code == 200
        client.cookies.set("facepay_session", m_login.cookies["facepay_session"])
        pay = (await client.post("/merchant/payments", json={"amount_paise": 10000, "device_id": dev_id})).json()
        scan = (
            await client.post(
                f"/merchant/payments/{pay['id']}/scan",
                json={
                    "capture": {"source": "browser-rgb", "sampleId": "pay-1", "image": _encode_mobile_b64(frames[0])},
                    "challenge_nonce": pay["challenge_nonce"],
                },
            )
        ).json()
        assert scan["status"] == "FAILED"
        assert "UNVALIDATED_BIOMETRIC" in (scan.get("failure_reason") or "")

        async with AsyncSessionLocal() as db:
            cw = (await db.execute(select(Wallet).where(Wallet.user_id == uid))).scalar_one()
            assert cw.balance_paise == 50000

        # Cannot re-run batch on an already completed session
        client.cookies.set("facepay_session", cust_cookie)
        replay_done = await client.post(
            "/enrollment/batch",
            json={
                "id": job_id,
                "challenge_nonce": nonce,
                "captures": [{"source": "browser-rgb", "sampleId": "extra", "image": _encode_mobile_b64(frames[15])}],
            },
        )
        assert replay_done.status_code == 200
        assert replay_done.json()["status"] == "completed"
        assert replay_done.json()["count"] == 12


@pytest.mark.anyio
async def test_scoped_demo_policy_blocks_duplicates_low_liveness_and_respects_production_mode(monkeypatch):
    """
    Verify security boundaries stay strict even with DEMO_AUTO_ACTIVATE_TEMPLATE=True:
    1. Production/real-money configuration reverts self-enrollment to ReviewRequired.
    2. Stage-1 seed_verified user with payment_eligible=False remains payment_eligible=False after active enrollment.
    3. Cross-account duplicate identity (sim >= 0.95) is rejected ('failed').
    4. Inconclusive liveness (< 0.65) stays ReviewRequired even in demo mode.
    """
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]
    frames = _load_mobile_variations(15)

    # 1. PAYMENT_MODE="production" disables demo auto-activation globally without weakening production
    monkeypatch.setattr(settings, "PAYMENT_MODE", "production")
    assert settings.is_demo_template_auto_activation_enabled() is False

    async with AsyncClient(transport=transport, base_url="http://test") as client_prod:
        await _register_and_onboard(client_prod, f"prod.{suffix}")
        st = (await client_prod.post("/enrollment/start", json={"consent": True, "capture_channel": "mobile_browser"})).json()
        done_prod = None
        for idx in range(0, 12, 3):
            res = await client_prod.post(
                "/enrollment/batch",
                json={
                    "id": st["id"],
                    "challenge_nonce": st["challenge_nonce"],
                    "captures": [
                        {"source": "browser-rgb", "sampleId": f"pr-{j}", "image": _encode_mobile_b64(frames[j])}
                        for j in range(idx, idx + 3)
                    ],
                },
            )
            done_prod = res.json()
        assert done_prod is not None and done_prod["status"] == "completed"
        assert done_prod["template_status"] == "ReviewRequired"
        assert done_prod["payment_eligible"] is False

    # Restore demo sandbox mode for remaining checks
    monkeypatch.setattr(settings, "PAYMENT_MODE", "sandbox")
    assert settings.is_demo_template_auto_activation_enabled() is True

    # 2. Cross-account duplicate face (same face enrolled by second account) MUST fail hard even in demo mode
    async with AsyncClient(transport=transport, base_url="http://test") as client_dup:
        await _register_and_onboard(client_dup, f"dup.{suffix}")
        st2 = (await client_dup.post("/enrollment/start", json={"consent": True, "capture_channel": "mobile_browser"})).json()
        dup_out = None
        for idx in range(0, 15, 3):
            r = await client_dup.post(
                "/enrollment/batch",
                json={
                    "id": st2["id"],
                    "challenge_nonce": st2["challenge_nonce"],
                    "captures": [
                        {"source": "browser-rgb", "sampleId": f"dp-{j}", "image": _encode_mobile_b64(frames[j])}
                        for j in range(idx, min(idx + 3, 15))
                    ],
                },
            )
            dup_out = r.json()
            if dup_out["status"] in ("failed", "completed"):
                break
        assert dup_out is not None
        assert dup_out["status"] == "failed"
        assert "duplicate" in (dup_out.get("message") or "").lower()

    # 3. Stage-1 seed_verified user with payment_eligible=False + inconclusive liveness check
    async with AsyncSessionLocal() as db:
        seed_uid = f"SEED-LOCK-{suffix}"
        seed_email = f"seed.lock.{suffix}@facepay.local"
        db.add(User(
            id=seed_uid,
            name="Migrated Protected User",
            email=seed_email,
            phone="+919876500001",
            password_hash=hash_password("StrongPass123!"),
            role="user",
            status="active",
            email_verified=True,
            identity_verified=True,
            identity_verification_level="seed_verified",
            payment_eligible=False,
        ))
        db.add(Wallet(id=f"WLT-SL-{suffix}", user_id=seed_uid, balance_paise=0, wallet_type="customer"))
        # Also revoke earlier test templates so duplicate check isolates the seed_verified test
        await db.execute(update(BiometricTemplate).where(BiometricTemplate.status.in_(["Active", "ReviewRequired"])).values(status="Revoked"))
        await db.commit()

    async with AsyncClient(transport=transport, base_url="http://test") as client_seed:
        login2 = await client_seed.post("/auth/login", json={"email": seed_email, "password": "StrongPass123!"})
        assert login2.status_code == 200
        st3 = (await client_seed.post("/enrollment/start", json={"consent": True, "capture_channel": "mobile_browser"})).json()
        # Submit 9 frames cleanly, then 3 frames while forcing low recorded liveness score to verify ReviewRequired fallback
        for idx in (0, 3, 6):
            r = await client_seed.post(
                "/enrollment/batch",
                json={
                    "id": st3["id"],
                    "challenge_nonce": st3["challenge_nonce"],
                    "captures": [
                        {"source": "browser-rgb", "sampleId": f"sl-{j}", "image": _encode_mobile_b64(frames[j])}
                        for j in range(idx, idx + 3)
                    ],
                },
            )
            assert r.status_code == 200
        # Inject one borderline liveness score (< 0.65) in session buffer before finalizing frames 9..11
        _enrollment_liveness[st3["id"]][0] = 0.48
        fin3 = (
            await client_seed.post(
                "/enrollment/batch",
                json={
                    "id": st3["id"],
                    "challenge_nonce": st3["challenge_nonce"],
                    "captures": [
                        {"source": "browser-rgb", "sampleId": f"sl-{j}", "image": _encode_mobile_b64(frames[j])}
                        for j in range(9, 12)
                    ],
                },
            )
        ).json()
        assert fin3["status"] == "completed"
        assert fin3["template_status"] == "ReviewRequired"
        assert fin3["payment_eligible"] is False

        # Re-enroll cleanly with LIVE scores -> template becomes Active, payment_eligible STAYS False!
        st4 = (await client_seed.post("/enrollment/start", json={"consent": True, "capture_channel": "mobile_browser"})).json()
        fin4 = None
        for idx in (0, 3, 6, 9):
            res4 = await client_seed.post(
                "/enrollment/batch",
                json={
                    "id": st4["id"],
                    "challenge_nonce": st4["challenge_nonce"],
                    "captures": [
                        {"source": "browser-rgb", "sampleId": f"sl2-{j}", "image": _encode_mobile_b64(frames[j])}
                        for j in range(idx, idx + 3)
                    ],
                },
            )
            fin4 = res4.json()
        assert fin4 is not None
        assert fin4["template_status"] == "Active"
        assert fin4["payment_eligible"] is False
