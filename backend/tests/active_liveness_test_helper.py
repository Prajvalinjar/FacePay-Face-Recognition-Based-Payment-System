"""
Test helper generating realistic camera-burst frame sequences from real face images
to exercise FacePay's server-side active liveness verifier (BLINK_TWICE, TURN_LEFT, TURN_RIGHT)
as well as adversarial static-photo, flat-tilted-photo, wrong-action, and spoof sequences.
"""

from __future__ import annotations

import base64
from typing import List, Optional

import cv2
import numpy as np

from backend.app.ml.adapter import ml_adapter


def encode_jpeg_b64(img: np.ndarray, quality: int = 90) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), int(quality)])
    if not ok:
        raise RuntimeError("Failed to encode test JPEG frame")
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def add_live_sensor_jitter(img: np.ndarray, seed: int = 0) -> np.ndarray:
    """Apply tiny per-frame camera sensor variation + 1px micro-drift so consecutive frames differ naturally."""
    rng = np.random.default_rng(seed + 101)
    out = img.astype(np.int16)
    noise = rng.integers(-2, 3, size=(img.shape[0], img.shape[1], 1), dtype=np.int16)
    out = np.clip(out + noise, 0, 255).astype(np.uint8)
    dx = (seed % 3) - 1
    dy = ((seed // 3) % 3) - 1
    if dx != 0 or dy != 0:
        mat = np.float32([[1, 0, dx * 0.4], [0, 1, dy * 0.4]])
        out = cv2.warpAffine(out, mat, (img.shape[1], img.shape[0]), borderMode=cv2.BORDER_REFLECT_101)
    return out


def _synthesize_closed_eyes(img: np.ndarray, landmarks_106: np.ndarray, closure: float) -> np.ndarray:
    """
    Smoothly lower upper-eyelid skin texture over both eyes by fraction `closure` in [0, 1].
    Preserves realistic skin lighting and natural gradient rather than flat synthetic rectangles.
    """
    if closure <= 0.05:
        return img.copy()

    out = img.copy().astype(np.float32)
    h_img, w_img = img.shape[:2]

    eye_indices = [
        [33, 35, 36, 37, 39, 40, 41, 42],  # right eye
        [87, 89, 90, 91, 93, 94, 95, 96],  # left eye
    ]
    for idxs in eye_indices:
        pts = landmarks_106[idxs]
        cx = float(np.mean(pts[:, 0]))
        cy = float(np.mean(pts[:, 1]))
        ew = float(np.max(pts[:, 0]) - np.min(pts[:, 0]))
        eh = float(np.max(pts[:, 1]) - np.min(pts[:, 1]))
        rx = max(6, int(round(ew * 0.65)))
        ry = max(5, int(round(eh * 0.95)))

        x0, x1 = max(0, int(cx - rx)), min(w_img, int(cx + rx + 1))
        y0, y1 = max(0, int(cy - ry)), min(h_img, int(cy + ry + 1))
        src_y0 = max(0, int(cy - 2.3 * ry))
        src_y1 = src_y0 + (y1 - y0)
        if src_y1 >= h_img or x1 <= x0 or y1 <= y0:
            continue

        lid_patch = img[src_y0:src_y1, x0:x1].astype(np.float32)
        orig_patch = out[y0:y1, x0:x1]

        # Elliptical mask stronger across eye center
        yy, xx = np.mgrid[0 : (y1 - y0), 0 : (x1 - x0)].astype(np.float32)
        ny = (yy - (y1 - y0) * 0.52) / max(1.0, (y1 - y0) * 0.45)
        nx = (xx - (x1 - x0) * 0.5) / max(1.0, (x1 - x0) * 0.48)
        dist2 = nx * nx + ny * ny
        mask = np.clip(1.0 - dist2, 0.0, 1.0) ** 1.1
        alpha = (mask * float(closure))[..., None]
        out[y0:y1, x0:x1] = (1.0 - alpha) * orig_patch + alpha * lid_patch

    return np.clip(out, 0, 255).astype(np.uint8)


def _synthesize_3d_head_turn_frame(
    img: np.ndarray,
    face_box: List[int],
    re_pt: np.ndarray,
    le_pt: np.ndarray,
    nose_pt: np.ndarray,
    alpha: float,
) -> np.ndarray:
    """
    Simulate true 3D head-turn parallax using curved head surface + projecting nose depth profile.
    alpha > 0 rotates face to customer's left in unmirrored camera frame;
    alpha < 0 rotates face to customer's right.
    Unlike a flat 2D planar tilt/homography, this creates genuine nose-vs-eye depth parallax.
    """
    if abs(alpha) < 1e-3:
        return img.copy()

    h, w = img.shape[:2]
    _, _, bw, bh = face_box
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    cx, cy = float((re_pt[0] + le_pt[0]) * 0.5), float(nose_pt[1])
    rx, ry = max(16.0, float(bw) * 0.58), max(20.0, float(bh) * 0.65)
    ux = np.clip((gx - cx) / rx, -1.0, 1.0)
    uy = np.clip((gy - cy) / ry, -1.0, 1.0)
    z_head = np.sqrt(np.clip(1.0 - ux * ux, 0.0, 1.0)) * np.clip(1.0 - uy * uy, 0.0, 1.0)
    nose_bump = np.exp(-(((gx - float(nose_pt[0])) / (max(12.0, bw * 0.24))) ** 2 + ((gy - float(nose_pt[1])) / (max(14.0, bh * 0.30))) ** 2))
    depth = z_head * 0.55 + nose_bump * 0.85
    mx = np.clip(gx - float(alpha) * rx * depth, 0, w - 1).astype(np.float32)
    return cv2.remap(img, mx, gy, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)


def generate_active_liveness_frames(base_img: np.ndarray, action: str) -> List[np.ndarray]:
    """
    Generate a genuine camera-burst sequence matching the requested server action
    ('BLINK_TWICE', 'TURN_LEFT', or 'TURN_RIGHT') from a frontal customer photo.
    """
    det = ml_adapter.detector.detect(base_img)
    if det.count != 1:
        raise ValueError(f"Expected 1 face in base_img, got {det.count}")
    face = det.faces[0]

    if action == "BLINK_TWICE":
        from insightface.app.common import Face as InsightFaceObj

        bx, by, bw, bh = face.box
        face_obj = InsightFaceObj(
            bbox=np.array([bx, by, bx + bw, by + bh], dtype=np.float32),
            kps=np.array(face.landmarks, dtype=np.float32),
            det_score=float(face.confidence),
        )
        pts = ml_adapter.active_liveness.lm_model.get(base_img, face_obj)
        # Profile: Open, Open, Half, Closed, Half, Open, Open, Half, Closed, Half, Open, Open
        closures = [0.0, 0.0, 0.55, 0.96, 0.55, 0.0, 0.0, 0.55, 0.96, 0.55, 0.0, 0.0]
        return [
            add_live_sensor_jitter(_synthesize_closed_eyes(base_img, pts, c), seed=idx)
            for idx, c in enumerate(closures)
        ]

    if action in ("TURN_LEFT", "TURN_RIGHT"):
        re_pt = np.array(face.landmarks[0], dtype=np.float32)
        le_pt = np.array(face.landmarks[1], dtype=np.float32)
        nose_pt = np.array(face.landmarks[2], dtype=np.float32)
        sign = 1.0 if action == "TURN_LEFT" else -1.0
        shifts = [0.0, 0.0, 0.24, 0.44, 0.44, 0.24, 0.0]
        return [
            add_live_sensor_jitter(
                _synthesize_3d_head_turn_frame(base_img, face.box, re_pt, le_pt, nose_pt, sign * s),
                seed=idx + 30,
            )
            for idx, s in enumerate(shifts)
        ]

    raise ValueError(f"Unsupported challenge action: {action}")


def generate_static_photo_frames(base_img: np.ndarray, count: int = 10) -> List[np.ndarray]:
    """Simulate waving/holding a static photo in front of camera (temporal noise only, zero real blink/3D yaw)."""
    return [add_live_sensor_jitter(base_img, seed=i) for i in range(count)]


def generate_flat_perspective_tilt_frames(base_img: np.ndarray, direction: str = "LEFT") -> List[np.ndarray]:
    """
    Simulate rotating/tilting a flat 2D printed photograph or phone display horizontally
    using planar homography (no 3D nose-vs-orbital depth parallax).
    """
    h, w = base_img.shape[:2]
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    factors = [0.0, 0.0, 0.08, 0.14, 0.14, 0.08, 0.0]
    sign = 1.0 if direction == "LEFT" else -1.0
    frames: List[np.ndarray] = []
    for i, f in enumerate(factors):
        inset_left = h * f * (0.6 if sign > 0 else 0.1)
        inset_right = h * f * (0.1 if sign > 0 else 0.6)
        shift_x = w * f * 0.22 * sign
        dst = np.float32([
            [max(0, shift_x), inset_left],
            [min(w, w + shift_x), inset_right],
            [min(w, w + shift_x), h - inset_right],
            [max(0, shift_x), h - inset_left],
        ])
        mat = cv2.getPerspectiveTransform(src, dst)
        warped = cv2.warpPerspective(base_img, mat, (w, h), borderMode=cv2.BORDER_REFLECT_101)
        frames.append(add_live_sensor_jitter(warped, seed=i + 70))
    return frames


def generate_live_scan_payload(
    base_img: np.ndarray,
    session: dict,
    *,
    sample_id: str = "SMPL-ACTIVE-1",
) -> dict:
    """Build a complete /merchant/payments/{id}/scan request JSON matching the session's challenge."""
    action: Optional[str] = session.get("challenge_action")
    nonce: Optional[str] = session.get("challenge_nonce")
    if not action or not nonce:
        raise ValueError(f"Payment session missing active challenge metadata: {session}")
    frames = generate_active_liveness_frames(base_img, action)
    encoded_frames = [encode_jpeg_b64(f, quality=88) for f in frames]
    return {
        "capture": {
            "image": encode_jpeg_b64(frames[0], quality=92),
            "sampleId": sample_id,
            "source": "browser-rgb",
            "input_mode": "RAW_RGB",
        },
        "challenge_nonce": nonce,
        "frames": encoded_frames,
    }
