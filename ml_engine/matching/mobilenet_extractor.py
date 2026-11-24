"""
PalmPass - MobileNetV3-Small Feature Extractor (Experimental Baseline)
====================================================================
Uses MobileNetV3-Small pretrained on ImageNet as a general visual feature
representation extractor.

SCIENTIFIC & ACADEMIC NOTICE:
-----------------------------
1. This model uses weights pretrained exclusively on the ImageNet-1K object dataset.
2. It has NOT been fine-tuned or trained on NIR palm-vein identity data.
3. It serves strictly as an experimental visual similarity feature extractor for
   visible-light webcam prototype evaluation.
4. It does NOT prove or validate subcutaneous vein recognition capability.
"""

from typing import Optional
import cv2
import numpy as np
import torch
import torchvision.models as models
import torchvision.transforms as transforms
from .base import BaseFeatureExtractor
from .texture_extractor import GaborTextureExtractor


class MobileNetV3FeatureExtractor(BaseFeatureExtractor):
    """
    Experimental deep feature extractor using MobileNetV3-Small ImageNet weights.
    Outputs an L2-normalized 576-dimensional embedding.
    """

    def __init__(self, use_pretrained: bool = True):
        self.device = torch.device("cpu")  # CPU target for Intel integrated graphics
        self._dim = 576
        self._fallback_extractor: Optional[GaborTextureExtractor] = None
        self._model = None

        try:
            weights = models.MobileNet_V3_Small_Weights.DEFAULT if use_pretrained else None
            model = models.mobilenet_v3_small(weights=weights)
            # Retain feature extraction and pooling backbone, remove final classifier
            model.classifier = torch.nn.Identity()
            model.eval()
            self._model = model.to(self.device)
            # Freeze all parameters
            for param in self._model.parameters():
                param.requires_grad = False
        except Exception as exc:
            print(f"[!] Warning: Could not initialize MobileNetV3 ImageNet weights ({exc}). Falling back to Gabor texture extractor.")
            self._fallback_extractor = GaborTextureExtractor()

        # ImageNet normalization standard
        self.transform = transforms.Compose([
            transforms.ToTensor(),
            transforms.Normalize(
                mean=[0.485, 0.456, 0.406],
                std=[0.229, 0.224, 0.225],
            ),
        ])

    @property
    def feature_dim(self) -> int:
        if self._fallback_extractor is not None:
            return self._fallback_extractor.feature_dim
        return self._dim

    @property
    def model_name(self) -> str:
        if self._fallback_extractor is not None:
            return f"Fallback_{self._fallback_extractor.model_name}"
        return "MobileNetV3_Small_ImageNet_Experimental"

    def extract_features(self, image: np.ndarray) -> np.ndarray:
        """
        Extract L2-normalized feature embedding from image.

        Args:
            image: 2D grayscale or 3D BGR/RGB image.

        Returns:
            Normalized 1D float32 numpy vector.
        """
        if self._fallback_extractor is not None:
            return self._fallback_extractor.extract_features(image)

        # Ensure 3-channel RGB image for ImageNet backbone
        if image.ndim == 2:
            rgb = cv2.cvtColor(image, cv2.COLOR_GRAY2RGB)
        elif image.ndim == 3:
            if image.shape[2] == 1:
                rgb = cv2.cvtColor(image[:, :, 0], cv2.COLOR_GRAY2RGB)
            elif image.shape[2] == 3:
                rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
            elif image.shape[2] == 4:
                rgb = cv2.cvtColor(image, cv2.COLOR_BGRA2RGB)
            else:
                rgb = cv2.resize(image[:, :, :3], (224, 224))
        else:
            raise ValueError(f"Invalid image array dimensions: {image.shape}")

        # Resize to standard 224x224 input
        rgb_resized = cv2.resize(rgb, (224, 224), interpolation=cv2.INTER_AREA)

        # Convert to Torch tensor
        tensor = self.transform(rgb_resized).unsqueeze(0).to(self.device)

        with torch.no_grad():
            features = self._model(tensor)
            feat_vec = features.squeeze().cpu().numpy().astype(np.float32)

        # L2 Normalization
        norm = np.linalg.norm(feat_vec)
        if norm > 0:
            feat_vec = feat_vec / norm

        return feat_vec
