"""
PalmPass - Computer Vision Texture Feature Extractor
====================================================
Extracts multiscale Gabor directional energy and local spatial intensity
statistics to form a pure computer-vision feature vector.
Runs without GPU or deep learning framework dependencies.
"""

from typing import List
import cv2
import numpy as np
from .base import BaseFeatureExtractor


class GaborTextureExtractor(BaseFeatureExtractor):
    """
    Classical CV feature extractor using 4-directional Gabor filters
    and 4x4 spatial grid block histograms.
    """

    def __init__(self, grid_size: int = 4):
        self.grid_size = grid_size
        self._dim = 4 * (grid_size * grid_size * 8)  # 4 orientations x 16 blocks x 8 bins = 512

    @property
    def feature_dim(self) -> int:
        return self._dim

    @property
    def model_name(self) -> str:
        return "Gabor_Spatial_Texture_v1"

    def extract_features(self, image: np.ndarray) -> np.ndarray:
        """
        Extract normalized Gabor energy grid feature vector.
        """
        if image.ndim == 3:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        else:
            gray = image

        gray = cv2.resize(gray, (128, 128)).astype(np.float32) / 255.0

        orientations = [0, np.pi / 4, np.pi / 2, 3 * np.pi / 4]
        features: List[float] = []

        h, w = gray.shape
        block_h = h // self.grid_size
        block_w = w // self.grid_size

        for theta in orientations:
            kernel = cv2.getGaborKernel(
                (21, 21), 3.0, theta, 8.0, 0.5, 0, ktype=cv2.CV_32F
            )
            filtered = np.abs(cv2.filter2D(gray, cv2.CV_32F, kernel))

            # Compute spatial block histograms across 4x4 grid
            for by in range(self.grid_size):
                for bx in range(self.grid_size):
                    block = filtered[
                        by * block_h : (by + 1) * block_h,
                        bx * block_w : (bx + 1) * block_w,
                    ]
                    hist, _ = np.histogram(block, bins=8, range=(0.0, 1.0))
                    features.extend(hist.astype(np.float32))

        vec = np.array(features, dtype=np.float32)
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec /= norm
        return vec
