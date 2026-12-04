"""Regression tests for FacePay cached multi-embedding matching."""
import numpy as np
from ml_engine.face.face_matcher import FaceMatcher, build_vectorized_face_index


def template(uid, vector):
    return {"user_id": uid, "username": uid, "template_id": "T-" + uid,
            "template_status": "Active", "vector": np.asarray(vector, dtype=np.float32)}


def test_multi_embedding_cache_has_one_metadata_record_per_row():
    templates = [template("U1", [[2.0, 0, 0], [0.9, 0.3, 0]]),
                 template("U2", [0, 1, 0])]
    matrix, meta = build_vectorized_face_index(templates)
    assert matrix.shape == (3, 3)
    assert len(meta) == 3
    assert [m["user_id"] for m in meta] == ["U1", "U1", "U2"]
    np.testing.assert_allclose(np.linalg.norm(matrix, axis=1), [1, 1, 1], atol=1e-6)
    matched = FaceMatcher().match(np.array([1.0, 0, 0], dtype=np.float32), templates,
                                  enrolled_matrix=matrix, enrolled_meta=meta)
    assert matched["matched"] is True
    assert matched["matched_user_id"] == "U1"


def test_misaligned_old_cache_uses_supplied_templates_to_match():
    templates = [template("U1", [[1, 0, 0], [0.9, 0.1, 0]])]
    old_matrix = np.array([[1, 0, 0], [0.9, 0.1, 0]], dtype=np.float32)
    old_meta = [{"user_id": "U1", "username": "U1"}]
    matched = FaceMatcher().match(np.array([1.0, 0, 0], dtype=np.float32), templates,
                                  enrolled_matrix=old_matrix, enrolled_meta=old_meta)
    assert matched["matched"] is True
    assert matched["matched_user_id"] == "U1"


def test_invalid_references_are_skipped_without_crashing():
    templates = [template("BAD", [[0, 0, 0], [float("nan"), 0, 0]]),
                 template("OK", [1, 0, 0])]
    matrix, meta = build_vectorized_face_index(templates)
    assert matrix.shape == (1, 3)
    assert len(meta) == 1 and meta[0]["user_id"] == "OK"


def test_distinct_people_do_not_match_if_below_threshold():
    templates = [template("U1", [[1, 0, 0], [0.8, 0.6, 0]])]
    matrix, meta = build_vectorized_face_index(templates)
    result = FaceMatcher().match(np.array([0, 0, 1], dtype=np.float32), templates,
                                 enrolled_matrix=matrix, enrolled_meta=meta)
    assert result["matched"] is False
    assert result["status"] == "UNKNOWN_USER"
