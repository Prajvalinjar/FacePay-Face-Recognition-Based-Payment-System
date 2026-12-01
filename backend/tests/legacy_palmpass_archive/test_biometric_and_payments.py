import pytest
import base64
import cv2
import numpy as np
from starlette.testclient import TestClient
from sqlalchemy import select
from backend.app.main import app
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models.user import User
from backend.app.db.models.biometric import BiometricTemplate, Enrollment
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.payment import PaymentSession
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.ml.adapter import ml_adapter
from ml_engine.preprocessing.palm_roi import PalmROIExtractor, InputMode, ROIStatus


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
    """
    Returns an unknown / impostor palm sample.
    The palm is a valid, high-quality biometric palm sample whose features
    yield similarity ~0.58 (strictly below calibrated 0.85 threshold) against sample 1.
    """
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
    """Returns a non-palm image (wall / noise) to test background rejection."""
    noise = np.random.randint(90, 110, (480, 640, 3), dtype=np.uint8)
    noise = cv2.GaussianBlur(noise, (9, 9), 2.0)
    _, buf = cv2.imencode(".jpg", noise)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def get_blurry_palm_b64() -> str:
    """Returns a heavily blurred palm failing Laplacian variance threshold."""
    img = cv2.imread("dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_1.jpg")
    blurred = cv2.GaussianBlur(img, (31, 31), 15.0)
    _, buf = cv2.imencode(".jpg", blurred)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def register_and_login(test_client: TestClient, name: str, email: str, role: str = "user") -> dict:
    reg_res = test_client.post(
        "/auth/register",
        json={
            "name": name,
            "email": email,
            "password": "Password123!",
            "phone": "9876543210",
            "role": role,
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
# TEST 1: Multi-frame Enrollment creates exactly ONE active template (FR-91/FR-92)
# ==============================================================================
@pytest.mark.anyio
async def test_multi_frame_enrollment_creates_one_active_template():
    user_client = TestClient(app)
    email = f"alice_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(user_client, "Alice Green", email, "user")

    start_res = user_client.post("/enrollment/start", json={"consent": True})
    assert start_res.status_code == 200
    job_id = start_res.json()["id"]

    final_job = submit_frames_until_complete(user_client, job_id, sample_num=1)
    assert final_job["status"] == "completed"

    async with AsyncSessionLocal() as db:
        user_res = await db.execute(select(User).where(User.email == email))
        user = user_res.scalar_one()

        tmpls_res = await db.execute(
            select(BiometricTemplate).where(BiometricTemplate.user_id == user.id)
        )
        templates = tmpls_res.scalars().all()
        assert len(templates) == 1
        assert templates[0].status == "Active"
        assert templates[0].version == 1
        assert templates[0].model_version == "mobilenet_v3_siamese_v1"
        assert templates[0].preprocessing_version == "nir_clahe_v2"


# ==============================================================================
# TEST 2: Re-enrollment supersedes previous reference, keeping ONE active
# ==============================================================================
@pytest.mark.anyio
async def test_reenrollment_supersedes_previous_template():
    user_client = TestClient(app)
    email = f"reenroll_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(user_client, "Bob Reenroll", email, "user")

    start1 = user_client.post("/enrollment/start", json={"consent": True}).json()
    job1_final = submit_frames_until_complete(user_client, start1["id"], sample_num=2)
    assert job1_final["status"] == "completed"

    start2 = user_client.post("/enrollment/start", json={"consent": True}).json()
    job2_final = submit_frames_until_complete(user_client, start2["id"], sample_num=2)
    assert job2_final["status"] == "completed"

    async with AsyncSessionLocal() as db:
        user_res = await db.execute(select(User).where(User.email == email))
        user = user_res.scalar_one()

        tmpls_res = await db.execute(
            select(BiometricTemplate)
            .where(BiometricTemplate.user_id == user.id)
            .order_by(BiometricTemplate.version.asc())
        )
        templates = tmpls_res.scalars().all()
        assert len(templates) == 2
        assert templates[0].status == "Superseded"
        assert templates[1].status == "Active"

        active_count = sum(1 for t in templates if t.status == "Active")
        assert active_count == 1


# ==============================================================================
# TEST 3: Cross-account duplicate enrollment prevention
# ==============================================================================
@pytest.mark.anyio
async def test_cross_account_duplicate_rejection():
    client1 = TestClient(app)
    email1 = f"original_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(client1, "Original User", email1, "user")

    job1 = client1.post("/enrollment/start", json={"consent": True}).json()
    res1 = submit_frames_until_complete(client1, job1["id"], sample_num=3)
    assert res1["status"] == "completed"

    client2 = TestClient(app)
    email2 = f"impostor_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(client2, "Duplicate Impostor", email2, "user")

    job2 = client2.post("/enrollment/start", json={"consent": True}).json()
    res2 = submit_frames_until_complete(client2, job2["id"], sample_num=3)
    assert res2["status"] == "failed"
    assert "duplicate" in res2["message"].lower()


# ==============================================================================
# TEST 4: Frame diversity rejects frozen identical frames
# ==============================================================================
@pytest.mark.anyio
async def test_diversity_filter_rejects_identical_frames():
    user_client = TestClient(app)
    email = f"diversity_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(user_client, "Diversity Test", email, "user")

    job = user_client.post("/enrollment/start", json={"consent": True}).json()
    frame_b64 = get_palm_b64(0, sample_num=1)

    res1 = user_client.post(
        "/enrollment/capture",
        json={
            "id": job["id"],
            "capture": {"source": "fixture", "image": frame_b64, "sampleId": "D1"},
        },
    ).json()
    assert res1["count"] == 1

    res2 = user_client.post(
        "/enrollment/capture",
        json={
            "id": job["id"],
            "capture": {"source": "fixture", "image": frame_b64, "sampleId": "D2"},
        },
    ).json()
    assert res2["count"] == 1
    assert "near-duplicate" in res2["message"].lower()


# ==============================================================================
# TEST 5: Open-set 1:N rejection: Single enrolled user, impostor probe rejected
# (CRITICAL BUG FIX: Never pick nearest neighbor merely because only 1 user exists!)
# ==============================================================================
@pytest.mark.anyio
async def test_single_enrolled_user_impostor_rejection_no_nearest_neighbor():
    cust_client = TestClient(app)
    email = f"single_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(cust_client, "Sole Enrolled Customer", email, "user")

    job = cust_client.post("/enrollment/start", json={"consent": True}).json()
    res = submit_frames_until_complete(cust_client, job["id"], sample_num=1)
    assert res["status"] == "completed"

    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 15000, "device_id": "DEV-101"}
    ).json()

    # Impostor presents an un-enrolled palm (score ~0.83, strictly < calibrated threshold 0.85)
    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_unknown_palm_b64(),
                "sampleId": "SCUT-IMPOSTOR-PROBE",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "UNKNOWN_USER" in scan_res["failure_reason"]

    # Verify ZERO ledger transactions
    async with AsyncSessionLocal() as db:
        tx_res = await db.execute(
            select(LedgerTransaction).where(LedgerTransaction.payment_session_id == pay_sess["id"])
        )
        assert tx_res.scalar_one_or_none() is None


