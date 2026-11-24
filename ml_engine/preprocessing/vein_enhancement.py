
import cv2
import numpy as np


def apply_gabor_filter(image):
    if image.ndim != 2:
        raise ValueError("Expected grayscale image")

    image = image.astype(np.float32) / 255.0

    responses = []

    # Four directional orientations
    orientations = [
        0,
        np.pi / 4,
        np.pi / 2,
        3 * np.pi / 4
    ]

    for theta in orientations:
        kernel = cv2.getGaborKernel(
            (31, 31),
            3.0,       # sigma
            theta,
            10.0,      # wavelength
            0.5,       # aspect ratio
            0,         # phase
            ktype=cv2.CV_32F
        )

        # Remove DC component and normalise filter strength
        kernel -= kernel.mean()
        norm = np.sum(np.abs(kernel))

        if norm > 0:
            kernel /= norm

        response = cv2.filter2D(
            image,
            cv2.CV_32F,
            kernel
        )

        responses.append(np.abs(response))

    combined = np.maximum.reduce(responses)

    # Robust scaling avoids a few strong responses dominating
    upper = np.percentile(combined, 99)

    if upper > 0:
        combined = np.clip(combined / upper, 0, 1)

    return (combined * 255).astype(np.uint8)
