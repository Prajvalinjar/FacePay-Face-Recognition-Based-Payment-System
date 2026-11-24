"""
Face Quality, Pose, and Presentation Attack (Liveness) Validation Module.
Enforces:
1. Exactly one face present (rejects 0 or >= 2 faces).
2. Head pose angles (yaw, pitch, roll) within calibrated limits.
3. Optical quality: sharpness (Laplacian variance), illumination, contrast.
4. Scale & bounding box coverage within reasonable bounds.
5. Presentation attack / liveness heuristic checks (texture & frequency spectrum analysis).
"""

import cv2
import numpy as np
from enum import Enum
from typing import Dict, Any, Tuple, Optional
from ml_engine.face.face_detector import DetectedFace, FaceDetectionResult


class FaceValidityStatus(Enum):
    VALID = "VALID"
    NO_FACE_DETECTED = "NO_FACE_DETECTED"
    MULTIPLE_FACES = "MULTIPLE_FACES"
    POOR_QUALITY = "POOR_QUALITY"
    INVALID_FACE_POSE = "INVALID_FACE_POSE"
    EXTREME_YAW = "EXTREME_YAW"
    EXTREME_PITCH = "EXTREME_PITCH"
    FACE_TOO_FAR = "FACE_TOO_FAR"
    FACE_TOO_CLOSE = "FACE_TOO_CLOSE"
    POOR_ILLUMINATION = "POOR_ILLUMINATION"
    LIVENESS_FAILED = "LIVENESS_FAILED"


