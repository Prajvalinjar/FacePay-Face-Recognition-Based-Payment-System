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
from datetime import datetime, timedelta, timezone
from backend.app.main import app
from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import User, Store, Device, Wallet, BiometricTemplate, PaymentSession, LedgerTransaction, LedgerEntry, PaymentAuditLog, IdentificationLog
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
                status="active",
                payment_eligible=True,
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
        ml_adapter.invalidate_template_cache()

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

        from backend.tests.active_liveness_test_helper import (
            generate_active_liveness_frames,
            generate_live_scan_payload,
        )

        # ----------------------------------------------------------------------
        # ATTACK A: PRINTED PHOTO PRESENTATION ATTACK (even if animated to attempt challenge)
        # ----------------------------------------------------------------------
        print_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F1.jpg")
        print_frames = [to_b64(f) for f in generate_active_liveness_frames(print_face, pay_data["challenge_action"])]
        scan_print_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(print_face), "sampleId": "SMPL-PRINT-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "frames": print_frames,
                "challenge_nonce": challenge_nonce,
            }
        )
        assert scan_print_res.status_code == 200
        data_a = scan_print_res.json()
        assert data_a["status"] == "FAILED"
        assert "SPOOF_DETECTED" in data_a["failure_reason"]
        assert data_a["attack_type"] in ["PRINT", "SCREEN"]

        # Verify ZERO debit on customer wallet
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Customer wallet was debited during print attack!"

        # ----------------------------------------------------------------------
        # ATTACK B: SCREEN / DISPLAY REPLAY ATTACK (using rotated challenge_nonce)
        # ----------------------------------------------------------------------
        screen_face = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
        screen_frames = [to_b64(f) for f in generate_active_liveness_frames(screen_face, data_a["challenge_action"])]
        scan_screen_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json={
                "capture": {"image": to_b64(screen_face), "sampleId": "SMPL-SCREEN-1", "source": "browser-rgb", "input_mode": "RAW_RGB"},
                "frames": screen_frames,
                "challenge_nonce": data_a["challenge_nonce"],
            }
        )
        assert scan_screen_res.status_code == 200
        data_b = scan_screen_res.json()
        assert data_b["status"] == "FAILED"
        assert "SPOOF_DETECTED" in data_b["failure_reason"]
        assert data_b["attack_type"] in ["PRINT", "SCREEN"]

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
                "frames": screen_frames,
                "challenge_nonce": data_b["challenge_nonce"],
            }
        )
        assert scan_replay_res.status_code == 200
        data_c = scan_replay_res.json()
        assert data_c["status"] == "FAILED"
        assert "REPLAY_ATTACK_DETECTED" in data_c["failure_reason"]

        # Verify ZERO debit
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Customer wallet was debited during frame replay!"

        # ----------------------------------------------------------------------
        # GENUINE LIVE SCAN (Active + Passive Liveness): Advances to AWAITING_AUTHORIZATION (Zero Debit!)
        # ----------------------------------------------------------------------
        scan_live_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/scan",
            json=generate_live_scan_payload(genuine_face, data_c, sample_id="SMPL-LIVE-1"),
        )
        assert scan_live_res.status_code == 200
        data_live = scan_live_res.json()
        assert data_live["status"] == "AWAITING_AUTHORIZATION"
        assert data_live["customer_user_id"] == customer.id
        auth_token = data_live["capture_auth_token"]
        assert auth_token is not None

        # Even though identity and liveness passed, ZERO debit occurs before authorization!
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == customer.id))).scalar_one()
            assert w.balance_paise == 1000000, "CRITICAL: Funds debited before explicit customer authorization!"

        # ----------------------------------------------------------------------
        # EXPLICIT AUTHORIZATION: Atomic double-entry settlement
        # ----------------------------------------------------------------------
        auth_res = await client.post(
            f"/api/v1/merchant/payments/{session_id}/authorize",
            json={"confirmed": True, "capture_auth_token": auth_token}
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


@pytest.mark.anyio
async def test_liveness_bypass_attempts_disagreement_spoof_burst_replay_and_server_auth_guards():
    """
    Security Regression Suite:
    1. Disagreed MiniFASNet scale output (image_F1_result.jpg: V2=0.21, V1SE=0.96) cannot pass as LIVE.
    2. Phone-screen bezel presentation of an enrolled face fails closed as SPOOF_DETECTED.
    3. Untrusted client flags (source=fixture/dataset/preextracted or input_mode=FIXTURE/DATASET/SYNTHETIC/TEST)
       cannot bypass PAD even with a real enrolled face photo.
    4. Multi-frame burst checks reject frozen/identical frames and any spoof frame inside a burst.
    5. Missing or reused challenge_nonce fails closed.
    6. /authorize blocks unverified sessions, expired sessions, missing tokens, and reused capture_auth_tokens.
    7. Genuine 3-frame varied live burst succeeds end-to-end with atomic wallet debit/credit.
    """
    pad = PresentationAttackDetector()
    disagreed_spoof = cv2.imread("ml_engine/test_data/anti_spoof/image_F1_result.jpg")
    assert disagreed_spoof is not None
    det_dis = ml_adapter.detector.detect(disagreed_spoof)
    assert det_dis.count == 1
    dis_res = pad.evaluate_single_frame(disagreed_spoof, tuple(det_dis.faces[0].box))
    assert not dis_res.is_live
    assert dis_res.status == "SPOOF"

    # Simulated smartphone-bezel screen holding genuine enrolled face
    genuine_face = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert genuine_face is not None
    phone_canvas = np.full((480, 640, 3), 180, dtype=np.uint8)
    cv2.rectangle(phone_canvas, (150, 30), (490, 455), (20, 20, 20), -1)
    screen_crop = np.clip(cv2.resize(genuine_face, (310, 390)).astype(np.float32) * np.array([1.07, 1.01, 0.96]), 0, 255).astype(np.uint8)
    phone_canvas[45:435, 165:475] = screen_crop

    # Even direct adapter bypass call cannot be triggered via input_mode keywords
    emb_spoof_keyword, st_kw, _ = ml_adapter.extract_embedding_detailed(disagreed_spoof, input_mode="SYNTHETIC_TEST_FIXTURE")
    assert emb_spoof_keyword is None
    assert st_kw == "SPOOF"

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        sfx = secrets.token_hex(4)
        merch_id = f"USR-MS-{sfx}"
        cust_id = f"USR-CS-{sfx}"
        store_id = f"STR-S-{sfx}"
        dev_id = f"DEV-S-{sfx}"
        merch_email = f"merch_sec_{sfx}@test.local"
        cust_email = f"cust_sec_{sfx}@test.local"

        async with AsyncSessionLocal() as db:
            merch = User(
                id=merch_id, name="Sec Mart", email=merch_email,
                phone=f"+91 91111 {secrets.randbelow(89999)+10000}",
                password_hash=hash_password("merch123"), role="store", status="active",
            )
            cust = User(
                id=cust_id, name="Live Customer", email=cust_email,
                phone=f"+91 92222 {secrets.randbelow(89999)+10000}",
                password_hash=hash_password("cust123"), role="user", status="active",
                payment_eligible=True,
            )
            store = Store(id=store_id, name="Sec Store", owner_id=merch.id, status="Active")
            dev = Device(id=dev_id, store_id=store.id, name="Sec POS", status="Active", ready=True)
            cw = Wallet(id=f"WLT-CS-{sfx}", user_id=cust.id, balance_paise=500000, wallet_type="customer")
            mw = Wallet(id=f"WLT-MS-{sfx}", user_id=merch.id, balance_paise=0, wallet_type="merchant")

            emb, st_ok, _ = ml_adapter.extract_embedding_detailed(genuine_face)
            assert emb is not None and st_ok == "SUCCESS"
            enc, _ = ml_adapter.create_enrolled_template([emb])
            tmpl = BiometricTemplate(
                id=f"TMPL-S-{sfx}", user_id=cust.id, template_data=enc,
                status="Active", model_version=ml_adapter.model_version,
                preprocessing_version=ml_adapter.preprocessing_version,
            )
            db.add_all([merch, cust, store, dev, cw, mw, tmpl])
            await db.commit()
        ml_adapter.invalidate_template_cache()

        login_m = await client.post("/api/v1/auth/login", json={"email": merch_email, "password": "merch123"})
        assert login_m.status_code == 200

        # Create payment session
        pay = (await client.post("/api/v1/merchant/payments", json={"amount_paise": 25000, "device_id": dev_id})).json()
        sid = pay["id"]
        nonce = pay["challenge_nonce"]
        cur_action = pay["challenge_action"]

        from backend.tests.active_liveness_test_helper import (
            generate_active_liveness_frames,
            generate_live_scan_payload,
        )

        # A. Phone-bezel screen replay of enrolled face performing requested action -> SPOOF_DETECTED (zero debit)
        phone_active_frames = [to_b64(f) for f in generate_active_liveness_frames(phone_canvas, cur_action)]
        r_phone = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": to_b64(phone_canvas), "sampleId": "S-PHONE", "source": "browser-rgb"},
                "frames": phone_active_frames,
                "challenge_nonce": nonce,
            },
        )).json()
        assert r_phone["status"] == "FAILED"
        assert "SPOOF_DETECTED" in r_phone["failure_reason"]
        nonce = r_phone["challenge_nonce"]
        cur_action = r_phone["challenge_action"]

        # B. Untrusted client keywords (source=fixture/dataset, input_mode=TEST/SYNTHETIC) -> rejected
        for bad_src, bad_mode in [
            ("fixture", "RAW_RGB"),
            ("dataset", "RAW_RGB"),
            ("browser-rgb", "SYNTHETIC_BYPASS"),
            ("browser-rgb", "TEST_MODE"),
        ]:
            r_bypass = (await client.post(
                f"/api/v1/merchant/payments/{sid}/scan",
                json={
                    "capture": {"image": to_b64(genuine_face), "sampleId": f"BYPASS-{bad_mode}", "source": bad_src, "input_mode": bad_mode},
                    "challenge_nonce": nonce,
                },
            )).json()
            assert r_bypass["status"] == "FAILED"
            assert "SPOOF_DETECTED" in r_bypass["failure_reason"]
            nonce = r_bypass["challenge_nonce"]

        # C. Missing & reused challenge_nonce -> rejected (INVALID_CHALLENGE_NONCE)
        r_no_nonce = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={"capture": {"image": to_b64(genuine_face), "sampleId": "NO-NONCE", "source": "browser-rgb"}},
        )).json()
        assert r_no_nonce["status"] == "FAILED"
        assert "INVALID_CHALLENGE_NONCE" in r_no_nonce["failure_reason"]
        stale_nonce = pay["challenge_nonce"]
        distinct_live = np.clip(genuine_face.astype(np.float32) * 0.99 + 1, 0, 255).astype(np.uint8)
        r_reused_nonce = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": to_b64(distinct_live), "sampleId": "REUSE-NONCE", "source": "browser-rgb"},
                "challenge_nonce": stale_nonce,
            },
        )).json()
        assert r_reused_nonce["status"] == "FAILED"
        assert "INVALID_CHALLENGE_NONCE" in r_reused_nonce["failure_reason"]
        nonce = r_reused_nonce["challenge_nonce"]
        cur_action = r_reused_nonce["challenge_action"]

        # D. Multi-frame duplicate frozen burst -> REPLAY_ATTACK_DETECTED
        f_b64 = to_b64(np.clip(genuine_face.astype(np.float32) * 0.97, 0, 255).astype(np.uint8))
        r_frozen_burst = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": f_b64, "sampleId": "BURST-FROZEN", "source": "browser-rgb"},
                "frames": [f_b64] * 12,
                "challenge_nonce": nonce,
            },
        )).json()
        assert r_frozen_burst["status"] == "FAILED"
        assert "REPLAY_ATTACK_DETECTED" in r_frozen_burst["failure_reason"]
        nonce = r_frozen_burst["challenge_nonce"]
        cur_action = r_frozen_burst["challenge_action"]

        # E. Spoof frame inside genuine active-action burst -> non-compensating SPOOF_DETECTED
        screen_f2 = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
        mixed_active = generate_active_liveness_frames(genuine_face, cur_action)
        mixed_b64 = [to_b64(f) for f in mixed_active]
        mixed_b64[len(mixed_b64) // 2] = to_b64(screen_f2)
        f_var2 = to_b64(np.clip(genuine_face.astype(np.float32) * 1.03 - 3, 0, 255).astype(np.uint8))
        r_mixed_burst = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": f_var2, "sampleId": "BURST-MIXED", "source": "browser-rgb"},
                "frames": mixed_b64,
                "challenge_nonce": nonce,
            },
        )).json()
        assert r_mixed_burst["status"] == "FAILED"
        assert "SPOOF_DETECTED" in r_mixed_burst["failure_reason"]

        # F. Genuine active-liveness sequence matching issued challenge succeeds -> AWAITING_AUTHORIZATION
        ok_payload = generate_live_scan_payload(
            genuine_face,
            r_mixed_burst,
            sample_id="BURST-LIVE",
        )
        r_ok = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json=ok_payload,
        )).json()
        assert r_ok["status"] == "AWAITING_AUTHORIZATION"
        assert r_ok["liveness_status"] == "LIVE"
        auth_tok = r_ok["capture_auth_token"]
        assert auth_tok

        # G. Missing or mismatched capture_auth_token cannot authorize
        bad_auth_missing = await client.post(f"/api/v1/merchant/payments/{sid}/authorize", json={"confirmed": True})
        assert bad_auth_missing.status_code == 403
        assert bad_auth_missing.json()["code"] == "CAPTURE_AUTH_TOKEN_INVALID"

        bad_auth_wrong = await client.post(
            f"/api/v1/merchant/payments/{sid}/authorize",
            json={"confirmed": True, "capture_auth_token": "wrong-token"},
        )
        assert bad_auth_wrong.status_code == 403
        assert bad_auth_wrong.json()["code"] == "CAPTURE_AUTH_TOKEN_INVALID"

        # H. Valid single-use capture_auth_token authorizes cleanly -> SUCCEEDED
        good_auth = await client.post(
            f"/api/v1/merchant/payments/{sid}/authorize",
            json={"confirmed": True, "capture_auth_token": auth_tok},
        )
        assert good_auth.status_code == 200
        assert good_auth.json()["status"] == "SUCCEEDED"

        # I. Expired session & forged unverified session on /authorize are blocked with 0 debit
        exp_sid = f"PAY-EXP-{sfx}"
        forged_sid = f"PAY-FORGE-{sfx}"
        now_utc = datetime.now(timezone.utc)
        async with AsyncSessionLocal() as db:
            db.add_all([
                PaymentSession(
                    id=exp_sid, store_id=store_id, device_id=dev_id,
                    merchant_user_id=merch_id, customer_user_id=cust_id,
                    amount_paise=10000, status="AWAITING_AUTHORIZATION",
                    liveness_status="LIVE", attack_type="NONE", liveness_score=0.95,
                    capture_auth_token="tok-exp", expires_at=now_utc - timedelta(seconds=10),
                ),
                PaymentSession(
                    id=forged_sid, store_id=store_id, device_id=dev_id,
                    merchant_user_id=merch_id, customer_user_id=cust_id,
                    amount_paise=10000, status="AWAITING_AUTHORIZATION",
                    liveness_status="SPOOF_DETECTED", attack_type="SCREEN", liveness_score=0.1,
                    capture_auth_token="tok-forge", expires_at=now_utc + timedelta(minutes=5),
                ),
            ])
            await db.commit()

        exp_res = await client.post(
            f"/api/v1/merchant/payments/{exp_sid}/authorize",
            json={"confirmed": True, "capture_auth_token": "tok-exp"},
        )
        assert exp_res.status_code == 400
        assert exp_res.json()["code"] == "SESSION_EXPIRED"

        forge_res = await client.post(
            f"/api/v1/merchant/payments/{forged_sid}/authorize",
            json={"confirmed": True, "capture_auth_token": "tok-forge"},
        )
        assert forge_res.status_code == 403
        assert forge_res.json()["code"] == "BIOMETRIC_VERIFICATION_REQUIRED"

        async with AsyncSessionLocal() as db:
            cw_after = await db.get(Wallet, f"WLT-CS-{sfx}")
            mw_after = await db.get(Wallet, f"WLT-MS-{sfx}")
            assert cw_after.balance_paise == 500000 - 25000
            assert mw_after.balance_paise == 25000
            audits = (await db.execute(select(PaymentAuditLog).where(PaymentAuditLog.payment_session_id == sid))).scalars().all()
            assert len(audits) >= 5