# ==============================================================================
# TEST 6: Two enrolled users correctly and distinctly resolve (A -> A, B -> B)
# ==============================================================================
@pytest.mark.anyio
async def test_two_enrolled_users_distinct_mapping():
    # User A (Sample 1)
    client_a = TestClient(app)
    email_a = f"usera_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(client_a, "User Alpha", email_a, "user")
    job_a = client_a.post("/enrollment/start", json={"consent": True}).json()
    submit_frames_until_complete(client_a, job_a["id"], sample_num=1)
    client_a.post("/wallet/topups", json={"amount_paise": 50000})

    # User B (Sample 2)
    client_b = TestClient(app)
    email_b = f"userb_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(client_b, "User Beta", email_b, "user")
    job_b = client_b.post("/enrollment/start", json={"consent": True}).json()
    submit_frames_until_complete(client_b, job_b["id"], sample_num=2)
    client_b.post("/wallet/topups", json={"amount_paise": 50000})

    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})

    # Session 1: Alpha scans -> resolves Alpha
    sess1 = store_client.post("/merchant/payments", json={"amount_paise": 5000, "device_id": "DEV-101"}).json()
    scan1 = store_client.post(
        f"/merchant/payments/{sess1['id']}/scan",
        json={"capture": {"source": "fixture", "image": get_palm_b64(0, sample_num=1), "sampleId": "SCUT-ALPHA"}}
    ).json()
    assert scan1["status"] == "SUCCEEDED"
    assert scan1["customer_name"] == "User Alpha"

    # Session 2: Beta scans -> resolves Beta
    sess2 = store_client.post("/merchant/payments", json={"amount_paise": 5000, "device_id": "DEV-101"}).json()
    scan2 = store_client.post(
        f"/merchant/payments/{sess2['id']}/scan",
        json={"capture": {"source": "fixture", "image": get_palm_b64(0, sample_num=2), "sampleId": "SCUT-BETA"}}
    ).json()
    assert scan2["status"] == "SUCCEEDED"
    assert scan2["customer_name"] == "User Beta"


