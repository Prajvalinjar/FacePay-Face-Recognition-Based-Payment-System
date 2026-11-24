"""
PalmPass - ROI Processing Module
================================
Provides palm region-of-interest cropping, normalization, and bounding
box extraction for standardized biometric processing.
"""

from typing import Optional, Tuple
import cv2
import numpy as np


def extract_center_roi(
    image: np.ndarray,
    crop_fraction: float = 0.55
) -> np.ndarray:
    """
    Extract a central region-of-interest (ROI) rectangle from a captured palm frame.
    For unconstrained webcam capture, this focuses on the center of the palm.

    Args:
        image: Input image array.
        crop_fraction: Proportion of width/height to crop from center (0.2 to 0.9).

    Returns:
        Cropped central ROI array.
    """
    if image is None or image.size == 0:
        raise ValueError("Cannot extract ROI from empty image")

    h, w = image.shape[:2]
    crop_w = int(w * crop_fraction)
    crop_h = int(h * crop_fraction)

    start_x = max(0, (w - crop_w) // 2)
    start_y = max(0, (h - crop_h) // 2)

    return image[start_y : start_y + crop_h, start_x : start_x + crop_w].copy()