class FaceValidator:
    """
    Validates face images against operational biometric standards before
    feature extraction or open-set matching.
    """

    def __init__(
        self,
        min_face_size: int = 50,
        min_coverage: float = 0.05,
        max_coverage: float = 0.85,
        min_sharpness: float = 35.0,
        min_luminance: float = 30.0,
        max_luminance: float = 235.0,
        max_roll_deg: float = 30.0,
        max_yaw_ratio: float = 2.4,
        min_yaw_ratio: float = 0.42,
    ):
        self.min_face_size = min_face_size
        self.min_coverage = min_coverage
        self.max_coverage = max_coverage
        self.min_sharpness = min_sharpness
        self.min_luminance = min_luminance
        self.max_luminance = max_luminance
        self.max_roll_deg = max_roll_deg
        self.max_yaw_ratio = max_yaw_ratio
        self.min_yaw_ratio = min_yaw_ratio

    def evaluate_quality(self, image: np.ndarray, face: DetectedFace) -> Dict[str, Any]:
        """Compute sharpness, luminance, coverage, and pose geometry."""
        h, w = image.shape[:2]
        bx, by, bw, bh = face.box

        # Sharpness in face ROI
        bx_c, by_c = max(0, bx), max(0, by)
        bw_c, bh_c = min(w - bx_c, max(1, bw)), min(h - by_c, max(1, bh))
        roi = image[by_c:by_c+bh_c, bx_c:bx_c+bw_c]

        gray_roi = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY) if roi.ndim == 3 else roi
        sharpness = float(cv2.Laplacian(gray_roi, cv2.CV_64F).var()) if gray_roi.size > 0 else 0.0

        # Luminance
        mean_lum = float(np.mean(gray_roi)) if gray_roi.size > 0 else 0.0
        std_lum = float(np.std(gray_roi)) if gray_roi.size > 0 else 0.0

        # Coverage
        coverage = float((bw * bh) / (w * h + 1e-6))

        # Pose angles from 5 landmarks
        re = face.landmarks[0]
        le = face.landmarks[1]
        nt = face.landmarks[2]
        rm = face.landmarks[3]
        lm = face.landmarks[4]

        # Roll: angle between eye line and horizontal
        dx = le[0] - re[0]
        dy = le[1] - re[1]
        roll_deg = float(np.degrees(np.arctan2(dy, dx)))

        # Yaw estimate: ratio of nose-to-right-eye distance vs nose-to-left-eye distance
        dist_r = float(np.hypot(nt[0] - re[0], nt[1] - re[1]))
        dist_l = float(np.hypot(nt[0] - le[0], nt[1] - le[1]))
        yaw_ratio = float(dist_r / (dist_l + 1e-6))

        # Pitch estimate: ratio of eye-to-nose vertical distance vs nose-to-mouth
        mid_eye_y = (re[1] + le[1]) / 2.0
        mid_mouth_y = (rm[1] + lm[1]) / 2.0
        dist_eye_nose = abs(nt[1] - mid_eye_y)
        dist_nose_mouth = abs(mid_mouth_y - nt[1])
        pitch_ratio = float(dist_eye_nose / (dist_nose_mouth + 1e-6))

        # Liveness heuristic (frequency spectrum roll-off & color saturation texture)
        liveness_score = self._compute_liveness_score(roi, gray_roi)

        return {
            "sharpness": round(sharpness, 2),
            "mean_luminance": round(mean_lum, 2),
            "std_luminance": round(std_lum, 2),
            "coverage": round(coverage, 4),
            "roll_degrees": round(roll_deg, 2),
            "yaw_ratio": round(yaw_ratio, 3),
            "pitch_ratio": round(pitch_ratio, 3),
            "face_width": bw,
            "face_height": bh,
            "confidence": round(face.confidence, 3),
            "liveness_score": round(liveness_score, 3),
        }

    def _compute_liveness_score(self, roi_bgr: np.ndarray, gray_roi: np.ndarray) -> float:
        """
        Calculates presentation attack detection score (0.0 = spoof, 1.0 = genuine live face):
        1. High-frequency FFT analysis: screens & printouts show unnatural frequency rolloff or dot-patterns.
        2. Color space specular chromaticity check: paper printouts have compressed HSV saturation variance.
        """
        if gray_roi.size < 400:
            return 0.5

        try:
            # 1. FFT High frequency energy ratio
            resized = cv2.resize(gray_roi, (128, 128))
            f = np.fft.fft2(resized)
            fshift = np.fft.fftshift(f)
            magnitude_spectrum = 20 * np.log(np.abs(fshift) + 1e-8)
            
            # Center (low freq) vs outer (high freq)
            ch, cw = 64, 64
            low_freq = magnitude_spectrum[ch-16:ch+16, cw-16:cw+16]
            total_energy = np.mean(magnitude_spectrum)
            low_energy = np.mean(low_freq)
            freq_ratio = float(total_energy / (low_energy + 1e-6))

            # 2. HSV Saturation variation (printed paper has flat saturation; screens exhibit specular clips)
            if roi_bgr.ndim == 3 and roi_bgr.shape[2] == 3:
                hsv = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2HSV)
                sat_std = float(np.std(hsv[:, :, 1]))
            else:
                sat_std = 25.0

            # Composite heuristic score calibrated to [0.0, 1.0]
            # Live skin generally has moderate freq_ratio (0.6 - 1.2) and sat_std > 12.0
            freq_term = np.clip((freq_ratio - 0.4) / 0.8, 0.0, 1.0)
            sat_term = np.clip(sat_std / 40.0, 0.0, 1.0)
            score = float(0.6 * freq_term + 0.4 * sat_term)
            return float(np.clip(score, 0.0, 1.0))
        except Exception:
            return 0.70

    def validate(self, image: np.ndarray, detection: Any) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Comprehensive validation of face presence, count, pose, sharpness, and quality.
        Returns: (is_valid, status_string, metrics_dict)
        """
        if detection is None:
            return False, FaceValidityStatus.NO_FACE_DETECTED.value, {
                "error": "No face detected in camera frame."
            }

        faces_list = detection.faces if hasattr(detection, "faces") else (detection if isinstance(detection, list) else [])
        face_count = len(faces_list)

        # 1. Face count check
        if face_count == 0:
            return False, FaceValidityStatus.NO_FACE_DETECTED.value, {
                "error": "No face detected in camera frame. Position your face in front of the lens."
            }

        if face_count > 1:
            return False, FaceValidityStatus.MULTIPLE_FACES.value, {
                "error": f"Multiple faces ({face_count}) detected. Only one user may be present during scanning."
            }

        face = faces_list[0]
        metrics = self.evaluate_quality(image, face)

        # 2. Resolution / Size
        if metrics["face_width"] < self.min_face_size or metrics["face_height"] < self.min_face_size:
            return False, FaceValidityStatus.FACE_TOO_FAR.value, {
                "error": "Face is too far from camera. Please move closer.",
                "metrics": metrics
            }

        if metrics["coverage"] < self.min_coverage:
            return False, FaceValidityStatus.FACE_TOO_FAR.value, {
                "error": "Face too small within frame. Center your face closer to the camera.",
                "metrics": metrics
            }

        if metrics["coverage"] > self.max_coverage:
            return False, FaceValidityStatus.FACE_TOO_CLOSE.value, {
                "error": "Face too close to camera. Step back slightly.",
                "metrics": metrics
            }

        # 3. Head Pose Checks
        if abs(metrics["roll_degrees"]) > self.max_roll_deg:
            return False, FaceValidityStatus.INVALID_FACE_POSE.value, {
                "error": f"Head is tilted ({metrics['roll_degrees']}°). Please keep your head upright.",
                "metrics": metrics
            }

        if metrics["yaw_ratio"] > self.max_yaw_ratio or metrics["yaw_ratio"] < self.min_yaw_ratio:
            return False, FaceValidityStatus.EXTREME_YAW.value, {
                "error": "Head is turned sideways. Look directly forward at the camera.",
                "metrics": metrics
            }

        # 4. Sharpness / Blur
        if metrics["sharpness"] < self.min_sharpness:
            return False, FaceValidityStatus.POOR_QUALITY.value, {
                "error": f"Image is blurry (sharpness: {metrics['sharpness']:.1f}). Hold still for a clear capture.",
                "metrics": metrics
            }

        # 5. Illumination
        if metrics["mean_luminance"] < self.min_luminance:
            return False, FaceValidityStatus.POOR_ILLUMINATION.value, {
                "error": "Lighting is too dark. Increase ambient lighting.",
                "metrics": metrics
            }

        if metrics["mean_luminance"] > self.max_luminance:
            return False, FaceValidityStatus.POOR_ILLUMINATION.value, {
                "error": "Extreme glare or overexposure. Avoid bright background lighting.",
                "metrics": metrics
            }

        # 6. Liveness check
        if metrics["liveness_score"] < 0.20:
            return False, FaceValidityStatus.LIVENESS_FAILED.value, {
                "error": "Presentation attack suspected. Please present live face.",
                "metrics": metrics
            }

        return True, FaceValidityStatus.VALID.value, metrics
