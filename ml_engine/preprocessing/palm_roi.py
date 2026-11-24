"""
PalmPass - Anatomical Palm Landmark & ROI Alignment Module
==========================================================
Detects hand contours, anatomical palm centroid (maximum inscribed circle),
principal hand orientation axis, and extracts a standardized, normalized 224x224 palm ROI.

Applies across both NIR monochrome sensors and RGB camera streams.
Strictly distinguishes between RAW_RGB, RAW_NIR, and PREEXTRACTED_ROI modes.
Never infers biometric validity from image dimensions alone.
"""

from enum import Enum
from typing import Any, Dict, Optional, Tuple, Union
import cv2
import numpy as np


class InputMode(str, Enum):
    RAW_RGB = "RAW_RGB"
    RAW_NIR = "RAW_NIR"
    PREEXTRACTED_ROI = "PREEXTRACTED_ROI"


class ROIStatus(str, Enum):
    SUCCESS = "SUCCESS"
    INVALID_IMAGE = "INVALID_IMAGE"
    NO_PALM_DETECTED = "NO_PALM_DETECTED"
    MULTIPLE_HANDS = "MULTIPLE_HANDS"
    POOR_QUALITY = "POOR_QUALITY"
    INCORRECT_POSITION = "INCORRECT_POSITION"
    PARTIAL_PALM = "PARTIAL_PALM"
    UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT"


