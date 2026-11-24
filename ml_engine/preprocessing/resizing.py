"""
PalmPass - Image Resizing Module
================================
Provides aspect-ratio preserving and standard fixed-dimension resizing
for palm vein and palm print biometric processing.
"""

from typing import Tuple
import cv2
import numpy as np


def resize_image(
    image: np.ndarray,
    target_size: Tuple[int, int] = (224, 224),
    interpolation: int = cv2.INTER_AREA,
) -> np.ndarray:
    """
    Resize image to the target dimensions (width, height).

    Args:
        image: Input image array.
        target_size: (width, height) tuple. Default is (224, 224) standard for deep nets.
        interpolation: OpenCV interpolation flag.

    Returns:
        Resized image array.
    """
    if image is None or image.size == 0:
        raise ValueError("Cannot resize an empty or None image")

    target_w, target_h = target_size
    return cv2.resize(image, (target_w, target_h), interpolation=interpolation)
