"""
FacePay Biometric Facial Recognition Engine.
ArcFace-compatible pipeline: Face Detection, SCRFD 5-point landmark extraction,
Canonical 112x112 Alignment, Quality/Pose Validation, MobileFaceNet ArcFace 512-d Embedding Extraction,
and Presentation-Attack Detection (PAD).
"""

from ml_engine.face.face_detector import FaceDetector, DetectedFace, FaceDetectionResult
from ml_engine.face.face_aligner import FaceAligner
from ml_engine.face.face_validator import FaceValidator, FaceValidityStatus
from ml_engine.face.face_recognizer import FaceRecognizer
from ml_engine.face.face_matcher import FaceMatcher
from ml_engine.face.presentation_attack_detector import PresentationAttackDetector, LivenessResult

__all__ = [
    "FaceDetector",
    "DetectedFace",
    "FaceDetectionResult",
    "FaceAligner",
    "FaceValidator",
    "FaceValidityStatus",
    "FaceRecognizer",
    "FaceMatcher",
    "PresentationAttackDetector",
    "LivenessResult",
]
