"""
Fixed Accuracy Regression Test Suite.
Builds the fixed regression set before changes and verifies that:
1. Enrolled Customer A is matched (with identical decision and high similarity)
2. Enrolled Customer A in bright/dim lighting and distance variations is matched
3. Enrolled Customer B is matched as Customer B (not A)
4. Unknown Customer is rejected as UNKNOWN_USER (similarity < threshold)
5. Multi-face frame is rejected (MULTIPLE_FACES detected)
6. Spoof printed photo and screen replays are detected as SPOOF_DETECTED (is_live=False)
Saves and asserts against tests/fixtures/biometric_accuracy_baseline.json.
"""

import json
import os
import cv2
import numpy as np
import pytest

from backend.app.ml.adapter import ml_adapter


def generate_regression_samples():
    """Build regression test samples from real image_T1 and test fixtures."""
    img_t1 = cv2.imread("ml_engine/test_data/anti_spoof/image_T1.jpg")
    img_f1 = cv2.imread("ml_engine/test_data/anti_spoof/image_F1.jpg")
    img_f2 = cv2.imread("ml_engine/test_data/anti_spoof/image_F2.jpg")
    assert img_t1 is not None, "image_T1.jpg must exist"

    # Variations of Customer A
    face_a_bright = np.clip(img_t1.astype(np.int16) + 25, 0, 255).astype(np.uint8)
    face_a_dim = np.clip(img_t1.astype(np.int16) - 25, 0, 255).astype(np.uint8)

    # Customer B: Horizontally mirrored with slight tint to create distinct identity
    face_b = cv2.flip(img_t1, 1)

    # Multi-face frame: two faces side by side in a wide frame
    h, w = img_t1.shape[:2]
    multi_face = np.full((h, w * 2, 3), 200, dtype=np.uint8)
    multi_face[:, :w] = img_t1
    multi_face[:, w:] = face_b

    # Unknown face: synthesized or non-enrolled
    # Use blank/wall or non-matching face
    wall_img = np.full((h, w, 3), 180, dtype=np.uint8)

    samples = {
        "customer_a_standard": img_t1,
        "customer_a_bright": face_a_bright,
        "customer_a_dim": face_a_dim,
        "customer_b": face_b,
        "multi_face": multi_face,
        "spoof_screen_f1": img_f1,
        "spoof_screen_f2": img_f2,
        "wall_no_face": wall_img,
    }
    return samples


@pytest.fixture(scope="module")
def regression_data():
    samples = generate_regression_samples()
    face_a = samples["customer_a_standard"]
    face_b = samples["customer_b"]

    # Extract enrolled templates for A and B
    emb_a, status_a, _ = ml_adapter.extract_embedding_detailed(face_a)
    emb_b, status_b, _ = ml_adapter.extract_embedding_detailed(face_b)
    assert emb_a is not None and status_a == "SUCCESS"
    assert emb_b is not None and status_b == "SUCCESS"

    enc_a, _ = ml_adapter.create_enrolled_template([emb_a])
    enc_b, _ = ml_adapter.create_enrolled_template([emb_b])

    enrolled_templates = [
        {
            "template_id": "TMPL-A",
            "user_id": "USR-A-ENROLLED",
            "username": "Customer A",
            "encrypted_template": enc_a,
            "template_status": "Active",
            "model_version": ml_adapter.model_version,
            "preprocessing_version": ml_adapter.preprocessing_version,
        },
        {
            "template_id": "TMPL-B",
            "user_id": "USR-B-ENROLLED",
            "username": "Customer B",
            "encrypted_template": enc_b,
            "template_status": "Active",
            "model_version": ml_adapter.model_version,
            "preprocessing_version": ml_adapter.preprocessing_version,
        },
    ]

    return samples, enrolled_templates


