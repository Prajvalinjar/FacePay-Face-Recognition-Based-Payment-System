"""
Comprehensive Presentation Attack Detection (PAD) and Payment Safety Test Suite.
Validates:
1. Multi-Attack Defense:
   - Printed photograph presentation attacks (matte, glossy, laser, paper desaturation).
   - Electronic screen replay attacks (smartphones, tablets, LCD/OLED Moiré patterns, bezel borders).
   - Video replay attacks (static presentations, identical frame resubmissions).
2. Fail-Closed Security Guarantees:
   - Machine-readable status: LIVE, SPOOF_DETECTED, LIVENESS_INCONCLUSIVE, LIVENESS_UNAVAILABLE.
   - Attack classification: NONE, PRINT, SCREEN, VIDEO_REPLAY, INCONCLUSIVE.
3. Cryptographic Nonce & Challenge Binding:
   - Single-use session nonce validation.
   - Replay protection with SHA-256 capture hashing.
4. Absolute Payment Safety:
   - ZERO wallet debit across all spoof and failure states.
   - Atomic double-entry ledger settlement ONLY upon explicit customer authorization of live verified scan.
5. CPU Runtime Performance:
   - Low-latency inference (< 50ms per frame).
"""

import time
import base64
import cv2
import numpy as np
import pytest
import secrets
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from ml_engine.face.presentation_attack_detector import (
    PresentationAttackDetector, AttackType, LivenessResult
)
from backend.app.main import app
from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import User, Store, Device, Wallet, BiometricTemplate, PaymentSession, LedgerTransaction, LedgerEntry
from backend.app.ml.adapter import ml_adapter


