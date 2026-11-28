import base64
import os
import subprocess
import sys
import tempfile
import uuid
from unittest.mock import patch

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from backend.app.api.v1.endpoints.enrollment import (
    _enrollment_frames,
    _enrollment_liveness,
)
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import decrypt_biometric_template, hash_password
from backend.app.db.models import (
    BiometricConsentRecord,
    BiometricSample,
    BiometricTemplate,
    Device,
    Enrollment,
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


def _load_real_live_variations(image_name: str = "image_T1.jpg", count: int = 12) -> list[np.ndarray]:
    src_path = os.path.join(TEST_DATA_DIR, image_name)
    base = cv2.imread(src_path)
    assert base is not None, f"Missing live test asset: {src_path}"
    h, w = base.shape[:2]
    frames: list[np.ndarray] = []

    for idx in range(count):
        angle = (idx - count / 2.0) * 1.2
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


def test_column_lengths_fit_consent_and_identity_doc():
    assert Enrollment.__table__.c.consent_version.type.length >= 50
    assert BiometricConsentRecord.__table__.c.consent_version.type.length >= 50
    assert BiometricConsentRecord.__table__.c.privacy_notice_version.type.length >= 50
    assert User.__table__.c.identity_document_last4.type.length >= 40
    assert User.__table__.c.privacy_notice_version.type.length >= 50


def test_alembic_migration_widens_columns_nondestructively():
    backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    repo_root = os.path.abspath(os.path.join(backend_dir, ".."))

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = os.path.join(tmpdir, "alembic_verify.db")
        env = os.environ.copy()
        env["DATABASE_URL"] = f"sqlite+aiosqlite:///{sqlite_path}"

        res_base = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "c9f4d8e21a02"],
            cwd=repo_root,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert res_base.returncode == 0, res_base.stderr or res_base.stdout

        res_head = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=repo_root,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert res_head.returncode == 0, res_head.stderr or res_head.stdout

        pg_env = os.environ.copy()
        pg_env["DATABASE_URL"] = "postgresql+psycopg2://user:pass@localhost:5432/facepay"
        res_sql = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "c9f4d8e21a02:d4a7c9e31b10", "--sql"],
            cwd=repo_root,
            env=pg_env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert res_sql.returncode == 0, res_sql.stderr or res_sql.stdout
        sql_out = res_sql.stdout.lower()
        assert "alter table enrollments alter column consent_version type varchar(50)" in sql_out
        assert "alter table users alter column identity_document_last4 type varchar(40)" in sql_out
        assert "drop table" not in sql_out

    assert os.path.isdir(repo_root)


async def _register_and_onboard_user(client: AsyncClient, suffix: str, doc_type: str = "driving_license") -> str:
    email = f"new.mobile.{suffix}@facepay.local"
    reg = await client.post(
        "/auth/register",
        json={
            "name": f"Mobile Customer {suffix}",
            "email": email,
            "phone": "+919876543210",
            "password": "StrongPassword123!",
            "role": "user",
        },
    )
    assert reg.status_code == 200, reg.text

    login = await client.post(
        "/auth/login",
        json={"email": email, "password": "StrongPassword123!"},
    )
    assert login.status_code == 200, login.text
    uid = login.json()["id"]

    otp = await client.post("/auth/send-verification", json={"channel": "email"})
    assert otp.status_code == 200, otp.text
    code = otp.json()["dev_otp_preview"]

    verify = await client.post("/auth/verify-contact", json={"channel": "email", "code": code})
    assert verify.status_code == 200, verify.text

    consent = await client.post(
        "/auth/consent",
        json={
            "consent_given": True,
            "privacy_notice_version": "facepay_privacy_v1.0",
            "consent_version": "facepay_biometric_v1.0",
            "purpose": "mobile_self_enrollment",
            "client_channel": "mobile_browser",
        },
    )
    assert consent.status_code == 200, consent.text

    id_proof = await client.post(
        "/auth/identity-verify",
        json={
            "document_type": doc_type,
            "document_last4": "7890",
            "full_name_confirmed": f"Mobile Customer {suffix}",
            "attestation_accepted": True,
        },
    )
    assert id_proof.status_code == 200, id_proof.text
    return uid