class PalmROIExtractor:
    """
    Extracts anatomically aligned, normalized palm ROIs from raw captures or datasets.
    
    Attributes:
        target_size: Standardized output ROI dimensions (width, height), default (224, 224).
        clahe_clip_limit: Local contrast CLAHE clip limit.
        clahe_tile_grid: CLAHE tile grid size.
    """

    def __init__(
        self,
        target_size: Tuple[int, int] = (224, 224),
        clahe_clip_limit: float = 2.0,
        clahe_tile_grid: Tuple[int, int] = (8, 8),
    ):
        self.target_size = target_size
        self.clahe_clip_limit = clahe_clip_limit
        self.clahe_tile_grid = clahe_tile_grid
        self._clahe = cv2.createCLAHE(
            clipLimit=self.clahe_clip_limit, tileGridSize=self.clahe_tile_grid
        )

    def extract_aligned_roi_detailed(
        self,
        image: np.ndarray,
        mode: Union[InputMode, str] = InputMode.RAW_RGB,
    ) -> Tuple[Optional[np.ndarray], str, Dict[str, Any]]:
        """
        Detect palm landmarks, locate inscribed palm circle, and extract normalized 224x224 ROI.

        Args:
            image: NumPy image array (grayscale or BGR/RGB).
            mode: InputMode enum or string ('RAW_RGB', 'RAW_NIR', 'PREEXTRACTED_ROI').

        Returns:
            (aligned_roi_array, status_code, diagnostic_metrics)
        """
        # 1. Image sanity check
        if image is None or not isinstance(image, np.ndarray) or image.size == 0:
            return None, ROIStatus.INVALID_IMAGE.value, {"error": "Image is empty or None"}

        if image.ndim not in (2, 3):
            return None, ROIStatus.UNSUPPORTED_FORMAT.value, {"error": f"Invalid ndim {image.ndim}"}

        h, w = image.shape[:2]
        if h < 64 or w < 64:
            return None, ROIStatus.POOR_QUALITY.value, {
                "error": f"Image dimensions {w}x{h} too small for palm analysis"
            }

        # Normalize mode
        if isinstance(mode, str):
            try:
                mode = InputMode(mode.upper())
            except ValueError:
                mode = InputMode.RAW_RGB

        # 2. Mode: PREEXTRACTED_ROI
        # ONLY bypass detection when explicitly specified by a trusted caller.
        # Still apply strict Image Quality Assessment (IQA).
        if mode == InputMode.PREEXTRACTED_ROI:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
            brightness = float(np.mean(gray))
            contrast = float(np.std(gray))
            laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())

            metrics = {
                "mode": mode.value,
                "brightness": round(brightness, 2),
                "contrast": round(contrast, 2),
                "blur_laplacian_var": round(laplacian_var, 2),
            }

            # NIR vein images have soft subcutaneous gradients; lower threshold to 5.0
            if brightness < 15.0 or brightness > 245.0 or contrast < 6.0 or laplacian_var < 5.0:
                return None, ROIStatus.POOR_QUALITY.value, metrics

            resized = cv2.resize(gray, self.target_size, interpolation=cv2.INTER_AREA)
            enhanced = self._clahe.apply(resized)
            return enhanced, ROIStatus.SUCCESS.value, metrics

        # 3. Detect if image is monochrome NIR vs color RGB
        if image.ndim == 3:
            is_monochrome = (
                np.all(image[:, :, 0] == image[:, :, 1])
                and np.all(image[:, :, 1] == image[:, :, 2])
            )
        else:
            is_monochrome = True

        # Convert to grayscale for later operations
        gray_full = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image

        # 4. Hand Segmentation
        if mode == InputMode.RAW_NIR or is_monochrome:
            # NIR Monochrome Segmentation: Otsu + tissue reflection thresholding
            blurred = cv2.GaussianBlur(gray_full, (5, 5), 0)
            otsu_thresh, _ = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            # Palm tissue in NIR has strong reflectance; lower threshold slightly to capture edges
            effective_thresh = max(25, int(otsu_thresh * 0.85))
            _, mask = cv2.threshold(blurred, effective_thresh, 255, cv2.THRESH_BINARY)
        else:
            # RAW_RGB: Robust adaptive skin segmentation using YCrCb and HSV chromaticity
            ycrcb = cv2.cvtColor(image, cv2.COLOR_BGR2YCrCb)
            cr = ycrcb[:, :, 1]
            cb = ycrcb[:, :, 2]
            skin_ycrcb_broad = (cr >= 124) & (cr <= 188) & (cb >= 68) & (cb <= 148)

            hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
            h_chan = hsv[:, :, 0]
            s_chan = hsv[:, :, 1]
            v_chan = hsv[:, :, 2]
            skin_hsv = ((h_chan <= 40) | (h_chan >= 160)) & (s_chan >= 6) & (v_chan >= 25)

            # Core skin satisfies both, but pale palm center under screen/room illumination
            # with low saturation is also recognized:
            pale_skin = (
                (cr >= 128) & (cr <= 182) & (cb >= 72) & (cb <= 140) &
                (v_chan >= 35) &
                ((h_chan <= 42) | (h_chan >= 158))
            )

            combined_skin = (skin_ycrcb_broad & skin_hsv) | pale_skin
            mask = (combined_skin.astype(np.uint8)) * 255

        # Morphological noise filtering & hole closing
        close_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, close_kernel, iterations=1)
        open_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, open_kernel, iterations=1)

        # 5. Contour Extraction & Palm Presence Verification
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            return None, ROIStatus.NO_PALM_DETECTED.value, {"error": "No contours found in segmentation mask"}

        total_pixels = float(h * w)
        # Scaled minimum hand area: at least 0.7% of frame, bounded between 2,500px and 8,000px
        min_hand_area = max(2500.0, min(8000.0, total_pixels * 0.007))

        # Check for multiple hands (> 8% of frame each)
        large_contours = [c for c in contours if cv2.contourArea(c) >= (total_pixels * 0.08)]
        if len(large_contours) > 1:
            return None, ROIStatus.MULTIPLE_HANDS.value, {
                "error": f"Detected {len(large_contours)} distinct hand candidates in frame",
                "hand_count": len(large_contours),
            }

        largest_contour = max(contours, key=cv2.contourArea)
        area = cv2.contourArea(largest_contour)

        # Fill internal holes to compute true solid anatomical hand area
        temp_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(temp_mask, [largest_contour], -1, 255, -1)
        filled_area = float(cv2.countNonZero(temp_mask))
        area = max(area, filled_area)

        if area < min_hand_area:
            return None, ROIStatus.NO_PALM_DETECTED.value, {
                "error": f"Foreground object area ({area:.1f}px) below required minimum ({min_hand_area:.1f}px)"
            }

        # Bounding box & Position sanity
        bx, by, bw, bh = cv2.boundingRect(largest_contour)
        
        # Check if contour touches multiple image edges severely (partial palm clipped at border or room swallowing)
        edge_touch_count = 0
        if bx <= 2: edge_touch_count += 1
        if by <= 2: edge_touch_count += 1
        if (bx + bw) >= (w - 2): edge_touch_count += 1
        if (by + bh) >= (h - 2): edge_touch_count += 1

        if edge_touch_count >= 4 and area > (total_pixels * 0.50):
            return None, ROIStatus.PARTIAL_PALM.value, {
                "error": "Hand or background touches all 4 frame boundaries"
            }
        elif edge_touch_count >= 3 and area > (total_pixels * 0.65):
            return None, ROIStatus.PARTIAL_PALM.value, {
                "error": "Hand or background is excessively clipped by 3 or more frame boundaries"
            }

        # Contour solidity check (reject arbitrary uniform geometric shapes or fragmented noise)
        hull = cv2.convexHull(largest_contour)
        hull_area = cv2.contourArea(hull)
        solidity = float(area) / (hull_area + 1e-6)
        if solidity < 0.08:
            return None, ROIStatus.PARTIAL_PALM.value, {
                "error": f"Contour solidity {solidity:.2f} is too fragmented for valid palm"
            }
        if solidity > 0.96 and area > (total_pixels * 0.25):
            return None, ROIStatus.NO_PALM_DETECTED.value, {
                "error": "Uniform solid background detected, not an anatomical palm"
            }

        # Anatomical finger valley check for large RGB contours
        if mode == InputMode.RAW_RGB and area > (total_pixels * 0.12):
            approx_cnt = cv2.approxPolyDP(largest_contour, 0.015 * cv2.arcLength(largest_contour, True), True)
            if len(approx_cnt) >= 5:
                hull_idx = cv2.convexHull(approx_cnt, returnPoints=False)
                if hull_idx is not None and len(hull_idx) >= 3:
                    try:
                        defects = cv2.convexityDefects(approx_cnt, hull_idx)
                        valleys = 0
                        if defects is not None:
                            for i in range(defects.shape[0]):
                                _, _, _, d = defects[i, 0]
                                if (d / 256.0) >= 10.0:
                                    valleys += 1
                        if valleys == 0 and edge_touch_count >= 2:
                            return None, ROIStatus.NO_PALM_DETECTED.value, {
                                "error": "Background surface detected (no finger valleys found)"
                            }
                    except Exception:
                        pass

        # 6. Anatomical Palm Centroid via Maximum Inscribed Circle
        hand_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(hand_mask, [largest_contour], -1, 255, -1)
        actual_tissue = cv2.bitwise_and(mask, hand_mask)

        dist_map = cv2.distanceTransform(actual_tissue, cv2.DIST_L2, 5)
        _, max_radius, _, center_loc = cv2.minMaxLoc(dist_map)

        min_radius = max(12.0, min(h, w) * 0.028)
        if max_radius < min_radius:
            return None, ROIStatus.PARTIAL_PALM.value, {
                "error": f"Inscribed palm circle radius ({max_radius:.1f}px) is too small"
            }

        cx, cy = center_loc
        radius = float(max_radius)

        # 7. Principal Anatomical Orientation Axis & Rotation Normalization
        M = cv2.moments(largest_contour)
        if M["m00"] > 0:
            mu20 = M["mu20"] / M["m00"]
            mu02 = M["mu02"] / M["m00"]
            mu11 = M["mu11"] / M["m00"]
            # Orientation angle in radians
            theta_rad = 0.5 * np.arctan2(2.0 * mu11, mu20 - mu02)
            angle_deg = float(np.degrees(theta_rad))
        else:
            angle_deg = 0.0

        # Rotate image around anatomical palm centroid (cx, cy) to normalize tilt
        # For standard vertical palm capture, keep angle adjustments within [-60, 60] degrees
        rot_angle = angle_deg
        if abs(rot_angle) > 45.0:
            # Wrap angle towards nearest vertical axis
            rot_angle = (rot_angle + 90.0) if rot_angle < -45.0 else (rot_angle - 90.0)

        rot_mat = cv2.getRotationMatrix2D((float(cx), float(cy)), -rot_angle, 1.0)
        rotated_gray = cv2.warpAffine(
            gray_full, rot_mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT
        )

        # 8. Standardized Palm ROI Bounding Box
        # Crop square ROI centered at anatomical centroid (cx, cy)
        box_half = int(radius * 1.35)
        x1 = cx - box_half
        y1 = cy - box_half
        x2 = cx + box_half
        y2 = cy + box_half

        # Pad if box extends beyond rotated frame
        pad_x1 = max(0, -x1)
        pad_y1 = max(0, -y1)
        pad_x2 = max(0, x2 - w)
        pad_y2 = max(0, y2 - h)

        if pad_x1 > 0 or pad_y1 > 0 or pad_x2 > 0 or pad_y2 > 0:
            # Excessive out-of-frame center indicates poor positioning
            if pad_x1 + pad_y1 + pad_x2 + pad_y2 > box_half:
                return None, ROIStatus.INCORRECT_POSITION.value, {
                    "error": "Palm is positioned too close to the frame boundary. Center hand within guide box."
                }
            padded = cv2.copyMakeBorder(
                rotated_gray, pad_y1, pad_y2, pad_x1, pad_x2, cv2.BORDER_REFLECT
            )
            cropped_roi = padded[y1 + pad_y1 : y2 + pad_y1, x1 + pad_x1 : x2 + pad_x1]
        else:
            cropped_roi = rotated_gray[y1:y2, x1:x2]

        if cropped_roi.shape[0] < 30 or cropped_roi.shape[1] < 30:
            return None, ROIStatus.POOR_QUALITY.value, {"error": "Extracted ROI crop is degenerate"}

        # Standardize to target size
        aligned_roi = cv2.resize(cropped_roi, self.target_size, interpolation=cv2.INTER_AREA)

        # 9. Image Quality Assessment (IQA) on Extracted ROI
        mean_brightness = float(np.mean(aligned_roi))
        contrast_std = float(np.std(aligned_roi))
        laplacian_var = float(cv2.Laplacian(aligned_roi, cv2.CV_64F).var())

        metrics = {
            "mode": mode.value,
            "palm_center": (cx, cy),
            "inscribed_radius": round(radius, 2),
            "rotation_angle_deg": round(rot_angle, 2),
            "solidity": round(solidity, 3),
            "brightness": round(mean_brightness, 2),
            "contrast": round(contrast_std, 2),
            "blur_laplacian_var": round(laplacian_var, 2),
        }

        # Quality criteria
        if mean_brightness < 20.0 or mean_brightness > 240.0:
            return None, ROIStatus.POOR_QUALITY.value, metrics

        if contrast_std < 14.0:
            return None, ROIStatus.POOR_QUALITY.value, metrics

        min_blur = 18.0 if mode == InputMode.RAW_RGB else 35.0
        if laplacian_var < min_blur:
            return None, ROIStatus.POOR_QUALITY.value, metrics

        # Apply CLAHE contrast enhancement for standardized feature extraction
        enhanced_roi = self._clahe.apply(aligned_roi)

        return enhanced_roi, ROIStatus.SUCCESS.value, metrics

    def extract_aligned_roi(
        self,
        image: np.ndarray,
        mode: Union[InputMode, str] = InputMode.RAW_RGB,
    ) -> Tuple[Optional[np.ndarray], str]:
        """Convenience method returning (aligned_roi, status_code)."""
        roi, status, _ = self.extract_aligned_roi_detailed(image, mode=mode)
        return roi, status