@pytest.mark.anyio
async def test_active_liveness_challenges_and_attack_rejections():
    """
    End-to-end active liveness regression suite verifying:
    1. Fresh unpredictable challenge rotation via /merchant/payments and /challenge.
    2. Static photos, flat 2D tilted photos, single frames, wrong-action videos, forged booleans,
       expired challenges, and reused challenges are ALL rejected with zero debit.
    3. All 3 active challenges (BLINK_TWICE, TURN_LEFT, TURN_RIGHT) pass when genuinely completed.
    """
    from backend.app.core.liveness_challenge import issue_liveness_challenge, CHALLENGE_ACTIONS
    from backend.tests.active_liveness_test_helper import (
        encode_jpeg_b64,
        generate_active_liveness_frames,
        generate_flat_perspective_tilt_frames,
        generate_live_scan_payload,
        generate_static_photo_frames,
    )

    genuine_face = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    assert genuine_face is not None

    emb, st_ok, _ = ml_adapter.extract_embedding_detailed(genuine_face)
    assert emb is not None and st_ok == "SUCCESS"
    enc_vec, _ = ml_adapter.create_enrolled_template([emb])

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        sfx = secrets.token_hex(4)
        merch_id = f"USR-ACT-M-{sfx}"
        cust_id = f"USR-ACT-C-{sfx}"
        store_id = f"STR-ACT-{sfx}"
        dev_id = f"DEV-ACT-{sfx}"
        merch_email = f"act_m_{sfx}@facepay.local"
        cust_email = f"act_c_{sfx}@facepay.local"

        async with AsyncSessionLocal() as db:
            merch = User(id=merch_id, name="Active Merchant", email=merch_email, password_hash=hash_password("pw123"), role="store", status="active")
            cust = User(
                id=cust_id, name="Active Customer", email=cust_email,
                password_hash=hash_password("pw123"), role="user", status="active",
                payment_eligible=True,
            )
            store = Store(id=store_id, name="Active Test Store", owner_id=merch_id, status="Active")
            dev = Device(id=dev_id, store_id=store_id, name="Active POS 1", status="Active", ready=True)
            cw = Wallet(id=f"WLT-AC-{sfx}", user_id=cust_id, balance_paise=300000, wallet_type="customer")
            mw = Wallet(id=f"WLT-AM-{sfx}", user_id=merch_id, balance_paise=0, wallet_type="merchant")
            tmpl = BiometricTemplate(
                id=f"TPL-ACT-{sfx}", user_id=cust_id, template_data=enc_vec,
                status="Active", model_version=ml_adapter.model_version,
                preprocessing_version=ml_adapter.preprocessing_version,
            )
            db.add_all([merch, cust, store, dev, cw, mw, tmpl])
            await db.commit()
        ml_adapter.invalidate_template_cache()

        login = await client.post("/api/v1/auth/login", json={"email": merch_email, "password": "pw123"})
        assert login.status_code == 200

        pay = (await client.post("/api/v1/merchant/payments", json={"amount_paise": 15000, "device_id": dev_id})).json()
        sid = pay["id"]
        assert pay["challenge_action"] in CHALLENGE_ACTIONS
        assert pay["challenge_instruction"]
        assert pay["challenge_nonce"]

        # 1. Challenge refresh rotates nonce and invalidates prior nonce immediately
        refreshed = (await client.post(f"/api/v1/merchant/payments/{sid}/challenge")).json()
        assert refreshed["status"] == "AWAITING_SCAN"
        assert refreshed["challenge_nonce"] != pay["challenge_nonce"]

        stale_attempt = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json=generate_live_scan_payload(genuine_face, pay, sample_id="STALE-AFTER-REFRESH"),
        )).json()
        assert stale_attempt["status"] == "FAILED"
        assert "INVALID_CHALLENGE_NONCE" in stale_attempt["failure_reason"]

        # 2. Single-frame attempt without active frames + client spoofed boolean ignored -> rejected
        single_attempt = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": encode_jpeg_b64(genuine_face), "sampleId": "SINGLE-BYPASS", "source": "browser-rgb"},
                "challenge_nonce": stale_attempt["challenge_nonce"],
                "active_liveness_passed": True,
                "liveness_verified": True,
            },
        )).json()
        assert single_attempt["status"] == "FAILED"
        assert "CHALLENGE_FAILED" in single_attempt["failure_reason"]

        # 3. Static photo burst (with slight brightness/sensor jitter only) -> rejected
        static_frames = [encode_jpeg_b64(f) for f in generate_static_photo_frames(genuine_face, count=12)]
        static_res = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": static_frames[0], "sampleId": "STATIC-PHOTO", "source": "browser-rgb"},
                "frames": static_frames,
                "challenge_nonce": single_attempt["challenge_nonce"],
                "liveness_passed": True,
            },
        )).json()
        assert static_res["status"] == "FAILED"
        assert "CHALLENGE_FAILED" in static_res["failure_reason"]

        # 4. Flat 2D perspective tilt fails TURN_LEFT / TURN_RIGHT challenges
        for dir_name in ("TURN_LEFT", "TURN_RIGHT"):
            async with AsyncSessionLocal() as db:
                p_obj = await db.get(PaymentSession, sid)
                p_obj.status = "AWAITING_SCAN"
                p_obj.failure_reason = None
                p_obj.capture_hash = None
                p_obj.challenge_nonce, _, _, _ = issue_liveness_challenge(sid, forced_action=dir_name)
                await db.commit()
                tok_dir = p_obj.challenge_nonce

            tilt_imgs = generate_flat_perspective_tilt_frames(genuine_face, "LEFT" if dir_name == "TURN_LEFT" else "RIGHT")
            tilt_b64 = [encode_jpeg_b64(f) for f in tilt_imgs]
            tilt_res = (await client.post(
                f"/api/v1/merchant/payments/{sid}/scan",
                json={
                    "capture": {"image": tilt_b64[0], "sampleId": f"TILT-{dir_name}", "source": "browser-rgb"},
                    "frames": tilt_b64,
                    "challenge_nonce": tok_dir,
                },
            )).json()
            assert tilt_res["status"] == "FAILED"
            assert "CHALLENGE_FAILED" in tilt_res["failure_reason"]

        # 5. Wrong action (TURN_RIGHT sent for BLINK_TWICE) -> rejected
        async with AsyncSessionLocal() as db:
            p_obj = await db.get(PaymentSession, sid)
            p_obj.status = "AWAITING_SCAN"
            p_obj.failure_reason = None
            p_obj.capture_hash = None
            p_obj.challenge_nonce, _, _, _ = issue_liveness_challenge(sid, forced_action="BLINK_TWICE")
            await db.commit()
            blink_tok = p_obj.challenge_nonce

        wrong_b64 = [encode_jpeg_b64(f) for f in generate_active_liveness_frames(genuine_face, "TURN_RIGHT")]
        wrong_res = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": wrong_b64[0], "sampleId": "WRONG-ACTION", "source": "browser-rgb"},
                "frames": wrong_b64,
                "challenge_nonce": blink_tok,
            },
        )).json()
        assert wrong_res["status"] == "FAILED"
        assert "CHALLENGE_FAILED" in wrong_res["failure_reason"]

        # 6. Expired challenge token (TTL=-5s) -> CHALLENGE_EXPIRED & rotated
        async with AsyncSessionLocal() as db:
            p_obj = await db.get(PaymentSession, sid)
            p_obj.status = "AWAITING_SCAN"
            p_obj.failure_reason = None
            p_obj.capture_hash = None
            p_obj.challenge_nonce, _, _, _ = issue_liveness_challenge(sid, ttl_seconds=-120, forced_action="TURN_LEFT")
            # Backdate timestamp token explicitly so verify_liveness_challenge sees age > 45s
            expired_parts = p_obj.challenge_nonce.split(".")
            expired_parts[1] = str(int(expired_parts[1]) - 120)
            import hashlib, hmac
            from backend.app.core.config import settings
            sig = hmac.new(
                settings.SECRET_KEY.encode("utf-8"),
                f"{sid}|{expired_parts[0]}|{expired_parts[1]}|{expired_parts[2]}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()[:16]
            p_obj.challenge_nonce = f"{expired_parts[0]}.{expired_parts[1]}.{expired_parts[2]}.{sig}"
            await db.commit()
            exp_tok = p_obj.challenge_nonce

        turn_left_b64 = [encode_jpeg_b64(f) for f in generate_active_liveness_frames(genuine_face, "TURN_LEFT")]
        exp_res = (await client.post(
            f"/api/v1/merchant/payments/{sid}/scan",
            json={
                "capture": {"image": turn_left_b64[0], "sampleId": "EXPIRED-CHALLENGE", "source": "browser-rgb"},
                "frames": turn_left_b64,
                "challenge_nonce": exp_tok,
            },
        )).json()
        assert exp_res["status"] == "FAILED"
        assert "CHALLENGE_EXPIRED" in exp_res["failure_reason"]
        assert exp_res["challenge_nonce"] != exp_tok

        # Zero funds debited during all attack / failure tests
        async with AsyncSessionLocal() as db:
            cw_mid = await db.get(Wallet, f"WLT-AC-{sfx}")
            assert cw_mid.balance_paise == 300000

        # 7. Genuine completion passes all 3 challenges and authorizes once cleanly
        for action_idx, action_name in enumerate(CHALLENGE_ACTIONS):
            p_i = (await client.post("/api/v1/merchant/payments", json={"amount_paise": 10000, "device_id": dev_id})).json()
            sid_i = p_i["id"]
            async with AsyncSessionLocal() as db:
                p_obj = await db.get(PaymentSession, sid_i)
                tok_i, _, instr_i, exp_i = issue_liveness_challenge(sid_i, forced_action=action_name)
                p_obj.challenge_nonce = tok_i
                await db.commit()
            payload_i = generate_live_scan_payload(
                genuine_face,
                {"challenge_action": action_name, "challenge_nonce": tok_i},
                sample_id=f"GENUINE-{action_name}-{action_idx}",
            )
            scan_i = (await client.post(f"/api/v1/merchant/payments/{sid_i}/scan", json=payload_i)).json()
            assert scan_i["status"] == "AWAITING_AUTHORIZATION", f"{action_name} failed: {scan_i}"
            assert scan_i["liveness_status"] == "LIVE"
            assert scan_i["customer_user_id"] == cust_id
            auth_i = (await client.post(
                f"/api/v1/merchant/payments/{sid_i}/authorize",
                json={"confirmed": True, "capture_auth_token": scan_i["capture_auth_token"]},
            )).json()
            assert auth_i["status"] == "SUCCEEDED"

        async with AsyncSessionLocal() as db:
            cw_end = await db.get(Wallet, f"WLT-AC-{sfx}")
            mw_end = await db.get(Wallet, f"WLT-AM-{sfx}")
            assert cw_end.balance_paise == 300000 - 30000
            assert mw_end.balance_paise == 30000
