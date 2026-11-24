import pytest
import base64
import cv2
import numpy as np
from starlette.testclient import TestClient
from sqlalchemy import select, func
from backend.app.main import app
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models.user import User
from backend.app.db.models.biometric import BiometricTemplate, Enrollment, BiometricSample
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.payment import PaymentSession
from backend.app.db.models.ledger import LedgerTransaction


def get_palm_b64(perturbation_idx: int = 0, sample_num: int = 1) -> str:
    """Returns base64 encoded SCUT dataset palm sample with deterministic pose variation."""
    img = cv2.imread(f"dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_{sample_num}.jpg")
    if img is None:
        img = np.full((224, 224, 3), 120, dtype=np.uint8)
        cv2.circle(img, (112, 112), 70, (180, 180, 180), -1)
    if perturbation_idx > 0:
        h, w = img.shape[:2]
        angle = ((perturbation_idx * 3) % 17 - 8) * 1.5
        tx = ((perturbation_idx * 5) % 9 - 4) * 2
        ty = ((perturbation_idx * 7) % 7 - 3) * 2
        M = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        M[0, 2] += tx
        M[1, 2] += ty
        img = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        alpha = 1.0 + ((perturbation_idx % 5 - 2) * 0.03)
        beta = (perturbation_idx % 7 - 3) * 3
        img = cv2.convertScaleAbs(img, alpha=alpha, beta=beta)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def get_unknown_palm_b64() -> str:
    img = cv2.imread("dataset/SCUT_PV_v1-main/Sample/ROI/scale2.0/1100_1.jpg")
    if img is None:
        img = np.full((224, 224, 3), 130, dtype=np.uint8)
        cv2.circle(img, (112, 112), 85, (160, 160, 160), -1)
        for i in range(15):
            cv2.line(img, (10 + i * 14, 15), (210 - i * 14, 210), (50, 50, 50), 3)
        img = cv2.GaussianBlur(img, (9, 9), 2.0)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def get_blank_wall_b64() -> str:
    noise = np.random.randint(90, 110, (480, 640, 3), dtype=np.uint8)
    noise = cv2.GaussianBlur(noise, (9, 9), 2.0)
    _, buf = cv2.imencode(".jpg", noise)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def register_user(client: TestClient, name: str, email: str, role: str = "user") -> dict:
    reg = client.post("/auth/register", json={
        "name": name,
        "email": email,
        "password": "Password123!",
        "phone": "9876543210",
        "role": role,
    })
    assert reg.status_code == 200, reg.text
    login = client.post("/auth/login", json={"email": email, "password": "Password123!"})
    assert login.status_code == 200, login.text
    return login.json()


def stream_frames_until_50(client: TestClient, job_id: str, sample_num: int = 1, max_attempts: int = 100) -> dict:
    attempt = 0
    data = {}
    while attempt < max_attempts:
        attempt += 1
        res = client.post("/enrollment/capture", json={
            "id": job_id,
            "capture": {
                "source": "fixture",
                "image": get_palm_b64(perturbation_idx=attempt, sample_num=sample_num),
                "sampleId": f"STREAM-{sample_num}-{attempt}",
            }
        })
        assert res.status_code == 200
        data = res.json()
        if data.get("status") in ["completed", "failed"]:
            break
    return data


