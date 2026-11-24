"""
PalmPass - Palm Image Validation & Quality Guard
================================================
Validates biometric input images BEFORE feature extraction and template matching.
Rejects non-palm images, faces, walls, ceilings, blurry frames, and out-of-spec captures.

SCIENTIFIC & ACADEMIC LIMITATION NOTICE:
----------------------------------------
This validation module employs classical computer vision heuristics:
- YCrCb / HSV chromaticity skin-tissue segmentation in central ROI
- Spatial gradient density (Canny edge thresholds) to reject flat walls and ceilings
- Bilateral dark feature symmetry analysis to reject frontal facial structures
- Variance of the Laplacian to reject out-of-focus and blurred frames
- Foreground tissue reflection checks for monochrome NIR datasets (SCUT_PV_v1)
- Hand geometry and aspect-ratio validation (rejecting fingers-only and closed fists)
- Dorsal vs palmar anatomical classification (knuckle wrinkles, fingernail arcs, glabrous skin photometrics)

This module prevents obvious non-palm images and corrupted frames from polluting the
matching engine. It does NOT substitute for certified active presentation attack detection (PAD).
"""

from enum import Enum
from typing import Any, Dict, Optional, Tuple
import cv2
import numpy as np


class ValidityStatus(str, Enum):
    VALID_PALM = "VALID_PALM"
    NO_HAND_DETECTED = "NO_HAND_DETECTED"
    INVALID_PALM_GEOMETRY = "INVALID_PALM_GEOMETRY"
    PALM_SIDE_NOT_VISIBLE = "PALM_SIDE_NOT_VISIBLE"
    PARTIAL_PALM = "PARTIAL_PALM"
    POOR_QUALITY = "POOR_QUALITY"
    MULTIPLE_HANDS = "MULTIPLE_HANDS"


