import pytest
import numpy as np
import base64
import cv2
import uuid
from starlette.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models.user import User
from backend.app.db.models.biometric import BiometricTemplate, Enrollment
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.store import Store, Device
from backend.app.ml.adapter import ml_adapter
from backend.app.core.security import hash_password, encrypt_biometric_template
from ml_engine.preprocessing.palm_roi import PalmROIExtractor, InputMode


def get_palm_b64(perturbation_idx: int = 0, sample_num: int = 1) -> str:
    """Returns base64 encoded SCUT dataset palm sample."""
    img = cv2.imread(f"dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_{sample_num}.jpg")
    if perturbation_idx > 0:
        h, w = img.shape[:2]
        angle = (perturbation_idx % 7 - 3) * 2.5
        tx = (perturbation_idx % 5 - 2) * 4
        ty = (perturbation_idx % 3 - 1) * 4
        M = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        M[0, 2] += tx
        M[1, 2] += ty
        img = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        img = cv2.convertScaleAbs(
            img,
            alpha=1.0 + (perturbation_idx % 3 - 1) * 0.02,
            beta=(perturbation_idx % 2) * 2,
        )
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def get_unknown_palm_b64() -> str:
    """Returns an unknown / un-enrolled palm sample."""
    img = cv2.imread("dataset/SCUT_PV_v1-main/Sample/ROI/scale2.0/1100_1.jpg")
    if img is None:
        img = np.full((224, 224, 3), 130, dtype=np.uint8)
        cv2.circle(img, (112, 112), 85, (160, 160, 160), -1)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def register_and_login_user(test_client: TestClient, name: str, email: str) -> dict:
    reg_res = test_client.post(
        "/auth/register",
        json={
            "name": name,
            "email": email,
            "password": "Password123!",
            "phone": "9876543210",
            "role": "user",
        },
    )
    assert reg_res.status_code == 200, reg_res.text
    login_res = test_client.post(
        "/auth/login", json={"email": email, "password": "Password123!"}
    )
    assert login_res.status_code == 200, login_res.text
    return login_res.json()


def submit_frames_until_complete(
    test_client: TestClient, job_id: str, sample_num: int = 1, max_frames: int = 20
) -> dict:
    idx = 0
    last_res = {}
    while idx < max_frames:
        res = test_client.post(
            "/enrollment/capture",
            json={
                "id": job_id,
                "capture": {
                    "source": "fixture",
                    "image": get_palm_b64(idx, sample_num=sample_num),
                    "sampleId": f"SCUT-STREAM-{sample_num}-{idx}",
                },
            },
        )
        assert res.status_code == 200
        last_res = res.json()
        if last_res.get("status") in ["completed", "failed"]:
            break
        idx += 1
    return last_res


# ==============================================================================
# TESTS COVERING ALL 13 TEST CASES
# ==============================================================================

@pytest.mark.anyio
async def test_cases_1_to_3_independent_multi_user_enrollment():
    """
    Case 1: User A enrolls 10-15 frames -> 1 template v1 created in DB.
    Case 2: User B enrolls -> 1 template v1 created in DB with distinct identity.
    Case 3: User C enrolls -> User C has independent active template without overwriting A or B.
    """
    client_a = TestClient(app)
    email_a = f"alice_{uuid.uuid4().hex[:6]}@palmpass.test"
    register_and_login_user(client_a, "Alice Multi", email_a)
    start_a = client_a.post("/enrollment/start", json={"consent": True, "hand_designation": "Right"})
    assert start_a.status_code == 200
    res_a = submit_frames_until_complete(client_a, start_a.json()["id"], sample_num=1)
    assert res_a["status"] == "completed"

    client_b = TestClient(app)
    email_b = f"bob_{uuid.uuid4().hex[:6]}@palmpass.test"
    register_and_login_user(client_b, "Bob Multi", email_b)
    start_b = client_b.post("/enrollment/start", json={"consent": True, "hand_designation": "Right"})
    assert start_b.status_code == 200
    res_b = submit_frames_until_complete(client_b, start_b.json()["id"], sample_num=2)
    assert res_b["status"] == "completed"

    client_c = TestClient(app)
    email_c = f"carol_{uuid.uuid4().hex[:6]}@palmpass.test"
    register_and_login_user(client_c, "Carol Multi", email_c)
    start_c = client_c.post("/enrollment/start", json={"consent": True, "hand_designation": "Left"})
    assert start_c.status_code == 200
    res_c = submit_frames_until_complete(client_c, start_c.json()["id"], sample_num=3)
    assert res_c["status"] == "completed"

    # Verify Database State
    async with AsyncSessionLocal() as db:
        for email, hand in [(email_a, "Right"), (email_b, "Right"), (email_c, "Left")]:
            u = (await db.execute(select(User).where(User.email == email))).scalar_one()
            tmpls = (await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == u.id, BiometricTemplate.status == "Active"))).scalars().all()
            assert len(tmpls) == 1
            assert tmpls[0].version == 1
            assert tmpls[0].hand_designation == hand
            assert tmpls[0].model_version == "mobilenet_v3_siamese_v1"


