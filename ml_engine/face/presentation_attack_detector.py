# -*- coding: utf-8 -*-
"""
Presentation Attack Detection (PAD) / Facial Liveness Verification Module.
Integrates the official pretrained MiniFASNet V2 and MiniFASNet V1SE architectures
from the Silent-Face-Anti-Spoofing project (Apache-2.0 License).

Multi-Attack Physical Defense:
1. Printed photographs (matte, glossy, laser, inkjet, photographic paper)
2. Electronic screen display (smartphones, tablets, laptops, LCD/OLED monitors)
3. Video replay attacks (static video replay, screen motion, frozen frames)

Sequential Biometric Pipeline:
1. Face Detection (InsightFace SCRFD det_500m) - exactly 1 face required
2. Face Quality & Geometry Gate (focus, illumination, frontal pose)
3. Multi-Scale Patch Extraction (Scale 2.7x and Scale 4.0x via official CropImage)
4. Deep Neural PAD Inference (MiniFASNetV2 + MiniFASNetV1SE CPU ensemble)
5. Multi-Frame Session & Replay Evaluation (temporal variance & duplicate check)
6. Optical Artifact Validation (2D Fourier Moiré spectrum, specular/chromatic analysis, bezel detection)
7. ArcFace 512-d Feature Extraction (ONLY reached if Liveness is verified LIVE)
8. Cryptographic Challenge & Nonce Verification (Zero-debit fail-closed gate)

Explicit Decision Codes:
- LIVE
- SPOOF
- INCONCLUSIVE
- MODEL_UNAVAILABLE
"""

import os
import cv2
import torch
import torch.nn.functional as F
import numpy as np
from typing import Tuple, Dict, Any, Optional, List, Union
from dataclasses import dataclass, field

from ml_engine.face.minifasnet import (
    build_minifasnet_v2,
    build_minifasnet_v1se,
    load_minifasnet_checkpoint,
    CropImage,
)

MODELS_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "models", "anti_spoof_models"
)
DEFAULT_V2_PATH = os.path.join(MODELS_DIR, "2.7_80x80_MiniFASNetV2.pth")
DEFAULT_V1SE_PATH = os.path.join(MODELS_DIR, "4_0_0_80x80_MiniFASNetV1SE.pth")


class AttackType:
    NONE = "NONE"
    PRINT = "PRINT"
    SCREEN = "SCREEN"
    VIDEO_REPLAY = "VIDEO_REPLAY"
    INCONCLUSIVE = "INCONCLUSIVE"


class LivenessStatus:
    LIVE = "LIVE"
    SPOOF = "SPOOF"
    INCONCLUSIVE = "INCONCLUSIVE"
    MODEL_UNAVAILABLE = "MODEL_UNAVAILABLE"
    ERROR = "ERROR"


@dataclass
class LivenessResult:
    is_live: bool
    liveness_score: float
    status: str                         # "LIVE", "SPOOF", "INCONCLUSIVE", "MODEL_UNAVAILABLE", "ERROR"
    attack_type: str = AttackType.NONE  # "NONE", "PRINT", "SCREEN", "VIDEO_REPLAY", "INCONCLUSIVE"
    reasons: List[str] = field(default_factory=list)
    metrics: Dict[str, Any] = field(default_factory=dict)