class PalmImageValidator:
    """Validates palm image presence, structural integrity, and optical quality."""

    def __init__(
        self,
        min_width: int = 120,
        min_height: int = 120,
        min_brightness: float = 25.0,
        max_brightness: float = 230.0,
        min_contrast: float = 16.0,
        min_blur_var: float = 40.0,
        min_skin_pct: float = 20.0,
    ):
        self.min_width = min_width
        self.min_height = min_height
        self.min_brightness = min_brightness
        self.max_brightness = max_brightness
        self.min_contrast = min_contrast
        self.min_blur_var = min_blur_var
        self.min_skin_pct = min_skin_pct

    def validate(self, image: np.ndarray) -> Dict[str, Any]:
        """
        Validate an input image array for palm biometric processing.
        """
        if image is None or not isinstance(image, np.ndarray) or image.size == 0:
            return {
                "is_valid": False,
                "status": "IMAGE_QUALITY_FAILED",
                "reason": "Unreadable or empty image array.",
                "metrics": {},
            }

        h, w = image.shape[:2]
        if h < self.min_height or w < self.min_width:
            return {
                "is_valid": False,
                "status": "IMAGE_QUALITY_FAILED",
                "reason": f"Image dimensions ({w}x{h}) are below minimum required ({self.min_width}x{self.min_height}).",
                "metrics": {"width": w, "height": h},
            }

        if image.ndim == 3:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            is_color = not (
                np.all(image[:, :, 0] == image[:, :, 1])
                and np.all(image[:, :, 1] == image[:, :, 2])
            )
        else:
            gray = image
            is_color = False

        mean_brightness = float(np.mean(gray))
        contrast_std = float(np.std(gray))
        laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        edges = cv2.Canny(gray, 40, 120)
        edge_density_pct = float(np.sum(edges > 0) / edges.size * 100.0)

        metrics = {
            "width": w,
            "height": h,
            "brightness": round(mean_brightness, 2),
            "contrast": round(contrast_std, 2),
            "blur_laplacian_var": round(laplacian_var, 2),
            "edge_density_pct": round(edge_density_pct, 2),
            "is_color": is_color,
            "skin_coverage_pct": 0.0,
        }

        p95_brightness = float(np.percentile(gray, 95))

        if mean_brightness < self.min_brightness and p95_brightness < 45.0:
            return {
                "is_valid": False,
                "status": "IMAGE_QUALITY_FAILED",
                "reason": f"Image is excessively dark (mean brightness: {mean_brightness:.1f} < {self.min_brightness}).",
                "metrics": metrics,
            }

        if mean_brightness > self.max_brightness:
            return {
                "is_valid": False,
                "status": "IMAGE_QUALITY_FAILED",
                "reason": f"Image is overexposed or saturated (mean brightness: {mean_brightness:.1f} > {self.max_brightness}).",
                "metrics": metrics,
            }

        if contrast_std < self.min_contrast and (edge_density_pct < 0.25 or p95_brightness < 45.0):
            return {
                "is_valid": False,
                "status": "INVALID_PALM_IMAGE",
                "reason": f"Flat or uniform surface detected (contrast std: {contrast_std:.1f} < {self.min_contrast}). Please place your palm within the camera frame.",
                "metrics": metrics,
            }

        if edge_density_pct < 0.15 and contrast_std < 22.0:
            return {
                "is_valid": False,
                "status": "INVALID_PALM_IMAGE",
                "reason": "Featureless surface detected (e.g. wall/ceiling). No hand or palm contours found.",
                "metrics": metrics,
            }

        if is_color and laplacian_var < self.min_blur_var:
            return {
                "is_valid": False,
                "status": "IMAGE_QUALITY_FAILED",
                "reason": f"Image is out of focus or blurred (Laplacian variance: {laplacian_var:.1f} < {self.min_blur_var}). Hold palm steady.",
                "metrics": metrics,
            }

        cy1, cy2 = int(0.18 * h), int(0.82 * h)
        cx1, cx2 = int(0.18 * w), int(0.82 * w)
        roi_gray = gray[cy1:cy2, cx1:cx2]

        if is_color:
            roi_bgr = image[cy1:cy2, cx1:cx2]
            ycrcb = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2YCrCb)
            cr = ycrcb[:, :, 1]
            cb = ycrcb[:, :, 2]

            skin_mask_ycrcb = (cr >= 126) & (cr <= 186) & (cb >= 70) & (cb <= 145)
            hsv = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2HSV)
            h_chan = hsv[:, :, 0]
            s_chan = hsv[:, :, 1]
            skin_mask_hsv = ((h_chan <= 32) | (h_chan >= 165)) & (s_chan >= 14)

            combined_skin = skin_mask_ycrcb & skin_mask_hsv
            skin_pct = float(np.sum(combined_skin) / combined_skin.size * 100.0)
            metrics["skin_coverage_pct"] = round(skin_pct, 2)

            if skin_pct < self.min_skin_pct:
                return {
                    "is_valid": False,
                    "status": "INVALID_PALM_IMAGE",
                    "reason": f"No palm or skin tissue detected in central area ({skin_pct:.1f}% < {self.min_skin_pct}%). Align palm in center.",
                    "metrics": metrics,
                }

            is_face = self._detect_facial_features(roi_bgr, combined_skin)
            if is_face:
                return {
                    "is_valid": False,
                    "status": "INVALID_PALM_IMAGE",
                    "reason": "Human face or facial anatomical structure detected. Please present a palm instead.",
                    "metrics": metrics,
                }

        else:
            foreground_tissue = np.sum(roi_gray > 40) / roi_gray.size * 100.0
            metrics["skin_coverage_pct"] = round(foreground_tissue, 2)
            if foreground_tissue < 25.0 or np.mean(roi_gray) < 40.0:
                return {
                    "is_valid": False,
                    "status": "INVALID_PALM_IMAGE",
                    "reason": "Insufficient tissue reflection in central palm region.",
                    "metrics": metrics,
                }

        return {
            "is_valid": True,
            "status": "VALID_PALM",
            "reason": "Palm validation passed. Optical quality and palm presence within acceptable range.",
            "metrics": metrics,
        }

    def _detect_facial_features(self, roi_bgr: np.ndarray, skin_mask: np.ndarray) -> bool:
        rh, rw = roi_bgr.shape[:2]
        gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)

        upper_y1 = int(0.20 * rh)
        upper_y2 = int(0.55 * rh)
        upper_gray = gray[upper_y1:upper_y2, :]
        upper_skin = skin_mask[upper_y1:upper_y2, :]

        if np.sum(upper_skin) == 0:
            return False

        skin_pixels = upper_gray[upper_skin]
        if len(skin_pixels) == 0:
            return False

        skin_mean = float(np.mean(skin_pixels))
        dark_mask = (upper_gray < (skin_mean - 28)) & upper_skin
        if np.sum(dark_mask) == 0:
            return False

        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        dark_clean = cv2.morphologyEx(dark_mask.astype(np.uint8), cv2.MORPH_OPEN, kernel)

        num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(dark_clean)

        candidate_eyes = []
        min_eye_area = int(rh * rw * 0.003)
        max_eye_area = int(rh * rw * 0.08)

        for i in range(1, num_labels):
            area = stats[i, cv2.CC_STAT_AREA]
            if min_eye_area <= area <= max_eye_area:
                cx, cy = centroids[i]
                candidate_eyes.append((cx, cy, area))

        if len(candidate_eyes) >= 2:
            center_x = rw / 2.0
            left_eyes = [e for e in candidate_eyes if e[0] < center_x - 10]
            right_eyes = [e for e in candidate_eyes if e[0] > center_x + 10]

            if left_eyes and right_eyes:
                for le in left_eyes:
                    for re in right_eyes:
                        vert_diff = abs(le[1] - re[1])
                        horiz_dist = re[0] - le[0]
                        if vert_diff < (rh * 0.12) and (rw * 0.18 <= horiz_dist <= rw * 0.65):
                            return True

        return False