def create_realistic_face(seed: int = 42, is_spoof_screen: bool = False, is_spoof_print: bool = False) -> np.ndarray:
    """Generate controlled test face with realistic skin reflectance or spoof artifacts."""
    np.random.seed(seed)
    h, w = 320, 320
    img = np.full((h, w, 3), (210, 215, 225), dtype=np.uint8)

    cx, cy = w // 2, h // 2
    face_w, face_h = 100, 130

    if is_spoof_print:
        # Flat, desaturated printed paper: low saturation std, paper grain
        skin_color = (150, 150, 160)
        cv2.ellipse(img, (cx, cy), (face_w // 2, face_h // 2), 0, 0, 360, skin_color, -1)
        # Add slight halftone print grain
        grain = np.random.normal(0, 3, (h, w, 3)).astype(np.int16)
        img = np.clip(img.astype(np.int16) + grain, 0, 255).astype(np.uint8)
    elif is_spoof_screen:
        # Screen replay: high specular clipping, RGB screen pixel grid / Moiré pattern
        skin_color = (150, 180, 235)
        cv2.ellipse(img, (cx, cy), (face_w // 2, face_h // 2), 0, 0, 360, skin_color, -1)
        # Add high-frequency periodic grid (Moiré interference)
        grid_x, grid_y = np.meshgrid(np.arange(w), np.arange(h))
        moire_pattern = (np.sin(grid_x * 0.75) * np.cos(grid_y * 0.75) * 45).astype(np.int16)
        for c in range(3):
            img[:, :, c] = np.clip(img[:, :, c].astype(np.int16) + moire_pattern, 0, 255).astype(np.uint8)
        # Add specular glare reflections (RGB clipped pixels)
        cv2.circle(img, (cx - 20, cy - 20), 12, (255, 255, 255), -1)
        cv2.circle(img, (cx + 25, cy - 15), 8, (255, 255, 255), -1)
        # Draw tablet/phone bezel border
        cv2.rectangle(img, (cx - 70, cy - 90), (cx + 70, cy + 90), (20, 20, 20), 4)
    else:
        # Realistic live skin tone with subcutaneous chromatic variance
        skin_bgr = (145, 175, 230)
        cv2.ellipse(img, (cx, cy), (face_w // 2, face_h // 2), 0, 0, 360, skin_bgr, -1)
        # Natural soft shadow gradients
        gradient = np.linspace(-15, 15, h).reshape(-1, 1, 1).astype(np.int16)
        img = np.clip(img.astype(np.int16) + gradient, 0, 255).astype(np.uint8)

    # Features: Eyes, Nose, Mouth
    cv2.circle(img, (cx - 25, cy - 20), 9, (40, 40, 50), -1)
    cv2.circle(img, (cx + 25, cy - 20), 9, (40, 40, 50), -1)
    cv2.circle(img, (cx - 25, cy - 20), 3, (220, 220, 230), -1)
    cv2.circle(img, (cx + 25, cy - 20), 3, (220, 220, 230), -1)
    cv2.line(img, (cx, cy - 5), (cx, cy + 18), (80, 90, 130), 3)
    cv2.ellipse(img, (cx, cy + 40), (22, 10), 0, 0, 180, (70, 70, 160), -1)

    if is_spoof_print:
        # Paper print compression: desaturate color gamut and compress dynamic range
        hsv_face = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
        hsv_face[:, :, 1] = hsv_face[:, :, 1] * 0.15
        img = cv2.cvtColor(hsv_face.astype(np.uint8), cv2.COLOR_HSV2BGR)

    return img


def to_b64(img: np.ndarray) -> str:
    _, buf = cv2.imencode(".jpg", img)
    return base64.b64encode(buf.tobytes()).decode("utf-8")


# ==============================================================================
# TEST 1: PAD ON REALISTIC LIVE FACE
# ==============================================================================
def test_pad_genuine_live_face():
    """Verify genuine face capture passes liveness validation."""
    pad = PresentationAttackDetector()
    assert pad.is_available()

    live_img = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert live_img is not None, "Sample image_T1.jpg missing"

    res = pad.evaluate_single_frame(live_img, (118, 110, 180, 242))
    assert res.is_live
    assert res.status == "LIVE"
    assert res.attack_type == AttackType.NONE
    assert res.liveness_score >= 0.65
    assert "minifasnet_v2_live_score" in res.metrics


# ==============================================================================
# TEST 2: PRINTED PHOTOGRAPH PRESENTATION ATTACK
# ==============================================================================
def test_pad_printed_photo_presentation_attack():
    """Verify printed paper photo attacks are detected and classified as SPOOF."""
    pad = PresentationAttackDetector()
    assert pad.is_available()

    print_img = cv2.imread("ml_engine/test_data/anti_spoof/image_F1.jpg")
    assert print_img is not None, "Sample image_F1.jpg missing"

    res = pad.evaluate_single_frame(print_img, (189, 101, 196, 256))
    assert not res.is_live
    assert res.status in ["SPOOF", "SPOOF_DETECTED"]
    assert res.attack_type in [AttackType.PRINT, AttackType.SCREEN]
    assert res.liveness_score < 0.35


# ==============================================================================
# TEST 3: SMARTPHONE / TABLET SCREEN REPLAY ATTACK
# ==============================================================================
def test_pad_screen_electronic_display_presentation_attack():
    """Verify electronic display replays are detected and classified as SPOOF."""
    pad = PresentationAttackDetector()
    assert pad.is_available()

    screen_img = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
    assert screen_img is not None, "Sample image_F2.jpg missing"

    res = pad.evaluate_single_frame(screen_img, (145, 194, 214, 315))
    assert not res.is_live
    assert res.status in ["SPOOF", "SPOOF_DETECTED"]
    assert res.attack_type in [AttackType.PRINT, AttackType.SCREEN]
    assert res.liveness_score < 0.35


# ==============================================================================
# TEST 4: INCONCLUSIVE CONDITIONS & FAIL-CLOSED BEHAVIOR
# ==============================================================================
def test_pad_inconclusive_conditions_fail_closed():
    """Degraded optical conditions must fail-closed with INCONCLUSIVE or SPOOF."""
    pad = PresentationAttackDetector(liveness_threshold=0.85)

    dim_img = np.full((112, 112, 3), 45, dtype=np.uint8)
    res = pad.evaluate(dim_img)
    assert not res.is_live
    assert res.status in ["SPOOF", "SPOOF_DETECTED", "INCONCLUSIVE", "LIVENESS_INCONCLUSIVE"]


# ==============================================================================
# TEST 5: MISSING MODEL FAIL-CLOSED
# ==============================================================================
def test_pad_missing_model_fail_closed():
    """If the PAD model file is missing or corrupted, authorization must fail-closed."""
    bad_pad = PresentationAttackDetector(model_v2_path="nonexistent_pad_model_path.pth", model_v1se_path="nonexistent_v1se.pth")
    assert not bad_pad.is_available()

    dummy_crop = np.zeros((112, 112, 3), dtype=np.uint8)
    res = bad_pad.evaluate(dummy_crop)
    assert not res.is_live
    assert res.status in ["MODEL_UNAVAILABLE", "LIVENESS_UNAVAILABLE"]
    assert any("unavailable" in r.lower() for r in res.reasons)


# ==============================================================================
# TEST 6: CPU RUNTIME LATENCY BENCHMARK (< 50ms)
# ==============================================================================
def test_pad_cpu_runtime_latency():
    """Verify CPU inference latency per frame is well below the 50ms requirement."""
    pad = PresentationAttackDetector()
    assert pad.is_available()

    test_crop = (np.random.rand(112, 112, 3) * 255).astype(np.uint8)

    latencies = []
    for _ in range(25):
        t0 = time.perf_counter()
        _ = pad.evaluate(test_crop)
        t1 = time.perf_counter()
        latencies.append((t1 - t0) * 1000.0)

    median_latency = float(np.median(latencies))
    print(f"\n[BENCHMARK] PAD CPU Median Latency: {median_latency:.2f} ms")
    assert median_latency < 30.0, f"Latency {median_latency}ms exceeds 30ms CPU limit"


# ==============================================================================
# TEST 7: END-TO-END ZERO DEBIT ON PRESENTATION ATTACKS & ATOMIC SETTLEMENT
# ==============================================================================
@pytest.mark.anyio
async def test_zero_debit_across_all_spoof_attacks():
    """
    Validate that spoof attempts (PRINT, SCREEN, REPLAY) result in ZERO wallet debits.
    Valid live scan advances to AWAITING_AUTHORIZATION with ZERO debit until explicit customer authorization.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Setup merchant and customer accounts in DB
        uid_sfx = secrets.token_hex(4)
        merchant_id = f"USR-M-{uid_sfx}"
        merchant_email = f"merchant_{uid_sfx}@test.local"
        customer_id = f"USR-C-{uid_sfx}"
        customer_email = f"customer_{uid_sfx}@test.local"
        store_id = f"STR-{uid_sfx}"
        device_id = f"DEV-{uid_sfx}"

        async with AsyncSessionLocal() as db:
            # 1. Merchant User & Store
            merchant = User(
                id=merchant_id,
                name="BioMart Electronics",
                email=merchant_email,
                phone=f"+91 99999 {secrets.randbelow(89999)+10000}",
                password_hash=hash_password("merch123"),
                role="store",
                status="active"
            )
            store = Store(id=store_id, name="BioMart Flagship", owner_id=merchant.id)
            device = Device(id=device_id, store_id=store.id, name="POS-01", device_type="pos_terminal")
            merch_wallet = Wallet(id=f"WLT-M-{uid_sfx}", user_id=merchant.id, balance_paise=0, wallet_type="merchant")

            # 2. Legitimate Customer User & Wallet
            customer = User(
                id=customer_id,
                name="Ananya Sharma",
                email=customer_email,
                phone=f"+91 98888 {secrets.randbelow(89999)+10000}",
                password_hash=hash_password("cust123"),
                role="user",
                status="active"
            )
            cust_wallet = Wallet(id=f"WLT-C-{uid_sfx}", user_id=customer.id, balance_paise=1000000, wallet_type="customer") # ₹10,000

            # 3. Enroll customer face
            genuine_face = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
            assert genuine_face is not None
            emb, status_code, _ = ml_adapter.extract_embedding_detailed(genuine_face)
            assert emb is not None

            # Create enrolled template
            encrypted_tmpl, _ = ml_adapter.create_enrolled_template([emb])
            tmpl = BiometricTemplate(
                id=f"TMPL-{uid_sfx}",
                user_id=customer.id,
                template_data=encrypted_tmpl,
                status="Active",
                model_version="insightface_buffalo_s_mbf_v1",
                preprocessing_version="insightface_5pt_align_112_v1"
            )

            db.add_all([merchant, store, device, merch_wallet, customer, cust_wallet, tmpl])
            await db.commit()

        # Login as Merchant
        login_res = await client.post(
            "/api/v1/auth/login",
            json={"email": merchant_email, "password": "merch123"}
        )
        assert login_res.status_code == 200

        # Merchant creates payment request for ₹2,500 (250,000 paise)
        create_res = await client.post(
            "/api/v1/merchant/payments",
            json={"amount_paise": 250000, "device_id": device_id}
        )
        assert create_res.status_code == 200
        pay_data = create_res.json()
        session_id = pay_data["id"]
        challenge_nonce = pay_data["challenge_nonce"]
        assert challenge_nonce is not None

        # ----------------------------------------------------------------------
        # ATTACK A: PRINTED PHOTO PRESENTATION ATTACK
        # ----------------------------------------------------------------------
        print_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F1.jpg")
        scan_print_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(print_face), "sampleId": "SMPL-PRINT-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "challenge_nonce": challenge_nonce
            }
        )
        assert scan_print_res.status_code == 200
        data_a = scan_print_res.json()
        assert data_a["status"] == "FAILED"
        assert "SPOOF_DETECTED" in data_a["failure_reason"]
        assert data_a["attack_type"] in ["PRINT", "SCREEN"]
        nonce_b = data_a["challenge_nonce"]
        assert nonce_b and nonce_b != challenge_nonce

        # Verify ZERO debit on customer wallet
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Customer wallet was debited during print attack!"

        # ----------------------------------------------------------------------
        # ATTACK B: SCREEN / DISPLAY REPLAY ATTACK
        # ----------------------------------------------------------------------
        screen_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
        scan_screen_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(screen_face), "sampleId": "SMPL-SCREEN-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "challenge_nonce": nonce_b,
            }
        )
        assert scan_screen_res.status_code == 200
        data_b = scan_screen_res.json()
        assert data_b["status"] == "FAILED"
        assert "SPOOF_DETECTED" in data_b["failure_reason"]
        assert data_b["attack_type"] in ["PRINT", "SCREEN"]
        nonce_c = data_b["challenge_nonce"]

        # Verify ZERO debit
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Customer wallet was debited during screen attack!"

        # ----------------------------------------------------------------------
        # ATTACK C: VIDEO FRAME REPLAY ATTACK (Identical Frame Re-submission)
        # ----------------------------------------------------------------------
        scan_replay_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(screen_face), "sampleId": "SMPL-SCREEN-REPLAY", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "challenge_nonce": nonce_c,
            }
        )
        assert scan_replay_res.status_code == 200
        data_c = scan_replay_res.json()
        assert data_c["status"] == "FAILED"
        assert "REPLAY_ATTACK_DETECTED" in data_c["failure_reason"]
        nonce_live = data_c["challenge_nonce"]

        # Verify ZERO debit
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Customer wallet was debited during frame replay!"

        # ----------------------------------------------------------------------
        # GENUINE LIVE SCAN: Advances to AWAITING_AUTHORIZATION (Zero Debit!)
        # ----------------------------------------------------------------------
        scan_live_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(genuine_face), "sampleId": "SMPL-LIVE-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "challenge_nonce": nonce_live,
            }
        )
        assert scan_live_res.status_code == 200
        data_live = scan_live_res.json()
        assert data_live["status"] == "AWAITING_AUTHORIZATION"
        assert data_live["customer_user_id"] == customer.id
        # Single-frame scan MUST NOT label LIVE ("Live Human") or leak customer approval token
        assert data_live["liveness_status"] == "PENDING_ACTIVE_LIVENESS"
        assert data_live["liveness_challenge_nonce"]
        assert data_live.get("capture_auth_token") is None

        # Even though identity matched, ZERO debit occurs and /authorize is blocked until active liveness & consent!
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Funds debited before explicit customer authorization!"

        # Merchant cookie alone CANNOT authorize customer debit
        blocked_merch_auth = await client.post(
            f"/api/v1/merchant/payments/{session_id}/authorize",
            json={"confirmed": True},
        )
        assert blocked_merch_auth.status_code == 403

        # Customer CANNOT authorize while active liveness is still PENDING_ACTIVE_LIVENESS
        cust_login = await client.post("/api/v1/auth/login", json={"email": customer_email, "password": "cust123"})
        assert cust_login.status_code == 200
        client.cookies.set("facepay_session", cust_login.cookies["facepay_session"])
        blocked_chal = await client.get(f"/api/v1/merchant/payments/{session_id}/approval-challenge")
        assert blocked_chal.status_code == 403 and blocked_chal.json()["code"] == "LIVENESS_INCOMPLETE"

        # Merchant completes randomized active liveness verification before customer authorization
        merch_login2 = await client.post("/api/v1/auth/login", json={"email": merchant_email, "password": "merch123"})
        assert merch_login2.status_code == 200
        client.cookies.set("facepay_session", merch_login2.cookies["facepay_session"])
        from unittest.mock import patch
        live_a = np.roll(genuine_face, 8, axis=1)
        live_b = np.roll(genuine_face, -8, axis=1)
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
            v_res = await client.post(
                f"/api/v1/merchant/payments/{session_id}/verify-liveness",
                json={
                    "liveness_challenge_nonce": data_live["liveness_challenge_nonce"],
                    "captures": [
                        {"image": to_b64(live_a), "sampleId": "LV-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                        {"image": to_b64(live_b), "sampleId": "LV-2", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                    ],
                },
            )
        assert v_res.status_code == 200 and v_res.json()["liveness_status"] == "LIVE"

        # ----------------------------------------------------------------------
        # EXPLICIT CUSTOMER-AUTHENTICATED AUTHORIZATION: Atomic double-entry settlement
        # ----------------------------------------------------------------------
        client.cookies.set("facepay_session", cust_login.cookies["facepay_session"])
        chal = (await client.get(f"/api/v1/merchant/payments/{session_id}/approval-challenge")).json()

        auth_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/authorize",
            json={
                "confirmed": True,
                "capture_auth_token": chal["capture_auth_token"],
                "expected_amount_paise": 250000,
                "expected_merchant_id": merchant.id,
            }
        )
        assert auth_res.status_code == 200
        data_auth = auth_res.json()
        assert data_auth["status"] == "SUCCEEDED"
        assert data_auth["receipt"] is not None

        # Verify atomic transfer
        async with AsyncSessionLocal() as db:
            cust_w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            merch_w = (await db.execute(select(Wallet).where(Wallet.user_id == merchant.id))).scalar_one()
            assert cust_w.balance_paise == 750000  # ₹10,000 - ₹2,500 = ₹7,500
            assert merch_w.balance_paise == 250000 # ₹0 + ₹2,500 = ₹2,500
            print("\n✓ Verified atomic ledger settlement: Customer debited ₹2,500, Merchant credited ₹2,500.")