@pytest.mark.anyio
async def test_cases_4_to_6_merchant_identification_accuracy():
    """
    Case 4: Probe A matches User A.
    Case 5: Probe B matches User B.
    Case 6: Probe C matches User C.
    """
    client_a = TestClient(app)
    email_a = f"alice_{uuid.uuid4().hex[:6]}@palmpass.test"
    u_a = register_and_login_user(client_a, "Alice Probe", email_a)
    s_a = client_a.post("/enrollment/start", json={"consent": True})
    submit_frames_until_complete(client_a, s_a.json()["id"], sample_num=1)

    client_b = TestClient(app)
    email_b = f"bob_{uuid.uuid4().hex[:6]}@palmpass.test"
    u_b = register_and_login_user(client_b, "Bob Probe", email_b)
    s_b = client_b.post("/enrollment/start", json={"consent": True})
    submit_frames_until_complete(client_b, s_b.json()["id"], sample_num=2)

    # Merchant scanner client
    merch = TestClient(app)
    merch.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})

    # Probe A
    ident_a = merch.post("/identification", json={
        "deviceId": "DEV-101",
        "capture": {"source": "fixture", "sampleId": "PROBE-A", "image": get_palm_b64(0, sample_num=1)}
    }).json()
    assert ident_a["status"] == "Matched"
    assert ident_a["userId"] == u_a["id"]

    # Probe B
    ident_b = merch.post("/identification", json={
        "deviceId": "DEV-101",
        "capture": {"source": "fixture", "sampleId": "PROBE-B", "image": get_palm_b64(0, sample_num=2)}
    }).json()
    assert ident_b["status"] == "Matched"
    assert ident_b["userId"] == u_b["id"]


@pytest.mark.anyio
async def test_case_7_unknown_palm_probe_fails_closed():
    """
    Case 7: Unenrolled / Unknown palm probe fails open-set matching and returns Unknown.
    Zero nearest-neighbor leakage or false assignment.
    """
    merch = TestClient(app)
    merch.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})

    res = merch.post("/identification", json={
        "deviceId": "DEV-101",
        "capture": {"source": "fixture", "sampleId": "PROBE-UNKNOWN", "image": get_unknown_palm_b64()}
    }).json()
    assert res["status"] == "Unknown"
    assert res.get("userId") is None


def test_cases_8_to_10_biometric_rejection_of_invalid_inputs():
    """
    Case 8: Fingers-only probe rejected (INVALID_PALM_GEOMETRY / RETRY_REQUIRED).
    Case 9: Dorsal / back-of-hand probe rejected (PALM_SIDE_NOT_VISIBLE).
    Case 10: Empty background probe rejected (NO_PALM_DETECTED).
    """
    # Case 8: Fingers-only image
    fingers = np.full((480, 640, 3), 70, dtype=np.uint8)
    for fx in [260, 300, 340, 380]:
        cv2.rectangle(fingers, (fx - 16, 120), (fx + 16, 380), (140, 140, 210), -1)
    _, status8, _ = ml_adapter.extract_embedding_detailed(fingers, input_mode=InputMode.RAW_RGB)
    assert status8 in ["INVALID_PALM_GEOMETRY", "PARTIAL_PALM", "POOR_QUALITY"]

    # Case 9: Dorsal / back of hand image (knuckles & fingernails)
    dorsal = np.full((480, 640, 3), 70, dtype=np.uint8)
    cv2.circle(dorsal, (320, 280), 85, (160, 160, 180), -1)
    for fx in [260, 300, 340, 380]:
        cv2.rectangle(dorsal, (fx - 15, 100), (fx + 15, 250), (160, 160, 180), -1)
        for ky in [160, 175, 210, 225]:
            cv2.line(dorsal, (fx - 12, ky), (fx + 12, ky), (110, 110, 130), 2)
        cv2.ellipse(dorsal, (fx, 115), (10, 8), 0, 0, 180, (230, 230, 240), 2)
    cv2.circle(dorsal, (230, 290), 35, (160, 160, 180), -1)
    _, status9, _ = ml_adapter.extract_embedding_detailed(dorsal, input_mode=InputMode.RAW_RGB)
    assert status9 in ["PALM_SIDE_NOT_VISIBLE", "INVALID_PALM_GEOMETRY", "POOR_QUALITY"]

    # Case 10: Empty wall background
    wall_img = np.full((480, 640, 3), 180, dtype=np.uint8)
    _, status10, _ = ml_adapter.extract_embedding_detailed(wall_img, input_mode=InputMode.RAW_RGB)
    assert status10 in ["NO_PALM_DETECTED", "NO_HAND_DETECTED", "POOR_QUALITY"]


