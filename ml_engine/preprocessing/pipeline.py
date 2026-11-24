"""
PalmPass - Complete Modular Preprocessing Pipeline
==================================================
Performs sequential biometric image preparation:
1. Format validation & loading
2. Quality assessment heuristics
3. Grayscale conversion
4. ROI centering and standardized resizing (224x224)
5. Gaussian noise reduction
6. CLAHE local contrast enhancement
7. Optional directional Gabor vein enhancement filter bank
8. Optional intermediate image inspection output

Notice:
    Maintains all original input files unchanged.
"""

from pathlib import Path
from typing import Any, Dict, Optional, Tuple, Union
import cv2
import numpy as np

# Relative imports within package or absolute fallbacks
try:
    from .image_loader import load_image, convert_to_grayscale
    from .denoising import remove_noise
    from .enhancement import apply_clahe
    from .vein_enhancement import apply_gabor_filter
    from .resizing import resize_image
    from .roi_processing import extract_center_roi
    from .quality import assess_quality
except ImportError:
    from image_loader import load_image, convert_to_grayscale
    from denoising import remove_noise
    from enhancement import apply_clahe
    from vein_enhancement import apply_gabor_filter
    from resizing import resize_image
    from roi_processing import extract_center_roi
    from quality import assess_quality


class PalmPreprocessor:
    """Modular preprocessor for palm image verification."""

    def __init__(
        self,
        target_size: Tuple[int, int] = (224, 224),
        crop_roi: bool = True,
        apply_gabor: bool = False,
    ):
        self.target_size = target_size
        self.crop_roi = crop_roi
        self.apply_gabor = apply_gabor

    def process(
        self,
        image_input: Union[str, Path, np.ndarray],
        save_intermediate_dir: Optional[Union[str, Path]] = None,
        file_prefix: str = "sample",
    ) -> Dict[str, Any]:
        """
        Execute full preprocessing sequence on a single image.

        Args:
            image_input: File path or already-loaded NumPy image array.
            save_intermediate_dir: Optional folder to save visual inspection stages.
            file_prefix: Prefix used for saved inspection images.

        Returns:
            Dictionary containing processed stages, quality metrics, and metadata.
        """
        # Step 1: Load image safely
        if isinstance(image_input, (str, Path)):
            raw_image = load_image(image_input)
            source_path = str(image_input)
        elif isinstance(image_input, np.ndarray):
            raw_image = image_input.copy()
            source_path = "<memory_buffer>"
        else:
            raise TypeError("Expected image path or NumPy array")

        # Step 2: Quality Assessment
        metrics, warnings = assess_quality(raw_image)

        # Step 3: Grayscale conversion
        gray = convert_to_grayscale(raw_image)

        # Step 4: ROI extraction (if requested)
        if self.crop_roi:
            roi = extract_center_roi(gray, crop_fraction=0.60)
        else:
            roi = gray

        # Step 5: Standardized resizing (e.g. 224x224)
        resized = resize_image(roi, target_size=self.target_size)

        # Step 6: Noise reduction (Gaussian filter)
        denoised = remove_noise(resized)

        # Step 7: Contrast enhancement (CLAHE)
        enhanced = apply_clahe(denoised)

        # Step 8: Optional Gabor filter enhancement
        gabor_img = None
        if self.apply_gabor:
            try:
                gabor_img = apply_gabor_filter(enhanced)
            except Exception as exc:
                warnings.append(f"Gabor enhancement failed: {exc}")

        final_output = gabor_img if (self.apply_gabor and gabor_img is not None) else enhanced

        saved_files: Dict[str, str] = {}
        if save_intermediate_dir is not None:
            out_dir = Path(save_intermediate_dir)
            out_dir.mkdir(parents=True, exist_ok=True)

            stages = {
                "01_gray": gray,
                "02_resized": resized,
                "03_denoised": denoised,
                "04_clahe": enhanced,
            }
            if gabor_img is not None:
                stages["05_gabor"] = gabor_img
            stages["06_final"] = final_output

            for stage_name, stage_arr in stages.items():
                out_path = out_dir / f"{file_prefix}_{stage_name}.png"
                cv2.imwrite(str(out_path), stage_arr)
                saved_files[stage_name] = str(out_path)

        return {
            "source_path": source_path,
            "raw_shape": raw_image.shape,
            "quality_metrics": metrics,
            "quality_warnings": warnings,
            "processed_image": final_output,
            "grayscale_image": gray,
            "denoised_image": denoised,
            "enhanced_image": enhanced,
            "gabor_image": gabor_img,
            "saved_intermediates": saved_files,
        }


def main():
    """Demo runner across available SCUT ROI samples."""
    input_dir = Path("ml_engine/dataset/SCUT_PV_v1/Sample/ROI/scale1.0")
    output_dir = Path("ml_engine/dataset/SCUT_PV_v1/processed/demo")

    if not input_dir.exists():
        print(f"Sample folder not found: {input_dir}")
        return

    preprocessor = PalmPreprocessor(target_size=(224, 224), crop_roi=False, apply_gabor=True)
    images = list(input_dir.glob("*.jpg"))
    print(f"Found {len(images)} sample images to preprocess.")

    for img_path in images:
        res = preprocessor.process(
            img_path,
            save_intermediate_dir=output_dir,
            file_prefix=img_path.stem,
        )
        print(f"Processed: {img_path.name} -> Quality Warnings: {res['quality_warnings']}")

    print(f"Preprocessed images and stages saved to: {output_dir}")


if __name__ == "__main__":
    main()