# ==============================================================================
# TEST 1: Full 50-Sample Biometric Enrollment Workflow
# ==============================================================================
@pytest.mark.anyio
async def test_50_sample_enrollment_full_workflow():
    client = TestClient(app)
    user_info = register_user(client, "Fifty Sample User", "fifty.user@palmpass.io")
    user_id = user_info["id"]

    # Start 50-sample enrollment
    start_res = client.post("/enrollment/start", json={
        "consent": True,
        "hand_designation": "Right",
        "required_samples": 50
    })
    assert start_res.status_code == 200
    job = start_res.json()
    assert job["required"] == 50
    assert job["count"] == 0
    assert job["status"] == "capturing"
    job_id = job["id"]

    # Stream frames until all 50 samples are accepted
    final_data = stream_frames_until_50(client, job_id, sample_num=1)
    assert final_data["status"] == "completed"
    assert final_data["count"] == 50

    # Verify database persistence: 1 Enrollment -> 50 BiometricSamples -> 1 BiometricTemplate v1
    async with AsyncSessionLocal() as db:
        samples_res = await db.execute(
            select(BiometricSample).where(BiometricSample.enrollment_id == job_id).order_by(BiometricSample.sample_index)
        )
        samples = samples_res.scalars().all()
        assert len(samples) == 50, f"Expected 50 samples in DB, got {len(samples)}"
        
        # Check first and last sample metadata
        s0 = samples[0]
        assert s0.user_id == user_id
        assert s0.quality_status in ["VALID", "ACCEPTED"]
        assert s0.encrypted_embedding is not None
        assert s0.pose_variation_metadata is not None
        assert "brightness" in s0.pose_variation_metadata

        # Exactly 1 active reference template
        templates_res = await db.execute(
            select(BiometricTemplate).where(BiometricTemplate.user_id == user_id, BiometricTemplate.status == "Active")
        )
        templates = templates_res.scalars().all()
        assert len(templates) == 1
        assert templates[0].version == 1
        assert templates[0].hand_designation == "Right"


# ==============================================================================
# TEST 2: Multi-User Independence (User A & User B both enroll 50 samples)
# ==============================================================================
@pytest.mark.anyio
async def test_multi_user_50_sample_independence():
    client_a = TestClient(app)
    user_a = register_user(client_a, "Multi User A", "multi.a@palmpass.io")
    client_b = TestClient(app)
    user_b = register_user(client_b, "Multi User B", "multi.b@palmpass.io")

    # Enroll User A with 50 samples from sample_num=1
    start_a = client_a.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()
    res_a = stream_frames_until_50(client_a, start_a["id"], sample_num=1)
    assert res_a["status"] == "completed"
    assert res_a["count"] == 50

    # Enroll User B with 50 samples from sample_num=2
    start_b = client_b.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()
    res_b = stream_frames_until_50(client_b, start_b["id"], sample_num=2)
    assert res_b["status"] == "completed"
    assert res_b["count"] == 50

    # Verify database isolation
    async with AsyncSessionLocal() as db:
        count_a = (await db.execute(select(func.count(BiometricSample.id)).where(BiometricSample.user_id == user_a["id"]))).scalar_one()
        count_b = (await db.execute(select(func.count(BiometricSample.id)).where(BiometricSample.user_id == user_b["id"]))).scalar_one()
        assert count_a == 50
        assert count_b == 50

        tpl_a = (await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == user_a["id"], BiometricTemplate.status == "Active"))).scalar_one()
        tpl_b = (await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == user_b["id"], BiometricTemplate.status == "Active"))).scalar_one()
        assert tpl_a.template_data != tpl_b.template_data


# ==============================================================================
# TEST 3: Near-Duplicate Frame Rejection
# ==============================================================================
@pytest.mark.anyio
async def test_near_duplicate_frames_rejected():
    client = TestClient(app)
    register_user(client, "Diversity User", "diversity.user@palmpass.io")
    job = client.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()

    # Capture frame 1
    f1 = client.post("/enrollment/capture", json={
        "id": job["id"],
        "capture": {"source": "fixture", "image": get_palm_b64(1, 1), "sampleId": "D-1"}
    }).json()
    assert f1["count"] == 1

    # Capture exact duplicate of frame 1 (frozen frame)
    f2 = client.post("/enrollment/capture", json={
        "id": job["id"],
        "capture": {"source": "fixture", "image": get_palm_b64(1, 1), "sampleId": "D-2"}
    }).json()
    assert f2["count"] == 1  # Did not increment!
    assert "near-duplicate" in f2.get("message", "").lower() or "rejected" in f2.get("message", "").lower()


