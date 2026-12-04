"""
Active Liveness Verification Module for FacePay.
Uses InsightFace SCRFD 5-point landmarks (eye-axis yaw parallax for head turns) and
InsightFace 2d106det 106-point landmarks (Eye Aspect Ratio trajectory for double-blink),
combined with multi-frame pixel motion & identity consistency across the sequence.
"""

import os
import cv2
import numpy as np
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from ml_engine.face.face_detector import DetectedFace, FaceDetector
from ml_engine.face.face_aligner import FaceAligner
from ml_engine.face.face_recognizer import FaceRecognizer
from ml_engine.face.presentation_attack_detector import PresentationAttackDetector, LivenessResult

try:
    from insightface.model_zoo import get_model
    from insightface.app.common import Face as InsightFaceObj
    HAS_LANDMARK_106 = True
except ImportError:
    HAS_LANDMARK_106 = False

DEFAULT_2D106_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "models", "buffalo_s", "2d106det.onnx"
)

VALID_ACTIVE_ACTIONS = ("BLINK_TWICE", "TURN_LEFT", "TURN_RIGHT")


@dataclass
class ActiveLivenessResult:
    passed: bool
    status: str  # "PASSED", "CHALLENGE_FAILED", "REPLAY_DETECTED", "SPOOF", "NO_FACE", "MULTIPLE_FACES", "MODEL_UNAVAILABLE"
    action: str
    reason: str
    best_frame_idx: int = 0
    liveness_score: float = 0.0
    liveness_status: str = "INCONCLUSIVE"
    attack_type: str = "NONE"
    diagnostics: Dict[str, Any] = field(default_factory=dict)


def compute_ear_from_106(pts: np.ndarray) -> Tuple[float, float, float]:
    """
    Compute Eye Aspect Ratio (EAR) from InsightFace 2d106det facial landmarks:
    - Right eye: corners (35, 39), upper (41, 40, 42), lower (36, 33, 37)
    - Left eye:  corners (89, 93), upper (95, 94, 96), lower (90, 87, 91)
    """
    def dist(a: int, b: int) -> float:
        return float(np.linalg.norm(pts[a] - pts[b]))

    w_r = max(1e-5, dist(35, 39))
    ear_r = (dist(41, 36) + dist(40, 33) + dist(42, 37)) / (3.0 * w_r)

    w_l = max(1e-5, dist(89, 93))
    ear_l = (dist(95, 90) + dist(94, 87) + dist(96, 91)) / (3.0 * w_l)

    return ear_r, ear_l, (ear_r + ear_l) / 2.0


def compute_eye_axis_yaw(face: DetectedFace) -> float:
    """
    Compute roll-invariant horizontal nose offset relative to the eye-line center.
    0.0 = symmetric frontal; positive = nose shifted toward image right (person turning left
    in unmirrored webcam coordinates); negative = nose shifted toward image left (turning right).
    2D planar photo perspective tilts change this metric by < 0.05, whereas real 3D head
    rotation yields >= 0.11 shift.
    """
    kps = np.array(face.landmarks, dtype=np.float32)
    re = kps[0]
    le = kps[1]
    nt = kps[2]
    eye_mid = (re + le) / 2.0
    eye_vec = le - re
    eye_dist = float(np.linalg.norm(eye_vec))
    if eye_dist < 1e-5:
        return 0.0
    unit_eye = eye_vec / eye_dist
    return float(np.dot(nt - eye_mid, unit_eye) / eye_dist)