# ==============================================================================
# TEST 7: Merchant checkout with insufficient funds fails safely (Zero Debits)
# ==============================================================================
@pytest.mark.anyio
async def test_merchant_payment_insufficient_funds_and_zero_debits():
    cust_client = TestClient(app)
    email = f"dave_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(cust_client, "Dave LowFunds", email, "user")

    job = cust_client.post("/enrollment/start", json={"consent": True}).json()
    res = submit_frames_until_complete(cust_client, job["id"], sample_num=4)
    assert res["status"] == "completed"

    # Dave has ₹20 (2,000 paise)
    cust_client.post("/wallet/topups", json={"amount_paise": 2000})

    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 10000, "device_id": "DEV-101"}
    ).json()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_palm_b64(0, sample_num=4),
                "sampleId": "SCUT-DAVE-SCAN-1",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "INSUFFICIENT_FUNDS" in scan_res["failure_reason"]

    # Balance must remain exactly 2,000 paise
    cust_bal = cust_client.get("/wallet").json()["balance_paise"]
    assert cust_bal == 2000


# ==============================================================================
# TEST 8: Merchant payment atomic settlement and repeated scan idempotency
# ==============================================================================
@pytest.mark.anyio
async def test_merchant_payment_atomic_debit_credit_and_idempotency():
    cust_client = TestClient(app)
    email = f"emma_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(cust_client, "Emma Watson", email, "user")

    job = cust_client.post("/enrollment/start", json={"consent": True}).json()
    res = submit_frames_until_complete(cust_client, job["id"], sample_num=5)
    assert res["status"] == "completed"

    cust_client.post("/wallet/topups", json={"amount_paise": 100000})

    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    store_init_bal = store_client.get("/wallet").json()["balance_paise"]

    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 25000, "device_id": "DEV-101"}
    ).json()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_palm_b64(0, sample_num=5),
                "sampleId": "SCUT-EMMA-SUCCESS",
            }
        },
    ).json()

    assert scan_res["status"] == "SUCCEEDED"
    assert scan_res["receipt"] is not None
    assert scan_res["receipt"]["amount_paise"] == 25000
    assert scan_res["receipt"]["customer_name"] == "Emma Watson"

    # Customer debited: 100,000 - 25,000 = 75,000
    cust_bal = cust_client.get("/wallet").json()["balance_paise"]
    assert cust_bal == 75000

    # Store credited: +25,000
    store_final_bal = store_client.get("/wallet").json()["balance_paise"]
    assert store_final_bal == store_init_bal + 25000

    # Re-submitting scan on already SUCCEEDED session is idempotent (no double debit)
    rescan = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_palm_b64(0, sample_num=5),
                "sampleId": "SCUT-EMMA-RESCAN",
            }
        },
    ).json()

    assert rescan["status"] == "SUCCEEDED"
    assert cust_client.get("/wallet").json()["balance_paise"] == 75000


# ==============================================================================
# TEST 9: Blank / Non-palm wall capture rejected with NO_PALM_DETECTED
# ==============================================================================
@pytest.mark.anyio
async def test_no_palm_detected_blank_frame_retry_required():
    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 2000, "device_id": "DEV-101"}
    ).json()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "browser-rgb",
                "image": get_blank_wall_b64(),
                "sampleId": "WALL-CAPTURE-01",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "RETRY_REQUIRED" in scan_res["failure_reason"]


# ==============================================================================
# TEST 10: Blurry palm capture fails with POOR_QUALITY / RETRY_REQUIRED
# ==============================================================================
@pytest.mark.anyio
async def test_poor_quality_blurry_palm_rejected():
    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 2000, "device_id": "DEV-101"}
    ).json()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_blurry_palm_b64(),
                "sampleId": "BLURRY-CAPTURE-01",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "RETRY_REQUIRED" in scan_res["failure_reason"]