# ==============================================================================
# TEST 4: Non-Palm Rejection (Wall background)
# ==============================================================================
@pytest.mark.anyio
async def test_non_palm_background_rejected():
    client = TestClient(app)
    register_user(client, "Wall Test User", "wall.user@palmpass.io")
    job = client.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()

    wall_res = client.post("/enrollment/capture", json={
        "id": job["id"],
        "capture": {"source": "fixture", "image": get_blank_wall_b64(), "sampleId": "WALL-1"}
    }).json()
    assert wall_res["count"] == 0
    assert "no palm" in wall_res.get("message", "").lower() or "rejected" in wall_res.get("message", "").lower()


# ==============================================================================
# TEST 5: Cancel and Restart Enrollment
# ==============================================================================
@pytest.mark.anyio
async def test_cancel_and_restart_enrollment():
    client = TestClient(app)
    register_user(client, "Cancel Test User", "cancel.user@palmpass.io")
    job1 = client.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()

    # Capture 5 frames
    for i in range(5):
        client.post("/enrollment/capture", json={
            "id": job1["id"],
            "capture": {"source": "fixture", "image": get_palm_b64(i + 1, 1), "sampleId": f"C-{i}"}
        })

    # Explicitly cancel
    cancel_res = client.post("/enrollment/cancel", json={"id": job1["id"]})
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"

    # Start fresh session cleanly
    job2 = client.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()
    assert job2["status"] == "capturing"
    assert job2["count"] == 0
    assert job2["id"] != job1["id"]


# ==============================================================================
# TEST 6: Open-Set Merchant Recognition & Zero Debits on Unmatched
# ==============================================================================
@pytest.mark.anyio
async def test_open_set_merchant_recognition_and_zero_debits():
    # 1. Register & Enroll Customer
    client_cust = TestClient(app)
    cust = register_user(client_cust, "Recognized Cust", "recognized.cust@palmpass.io")
    cust_id = cust["id"]

    # Fund wallet with ₹500 (50,000 paise)
    topup = client_cust.post("/wallet/topups", json={"amount_paise": 50000})
    assert topup.status_code == 200

    job = client_cust.post("/enrollment/start", json={"consent": True, "required_samples": 50}).json()
    enroll_res = stream_frames_until_50(client_cust, job["id"], sample_num=1)
    assert enroll_res["status"] == "completed"

    # 2. Store Owner logs in and creates payment
    client_store = TestClient(app)
    login_store = client_store.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    assert login_store.status_code == 200
    
    # Check initial merchant wallet
    merch_wlt_before = client_store.get("/wallet").json()
    cust_wlt_before = client_cust.get("/wallet").json()

    # Create payment session for ₹250
    create_pay = client_store.post("/merchant/payments", json={"amount_paise": 25000, "device_id": "DEV-101"})
    assert create_pay.status_code == 200
    sess_id = create_pay.json()["id"]

    # A) Scan with UNMATCHED / Impostor palm
    unmatched_scan = client_store.post(f"/merchant/payments/{sess_id}/scan", json={
        "capture": {"source": "fixture", "image": get_unknown_palm_b64(), "sampleId": "UNKNOWN-PROBE"}
    }).json()
    assert "UNKNOWN_USER" in unmatched_scan.get("failure_reason", "")
    assert unmatched_scan.get("customer_user_id") is None

    # Verify zero debits on unmatched scan
    cust_wlt_after_unmatched = client_cust.get("/wallet").json()
    merch_wlt_after_unmatched = client_store.get("/wallet").json()
    assert cust_wlt_after_unmatched["balance_paise"] == cust_wlt_before["balance_paise"]
    assert merch_wlt_after_unmatched["balance_paise"] == merch_wlt_before["balance_paise"]

    # B) Scan with genuine enrolled palm (Probe of sample_num=1)
    matched_scan = client_store.post(f"/merchant/payments/{sess_id}/scan", json={
        "capture": {"source": "fixture", "image": get_palm_b64(25, 1), "sampleId": "MATCHED-PROBE"}
    }).json()
    assert matched_scan["status"] in ["AWAITING_AUTHORIZATION", "SUCCEEDED"]
    assert matched_scan["customer_user_id"] == cust_id
    assert matched_scan["customer_name"] == "Recognized Cust"
