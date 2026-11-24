
import cv2
from pathlib import Path

from image_loader import load_image, convert_to_grayscale
from vein_enhancement import apply_gabor_filter

INPUT = Path(
    "ml_engine/dataset/SCUT_PV_v1/processed/scale1.0/1100_1_processed.png"
)

OUTPUT = Path(
    "ml_engine/dataset/SCUT_PV_v1/processed/gabor_1100_1.png"
)

image = load_image(INPUT)
gray = convert_to_grayscale(image)

enhanced = apply_gabor_filter(gray)

OUTPUT.parent.mkdir(parents=True, exist_ok=True)

cv2.imwrite(str(OUTPUT), enhanced)

cv2.imshow("Original ROI", gray)
cv2.imshow("Gabor Enhanced", enhanced)

print("Original dimensions:", gray.shape)
print("Enhanced dimensions:", enhanced.shape)
print("Saved:", OUTPUT)

cv2.waitKey(0)
cv2.destroyAllWindows()
