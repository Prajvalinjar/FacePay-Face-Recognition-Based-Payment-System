"""
PalmPass - Anatomical Palm Landmark & ROI Alignment Verification Script
======================================================================
Compares and validates ROI extraction across:
1. Dataset pre-extracted ROIs (SCUT_PV_v1 Subject 1100).
2. Synthetic camera captures with angular rotation and translation.
3. Distractor and edge cases: blank frames, textured walls, partial hands, multi-hands.
"""

import os
import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
import cv2
import numpy as np
from ml_engine.preprocessing.palm_roi import PalmROIExtractor, InputMode, ROIStatus


def create_synthetic_hand_frame(angle_deg: float = 0.0, shift_x: int = 0, shift_y: int = 0) -> np.ndarray:
    """Create a realistic synthetic hand silhouette on a background for alignment testing."""
    h, w = 480, 640
    img = np.full((h, w, 3), 40, dtype=np.uint8)  # Dark room background

    # Hand coordinates (wrist and palm and fingers)
    center = (w // 2 + shift_x, h // 2 + shift_y)
    
    # Draw palm circle
    hand_mask = np.zeros((h, w), dtype=np.uint8)
    cv2.circle(hand_mask, center, 75, 255, -1)
    
    # Draw 4 fingers pointing upwards
    finger_offsets = [-45, -15, 15, 45]
    for fo in finger_offsets:
        fx = center[0] + fo
        fy = center[1] - 110
        cv2.line(hand_mask, (center[0] + fo // 2, center[1] - 40), (fx, fy), 255, 30)

    # Draw wrist
    cv2.rectangle(hand_mask, (center[0] - 45, center[1] + 30), (center[0] + 45, center[1] + 160), 255, -1)

    # Rotate hand if requested
    if angle_deg != 0.0:
        M = cv2.getRotationMatrix2D(center, angle_deg, 1.0)
        hand_mask = cv2.warpAffine(hand_mask, M, (w, h))

    # Apply skin color to RGB
    ycrcb_hand = np.zeros((h, w, 3), dtype=np.uint8)
    ycrcb_hand[hand_mask > 0] = [160, 150, 105]  # Y=160, Cr=150, Cb=105
    bgr_hand = cv2.cvtColor(ycrcb_hand, cv2.COLOR_YCrCb2BGR)
    
    # Add subtle skin texture noise
    noise = np.random.normal(0, 5, (h, w, 3)).astype(np.int16)
    composite = np.clip(bgr_hand.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    composite[hand_mask == 0] = img[hand_mask == 0]
    return composite


def run_alignment_comparisons():
    print("=" * 78)
    print("PALMPASS V2: BIOMETRIC ANATOMICAL ALIGNMENT & ROI EXTRACTION VERIFICATION")
    print("=" * 78)

    extractor = PalmROIExtractor(target_size=(224, 224))
    test_cases = []

    # 1. SCUT_PV_v1 Pre-extracted Dataset Sample
    scut_path = "dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_1.jpg"
    if os.path.exists(scut_path):
        scut_img = cv2.imread(scut_path)
        roi_scut, status_scut, meta_scut = extractor.extract_aligned_roi_detailed(
            scut_img, mode=InputMode.PREEXTRACTED_ROI
        )
        test_cases.append(("SCUT Sample 1100_1 (Dataset ROI)", status_scut, roi_scut is not None, meta_scut))

    # 2. Synthetic Raw RGB Camera Frame: Aligned Upright (0°)
    hand_0 = create_synthetic_hand_frame(angle_deg=0.0)
    roi_0, status_0, meta_0 = extractor.extract_aligned_roi_detailed(hand_0, mode=InputMode.RAW_RGB)
    test_cases.append(("Raw RGB Hand (Upright 0°)", status_0, roi_0 is not None, meta_0))

    # 3. Synthetic Raw RGB Camera Frame: Tilted (+25°)
    hand_25 = create_synthetic_hand_frame(angle_deg=25.0, shift_x=20)
    roi_25, status_25, meta_25 = extractor.extract_aligned_roi_detailed(hand_25, mode=InputMode.RAW_RGB)
    test_cases.append(("Raw RGB Hand (Rotated +25°)", status_25, roi_25 is not None, meta_25))

    # 4. Blank / Textured Wall (Distractor: No Palm)
    wall = np.random.randint(90, 110, (480, 640, 3), dtype=np.uint8)
    wall = cv2.GaussianBlur(wall, (9, 9), 2.0)
    roi_wall, status_wall, meta_wall = extractor.extract_aligned_roi_detailed(wall, mode=InputMode.RAW_RGB)
    test_cases.append(("Textured Wall (Distractor)", status_wall, roi_wall is not None, meta_wall))

    # 5. Multiple Hands in Single Frame
    h1 = create_synthetic_hand_frame(angle_deg=-10.0, shift_x=-150)
    h2 = create_synthetic_hand_frame(angle_deg=10.0, shift_x=150)
    multi = np.maximum(h1, h2)
    roi_multi, status_multi, meta_multi = extractor.extract_aligned_roi_detailed(multi, mode=InputMode.RAW_RGB)
    test_cases.append(("Multiple Hands in Frame", status_multi, roi_multi is not None, meta_multi))

    # Print Table
    print(f"{'Test Scenario':<30} | {'Status':<18} | {'ROI OK':<8} | {'Metrics / Angle'}")
    print("-" * 78)
    for name, status, ok, meta in test_cases:
        angle = meta.get("rotation_angle_deg", "N/A")
        radius = meta.get("inscribed_radius", "N/A")
        blur = meta.get("blur_laplacian_var", "N/A")
        print(f"{name:<30} | {status:<18} | {str(ok):<8} | Angle: {angle}°, R: {radius}px, Blur: {blur}")
    print("=" * 78)


if __name__ == "__main__":
    run_alignment_comparisons()
