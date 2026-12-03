"""Regression coverage for the production multi-embedding matcher crash.

The old vectorized path indexed enrolled_meta for every matrix row. A single
biometric template with several embeddings can produce extra rows, raising
IndexError and returning HTTP 500 to legitimate users.
"""

import numpy as np

from ml_engine.face.face_matcher import FaceMatcher


def _template(user_id: str, vector):
    return {
        "user_id": user_id,
        "username": "Test Customer",
        "template_id": "T-1",
        "template_status": "Active",
        "vector": vector,
    }


def test_misaligned_matrix_metadata_uses_per_template_fallback():
    # One template (and one metadata row) holds TWO feature vectors.
    reference = np.array([[1.0, 0.0, 0.0], [0.8, 0.6, 0.0]], dtype=np.float32)
    query = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    matrix = reference.copy()  # two rows, one metadata entry
    meta = [{"user_id": "U-1", "username": "Test Customer", "template_id": "T-1"}]

    result = FaceMatcher().match(
        query, [_template("U-1", reference)],
        threshold=0.45, enrolled_matrix=matrix, enrolled_meta=meta,
    )
    assert result["status"] == "MATCHED"
    assert result["matched_user_id"] == "U-1"


def test_aligned_matrix_still_matches():
    query = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    reference = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    result = FaceMatcher().match(
        query, [_template("U-1", reference)],
        enrolled_matrix=reference.reshape(1, -1),
        enrolled_meta=[{"user_id": "U-1", "username": "Test Customer", "template_id": "T-1"}],
    )
    assert result["status"] == "MATCHED"


def test_incompatible_legacy_embedding_fails_closed():
    query = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    result = FaceMatcher().match(
        query, [_template("U-1", np.array([1.0, 0.0], dtype=np.float32))],
        enrolled_matrix=np.array([[1.0, 0.0]], dtype=np.float32),
        enrolled_meta=[{"user_id": "U-1", "username": "Test Customer", "template_id": "T-1"}],
    )
    assert result["status"] == "UNKNOWN_USER"
    assert result["matched"] is False
