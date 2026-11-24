"""
Face Recognition Inference Service.
Uses InsightFace MobileFaceNet trained with ArcFace loss (buffalo_s: w600k_mbf.onnx)
with ONNX Runtime CPUExecutionProvider to extract discriminative 512-dimensional
L2-normalized hyperspherical biometric embeddings from canonical 112x112 aligned face crops.
"""

import os
import cv2
import numpy as np
from typing import Optional, Tuple, Dict, Any

try:
    from insightface.model_zoo import get_model
    HAS_INSIGHTFACE = True
except ImportError:
    HAS_INSIGHTFACE = False

DEFAULT_MBF_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "models", "buffalo_s", "w600k_mbf.onnx"
)
DEFAULT_SFACE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "models", "face_recognition_sface_2021dec.onnx"
)


class FaceRecognizer:
    """
    MobileFaceNet ArcFace deep facial recognition encoder from InsightFace buffalo_s.
    Outputs 512-dimensional L2-normalized float32 embeddings.
    """

    def __init__(self, model_path: str = DEFAULT_MBF_PATH):
        self.model_path = model_path
        self.model_version: str = "insightface_buffalo_s_mbf_v1"
        self.preprocessing_version: str = "insightface_5pt_align_112_v1"
        self.embedding_dim: int = 512
        self.rec_model = None
        self.sface_fallback = None
        self._is_loaded: bool = False

        self._init_recognizer()

    def _init_recognizer(self):
        # 1. Primary: MobileFaceNet ArcFace (buffalo_s)
        if HAS_INSIGHTFACE and os.path.exists(self.model_path):
            try:
                self.rec_model = get_model(self.model_path, providers=["CPUExecutionProvider"])
                self.rec_model.prepare(ctx_id=-1)
                self.embedding_dim = 512
                self._is_loaded = True
                print(f"✓ Loaded InsightFace MobileFaceNet (ArcFace) from {self.model_path}")
            except Exception as e:
                print(f"[!] Failed loading MobileFaceNet from {self.model_path}: {e}")
                self.rec_model = None

        # 2. Fallback: SFace model
        if not self._is_loaded and os.path.exists(DEFAULT_SFACE_PATH):
            try:
                self.sface_fallback = cv2.FaceRecognizerSF.create(DEFAULT_SFACE_PATH, "")
                self.embedding_dim = 128
                self._is_loaded = True
                self.model_version = "sface_arcface_v1"
                print(f"✓ Loaded SFace fallback encoder from {DEFAULT_SFACE_PATH}")
            except Exception as e:
                print(f"[!] Failed loading SFace fallback: {e}")

    def is_available(self) -> bool:
        return self._is_loaded and (self.rec_model is not None or self.sface_fallback is not None)

    def extract_feature(self, aligned_face: np.ndarray) -> Optional[np.ndarray]:
        """
        Extract L2-normalized embedding vector from (112, 112, 3) canonical aligned face.
        Returns:
            np.ndarray: 512-d (or 128-d fallback) unit L2-normalized float32 vector, or None.
        """
        if not self.is_available() or aligned_face is None or aligned_face.size == 0:
            return None

        try:
            if aligned_face.shape[:2] != (112, 112):
                aligned_face = cv2.resize(aligned_face, (112, 112), interpolation=cv2.INTER_AREA)

            # 1. Primary: MobileFaceNet ArcFace
            if self.rec_model is not None:
                feat = self.rec_model.get_feat(aligned_face)
                vec = feat.flatten().astype(np.float32)
                norm = float(np.linalg.norm(vec))
                if norm == 0.0 or not np.isfinite(norm):
                    return None
                vec = vec / norm
                return vec

            # 2. Fallback: SFace
            if self.sface_fallback is not None:
                feat = self.sface_fallback.feature(aligned_face)
                vec = feat.flatten().astype(np.float32)
                norm = float(np.linalg.norm(vec))
                if norm == 0.0 or not np.isfinite(norm):
                    return None
                vec = vec / norm
                return vec

            return None
        except Exception as e:
            print(f"[!] Feature extraction error: {e}")
            return None

    extract_embedding = extract_feature

    def compute_similarity(self, embedding_a: np.ndarray, embedding_b: np.ndarray) -> float:
        """
        Calculate cosine similarity between two unit L2-normalized embeddings.
        Returns float in range [-1.0, 1.0].
        """
        if embedding_a is None or embedding_b is None:
            return 0.0
        vec_a = embedding_a.flatten()
        vec_b = embedding_b.flatten()
        dot = float(np.dot(vec_a, vec_b))
        norm_a = float(np.linalg.norm(vec_a))
        norm_b = float(np.linalg.norm(vec_b))
        if norm_a == 0.0 or norm_b == 0.0:
            return 0.0
        return float(dot / (norm_a * norm_b))