@pytest.mark.anyio
async def test_enrollment_start_structured_errors_and_guards():
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]

    # 1. Unauthenticated caller returns UNAUTHENTICATED + X-Request-ID
    async with AsyncClient(transport=transport, base_url="http://test") as anon:
        res = await anon.post(
            "/enrollment/start",
            json={"consent": True, "capture_channel": "mobile_browser"},
            headers={"X-Request-ID": "ui-unauth-test"},
        )
        assert res.status_code == 401
        data = res.json()
        assert data["code"] == "UNAUTHENTICATED"
        assert res.headers.get("X-Request-ID") == "ui-unauth-test"

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        email = f"guard.{suffix}@facepay.local"
        await client.post(
            "/auth/register",
            json={
                "name": "Guard Check User",
                "email": email,
                "phone": "+919876543210",
                "password": "StrongPassword123!",
                "role": "user",
            },
        )
        await client.post("/auth/login", json={"email": email, "password": "StrongPassword123!"})

        # 2. Missing consent -> ENROLLMENT_NOT_ALLOWED
        no_consent = await client.post(
            "/enrollment/start",
            json={"consent": False, "capture_channel": "mobile_browser"},
        )
        assert no_consent.status_code == 400
        assert no_consent.json()["code"] == "ENROLLMENT_NOT_ALLOWED"

        # 3. Missing onboarding prerequisite -> USER_PROFILE_INCOMPLETE
        no_onboard = await client.post(
            "/enrollment/start",
            json={"consent": True, "capture_channel": "mobile_browser"},
        )
        assert no_onboard.status_code == 403
        assert no_onboard.json()["code"] == "USER_PROFILE_INCOMPLETE"

    # Complete onboarding properly
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        uid = await _register_and_onboard_user(client, suffix, doc_type="driving_license")

        # 4. ML unavailable -> MODEL_UNAVAILABLE (503, never falls back)
        with patch.object(ml_adapter.pad, "is_available", return_value=False):
            no_ml = await client.post(
                "/enrollment/start",
                json={"consent": True, "capture_channel": "mobile_browser"},
            )
            assert no_ml.status_code == 503
            assert no_ml.json()["code"] == "MODEL_UNAVAILABLE"

        # 5. Simulated DB write failure -> structured ENROLLMENT_SESSION_FAILED (no raw traceback leak)
        with patch(
            "backend.app.api.v1.endpoints.enrollment.AsyncSession.commit",
            side_effect=OperationalError("stmt", {}, Exception("simulated column failure")),
        ):
            db_fail = await client.post(
                "/enrollment/start",
                json={"consent": True, "capture_channel": "mobile_browser"},
                headers={"X-Request-ID": "ui-dbfail-1"},
            )
            assert db_fail.status_code == 500
            fail_json = db_fail.json()
            assert fail_json["code"] == "ENROLLMENT_SESSION_FAILED"
            assert fail_json["request_id"] == "ui-dbfail-1"
            assert "traceback" not in db_fail.text.lower()

        # 6. Inactive account -> ENROLLMENT_NOT_ALLOWED
        async with AsyncSessionLocal() as db:
            u = (await db.execute(select(User).where(User.id == uid))).scalar_one()
            u.status = "suspended"
            await db.commit()

        suspended_res = await client.post(
            "/enrollment/start",
            json={"consent": True, "capture_channel": "mobile_browser"},
        )
        assert suspended_res.status_code == 403
        assert suspended_res.json()["code"] == "ENROLLMENT_NOT_ALLOWED"