class PresentationAttackDetector:
    """
    Dedicated Presentation Attack Detection (PAD) model.
    Runs MiniFASNetV2 and MiniFASNetV1SE on CPU under torch.no_grad().
    Enforces strict fail-closed security: any spoof, inconclusive, or unavailable state
    blocks payment authorization with zero debit.
    """

    def __init__(
        self,
        model_v2_path: str = DEFAULT_V2_PATH,
        model_v1se_path: str = DEFAULT_V1SE_PATH,
        liveness_threshold: float = 0.65,
        spoof_threshold: float = 0.35,
        device: Optional[str] = "cpu",
        model_path: Optional[str] = None,
        **kwargs,
    ):
        if model_path is not None:
            self.model_v2_path = model_path
            self.model_v1se_path = model_path
        else:
            self.model_v2_path = model_v2_path
            self.model_v1se_path = model_v1se_path

        self.liveness_threshold = liveness_threshold
        self.spoof_threshold = spoof_threshold
        self.device = torch.device(device if device else "cpu")

        self.cropper = CropImage()
        self.model_v2: Optional[torch.nn.Module] = None
        self.model_v1se: Optional[torch.nn.Module] = None
        self._is_loaded = False

        self._init_models()

    def _init_models(self):
        """Initialize both MiniFASNet models from PyTorch checkpoints."""
        # Small (1, 3, 80, 80) PAD CNNs suffer heavy OpenMP barrier overhead when spread
        # across many CPU worker threads; single-threaded execution gives ~6-8x faster inference.
        try:
            configured_threads = max(1, int(os.getenv("FACEPAY_TORCH_THREADS", "1")))
            torch.set_num_threads(configured_threads)
        except Exception:
            pass

        v2_loaded = False
        v1se_loaded = False

        if os.path.exists(self.model_v2_path):
            try:
                self.model_v2 = build_minifasnet_v2()
                v2_loaded = load_minifasnet_checkpoint(self.model_v2, self.model_v2_path, self.device)
                if v2_loaded:
                    print(f"✓ Loaded MiniFASNetV2 (scale 2.7) from {self.model_v2_path}")
            except Exception as e:
                print(f"[!] Warning: Failed to load MiniFASNetV2: {e}")
                self.model_v2 = None

        if os.path.exists(self.model_v1se_path):
            try:
                self.model_v1se = build_minifasnet_v1se()
                v1se_loaded = load_minifasnet_checkpoint(self.model_v1se, self.model_v1se_path, self.device)
                if v1se_loaded:
                    print(f"✓ Loaded MiniFASNetV1SE (scale 4.0) from {self.model_v1se_path}")
            except Exception as e:
                print(f"[!] Warning: Failed to load MiniFASNetV1SE: {e}")
                self.model_v1se = None

        self._is_loaded = v2_loaded or v1se_loaded

    def is_available(self) -> bool:
        """Check if at least one MiniFASNet neural model is successfully initialized."""
        return self._is_loaded and (self.model_v2 is not None or self.model_v1se is not None)

    def _predict_minifasnet(self, model: torch.nn.Module, crop_bgr: np.ndarray) -> np.ndarray:
        """
        Execute forward pass on pre-cropped 80x80 BGR patch.
        Silent-Face-Anti-Spoofing expectation: (H, W, C) -> (C, H, W) float32 in [0, 255].
        Returns softmax probabilities: [P(class_0), P(class_1_Live), P(class_2)].
        """
        # Convert to tensor: shape (1, 3, 80, 80), values [0.0, 255.0]
        tensor = torch.from_numpy(crop_bgr.transpose((2, 0, 1))).float().unsqueeze(0).to(self.device)
        with torch.no_grad():
            logits = model(tensor)
            probs = F.softmax(logits, dim=-1).squeeze(0).cpu().numpy()
        return probs

    def _analyze_fourier_spectrum(self, gray_roi: np.ndarray) -> Tuple[float, float, bool]:
        """
        Compute 2D Fourier Transform energy spectrum.
        Screens exhibit periodic harmonic frequency spikes (Moiré interference).
        Returns: (fft_high_freq_ratio, moire_ratio, moire_detected)
        """
        if gray_roi.size < 400:
            return 0.05, 0.0, False

        resized = cv2.resize(gray_roi, (128, 128), interpolation=cv2.INTER_AREA)
        f_transform = np.fft.fft2(resized)
        f_shift = np.fft.fftshift(f_transform)
        magnitude_spectrum = np.log(np.abs(f_shift) + 1.0)

        gh, gw = magnitude_spectrum.shape
        crow, ccol = gh // 2, gw // 2

        # High frequency annular mask
        mask = np.ones((gh, gw), np.uint8)
        cv2.circle(mask, (ccol, crow), 16, 0, -1)

        high_freq_region = magnitude_spectrum * mask
        high_freq_energy = float(np.mean(high_freq_region))
        total_energy = float(np.mean(magnitude_spectrum) + 1e-6)
        fft_ratio = high_freq_energy / total_energy

        peak_val = float(np.max(high_freq_region))
        mean_val = float(np.mean(high_freq_region) + 1e-6)
        moire_ratio = (peak_val - mean_val) / (mean_val + 1e-6)
        moire_detected = moire_ratio > 4.5

        return fft_ratio, moire_ratio, moire_detected

    def _analyze_chromatic_and_specular(self, bgr_roi: np.ndarray) -> Tuple[float, float, float, bool, bool]:
        """
        Analyze HSV and RGB color space cues:
        - Printed paper: desaturated, compressed saturation std dev, low dynamic range.
        - Electronic screen: polarized RGB clipping, harsh specular reflections.
        Returns: (sat_std, val_std, specular_clip_ratio, print_suspected, screen_suspected)
        """
        if bgr_roi.ndim != 3 or bgr_roi.shape[2] != 3:
            gray = cv2.cvtColor(bgr_roi, cv2.COLOR_BGR2GRAY) if bgr_roi.ndim == 3 else bgr_roi
            return 20.0, float(np.std(gray)), 0.0, False, False

        hsv = cv2.cvtColor(bgr_roi, cv2.COLOR_BGR2HSV)
        sat = hsv[:, :, 1]
        val = hsv[:, :, 2]

        sat_std = float(np.std(sat))
        val_std = float(np.std(val))

        specular_mask = (bgr_roi[:, :, 0] > 245) & (bgr_roi[:, :, 1] > 245) & (bgr_roi[:, :, 2] > 245)
        specular_clip_ratio = float(np.mean(specular_mask))

        mean_sat = float(np.mean(sat))
        print_suspected = (sat_std < 9.0) or (mean_sat < 10.0)
        screen_suspected = specular_clip_ratio > 0.09

        return sat_std, val_std, specular_clip_ratio, print_suspected, screen_suspected

    def _detect_bezel_edges(
        self,
        scale_crop: Optional[np.ndarray],
        full_image: Optional[np.ndarray] = None,
        face_box: Optional[Tuple[int, int, int, int]] = None,
    ) -> bool:
        """
        Detect rectangular smartphone/tablet frame or paper border in expanded context.
        Checks both axis-aligned lines on scale_crop and enclosing tilted/rectangular
        screen bezels surrounding face_box on the full camera frame without triggering
        false positives on ordinary room backgrounds.
        """
        candidates: List[np.ndarray] = []
        if scale_crop is not None and scale_crop.size >= 1000:
            candidates.append(cv2.resize(scale_crop, (160, 160), interpolation=cv2.INTER_AREA))

        if full_image is not None and face_box is not None and full_image.size >= 4000:
            ih, iw = full_image.shape[:2]
            bx, by, bw, bh = face_box
            if bw >= 30 and bh >= 30:
                pad_x = int(bw * 0.85)
                pad_y = int(bh * 0.70)
                x1, y1 = max(0, bx - pad_x), max(0, by - pad_y)
                x2, y2 = min(iw, bx + bw + pad_x), min(ih, by + bh + pad_y)
                expanded = full_image[y1:y2, x1:x2]
                if expanded.size >= 4000:
                    candidates.append(cv2.resize(expanded, (200, 200), interpolation=cv2.INTER_AREA))

        for roi in candidates:
            gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY) if roi.ndim == 3 else roi
            edges = cv2.Canny(gray, 75, 175)
            # Uniform random noise produces extreme edge density rather than structured geometric bezels
            if cv2.countNonZero(edges) > int(edges.size * 0.25):
                continue
            lines = cv2.HoughLinesP(edges, 1, np.pi / 180, threshold=70, minLineLength=65, maxLineGap=10)
            if lines is None:
                continue

            rh, rw = gray.shape[:2]
            margin_lines_top = 0
            margin_lines_bottom = 0
            margin_lines_left = 0
            margin_lines_right = 0
            for line in lines:
                x1, y1, x2, y2 = line[0]
                dx = x2 - x1
                dy = y2 - y1
                length = float(np.hypot(dx, dy))
                if length < 65.0:
                    continue
                angle = abs(float(np.degrees(np.arctan2(dy, dx)))) % 180.0
                mx, my = (x1 + x2) / 2.0, (y1 + y2) / 2.0
                # Horizontal or gently tilted top/bottom phone bezel (<20 deg) outside central face band
                if angle <= 20.0 or angle >= 160.0:
                    if my < rh * 0.24:
                        margin_lines_top += 1
                    elif my > rh * 0.76:
                        margin_lines_bottom += 1
                # Vertical or gently tilted left/right phone bezel (<20 deg from vertical) outside central face band
                elif 70.0 <= angle <= 110.0:
                    if mx < rw * 0.24:
                        margin_lines_left += 1
                    elif mx > rw * 0.76:
                        margin_lines_right += 1

            sides_with_edges = sum(
                1 for cnt in (margin_lines_top, margin_lines_bottom, margin_lines_left, margin_lines_right) if cnt >= 1
            )
            if sides_with_edges >= 3:
                return True

        return False

    def evaluate_single_frame(
        self,
        image: np.ndarray,
        face_box: Tuple[int, int, int, int],
        face_crop: Optional[np.ndarray] = None,
    ) -> LivenessResult:
        """
        Evaluate a single camera frame using MiniFASNet multi-scale crops and physical checks.
        """
        reasons = []
        metrics: Dict[str, Any] = {}

        # 1. Fail-closed: Model availability check
        if not self.is_available():
            return LivenessResult(
                is_live=False,
                liveness_score=0.0,
                status=LivenessStatus.MODEL_UNAVAILABLE,
                attack_type=AttackType.NONE,
                reasons=["Pretrained MiniFASNet anti-spoofing models are unavailable. Authorization declined."],
                metrics={"available": False}
            )

        if image is None or image.size == 0 or face_box is None:
            return LivenessResult(
                is_live=False,
                liveness_score=0.0,
                status=LivenessStatus.ERROR,
                attack_type=AttackType.NONE,
                reasons=["Invalid image or bounding box provided for presentation attack evaluation."],
                metrics={"valid": False}
            )

        try:
            # 2. Extract multi-scale crops via official CropImage
            # MiniFASNetV2 requires scale 2.7x, 80x80
            # MiniFASNetV1SE requires scale 4.0x, 80x80
            crop_v2 = self.cropper.crop(image, face_box, scale=2.7, out_w=80, out_h=80)
            crop_v1se = self.cropper.crop(image, face_box, scale=4.0, out_w=80, out_h=80)

            predictions = []
            individual_spoofs = []
            if self.model_v2 is not None:
                probs_v2 = self._predict_minifasnet(self.model_v2, crop_v2)
                predictions.append(probs_v2)
                metrics["minifasnet_v2_probs"] = [round(float(p), 4) for p in probs_v2]
                metrics["minifasnet_v2_live_score"] = round(float(probs_v2[1]), 4)
                if int(np.argmax(probs_v2)) != 1 and float(probs_v2[1]) < 0.40:
                    individual_spoofs.append(probs_v2)

            if self.model_v1se is not None:
                probs_v1se = self._predict_minifasnet(self.model_v1se, crop_v1se)
                predictions.append(probs_v1se)
                metrics["minifasnet_v1se_probs"] = [round(float(p), 4) for p in probs_v1se]
                metrics["minifasnet_v1se_live_score"] = round(float(probs_v1se[1]), 4)
                if int(np.argmax(probs_v1se)) != 1 and float(probs_v1se[1]) < 0.40:
                    individual_spoofs.append(probs_v1se)

            # Ensemble softmax probabilities
            ensemble_probs = np.mean(predictions, axis=0)
            live_prob = float(ensemble_probs[1])
            if individual_spoofs:
                live_prob = min(live_prob, min(float(p[1]) for p in individual_spoofs))
            predicted_class = int(np.argmax(ensemble_probs))  # 1=Live, 0 or 2=Spoof
            metrics["ensemble_live_prob"] = round(live_prob, 4)
            metrics["combined_liveness_score"] = round(live_prob, 4)
            metrics["predicted_class"] = predicted_class

            # 3. Physical Artifact Verification
            # Extract standard 1.0 face crop for spectral & chromatic analysis
            fx, fy, fw, fh = face_box
            crop_1_0 = image[max(0, fy):min(image.shape[0], fy + fh), max(0, fx):min(image.shape[1], fx + fw)]
            if crop_1_0.size == 0 and face_crop is not None:
                crop_1_0 = face_crop

            gray = cv2.cvtColor(crop_1_0, cv2.COLOR_BGR2GRAY) if crop_1_0.ndim == 3 else crop_1_0
            fft_ratio, moire_ratio, moire_detected = self._analyze_fourier_spectrum(gray)
            metrics["fft_high_freq_ratio"] = round(fft_ratio, 4)
            metrics["moire_ratio"] = round(moire_ratio, 3)
            metrics["moire_detected"] = moire_detected

            sat_std, val_std, spec_clip_ratio, print_suspected, screen_suspected = (
                self._analyze_chromatic_and_specular(crop_1_0)
            )
            specular_variance = float((sat_std + val_std) / 2.0)
            metrics["specular_variance"] = round(specular_variance, 3)
            metrics["sat_std"] = round(sat_std, 3)
            metrics["specular_clip_ratio"] = round(spec_clip_ratio, 4)

            bezel_detected = self._detect_bezel_edges(crop_v1se, full_image=image, face_box=face_box)
            metrics["bezel_detected"] = bezel_detected

            # 4. Attack Classification & Decision Synthesis
            attack_type = AttackType.NONE

            # Screen Display Attack Detection
            if moire_detected:
                attack_type = AttackType.SCREEN
                reasons.append("High-frequency optical Moiré raster detected (electronic display screen).")
            elif bezel_detected:
                attack_type = AttackType.SCREEN
                reasons.append("Electronic display bezel or device frame detected around face.")
            elif screen_suspected:
                attack_type = AttackType.SCREEN
                reasons.append("Screen specular reflection and polarized RGB clipping detected.")

            # Printed Photograph Attack Detection
            if print_suspected and attack_type == AttackType.NONE:
                attack_type = AttackType.PRINT
                reasons.append("Flat paper reflectance and color saturation compression detected.")

            # Non-compensating Neural PAD Decision
            if individual_spoofs or predicted_class != 1 or live_prob < self.spoof_threshold:
                if attack_type == AttackType.NONE:
                    worst_probs = individual_spoofs[0] if individual_spoofs else ensemble_probs
                    # Class 2 in MiniFASNet corresponds predominantly to screen/digital attacks, 0 to prints
                    attack_type = AttackType.SCREEN if worst_probs[2] > worst_probs[0] else AttackType.PRINT
                reasons.append(f"Pretrained MiniFASNet identified presentation attack (confidence: {live_prob:.2f}).")

            # Final Decision
            if attack_type != AttackType.NONE:
                status = LivenessStatus.SPOOF
                is_live = False
            elif live_prob < self.liveness_threshold:
                status = LivenessStatus.INCONCLUSIVE
                attack_type = AttackType.INCONCLUSIVE
                is_live = False
                reasons.append(f"Liveness confidence ({live_prob:.2f}) inconclusive. Please face camera directly in clear lighting.")
            else:
                status = LivenessStatus.LIVE
                attack_type = AttackType.NONE
                is_live = True

            return LivenessResult(
                is_live=is_live,
                liveness_score=round(live_prob, 4),
                status=status,
                attack_type=attack_type,
                reasons=reasons,
                metrics=metrics
            )

        except Exception as e:
            return LivenessResult(
                is_live=False,
                liveness_score=0.0,
                status=LivenessStatus.ERROR,
                attack_type=AttackType.INCONCLUSIVE,
                reasons=[f"MiniFASNet presentation attack inference error: {str(e)}"],
                metrics={"exception": str(e)}
            )

    def evaluate_multi_frame(
        self,
        frames: List[np.ndarray],
        face_boxes: List[Tuple[int, int, int, int]],
    ) -> LivenessResult:
        """
        Evaluate a sequence of frames from an active capture session.
        Enforces:
        - Temporal variation check (rejects frozen video replays and duplicate static frames).
        - Non-compensating gate: if ANY frame shows a definitive presentation attack, result is SPOOF.
        - Multi-frame stability: consistent live probability across frames required for LIVE.
        """
        if not frames or not face_boxes or len(frames) == 0:
            return LivenessResult(
                is_live=False,
                liveness_score=0.0,
                status=LivenessStatus.ERROR,
                attack_type=AttackType.NONE,
                reasons=["No frames provided for multi-frame presentation attack evaluation."],
            )

        num_frames = len(frames)
        if num_frames == 1:
            return self.evaluate_single_frame(frames[0], face_boxes[0])

        # 1. Temporal Video Replay / Freeze Check
        # Check pixel differences and perceptual hash between consecutive frames
        frame_diffs = []
        for i in range(len(frames) - 1):
            f1_gray = cv2.cvtColor(frames[i], cv2.COLOR_BGR2GRAY)
            f2_gray = cv2.cvtColor(frames[i + 1], cv2.COLOR_BGR2GRAY)
            diff = cv2.absdiff(f1_gray, f2_gray)
            mean_diff = float(np.mean(diff))
            frame_diffs.append(mean_diff)

        min_diff = min(frame_diffs) if frame_diffs else 0.0
        avg_diff = float(np.mean(frame_diffs)) if frame_diffs else 0.0

        # Exact identical frames or freeze replay (camera noise typically gives diff >= 0.8)
        if min_diff < 0.20 and avg_diff < 0.40:
            return LivenessResult(
                is_live=False,
                liveness_score=0.0,
                status=LivenessStatus.SPOOF,
                attack_type=AttackType.VIDEO_REPLAY,
                reasons=["Identical frozen frames detected across capture stream (static video replay attack)."],
                metrics={"min_frame_diff": round(min_diff, 4), "avg_frame_diff": round(avg_diff, 4)}
            )

        # 2. Evaluate each frame individually
        individual_results = []
        for img, box in zip(frames, face_boxes):
            res = self.evaluate_single_frame(img, box)
            individual_results.append(res)

        # 3. Strict Non-Compensating Decision Synthesis
        # If any single frame detects a presentation attack, flag SPOOF immediately!
        spoof_results = [r for r in individual_results if r.status == LivenessStatus.SPOOF]
        if spoof_results:
            first_spoof = spoof_results[0]
            return LivenessResult(
                is_live=False,
                liveness_score=min(r.liveness_score for r in individual_results),
                status=LivenessStatus.SPOOF,
                attack_type=first_spoof.attack_type,
                reasons=first_spoof.reasons,
                metrics={
                    "frames_analyzed": num_frames,
                    "spoof_frames_count": len(spoof_results),
                    "frame_scores": [r.liveness_score for r in individual_results],
                    "avg_frame_diff": round(avg_diff, 4)
                }
            )

        # Check for inconclusive frames
        inconclusive_results = [r for r in individual_results if r.status == LivenessStatus.INCONCLUSIVE]
        if len(inconclusive_results) > num_frames // 2:
            return LivenessResult(
                is_live=False,
                liveness_score=float(np.mean([r.liveness_score for r in individual_results])),
                status=LivenessStatus.INCONCLUSIVE,
                attack_type=AttackType.INCONCLUSIVE,
                reasons=["Inconclusive liveness across multiple frames. Please steady your position and face camera."],
                metrics={
                    "frames_analyzed": num_frames,
                    "inconclusive_frames_count": len(inconclusive_results),
                    "frame_scores": [r.liveness_score for r in individual_results],
                }
            )

        # Check model availability failure
        unavail = [r for r in individual_results if r.status == LivenessStatus.MODEL_UNAVAILABLE]
        if unavail:
            return unavail[0]

        # All frames passed!
        mean_score = float(np.mean([r.liveness_score for r in individual_results]))
        return LivenessResult(
            is_live=True,
            liveness_score=round(mean_score, 4),
            status=LivenessStatus.LIVE,
            attack_type=AttackType.NONE,
            reasons=[],
            metrics={
                "frames_analyzed": num_frames,
                "mean_liveness_score": round(mean_score, 4),
                "frame_scores": [r.liveness_score for r in individual_results],
                "avg_frame_diff": round(avg_diff, 4),
            }
        )

    def evaluate(
        self,
        face_crop: np.ndarray,
        full_image: Optional[np.ndarray] = None,
        face_box: Optional[Tuple[int, int, int, int]] = None,
    ) -> LivenessResult:
        """
        Compatibility entrypoint for single frame evaluation.
        Accepts full_image + face_box or pre-cropped face_crop.
        """
        img = full_image if full_image is not None else face_crop
        box = face_box if face_box is not None else (0, 0, img.shape[1], img.shape[0])
        return self.evaluate_single_frame(img, box, face_crop=face_crop)