class PalmValidityGate:
    """
    Dedicated Pre-Matching Biometric Validity Gatekeeper:
    Must pass BEFORE feature extraction and template matching.
    Rejects:
    - Empty backgrounds, featureless surfaces (NO_HAND_DETECTED)
    - Multiple hands (MULTIPLE_HANDS)
    - Fingers-only, fingertips, closed fists (INVALID_PALM_GEOMETRY)
    - Dorsal / back-of-hand views (PALM_SIDE_NOT_VISIBLE)
    - Severely clipped palms (PARTIAL_PALM)
    - Extremely blurry / dark / washed-out frames (POOR_QUALITY)
    """

    def __init__(self):
        self._image_validator = PalmImageValidator()

    def evaluate(self, image: np.ndarray, input_mode: str = "RAW_RGB") -> Dict[str, Any]:
        """
        Evaluate full-frame query image for palm biometric suitability.
        """
        if image is None or not isinstance(image, np.ndarray) or image.size == 0:
            return {
                "is_valid": False,
                "status": ValidityStatus.POOR_QUALITY.value,
                "message": "Empty or unreadable image frame",
                "metrics": {},
            }

        mode_str = str(input_mode).upper()
        if "PREEXTRACTED_ROI" in mode_str:
            return {
                "is_valid": True,
                "status": ValidityStatus.VALID_PALM.value,
                "message": "Pre-extracted ROI accepted for inference",
                "metrics": {"mode": "PREEXTRACTED_ROI"},
            }

        h, w = image.shape[:2]
        total_pixels = float(h * w)

        # 1. Optical Quality Check via PalmImageValidator
        val_res = self._image_validator.validate(image)
        if not val_res["is_valid"]:
            if val_res["status"] == "INVALID_PALM_IMAGE":
                return {
                    "is_valid": False,
                    "status": ValidityStatus.NO_HAND_DETECTED.value,
                    "message": val_res.get("reason", "No palm or hand detected in frame"),
                    "metrics": val_res.get("metrics", {}),
                }
            return {
                "is_valid": False,
                "status": ValidityStatus.POOR_QUALITY.value,
                "message": val_res.get("reason", "Image quality check failed"),
                "metrics": val_res.get("metrics", {}),
            }

        # 2. Hand Segmentation
        if image.ndim == 3:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            is_monochrome = (
                np.all(image[:, :, 0] == image[:, :, 1])
                and np.all(image[:, :, 1] == image[:, :, 2])
            )
        else:
            gray = image
            is_monochrome = True

        if "RAW_NIR" in mode_str or is_monochrome:
            blurred = cv2.GaussianBlur(gray, (5, 5), 0)
            otsu_val, _ = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            _, mask = cv2.threshold(blurred, max(25, int(otsu_val * 0.85)), 255, cv2.THRESH_BINARY)
        else:
            ycrcb = cv2.cvtColor(image, cv2.COLOR_BGR2YCrCb)
            cr = ycrcb[:, :, 1]
            cb = ycrcb[:, :, 2]
            skin_ycrcb_broad = (cr >= 126) & (cr <= 186) & (cb >= 70) & (cb <= 145)

            hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
            h_chan = hsv[:, :, 0]
            s_chan = hsv[:, :, 1]
            v_chan = hsv[:, :, 2]
            skin_hsv = ((h_chan <= 32) | (h_chan >= 165)) & (s_chan >= 14) & (v_chan >= 30)
            strong_ycrcb = (
                (cr >= 130) & (cr <= 180) & (cb >= 75) & (cb <= 138) &
                (s_chan >= 10) & (v_chan >= 35) &
                ((h_chan <= 38) | (h_chan >= 160))
            )
            mask = (((skin_ycrcb_broad & skin_hsv) | strong_ycrcb).astype(np.uint8)) * 255

        raw_skin = mask.copy()
        close_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, close_kernel, iterations=1)
        open_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, open_kernel, iterations=1)

        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            return {
                "is_valid": False,
                "status": ValidityStatus.NO_HAND_DETECTED.value,
                "message": "No hand contours found in camera frame",
                "metrics": {},
            }

        large_contours = [c for c in contours if cv2.contourArea(c) >= (total_pixels * 0.08)]
        if len(large_contours) > 1:
            return {
                "is_valid": False,
                "status": ValidityStatus.MULTIPLE_HANDS.value,
                "message": f"Detected {len(large_contours)} distinct hands. Present only one hand.",
                "metrics": {"hand_count": len(large_contours)},
            }

        largest_contour = max(contours, key=cv2.contourArea)
        area = float(cv2.contourArea(largest_contour))
        min_hand_area = max(4500.0, min(16000.0, total_pixels * 0.008))

        if area < min_hand_area:
            return {
                "is_valid": False,
                "status": ValidityStatus.NO_HAND_DETECTED.value,
                "message": f"Hand candidate area ({area:.1f}px) is too small",
                "metrics": {"area": area, "min_required": min_hand_area},
            }

        bx, by, bw, bh = cv2.boundingRect(largest_contour)
        hull = cv2.convexHull(largest_contour)
        hull_area = float(cv2.contourArea(hull))
        solidity = area / (hull_area + 1e-6)

        # 3. Palm Center & Maximum Inscribed Circle
        hand_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(hand_mask, [largest_contour], -1, 255, -1)
        dist_map = cv2.distanceTransform(hand_mask, cv2.DIST_L2, 5)
        _, max_radius, _, center_loc = cv2.minMaxLoc(dist_map)

        # Inscribed circle on actual segmented tissue (discriminates fingers-only from palm body)
        actual_tissue = cv2.bitwise_and(raw_skin, hand_mask)
        dist_map_tissue = cv2.distanceTransform(actual_tissue, cv2.DIST_L2, 5)
        _, tissue_max_radius, _, tissue_center = cv2.minMaxLoc(dist_map_tissue)
        tissue_ratio = float(tissue_max_radius) / (float(max_radius) + 1e-5)

        # 4. Finger-Only vs Complete Palm Geometry Checks
        min_palm_disk = max(24.0, min(h, w) * 0.050)
        if tissue_max_radius < min_palm_disk and not ("RAW_NIR" in mode_str or is_monochrome):
            return {
                "is_valid": False,
                "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                "message": "Fingers only detected. Ensure complete palm is visible inside guide.",
                "metrics": {"tissue_radius": round(tissue_max_radius, 1), "min_required": min_palm_disk},
            }

        if tissue_ratio < 0.45 and not ("RAW_NIR" in mode_str or is_monochrome):
            return {
                "is_valid": False,
                "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                "message": "Fingers detected without palm center. Ensure complete palm is visible inside guide.",
                "metrics": {"tissue_ratio": round(tissue_ratio, 2)},
            }

        aspect_ratio = float(max(bw, bh)) / max(1.0, float(min(bw, bh)))
        if aspect_ratio > 2.3 and max_radius < (min(bw, bh) * 0.42):
            return {
                "is_valid": False,
                "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                "message": "Fingers only detected. Ensure complete palm is visible inside guide.",
                "metrics": {"aspect_ratio": round(aspect_ratio, 2), "palm_radius": round(max_radius, 1)},
            }

        if max_radius < min_palm_disk:
            return {
                "is_valid": False,
                "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                "message": "Palm center disk too small. Ensure full palm is presented.",
                "metrics": {"palm_radius": round(max_radius, 1), "min_required": min_palm_disk},
            }

        cx, cy = center_loc
        lower_palm_y = min(h - 1, int(cy + max_radius * 0.6))
        lower_sample_roi = hand_mask[cy:lower_palm_y, max(0, int(cx - max_radius * 0.5)):min(w, int(cx + max_radius * 0.5))]
        if lower_sample_roi.size > 0:
            lower_tissue_ratio = float(np.sum(lower_sample_roi > 0)) / float(lower_sample_roi.size)
            if lower_tissue_ratio < 0.25 and aspect_ratio > 1.8:
                return {
                    "is_valid": False,
                    "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                    "message": "Fingers detected without palm body. Align full palm within guide.",
                    "metrics": {"lower_tissue_ratio": round(lower_tissue_ratio, 2)},
                }

        approx_cnt = cv2.approxPolyDP(largest_contour, 0.015 * cv2.arcLength(largest_contour, True), True)
        if len(approx_cnt) >= 5:
            hull_indices = cv2.convexHull(approx_cnt, returnPoints=False)
            if hull_indices is not None and len(hull_indices) >= 3:
                try:
                    defects = cv2.convexityDefects(approx_cnt, hull_indices)
                    valleys = 0
                    if defects is not None:
                        for i in range(defects.shape[0]):
                            _, _, _, d = defects[i, 0]
                            if (d / 256.0) >= 12.0:
                                valleys += 1
                    if valleys == 0 and solidity > 0.88 and area > (total_pixels * 0.06):
                        return {
                            "is_valid": False,
                            "status": ValidityStatus.INVALID_PALM_GEOMETRY.value,
                            "message": "Closed fist detected. Please open hand flat with palm facing camera.",
                            "metrics": {"solidity": round(solidity, 2), "valleys": valleys},
                        }
                except Exception:
                    pass

        # 5. Palmar vs Dorsal (Back of Hand) Discrimination
        if not is_monochrome and image.ndim == 3:
            is_dorsal, dorsal_reason = self._is_dorsal_view(image, largest_contour, center_loc, max_radius)
            if is_dorsal:
                return {
                    "is_valid": False,
                    "status": ValidityStatus.PALM_SIDE_NOT_VISIBLE.value,
                    "message": dorsal_reason or "Back of hand detected. Please turn hand over and face palm towards camera.",
                    "metrics": {"view": "dorsal"},
                }

        return {
            "is_valid": True,
            "status": ValidityStatus.VALID_PALM.value,
            "message": "Valid palm presentation verified",
            "metrics": {
                "area": round(area, 1),
                "solidity": round(solidity, 2),
                "palm_radius": round(max_radius, 1),
                "center": center_loc,
            },
        }

    def _is_dorsal_view(
        self,
        bgr_image: np.ndarray,
        contour: np.ndarray,
        center_loc: Tuple[int, int],
        palm_radius: float,
    ) -> Tuple[bool, Optional[str]]:
        bx, by, bw, bh = cv2.boundingRect(contour)
        gray = cv2.cvtColor(bgr_image, cv2.COLOR_BGR2GRAY)
        cx, cy = center_loc

        # 1. Knuckle wrinkle band analysis:
        k_y1 = max(by, int(by + bh * 0.35))
        k_y2 = min(by + bh, int(by + bh * 0.65))
        k_x1 = max(bx, int(bx + bw * 0.15))
        k_x2 = min(bx + bw, int(bx + bw * 0.85))

        knuckle_roi = gray[k_y1:k_y2, k_x1:k_x2]
        if knuckle_roi.size > 200:
            sobel_y = np.abs(cv2.Sobel(knuckle_roi, cv2.CV_64F, 0, 1, ksize=3))
            sobel_x = np.abs(cv2.Sobel(knuckle_roi, cv2.CV_64F, 1, 0, ksize=3))
            mean_sy = float(np.mean(sobel_y))
            mean_sx = float(np.mean(sobel_x))
            horiz_wrinkle_ratio = mean_sy / (mean_sx + 1e-5)
        else:
            horiz_wrinkle_ratio = 1.0

        # 2. Fingertip Fingernail Check:
        tip_y2 = min(by + bh, int(by + bh * 0.18))
        tip_roi = gray[by:tip_y2, bx:bx + bw]
        has_fingernail_arcs = False
        if tip_roi.size > 150:
            tip_edges = cv2.Canny(tip_roi, 60, 160)
            edge_ratio = float(np.sum(tip_edges > 0)) / float(tip_roi.size)
            if edge_ratio > 0.08:
                has_fingernail_arcs = True

        # 3. Glabrous Skin Photometrics (CIELAB capillary redness):
        r = int(max(8.0, palm_radius * 0.65))
        py1, py2 = max(0, cy - r), min(bgr_image.shape[0], cy + r)
        px1, px2 = max(0, cx - r), min(bgr_image.shape[1], cx + r)
        center_patch = bgr_image[py1:py2, px1:px2]

        if center_patch.size > 0:
            lab_patch = cv2.cvtColor(center_patch, cv2.COLOR_BGR2LAB)
            mean_a = float(np.mean(lab_patch[:, :, 1]))
            capillary_index = mean_a - 128.0
        else:
            capillary_index = 0.0

        dorsal_votes = 0
        if horiz_wrinkle_ratio >= 1.30:
            dorsal_votes += 2
        elif horiz_wrinkle_ratio >= 1.18:
            dorsal_votes += 1

        if has_fingernail_arcs:
            dorsal_votes += 1

        if capillary_index < 2.0:
            dorsal_votes += 1

        if dorsal_votes >= 2:
            return True, "Back of hand detected. Please turn hand over and face palm towards camera."

        return False, None