class ActiveLivenessVerifier:
    """Server-side verifier combining SCRFD, 2d106det landmarks, ArcFace consistency, and MiniFASNet PAD."""

    def __init__(self, landmark_model_path: str = DEFAULT_2D106_PATH):
        self.landmark_model_path = landmark_model_path
        self.lm_model = None
        if HAS_LANDMARK_106 and os.path.exists(self.landmark_model_path):
            try:
                self.lm_model = get_model(
                    self.landmark_model_path, providers=["CPUExecutionProvider"]
                )
                self.lm_model.prepare(ctx_id=-1)
                print(f"✓ Loaded InsightFace 2d106det landmark model from {self.landmark_model_path}")
            except Exception as e:
                print(f"[!] Warning: Failed to load 2d106det landmark model: {e}")
                self.lm_model = None

    def is_available(self) -> bool:
        return self.lm_model is not None

    def extract_ear(self, image: np.ndarray, face: DetectedFace) -> Optional[float]:
        if self.lm_model is None:
            return None
        bx, by, bw, bh = face.box
        face_obj = InsightFaceObj(
            bbox=np.array([bx, by, bx + bw, by + bh], dtype=np.float32),
            kps=np.array(face.landmarks, dtype=np.float32),
            det_score=float(face.confidence),
        )
        pts = self.lm_model.get(image, face_obj)
        if pts is None or len(pts) < 97:
            return None
        _, _, avg_ear = compute_ear_from_106(pts)
        return avg_ear

    @staticmethod
    def _count_blinks(ear_series: List[float]) -> Tuple[int, float, float, float]:
        """Count full OPEN -> CLOSED -> OPEN blink transitions using adaptive hysteresis."""
        if not ear_series:
            return 0, 0.0, 0.0, 0.0

        open_baseline = float(np.percentile(ear_series, 85))
        min_ear = float(min(ear_series))
        max_ear = float(max(ear_series))
        ear_drop = max_ear - min_ear

        if open_baseline < 0.155 or ear_drop < 0.042:
            return 0, open_baseline, min_ear, max_ear

        closed_thresh = min(open_baseline * 0.75, open_baseline - 0.040)
        reopen_thresh = max(closed_thresh + 0.018, open_baseline * 0.85)

        blinks = 0
        state = "OPEN"
        # Require starting open or transitioning through open before counting closure
        saw_open = ear_series[0] >= reopen_thresh
        for ear in ear_series:
            if not saw_open:
                if ear >= reopen_thresh:
                    saw_open = True
                continue
            if state == "OPEN" and ear <= closed_thresh:
                state = "CLOSED"
            elif state == "CLOSED" and ear >= reopen_thresh:
                state = "OPEN"
                blinks += 1

        return blinks, open_baseline, min_ear, max_ear

    def verify_sequence(
        self,
        action: str,
        frames: List[np.ndarray],
        detector: FaceDetector,
        aligner: FaceAligner,
        recognizer: FaceRecognizer,
        pad: PresentationAttackDetector,
    ) -> ActiveLivenessResult:
        """
        Verify both passive multi-frame PAD and the specific requested active liveness action
        from raw camera frames.
        """
        if action not in VALID_ACTIVE_ACTIONS:
            return ActiveLivenessResult(
                passed=False,
                status="CHALLENGE_FAILED",
                action=action,
                reason=f"Unsupported active liveness challenge '{action}'.",
            )

        if not detector.is_available() or not pad.is_available() or not recognizer.is_available():
            return ActiveLivenessResult(
                passed=False,
                status="MODEL_UNAVAILABLE",
                action=action,
                reason="Biometric or PAD models unavailable.",
                liveness_status="MODEL_UNAVAILABLE",
            )

        if action == "BLINK_TWICE" and not self.is_available():
            return ActiveLivenessResult(
                passed=False,
                status="MODEL_UNAVAILABLE",
                action=action,
                reason="106-point eyelid landmark model unavailable.",
                liveness_status="MODEL_UNAVAILABLE",
            )

        min_required_frames = 6 if action == "BLINK_TWICE" else 4
        if not frames or len(frames) < min_required_frames:
            return ActiveLivenessResult(
                passed=False,
                status="CHALLENGE_FAILED",
                action=action,
                reason=f"Insufficient camera frames ({len(frames) if frames else 0}/{min_required_frames}) to verify '{action}'.",
            )

        # 1. Detect faces & landmarks per frame (enforce single face & continuous presence)
        valid_indices: List[int] = []
        valid_faces: List[DetectedFace] = []
        yaw_series: List[float] = []
        ear_series: List[float] = []

        for idx, frame in enumerate(frames):
            det = detector.detect(frame)
            if det.count > 1:
                return ActiveLivenessResult(
                    passed=False,
                    status="MULTIPLE_FACES",
                    action=action,
                    reason="Multiple faces detected during live challenge.",
                    liveness_status="INCONCLUSIVE",
                )
            if det.count == 1:
                face = det.faces[0]
                if action == "BLINK_TWICE":
                    ear = self.extract_ear(frame, face)
                    if ear is None:
                        continue
                    ear_series.append(ear)
                valid_indices.append(idx)
                valid_faces.append(face)
                yaw_series.append(compute_eye_axis_yaw(face))

        if len(valid_indices) < min_required_frames:
            return ActiveLivenessResult(
                passed=False,
                status="NO_FACE",
                action=action,
                reason="Face must remain clearly visible inside the guide during the entire liveness action.",
                liveness_status="INCONCLUSIVE",
            )

        # 2. Temporal frame variation across valid frames (blocks static photos & frozen loops)
        frame_diffs = []
        for i in range(len(valid_indices) - 1):
            g1 = cv2.cvtColor(frames[valid_indices[i]], cv2.COLOR_BGR2GRAY)
            g2 = cv2.cvtColor(frames[valid_indices[i + 1]], cv2.COLOR_BGR2GRAY)
            if g1.shape != g2.shape:
                g2 = cv2.resize(g2, (g1.shape[1], g1.shape[0]))
            frame_diffs.append(float(np.mean(cv2.absdiff(g1, g2))))

        min_diff = min(frame_diffs) if frame_diffs else 0.0
        avg_diff = float(np.mean(frame_diffs)) if frame_diffs else 0.0
        if min_diff < 0.20 and avg_diff < 0.40:
            return ActiveLivenessResult(
                passed=False,
                status="REPLAY_DETECTED",
                action=action,
                reason="Static or frozen video frames detected during challenge.",
                liveness_status="SPOOF_DETECTED",
                attack_type="VIDEO_REPLAY",
                diagnostics={"min_diff": round(min_diff, 4), "avg_diff": round(avg_diff, 4)},
            )

        # 3. Early Multi-frame passive PAD check across start, midpoint, and end key frames
        # Detects printed photos / screen displays immediately rather than masking spoofs as CHALLENGE_FAILED
        mid_local_idx = len(valid_indices) // 2
        early_key_local = sorted(set([0, mid_local_idx, len(valid_indices) - 1]))
        early_frames = [frames[valid_indices[i]] for i in early_key_local]
        early_boxes = [tuple(valid_faces[i].box) for i in early_key_local]
        pad_res: LivenessResult = pad.evaluate_multi_frame(early_frames, early_boxes)
        diag: Dict[str, Any] = {
            "frames_processed": len(valid_indices),
            "avg_frame_diff": round(avg_diff, 3),
            "pad_metrics": pad_res.metrics,
        }
        if not pad_res.is_live:
            mapped_status = "SPOOF" if pad_res.status == "SPOOF" else pad_res.status
            return ActiveLivenessResult(
                passed=False,
                status=mapped_status,
                action=action,
                reason=pad_res.reasons[0] if pad_res.reasons else "Passive PAD check failed on challenge frames.",
                best_frame_idx=valid_indices[0],
                liveness_score=pad_res.liveness_score,
                liveness_status="SPOOF_DETECTED" if pad_res.status == "SPOOF" else pad_res.status,
                attack_type=pad_res.attack_type,
                diagnostics=diag,
            )

        # 4. Verify requested active action from server-computed landmark trajectory
        best_local_idx = 0

        if action == "BLINK_TWICE":
            blinks, open_base, min_ear, max_ear = self._count_blinks(ear_series)
            diag.update({
                "blinks_detected": blinks,
                "open_ear_baseline": round(open_base, 4),
                "min_ear": round(min_ear, 4),
                "max_ear": round(max_ear, 4),
            })
            if blinks < 2:
                return ActiveLivenessResult(
                    passed=False,
                    status="CHALLENGE_FAILED",
                    action=action,
                    reason=f"Double-blink challenge not completed (detected {blinks}/2 clear blinks). Blink naturally twice and retry.",
                    liveness_status="INCONCLUSIVE",
                    diagnostics=diag,
                )
            # Choose best open-eye near-frontal frame for ArcFace matching, and peak-closure frame for splicing checks
            best_local_idx = int(
                max(
                    range(len(ear_series)),
                    key=lambda i: ear_series[i] - 0.35 * abs(yaw_series[i]),
                )
            )
            peak_local_idx = int(min(range(len(ear_series)), key=lambda i: ear_series[i]))
        else:
            # TURN_LEFT or TURN_RIGHT: compute trajectory relative to baseline frontal yaw
            baseline_pool = yaw_series[: max(2, len(yaw_series) // 3)]
            baseline_yaw = float(np.median(baseline_pool))
            max_yaw = float(max(yaw_series))
            min_yaw = float(min(yaw_series))
            delta_left = max_yaw - baseline_yaw
            delta_right = baseline_yaw - min_yaw
            diag.update({
                "baseline_yaw": round(baseline_yaw, 4),
                "min_yaw": round(min_yaw, 4),
                "max_yaw": round(max_yaw, 4),
                "delta_left": round(delta_left, 4),
                "delta_right": round(delta_right, 4),
            })

            min_turn_delta = 0.095
            if action == "TURN_LEFT":
                if delta_left < min_turn_delta or delta_left <= delta_right * 1.1:
                    return ActiveLivenessResult(
                        passed=False,
                        status="CHALLENGE_FAILED",
                        action=action,
                        reason="Left head-turn challenge not detected. Turn your head clearly to the left and back.",
                        liveness_status="INCONCLUSIVE",
                        diagnostics=diag,
                    )
                peak_local_idx = int(max(range(len(yaw_series)), key=lambda i: yaw_series[i]))
            else:
                if delta_right < min_turn_delta or delta_right <= delta_left * 1.1:
                    return ActiveLivenessResult(
                        passed=False,
                        status="CHALLENGE_FAILED",
                        action=action,
                        reason="Right head-turn challenge not detected. Turn your head clearly to the right and back.",
                        liveness_status="INCONCLUSIVE",
                        diagnostics=diag,
                    )
                peak_local_idx = int(min(range(len(yaw_series)), key=lambda i: yaw_series[i]))

            # Best frontal frame in the sequence for crisp ArcFace matching
            best_local_idx = int(min(range(len(yaw_series)), key=lambda i: abs(yaw_series[i] - baseline_yaw)))

        # 4. Intra-sequence identity consistency check across start, midpoint, peak-action, and end
        # (prevents swapping another person's photo or spoof mid-challenge)
        first_aligned = aligner.align(frames[valid_indices[0]], valid_faces[0])
        mid_local_idx = len(valid_indices) // 2
        mid_aligned = aligner.align(frames[valid_indices[mid_local_idx]], valid_faces[mid_local_idx])
        last_aligned = aligner.align(frames[valid_indices[-1]], valid_faces[-1])
        if first_aligned is None or mid_aligned is None or last_aligned is None:
            return ActiveLivenessResult(
                passed=False,
                status="CHALLENGE_FAILED",
                action=action,
                reason="Facial alignment failed across challenge sequence.",
                liveness_status="INCONCLUSIVE",
                diagnostics=diag,
            )
        emb_start = recognizer.extract_feature(first_aligned)
        emb_mid = recognizer.extract_feature(mid_aligned)
        emb_end = recognizer.extract_feature(last_aligned)
        if emb_start is None or emb_mid is None or emb_end is None:
            return ActiveLivenessResult(
                passed=False,
                status="MODEL_UNAVAILABLE",
                action=action,
                reason="Feature extraction failed during active liveness verification.",
                liveness_status="MODEL_UNAVAILABLE",
                diagnostics=diag,
            )
        sim_end = float(
            np.dot(emb_start, emb_end)
            / (np.linalg.norm(emb_start) * np.linalg.norm(emb_end) + 1e-8)
        )
        sim_mid = float(
            np.dot(emb_start, emb_mid)
            / (np.linalg.norm(emb_start) * np.linalg.norm(emb_mid) + 1e-8)
        )
        seq_sim = min(sim_end, sim_mid)
        diag["sequence_identity_consistency"] = round(seq_sim, 4)
        if seq_sim < 0.45:
            return ActiveLivenessResult(
                passed=False,
                status="SPOOF",
                action=action,
                reason="Face identity shifted unexpectedly during active challenge.",
                liveness_status="SPOOF_DETECTED",
                attack_type="VIDEO_REPLAY",
                diagnostics=diag,
            )

        # 6. Verify any unchecked peak/best frame passes passive PAD as well
        extra_local = [i for i in sorted(set([peak_local_idx, best_local_idx])) if i not in early_key_local]
        final_liveness_score = float(pad_res.liveness_score)
        if extra_local:
            extra_pad: LivenessResult = pad.evaluate_multi_frame(
                [frames[valid_indices[i]] for i in extra_local],
                [tuple(valid_faces[i].box) for i in extra_local],
            )
            if not extra_pad.is_live:
                mapped_status = "SPOOF" if extra_pad.status == "SPOOF" else extra_pad.status
                return ActiveLivenessResult(
                    passed=False,
                    status=mapped_status,
                    action=action,
                    reason=extra_pad.reasons[0] if extra_pad.reasons else "Passive PAD check failed on challenge peak frame.",
                    best_frame_idx=valid_indices[best_local_idx],
                    liveness_score=extra_pad.liveness_score,
                    liveness_status="SPOOF_DETECTED" if extra_pad.status == "SPOOF" else extra_pad.status,
                    attack_type=extra_pad.attack_type,
                    diagnostics={**diag, "extra_pad_metrics": extra_pad.metrics},
                )
            final_liveness_score = min(final_liveness_score, float(extra_pad.liveness_score))

        return ActiveLivenessResult(
            passed=True,
            status="PASSED",
            action=action,
            reason="Active liveness challenge and multi-frame PAD verified.",
            best_frame_idx=valid_indices[best_local_idx],
            liveness_score=final_liveness_score,
            liveness_status="LIVE",
            attack_type="NONE",
            diagnostics=diag,
        )
