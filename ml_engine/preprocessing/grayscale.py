"""
PalmPass - Grayscale Conversion Module
======================================
Converts single or multi-channel images (BGR, BGRA, RGB) into standard 8-bit
single-channel grayscale arrays.
"""

from typing import Union
import cv2
import numpy as np


def convert_to_grayscale(image: np.ndarray) -> np.ndarray:
    """
    Convert an input image array to 8-bit single-channel grayscale.

    Args:
        image: Input NumPy image array.

    Returns:
        Single-channel 8-bit grayscale NumPy array.
    """
    if not isinstance(image, np.ndarray):
        raise TypeError("Input must be a valid NumPy ndarray")

    if image.ndim == 2:
        # Already single-channel
        return image.copy()

    if image.ndim == 3:
        channels = image.shape[2]
        if channels == 1:
            return image[:, :, 0].copy()
        elif channels == 3:
            return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        elif channels == 4:
            return cv2.cvtColor(image, cv2.COLOR_BGRA2GRAY)

    raise ValueError(f"Unsupported image shape for grayscale conversion: {image.shape}")
