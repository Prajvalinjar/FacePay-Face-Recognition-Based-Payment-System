"""
PalmPass - Image Quality Assessment Heuristics
==============================================
Evaluates visible-light optical capture quality:
- Resolution & dimensions
- Mean brightness (0-255)
- RMS contrast (standard deviation of pixel intensities)
- Blur estimation via Laplacian variance
- Saturation and underexposure pixel percentages

Notice:
    These heuristics assess visible-spectrum optical capture quality.
    They do NOT validate subcutaneous NIR palm-vein visibility or biometric accuracy.
"""

from typing import Any, Dict, List, Tuple
import cv2
import numpy as np


def assess_quality(
    image: np.ndarray,
    min_brightness: float = 25.0,
    max_brightness: float = 225.0,
    min_contrast: float = 20.0,
    min_blur_var: float = 80.0,
) -> Tuple[Dict[str, Any], List[str]]:
    """
    Run automated quality checks on an image.

    Returns:
        metrics: Dictionary of numerical scores.
        warnings: List of warning strings if thresholds are breached.
    """
    if image is None or image.size == 0:
        return {"error": "empty_frame"}, ["Frame is empty or corrupted"]

    if image.ndim == 3:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    else:
        gray = image

    h, w = gray.shape[:2]
    mean_val = float(np.mean(gray))
    contrast_std = float(np.std(gray))
    laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    total = gray.size
    dark_ratio = float(np.sum(gray < 15) / total * 100.0)
    sat_ratio = float(np.sum(gray > 245) / total * 100.0)

    metrics = {
        "width": w,
        "height": h,
        "brightness": round(mean_val, 2),
        "contrast": round(contrast_std, 2),
        "blur_laplacian_var": round(laplacian_var, 2),
        "dark_pixels_pct": round(dark_ratio, 2),
        "sat_pixels_pct": round(sat_ratio, 2),
        "is_acceptable": True,
    }

    warnings: List[str] = []

    if mean_val < min_brightness or dark_ratio > 40.0:
        warnings.append(f"Image underexposed/excessively dark (mean: {mean_val:.1f})")

    if mean_val > max_brightness or sat_ratio > 25.0:
        warnings.append(f"Image overexposed/saturated (sat: {sat_ratio:.1f}%)")

    if contrast_std < min_contrast:
        warnings.append(f"Low contrast (std: {contrast_std:.1f} < {min_contrast})")

    if laplacian_var < min_blur_var:
        warnings.append(f"Blur detected (Laplacian variance: {laplacian_var:.1f} < {min_blur_var})")

    if warnings:
        metrics["is_acceptable"] = False

    return metrics, warnings