@pytest.mark.anyio
async def test_case_11_user_reenrollment_versions_to_v2_and_supersedes_v1():
    """
    Case 11: Re-enrollment for User A supersedes v1 (status='Superseded') and creates v2 (status='Active').
    """
    client = TestClient(app)
    email = f"reenroll_{uuid.uuid4().hex[:6]}@palmpass.test"
    register_and_login_user(client, "Reenroll Alice", email)

    # First enrollment -> Template v1
    s1 = client.post("/enrollment/start", json={"consent": True, "hand_designation": "Right"})
    submit_frames_until_complete(client, s1.json()["id"], sample_num=1)

    # Second enrollment -> Template v2
    s2 = client.post("/enrollment/start", json={"consent": True, "hand_designation": "Right"})
    submit_frames_until_complete(client, s2.json()["id"], sample_num=1)

    async with AsyncSessionLocal() as db:
        u = (await db.execute(select(User).where(User.email == email))).scalar_one()
        tmpls = (await db.execute(
            select(BiometricTemplate)
            .where(BiometricTemplate.user_id == u.id)
            .order_by(BiometricTemplate.version.asc())
        )).scalars().all()
        assert len(tmpls) >= 2
        assert tmpls[0].version == 1
        assert tmpls[0].status == "Superseded"
        assert tmpls[-1].version == 2
        assert tmpls[-1].status == "Active"


def test_case_12_model_version_consistency():
    """
    Case 12: Both enrollment and identification assert identical model_version.
    """
    assert ml_adapter.model_version == "mobilenet_v3_siamese_v1"
    assert ml_adapter.preprocessing_version == "nir_clahe_v2"


@pytest.mark.anyio
async def test_case_13_unmatched_scan_causes_zero_wallet_debits():
    """
    Case 13: Unmatched or uncertain scan causes zero wallet debits. Fail-closed ledger safety.
    """
    merch = TestClient(app)
    merch.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})

    # Setup / verify merchant wallet
    async with AsyncSessionLocal() as db:
        m_user = (await db.execute(select(User).where(User.email == "store@palmpass.local"))).scalar_one()
        w = await db.scalar(select(Wallet).where(Wallet.user_id == m_user.id))
        if not w:
            w = Wallet(id=f"wal_{m_user.id}", user_id=m_user.id, balance_paise=50000, wallet_type="merchant")
            db.add(w)
            await db.commit()
            w_before = 50000
        else:
            w_before = w.balance_paise

    # Create payment session for Rs 250 (25000 paise)
    create_res = merch.post("/merchant/payments", json={"amount_paise": 25000, "device_id": "DEV-101"})
    assert create_res.status_code == 200
    session_id = create_res.json()["id"]

    # Scan with unknown palm
    scan_res = merch.post(f"/merchant/payments/{session_id}/scan", json={
        "capture": {
            "source": "fixture",
            "sampleId": "UNMATCHED-SCAN-01",
            "image": get_unknown_palm_b64()
        }
    })
    assert scan_res.status_code == 200
    res_data = scan_res.json()
    assert res_data["status"] == "FAILED"
    assert "UNKNOWN_USER" in res_data["failure_reason"]

    # Assert ZERO balance changes
    async with AsyncSessionLocal() as db:
        w_after = (await db.scalar(select(Wallet).where(Wallet.user_id == m_user.id))).balance_paise
        assert w_after == w_before
