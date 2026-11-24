"""
Face Alignment Module.
Performs 5-point facial similarity alignment mapping detected facial keypoints
to the standardized 112x112 ArcFace coordinate space.
Utilizes insightface.utils.face_align.norm_crop with OpenCV affine partial 2D fallback.
"""

import cv2
import numpy as np
from typing import Optional, Union
from ml_engine.face.face_detector import DetectedFace

try:
    from insightface.utils import face_align
    HAS_INSIGHTFACE_ALIGN = True
except ImportError:
    HAS_INSIGHTFACE_ALIGN = False

REFERENCE_LANDMARKS_112 = np.array([
    [38.2946, 51.6963],   # Right eye
    [73.5318, 51.5014],   # Left eye
    [56.0252, 71.7366],   # Nose tip
    [41.5493, 92.3655],   # Right mouth corner
    [70.7299, 92.2041],   # Left mouth corner
], dtype=np.float32)


class FaceAligner:
    """
    Normalizes face pose, scale, and position into standard 112x112 aligned format.
    Supports InsightFace norm_crop and affine partial 2D transformation matrix.
    """

    def __init__(self, target_size: tuple = (112, 112)):
        self.target_size = target_size

    def align(self, image: np.ndarray, face: Union[DetectedFace, np.ndarray]) -> Optional[np.ndarray]:
        """
        Align facial crop to canonical 112x112 coordinates using 5 landmarks.
        Parameters:
            image: BGR or RGB full image array
            face: DetectedFace object or 5-point landmark array or 15-element raw array
        Returns:
            aligned: (112, 112, 3) aligned face image array, or None if alignment fails.
        """
        if image is None or image.size == 0:
            return None

        raw_array = face.raw_face_array if isinstance(face, DetectedFace) else face
        if raw_array is None:
            return None

        try:
            if isinstance(raw_array, np.ndarray) and raw_array.shape == (5, 2):
                src_pts = raw_array.astype(np.float32)
            elif len(raw_array) >= 14:
                # 5 source landmarks from 15-element array [x,y,w,h, re_x, re_y, le_x, le_y, ...]
                src_pts = np.array([
                    [raw_array[4], raw_array[5]],    # Right eye
                    [raw_array[6], raw_array[7]],    # Left eye
                    [raw_array[8], raw_array[9]],    # Nose tip
                    [raw_array[10], raw_array[11]],  # Right mouth
                    [raw_array[12], raw_array[13]],  # Left mouth
                ], dtype=np.float32)
            else:
                return None

            # 1. Primary: InsightFace norm_crop
            if HAS_INSIGHTFACE_ALIGN:
                try:
                    aligned = face_align.norm_crop(image, src_pts, image_size=self.target_size[0], mode="arcface")
                    if aligned is not None and aligned.shape[:2] == self.target_size:
                        return aligned
                except Exception:
                    pass

            # 2. Fallback: OpenCV Affine Partial 2D Transform
            M, _ = cv2.estimateAffinePartial2D(src_pts, REFERENCE_LANDMARKS_112)
            if M is None:
                # Bounding box fallback
                bx, by, bw, bh = int(raw_array[0]), int(raw_array[1]), int(raw_array[2]), int(raw_array[3])
                h, w = image.shape[:2]
                bx, by = max(0, bx), max(0, by)
                bw, bh = min(w - bx, max(1, bw)), min(h - by, max(1, bh))
                crop = image[by:by+bh, bx:bx+bw]
                return cv2.resize(crop, self.target_size, interpolation=cv2.INTER_AREA)

            aligned = cv2.warpAffine(
                image,
                M,
                self.target_size,
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REFLECT_101
            )
            return aligned

        except Exception as e:
            print(f"[!] Face alignment exception: {e}")
            return None
