"""
PalmPass - Abstract Feature Extractor and Matcher Interfaces
============================================================
Defines decoupled interfaces for biometric feature extraction and template
matching, allowing experimental visible-light models to be swapped with
validated NIR palm-vein models in the future without changing the API.
"""

from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional, Tuple
import numpy as np


class BaseFeatureExtractor(ABC):
    """Abstract interface for extracting biometric embedding vectors from palm images."""

    @abstractmethod
    def extract_features(self, image: np.ndarray) -> np.ndarray:
        """
        Extract a normalized 1D feature representation vector from a preprocessed image.

        Args:
            image: Preprocessed 2D grayscale or 3D RGB palm image.

        Returns:
            1D NumPy float32 array (L2 normalized).
        """
        pass

    @property
    @abstractmethod
    def feature_dim(self) -> int:
        """Return the dimension of the output feature vector."""
        pass

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Return an identifier for the extraction model."""
        pass


class BaseBiometricMatcher(ABC):
    """Abstract interface for biometric enrollment and identification."""

    @abstractmethod
    def compute_similarity(self, template_a: np.ndarray, template_b: np.ndarray) -> float:
        """Compute similarity score between two templates (typically between 0.0 and 1.0)."""
        pass

    @abstractmethod
    def match(
        self,
        query_vector: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        threshold: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Match a query vector against a database of enrolled user templates.

        Returns:
            Result dict with matched status, user_id, similarity score, etc.
        """
        pass