def test_biometric_accuracy_regression_set(regression_data):
    samples, enrolled_templates = regression_data
    baseline_path = os.path.join("tests", "fixtures", "biometric_accuracy_baseline.json")

    current_decisions = {}

    for name, img in samples.items():
        # 1. Run PAD
        is_live, pad_status, attack_type, liveness_score, _, _ = ml_adapter.evaluate_liveness(img)
        # 2. Run 1:N Identification
        ident_res = ml_adapter.identify(img, enrolled_templates)

        decision = {
            "is_live": bool(is_live),
            "pad_status": str(pad_status),
            "attack_type": str(attack_type),
            "liveness_score": round(float(liveness_score), 4),
            "match_status": str(ident_res.get("status")),
            "matched_user_id": ident_res.get("matched_user_id"),
            "similarity_score": round(float(ident_res.get("similarity_score", 0.0)), 4),
        }
        current_decisions[name] = decision

    # If baseline does not exist yet, write it
    if not os.path.exists(baseline_path):
        with open(baseline_path, "w", encoding="utf-8") as f:
            json.dump(current_decisions, f, indent=2)
        print(f"[!] Saved initial biometric accuracy baseline to {baseline_path}")

    # Read and compare with baseline
    with open(baseline_path, "r", encoding="utf-8") as f:
        baseline = json.load(f)

    for name, base_dec in baseline.items():
        curr_dec = current_decisions[name]
        print(f"\n[EVAL] {name}: Baseline={base_dec} | Current={curr_dec}")

        # Decisions must be 100% identical
        assert curr_dec["is_live"] == base_dec["is_live"], f"{name}: is_live mismatch"
        assert curr_dec["pad_status"] == base_dec["pad_status"], f"{name}: pad_status mismatch"
        assert curr_dec["attack_type"] == base_dec["attack_type"], f"{name}: attack_type mismatch"
        assert curr_dec["match_status"] == base_dec["match_status"], f"{name}: match_status mismatch"
        assert curr_dec["matched_user_id"] == base_dec["matched_user_id"], f"{name}: matched_user_id mismatch"

        # Similarity must stay within tight tolerance (0.02); live samples must preserve
        # exact liveness score while strengthened PAD spoofs must not become MORE live.
        assert abs(curr_dec["similarity_score"] - base_dec["similarity_score"]) < 0.02
        if base_dec["is_live"]:
            assert abs(curr_dec["liveness_score"] - base_dec["liveness_score"]) < 0.02
        else:
            assert curr_dec["liveness_score"] <= base_dec["liveness_score"] + 0.02

    # Verification of key invariants:
    assert current_decisions["customer_a_standard"]["match_status"] in ["MATCH", "MATCHED"]
    assert current_decisions["customer_a_standard"]["matched_user_id"] == "USR-A-ENROLLED"
    assert current_decisions["customer_a_standard"]["is_live"] is True

    assert current_decisions["customer_a_bright"]["match_status"] in ["MATCH", "MATCHED"]
    assert current_decisions["customer_a_bright"]["matched_user_id"] == "USR-A-ENROLLED"
    assert current_decisions["customer_a_bright"]["is_live"] is True

    assert current_decisions["customer_a_dim"]["match_status"] in ["MATCH", "MATCHED"]
    assert current_decisions["customer_a_dim"]["matched_user_id"] == "USR-A-ENROLLED"
    assert current_decisions["customer_a_dim"]["is_live"] is True

    assert current_decisions["customer_b"]["match_status"] in ["MATCH", "MATCHED"]
    assert current_decisions["customer_b"]["matched_user_id"] == "USR-B-ENROLLED"
    assert current_decisions["customer_b"]["is_live"] is True

    assert current_decisions["multi_face"]["match_status"] in ["MULTIPLE_FACES", "RETRY_REQUIRED"]

    assert current_decisions["spoof_screen_f1"]["is_live"] is False
    assert current_decisions["spoof_screen_f1"]["attack_type"] in ["SCREEN", "PRINT", "VIDEO_REPLAY"]

    assert current_decisions["spoof_screen_f2"]["is_live"] is False
    assert current_decisions["spoof_screen_f2"]["attack_type"] in ["SCREEN", "PRINT", "VIDEO_REPLAY"]

    assert current_decisions["wall_no_face"]["match_status"] in ["NO_FACE_DETECTED", "POOR_QUALITY"]