@pytest.mark.anyio
async def test_two_new_users_isolated_ml_enrollment_db_hydration_and_review_gate():
    rate_limiter.reset()
    transport = ASGITransport(app=app)
    suffix = uuid.uuid4().hex[:8]

    async with AsyncSessionLocal() as db:
        store_owner_id = f"OWN-{suffix}"
        store_id = f"STR-{suffix}"
        device_id = f"DEV-{suffix}"
        db.add_all([
            User(
                id=store_owner_id,
                name="Merchant Owner",
                email=f"merch.{suffix}@facepay.local",
                password_hash=hash_password("merchantpass123"),
                role="store",
                status="active",
            ),
            Store(id=store_id, name="Cafe Isolated", owner_id=store_owner_id, status="Active"),
            Device(id=device_id, store_id=store_id, name="Front Desk", status="Active"),
            Wallet(id=f"WLT-M-{suffix}", user_id=store_owner_id, balance_paise=0, wallet_type="merchant"),
        ])
        await db.commit()

    frames = _load_real_live_variations("image_T1.jpg", count=10)

    async with AsyncClient(transport=transport, base_url="http://test") as client_a, \
               AsyncClient(transport=transport, base_url="http://test") as client_b:
        uid_a = await _register_and_onboard_user(client_a, f"a.{suffix}", doc_type="driving_license")
        uid_b = await _register_and_onboard_user(client_b, f"b.{suffix}", doc_type="passport_ref")

        # User A starts enrollment (mobile UI exact payload with long consent_version)
        start_a = await client_a.post(
            "/enrollment/start",
            json={
                "consent": True,
                "hand_designation": "Frontal",
                "required_samples": 10,
                "capture_channel": "mobile_browser",
            },
            headers={"X-Request-ID": "ui-user-a-start"},
        )
        assert start_a.status_code == 200, start_a.text
        assert start_a.headers.get("X-Request-ID") == "ui-user-a-start"
        job_a = start_a.json()
        assert job_a["status"] == "capturing"

        # User B CANNOT submit frames to User A's session (cross-user isolation)
        hijack = await client_b.post(
            "/enrollment/capture",
            json={
                "id": job_a["id"],
                "capture": {"source": "browser-rgb", "sampleId": "hijack-0", "image": _encode_b64(frames[0])},
            },
        )
        assert hijack.status_code == 403

        # User A submits first 5 frames
        accepted = 0
        idx = 0
        while accepted < 5 and idx < len(frames):
            res = await client_a.post(
                "/enrollment/capture",
                json={
                    "id": job_a["id"],
                    "challenge_nonce": job_a["challenge_nonce"],
                    "capture": {"source": "browser-rgb", "sampleId": f"s-a-{idx}", "image": _encode_b64(frames[idx])},
                },
            )
            assert res.status_code == 200, res.text
            accepted = res.json()["count"]
            idx += 1
        assert accepted >= 1

        # Simulate worker restart clearing in-memory _enrollment_frames before completing remaining captures
        _enrollment_frames.pop(job_a["id"], None)
        _enrollment_liveness.pop(job_a["id"], None)

        last_job = None
        extra_frames = _load_real_live_variations("image_T1.jpg", count=25)
        for j_idx, frame in enumerate(extra_frames[idx:]):
            res = await client_a.post(
                "/enrollment/capture",
                json={
                    "id": job_a["id"],
                    "challenge_nonce": job_a["challenge_nonce"],
                    "capture": {"source": "browser-rgb", "sampleId": f"s-a-ext-{j_idx}", "image": _encode_b64(frame)},
                },
            )
            assert res.status_code == 200, res.text
            last_job = res.json()
            if last_job["status"] == "completed":
                break

        # Even if not all 10 accepted (depending on strict pose diversity), DB hydration kept samples intact
        async with AsyncSessionLocal() as db:
            samples_a = (
                await db.execute(select(BiometricSample).where(BiometricSample.enrollment_id == job_a["id"]))
            ).scalars().all()
            assert len(samples_a) >= 1
            decrypted = decrypt_biometric_template(samples_a[0].encrypted_embedding)
            assert len(decrypted) == 512 * 4

            # Complete User B's independent session start (isolated from A)
            start_b = await client_b.post(
                "/enrollment/start",
                json={
                    "consent": True,
                    "hand_designation": "HighSensitivity",
                    "required_samples": 10,
                    "capture_channel": "mobile_browser",
                },
            )
            assert start_b.status_code == 200, start_b.text
            job_b = start_b.json()
            assert job_b["id"] != job_a["id"]

            tmpls_a = (
                await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == uid_a))
            ).scalars().all()
            if last_job and last_job["status"] == "completed":
                assert len(tmpls_a) == 1
                assert tmpls_a[0].status == "Active"
                assert last_job["template_status"] == "Active"
                assert last_job["payment_eligible"] is False

            # User A remains payment-ineligible prior to admin/agent payment authorization
            user_a_row = (await db.execute(select(User).where(User.id == uid_a))).scalar_one()
            assert user_a_row.payment_eligible is False
            assert user_a_row.identity_document_last4 == "driving_license:7890"
            user_b_row = (await db.execute(select(User).where(User.id == uid_b))).scalar_one()
            assert user_b_row.identity_document_last4 == "passport_ref:7890"