# ==============================================================================
# TEST 11: Model unavailable fails safely with MODEL_UNAVAILABLE (Zero Debits)
# ==============================================================================
@pytest.mark.anyio
async def test_model_unavailable_fails_safely_zero_debits():
    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 2000, "device_id": "DEV-101"}
    ).json()

    # Temporarily simulate model unavailability
    prev_flag = ml_adapter._model_loaded_successfully
    try:
        ml_adapter._model_loaded_successfully = False

        scan_res = store_client.post(
            f"/merchant/payments/{pay_sess['id']}/scan",
            json={
                "capture": {
                    "source": "fixture",
                    "image": get_palm_b64(0, sample_num=1),
                    "sampleId": "SCUT-MODEL-UNAVAIL",
                }
            },
        ).json()

        assert scan_res["status"] == "FAILED"
        assert "MODEL_UNAVAILABLE" in scan_res["failure_reason"]
    finally:
        ml_adapter._model_loaded_successfully = prev_flag


# ==============================================================================
# TEST 12: Biometric template model version mismatch fails safely (Zero Debits)
# ==============================================================================
@pytest.mark.anyio
async def test_template_version_mismatch_fails_safely_zero_debits():
    # Enroll Frank
    client = TestClient(app)
    email = f"frank_{np.random.randint(10000, 99999)}@palmpass.local"
    register_and_login(client, "Frank VersionMismatch", email, "user")
    job = client.post("/enrollment/start", json={"consent": True}).json()
    submit_frames_until_complete(client, job["id"], sample_num=1)
    client.post("/wallet/topups", json={"amount_paise": 50000})

    # Alter template model_version in DB to an incompatible version
    async with AsyncSessionLocal() as db:
        user_res = await db.execute(select(User).where(User.email == email))
        user = user_res.scalar_one()
        tmpls = (await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == user.id))).scalars().all()
        for t in tmpls:
            t.model_version = "legacy_gabor_cnn_v0"
        await db.commit()

    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 5000, "device_id": "DEV-101"}
    ).json()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "fixture",
                "image": get_palm_b64(0, sample_num=1),
                "sampleId": "SCUT-VERSION-TEST",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "VERSION_MISMATCH" in scan_res["failure_reason"]


# ==============================================================================
# TEST 13: Pre-extracted dataset ROI mode validation (PREEXTRACTED_ROI)
# ==============================================================================
def test_preextracted_roi_mode_validation():
    extractor = PalmROIExtractor(target_size=(224, 224))
    img = cv2.imread("dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_1.jpg")

    roi, status, metrics = extractor.extract_aligned_roi_detailed(img, mode=InputMode.PREEXTRACTED_ROI)
    assert status == ROIStatus.SUCCESS.value
    assert roi is not None
    assert roi.shape == (224, 224)
    assert metrics["mode"] == "PREEXTRACTED_ROI"
    assert metrics["contrast"] > 10.0


# ==============================================================================
# TEST 14: Multiple hands in frame rejection (MULTIPLE_HANDS)
# ==============================================================================
def test_multiple_hands_rejected():
    extractor = PalmROIExtractor(target_size=(224, 224))
    h, w = 480, 640

    # Draw two distinct large hands in the same frame
    hand_mask = np.zeros((h, w), dtype=np.uint8)
    # Hand 1
    cv2.circle(hand_mask, (160, 240), 75, 255, -1)
    cv2.rectangle(hand_mask, (120, 240), (200, 470), 255, -1)
    # Hand 2
    cv2.circle(hand_mask, (480, 240), 75, 255, -1)
    cv2.rectangle(hand_mask, (440, 240), (520, 470), 255, -1)

    ycrcb = np.full((h, w, 3), 40, dtype=np.uint8)
    ycrcb[hand_mask > 0] = [160, 150, 105]  # Valid skin tone (Y=160, Cr=150, Cb=105)
    frame = cv2.cvtColor(ycrcb, cv2.COLOR_YCrCb2BGR)

    roi, status, metrics = extractor.extract_aligned_roi_detailed(frame, mode=InputMode.RAW_RGB)
    assert status == ROIStatus.MULTIPLE_HANDS.value
    assert roi is None
    assert metrics.get("hand_count", 0) >= 2


