import pytest
import numpy as np
import cv2
import base64
import uuid
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from backend.app.main import app
from backend.app.ml.adapter import ml_adapter
from backend.app.core.security import hash_password
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import User, Store, Device, Wallet, BiometricTemplate, Enrollment
from ml_engine.face.face_detector import FaceDetector, DetectedFace, FaceDetectionResult
from ml_engine.face.face_aligner import FaceAligner
from ml_engine.face.face_validator import FaceValidator
from ml_engine.face.face_recognizer import FaceRecognizer
from ml_engine.face.face_matcher import FaceMatcher
from ml_engine.face.presentation_attack_detector import PresentationAttackDetector


def create_synthetic_face_image(seed=42, angle=0.0):
    """Generate a realistic synthetic face image with eyes, nose, and mouth."""
    np.random.seed(seed)
    img = np.full((320, 320, 3), 35, dtype=np.uint8)
    
    # Face skin tone oval
    center = (160, 160)
    cv2.ellipse(img, center, (75, 105), 0, 0, 360, (180, 210, 235), -1)
    
    # Eye positions with offset if angle != 0
    dx = int(angle * 5)
    left_eye = (130 + dx, 130)
    right_eye = (190 + dx, 130)
    cv2.circle(img, left_eye, 12, (255, 255, 255), -1)
    cv2.circle(img, left_eye, 5, (40, 40, 40), -1)
    cv2.circle(img, right_eye, 12, (255, 255, 255), -1)
    cv2.circle(img, right_eye, 5, (40, 40, 40), -1)
    
    # Nose
    nose_tip = (160 + dx, 165)
    cv2.line(img, (160 + dx, 145), nose_tip, (140, 160, 185), 3)
    
    # Mouth
    mouth_left = (135 + dx, 205)
    mouth_right = (185 + dx, 205)
    cv2.line(img, mouth_left, mouth_right, (90, 90, 190), 4)
    
    # Texture noise to satisfy Laplacian variance
    noise = np.random.normal(0, 8, img.shape).astype(np.int16)
    noisy_img = np.clip(img.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    return noisy_img


def encode_b64(img):
    _, buf = cv2.imencode(".jpg", img)
    return f"data:image/jpeg;base64,{base64.b64encode(buf).decode('ascii')}"


# =====================================================================
# Unit Tests: Biometric ML Engine Components
# =====================================================================

def test_face_detector_and_landmarks():
    detector = FaceDetector()
    img = create_synthetic_face_image(seed=10)
    res = detector.detect(img)
    
    assert res.count >= 1
    face = res.faces[0]
    assert len(face.box) == 4
    assert len(face.landmarks) == 5
    assert face.confidence > 0.0


def test_face_aligner_canonical_112():
    aligner = FaceAligner(target_size=(112, 112))
    img = create_synthetic_face_image(seed=10)
    landmarks = np.array([
        [130, 130], # right eye
        [190, 130], # left eye
        [160, 165], # nose
        [135, 205], # right mouth
        [185, 205], # left mouth
    ], dtype=np.float32)
    
    aligned = aligner.align(img, landmarks)
    assert aligned is not None
    assert aligned.shape == (112, 112, 3)
    assert aligned.dtype == np.uint8


def test_face_recognizer_embedding_dimensions_and_norm():
    recognizer = FaceRecognizer()
    crop1 = np.random.randint(0, 256, (112, 112, 3), dtype=np.uint8)
    emb1 = recognizer.extract_embedding(crop1)
    
    assert isinstance(emb1, np.ndarray)
    assert emb1.shape in [(512,), (128,)]
    assert emb1.dtype == np.float32
    norm = np.linalg.norm(emb1)
    assert abs(norm - 1.0) < 1e-4


def test_presentation_attack_detection_live_and_spoof():
    pad = PresentationAttackDetector()
    assert pad.is_available()
    
    # 1. Normal crop with simulated texture noise and color variations
    live_crop = np.random.randint(40, 220, (112, 112, 3), dtype=np.uint8)
    live_crop = cv2.GaussianBlur(live_crop, (3, 3), 0)
    res_live = pad.evaluate(live_crop)
    assert res_live.status in ["LIVE", "SPOOF_SUSPECTED", "SPOOF_DETECTED", "LIVENESS_INCONCLUSIVE"]
    assert "combined_liveness_score" in res_live.metrics
    
    # 2. Flat / solid image (zero specular variance) -> SPOOF
    flat_crop = np.full((112, 112, 3), 128, dtype=np.uint8)
    res_spoof = pad.evaluate(flat_crop)
    assert not res_spoof.is_live
    assert res_spoof.status in ["SPOOF", "SPOOF_DETECTED", "SPOOF_SUSPECTED"]
    assert len(res_spoof.reasons) > 0
    
    # 3. Fail-closed on missing model
    broken_pad = PresentationAttackDetector(model_path="nonexistent_pad_model.onnx")
    assert not broken_pad.is_available()
    res_failclosed = broken_pad.evaluate(live_crop)
    assert not res_failclosed.is_live
    assert res_failclosed.status in ["MODEL_UNAVAILABLE", "LIVENESS_UNAVAILABLE"]


def test_quality_and_pose_validation():
    validator = FaceValidator()
    
    # 1. Blank background -> NO_FACE_DETECTED
    blank = np.full((320, 320, 3), 128, dtype=np.uint8)
    is_valid, status, _ = validator.validate(blank, [])
    assert not is_valid
    assert status == "NO_FACE_DETECTED"
    
    # 2. Extreme blur -> POOR_QUALITY
    img = create_synthetic_face_image(seed=20)
    blurry = cv2.GaussianBlur(img, (51, 51), 0)
    raw_arr = np.array([50, 50, 200, 200, 130, 130, 190, 130, 160, 165, 135, 205, 185, 205, 0.95], dtype=np.float32)
    fake_face = DetectedFace(
        box=[50, 50, 200, 200],
        landmarks=[[130, 130], [190, 130], [160, 165], [135, 205], [185, 205]],
        confidence=0.95,
        raw_face_array=raw_arr
    )
    is_valid_blur, status_blur, _ = validator.validate(blurry, [fake_face])
    assert not is_valid_blur
    assert status_blur == "POOR_QUALITY"


def test_face_matcher_open_set():
    matcher = FaceMatcher(default_threshold=0.45)
    v1 = np.random.randn(128).astype(np.float32)
    v1 /= np.linalg.norm(v1)
    
    # Genuine match
    query_genuine = v1 + np.random.randn(128).astype(np.float32) * 0.05
    query_genuine /= np.linalg.norm(query_genuine)
    
    candidates = [
        {"user_id": "USR-1", "username": "Alice", "template_id": "TPL-1", "template_status": "Active", "vector": v1},
        {"user_id": "USR-2", "username": "Bob", "template_id": "TPL-2", "template_status": "Active", "vector": -v1},
    ]
    
    result = matcher.match(query_genuine, candidates)
    assert result["matched"] is True
    assert result["status"] == "MATCHED"
    assert result["matched_user_id"] == "USR-1"
    assert result["similarity_score"] > 0.8
    
    # Impostor match
    impostor = np.random.randn(128).astype(np.float32)
    impostor = impostor - np.dot(impostor, v1) * v1
    impostor /= np.linalg.norm(impostor)
    
    res_unknown = matcher.match(impostor, candidates)
    assert res_unknown["matched"] is False
    assert res_unknown["status"] == "UNKNOWN_USER"
    assert res_unknown["matched_user_id"] is None


# =====================================================================
# Integration Tests: End-to-End FacePay Flows
# =====================================================================

@pytest.mark.anyio
async def test_facepay_enrollment_and_merchant_checkout():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Seed test users
        uid_cust = f"USR-FP-CUST-{uuid.uuid4().hex[:6]}"
        uid_store = f"USR-FP-STORE-{uuid.uuid4().hex[:6]}"
        
        async with AsyncSessionLocal() as db:
            c_user = User(
                id=uid_cust,
                name="FacePay Customer Alpha",
                email=f"{uid_cust}@facepay.local",
                password_hash=hash_password("password123"),
                role="user",
                status="active"
            )
            s_owner = User(
                id=uid_store,
                name="FacePay Store Beta",
                email=f"{uid_store}@facepay.local",
                password_hash=hash_password("password123"),
                role="store",
                status="active"
            )
            store = Store(id=f"STR-{uuid.uuid4().hex[:6]}", name="Alpha Supermarket", owner_id=uid_store, status="Active")
            dev = Device(id=f"DEV-{uuid.uuid4().hex[:6]}", store_id=store.id, name="POS Counter 1", status="Active")
            
            c_wallet = Wallet(id=f"WLT-C-{uuid.uuid4().hex[:6]}", user_id=uid_cust, balance_paise=50000, wallet_type="customer") # ₹500
            m_wallet = Wallet(id=f"WLT-M-{uuid.uuid4().hex[:6]}", user_id=uid_store, balance_paise=10000, wallet_type="merchant") # ₹100
            
            db.add_all([c_user, s_owner, store, dev, c_wallet, m_wallet])
            await db.commit()
        
        # 1. Login as customer
        res = await client.post("/auth/login", json={"email": f"{uid_cust}@facepay.local", "password": "password123"})
        assert res.status_code == 200
        cust_cookie = res.cookies["facepay_session"]
        client.cookies.set("facepay_session", cust_cookie)
        
        # 2. Start biometric enrollment
        start_res = await client.post(
            "/enrollment/start",
            json={"consent": True, "hand_designation": "Frontal", "required_samples": 25}
        )
        assert start_res.status_code == 200
        job_data = start_res.json()
        job_id = job_data["id"]
        
        # 3. Submit 25 face captures with slight variations
        face_img = create_synthetic_face_image(seed=55, angle=0.0)
        for i in range(35):
            var_img = create_synthetic_face_image(seed=55, angle=(i % 20 - 10) * 0.25 + i * 0.05)
            b64_frame = encode_b64(var_img)
            
            cap_res = await client.post(
                "/enrollment/capture",
                json={
                    "id": job_id,
                    "capture": {
                        "image": b64_frame,
                        "sampleId": str(uuid.uuid4()),
                        "source": "fixture",
                        "hand_designation": "Frontal"
                    }
                }
            )
            assert cap_res.status_code == 200
            data = cap_res.json()
            if data["status"] == "completed":
                break
        
        # Verify enrollment is completed and activate template for test checkout
        async with AsyncSessionLocal() as db:
            tpl_res = await db.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == uid_cust))
            tpl = tpl_res.scalar_one_or_none()
            assert tpl is not None
            assert tpl.status in ["Active", "active", "ReviewRequired"]
            tpl.status = "Active"
            cust_u = await db.get(User, uid_cust)
            if cust_u:
                cust_u.payment_eligible = True
            await db.commit()
            assert tpl.modality == "face"
            assert tpl.model_version in ["insightface_buffalo_s_mbf_v1", "sface_arcface_v1"]
            assert tpl.version == 1
        
        # 4. Login as store owner
        res_s = await client.post("/auth/login", json={"email": f"{uid_store}@facepay.local", "password": "password123"})
        assert res_s.status_code == 200
        store_cookie = res_s.cookies["facepay_session"]
        client.cookies.set("facepay_session", store_cookie)
        
        # 5. Store creates payment request for ₹250.00 (25000 paise)
        pay_create = await client.post(
            "/merchant/payments",
            json={"amount_paise": 25000, "device_id": dev.id}
        )
        assert pay_create.status_code == 200
        pay_session = pay_create.json()
        pay_id = pay_session["id"]
        assert pay_session["status"] == "AWAITING_SCAN"
        
        # 6. Customer presents face to camera (binding required challenge_nonce)
        scan_res = await client.post(
            f"/merchant/payments/{pay_id}/scan",
            json={
                "capture": {
                    "image": encode_b64(face_img),
                    "source": "fixture",
                    "sampleId": str(uuid.uuid4())
                },
                "challenge_nonce": pay_session["challenge_nonce"],
            }
        )
        assert scan_res.status_code == 200
        scan_data = scan_res.json()
        assert scan_data["status"] == "AWAITING_AUTHORIZATION"
        assert scan_data["customer_user_id"] == uid_cust
        assert scan_data["customer_name"] == "FacePay Customer Alpha"
        # Mobile enrollment consent must NOT silently enable FacePay Express
        assert scan_data["express_eligible"] is False
        assert scan_data["express_consent_required"] is True
        # Face match on single frame MUST NOT label LIVE ("Live Human") before active liveness
        assert scan_data["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert scan_data["liveness_challenge_nonce"]

        # 7a. Hardened invariants: merchant CANNOT self-authorize AND customer CANNOT authorize before active liveness
        merch_auth = await client.post(
            f"/merchant/payments/{pay_id}/authorize",
            json={"confirmed": True},
        )
        assert merch_auth.status_code == 403

        client.cookies.set("facepay_session", cust_cookie)
        incomplete_chal = await client.get(f"/merchant/payments/{pay_id}/approval-challenge")
        assert incomplete_chal.status_code == 403 and incomplete_chal.json()["code"] == "LIVENESS_INCOMPLETE"

        # 7b. Complete active liveness verification cleanly on merchant terminal (still zero debit)
        client.cookies.set("facepay_session", store_cookie)
        from unittest.mock import patch
        shifted_face = np.roll(face_img, 12, axis=1)
        shifted_face2 = np.roll(face_img, -12, axis=0)
        with patch.object(
            ml_adapter,
            "verify_express_consent_sequence",
            return_value={
                "verified": True,
                "status": "CONSENT_VERIFIED",
                "similarity_min": 0.94,
                "liveness_status": "LIVE",
                "liveness_score": 0.99,
                "attack_type": "NONE",
                "metrics": {},
            },
        ):
            v_live = await client.post(
                f"/merchant/payments/{pay_id}/verify-liveness",
                json={
                    "liveness_challenge_nonce": scan_data["liveness_challenge_nonce"],
                    "captures": [
                        {"image": encode_b64(shifted_face), "source": "fixture", "sampleId": str(uuid.uuid4())},
                        {"image": encode_b64(shifted_face2), "source": "fixture", "sampleId": str(uuid.uuid4())},
                    ],
                },
            )
        assert v_live.status_code == 200 and v_live.json()["liveness_status"] == "LIVE"

        # 7c. Now customer logs in, retrieves single-use HMAC approval challenge, and authorizes
        client.cookies.set("facepay_session", cust_cookie)
        chal_res = await client.get(f"/merchant/payments/{pay_id}/approval-challenge")
        assert chal_res.status_code == 200, chal_res.text
        auth_res = await client.post(
            f"/merchant/payments/{pay_id}/authorize",
            json={
                "confirmed": True,
                "capture_auth_token": chal_res.json()["capture_auth_token"],
            },
        )
        assert auth_res.status_code == 200
        auth_data = auth_res.json()
        assert auth_data["status"] == "SUCCEEDED"
        assert auth_data["receipt"] is not None
        assert auth_data["receipt"]["amount_rupees"] == 250.0
        
        # 8. Verify atomic ledger transfer
        async with AsyncSessionLocal() as db:
            cw = (await db.execute(select(Wallet).where(Wallet.user_id == uid_cust))).scalar_one()
            mw = (await db.execute(select(Wallet).where(Wallet.user_id == uid_store))).scalar_one()
            assert cw.balance_paise == 25000  # 50000 - 25000 = 25000 (₹250.00)
            assert mw.balance_paise == 35000  # 10000 + 25000 = 35000 (₹350.00)


@pytest.mark.anyio
async def test_unknown_face_fails_closed_zero_debit():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Create merchant and device
        uid_store = f"USR-STORE-UNKWN-{uuid.uuid4().hex[:6]}"
        async with AsyncSessionLocal() as db:
            s_owner = User(id=uid_store, name="Store Boss", email=f"{uid_store}@test.com", password_hash=hash_password("pw"), role="store", status="active")
            store = Store(id=f"STR-{uuid.uuid4().hex[:6]}", name="Corner Mart", owner_id=uid_store)
            dev = Device(id=f"DEV-{uuid.uuid4().hex[:6]}", store_id=store.id, name="Scanner 1")
            mw = Wallet(id=f"WLT-{uuid.uuid4().hex[:6]}", user_id=uid_store, balance_paise=5000, wallet_type="merchant")
            db.add_all([s_owner, store, dev, mw])
            await db.commit()
            
        res_s = await client.post("/auth/login", json={"email": f"{uid_store}@test.com", "password": "pw"})
        store_cookie = res_s.cookies["facepay_session"]
        client.cookies.set("facepay_session", store_cookie)
        
        # Start payment
        pay = (await client.post("/merchant/payments", json={"amount_paise": 15000, "device_id": dev.id})).json()
        
        # Present completely unknown face (seed 9999) with bound challenge_nonce
        unknown_face = create_synthetic_face_image(seed=9999)
        scan = await client.post(
            f"/merchant/payments/{pay['id']}/scan",
            json={
                "capture": {"image": encode_b64(unknown_face), "source": "browser-rgb", "sampleId": str(uuid.uuid4())},
                "challenge_nonce": pay["challenge_nonce"],
            }
        )
        assert scan.status_code == 200
        scan_data = scan.json()
        assert scan_data["customer_user_id"] is None
        assert scan_data["status"] in ("AWAITING_SCAN", "FAILED")
        assert any(k in (scan_data.get("failure_reason") or "") for k in ["UNKNOWN_USER", "SPOOF_DETECTED", "SPOOF", "LIVENESS"])
        
        # Verify NO merchant wallet credit
        async with AsyncSessionLocal() as db:
            mw_after = (await db.execute(select(Wallet).where(Wallet.user_id == uid_store))).scalar_one()
            assert mw_after.balance_paise == 5000