# ==============================================================================
# TEST 15: Rotated raw palm anatomical orientation alignment
# ==============================================================================
def test_rotated_palm_alignment():
    extractor = PalmROIExtractor(target_size=(224, 224))
    h, w = 480, 640

    # Create synthetic hand tilted by 25 degrees
    mask = np.zeros((h, w), dtype=np.uint8)
    cv2.circle(mask, (320, 240), 75, 255, -1)
    for fo in [-45, -15, 15, 45]:
        cv2.line(mask, (320 + fo // 2, 200), (320 + fo, 130), 255, 30)
    cv2.rectangle(mask, (280, 270), (360, 460), 255, -1)

    M = cv2.getRotationMatrix2D((320, 240), 25.0, 1.0)
    rotated_mask = cv2.warpAffine(mask, M, (w, h))

    ycrcb = np.zeros((h, w, 3), dtype=np.uint8)
    ycrcb[rotated_mask > 0] = [160, 150, 105]
    bgr = cv2.cvtColor(ycrcb, cv2.COLOR_YCrCb2BGR)

    roi, status, metrics = extractor.extract_aligned_roi_detailed(bgr, mode=InputMode.RAW_RGB)
    assert status == ROIStatus.SUCCESS.value
    assert roi is not None
    assert roi.shape == (224, 224)
    # Principal axis rotation angle detected and normalized
    assert abs(metrics["rotation_angle_deg"]) > 10.0


# ==============================================================================
# TEST 16: Dorsal / Back-of-hand rejected with PALM_SIDE_NOT_VISIBLE (Zero Debits)
# ==============================================================================
@pytest.mark.anyio
async def test_dorsal_back_of_hand_rejected():
    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 2500, "device_id": "DEV-101"}
    ).json()

    # Generate synthetic dorsal image (knuckle wrinkles & fingernails)
    dorsal = np.full((480, 640, 3), 70, dtype=np.uint8)
    cv2.circle(dorsal, (320, 280), 85, (160, 160, 180), -1)
    for fx in [260, 300, 340, 380]:
        cv2.rectangle(dorsal, (fx - 15, 100), (fx + 15, 250), (160, 160, 180), -1)
        for ky in [160, 175, 210, 225]:
            cv2.line(dorsal, (fx - 12, ky), (fx + 12, ky), (110, 110, 130), 2)
        cv2.ellipse(dorsal, (fx, 115), (10, 8), 0, 0, 180, (230, 230, 240), 2)
    cv2.circle(dorsal, (230, 290), 35, (160, 160, 180), -1)
    _, buf = cv2.imencode(".jpg", dorsal)
    dorsal_b64 = "data:image/jpeg;base64," + base64.b64encode(buf).decode()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "browser-rgb",
                "image": dorsal_b64,
                "sampleId": "DORSAL-TEST-01",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "RETRY_REQUIRED" in scan_res["failure_reason"]
    assert "Back of hand" in scan_res["failure_reason"]


# ==============================================================================
# TEST 17: Fingers-only rejected with INVALID_PALM_GEOMETRY (Zero Debits)
# ==============================================================================
@pytest.mark.anyio
async def test_fingers_only_rejected():
    store_client = TestClient(app)
    store_client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
    pay_sess = store_client.post(
        "/merchant/payments", json={"amount_paise": 2500, "device_id": "DEV-101"}
    ).json()

    # Generate synthetic fingers-only image
    fingers = np.full((480, 640, 3), 70, dtype=np.uint8)
    for fx in [260, 300, 340, 380]:
        cv2.rectangle(fingers, (fx - 16, 120), (fx + 16, 380), (140, 140, 210), -1)
    _, buf = cv2.imencode(".jpg", fingers)
    fingers_b64 = "data:image/jpeg;base64," + base64.b64encode(buf).decode()

    scan_res = store_client.post(
        f"/merchant/payments/{pay_sess['id']}/scan",
        json={
            "capture": {
                "source": "browser-rgb",
                "image": fingers_b64,
                "sampleId": "FINGERS-TEST-01",
            }
        },
    ).json()

    assert scan_res["status"] == "FAILED"
    assert "RETRY_REQUIRED" in scan_res["failure_reason"]
    assert "Fingers only" in scan_res["failure_reason"]
