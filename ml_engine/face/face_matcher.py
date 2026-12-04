"""
1:N Open-Set Face Identification and Matching Service.
Evaluates query face probe against all enrolled templates.
Applies calibrated acceptance thresholds, candidate separation margins,
and independent status verification.
"""

import numpy as np
from typing import List, Dict, Any, Optional


def build_vectorized_face_index(enrolled_templates: List[Dict[str, Any]]):
    """Create one normalized BLAS row AND one metadata record per face embedding.

    Some enrolled users have a matrix of representative embeddings rather than
    one vector. Never flatten users together or normalize an entire matrix as
    one vector. Keep original templates separately for safe fallback matching.
    """
    vectors = []
    metadata = []
    embedding_dim = None
    for template in enrolled_templates:
        ref = template.get("vector")
        if ref is None:
            continue
        try:
            arr = np.asarray(ref, dtype=np.float32)
        except (ValueError, TypeError):
            continue
        if arr.ndim == 1:
            arr = arr.reshape(1, -1)
        if arr.ndim != 2 or arr.shape[1] == 0:
            continue
        for row in arr:
            if not np.all(np.isfinite(row)):
                continue
            norm = float(np.linalg.norm(row))
            if not np.isfinite(norm) or norm <= 1e-8:
                continue
            if embedding_dim is None:
                embedding_dim = row.size
            if row.size != embedding_dim:
                # Mixed legacy dimensions are handled by the safe per-template
                # matcher if query dimension differs from this cached matrix.
                continue
            vectors.append(row / norm)
            metadata.append({
                k: v for k, v in template.items()
                if k not in ("vector", "encrypted_template")
            })
    return (np.stack(vectors).astype(np.float32) if vectors else None), metadata


class FaceMatcher:
    """
    Open-set face matcher for FacePay.
    Calibrated for ArcFace/SFace 128-dimensional embeddings.
    """

    def __init__(
        self,
        default_threshold: float = 0.45,
        candidate_margin: float = 0.04,
    ):
        self.default_threshold = default_threshold
        self.candidate_margin = candidate_margin

    def match(
        self,
        query_vector: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        threshold: Optional[float] = None,
        candidate_margin: Optional[float] = None,
        enrolled_matrix: Optional[np.ndarray] = None,
        enrolled_meta: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """
        Open-set 1:N face identification.
        
        Parameters:
            query_vector: (512,) or (128,) normalized probe vector
            enrolled_templates: list of dicts with user_id, username, vector, etc.
            threshold: optional custom acceptance threshold (default: 0.45)
            candidate_margin: minimum required score gap between 1st and 2nd candidate
            enrolled_matrix: optional pre-stacked (N, D) normalized matrix for BLAS vectorization
            enrolled_meta: optional metadata list corresponding to rows of enrolled_matrix
        """
        thresh = threshold if threshold is not None else self.default_threshold
        margin = candidate_margin if candidate_margin is not None else self.candidate_margin

        if query_vector is None or (len(enrolled_templates) == 0 and enrolled_matrix is None):
            return {
                "matched": False,
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": thresh,
                "candidate_separation": 0.0,
                "candidates": [],
                "message": "No matching face template found in registered database.",
            }

        q_norm = float(np.linalg.norm(query_vector))
        if q_norm == 0.0:
            return {
                "matched": False,
                "status": "EXTRACTION_FAILED",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": thresh,
                "candidate_separation": 0.0,
                "candidates": [],
                "message": "Query vector has zero norm.",
            }

        q_unit = query_vector / q_norm
        candidates = []

        # Vectorized BLAS matrix-vector product path
        # A template can hold multiple embeddings, so stacking them can produce
        # more matrix rows than metadata records. Never index mismatched metadata:
        # use the per-template matcher below instead, preserving each identity.
        matrix_aligned = (
            enrolled_matrix is not None
            and enrolled_meta is not None
            and enrolled_matrix.ndim == 2
            and enrolled_matrix.shape[0] == len(enrolled_meta)
            and enrolled_matrix.shape[0] > 0
            and enrolled_matrix.shape[1] == q_unit.shape[0]
        )
        if matrix_aligned:
            sims = np.dot(enrolled_matrix, q_unit)
            for idx, sim in enumerate(sims):
                meta = enrolled_meta[idx]
                candidates.append({
                    "user_id": meta["user_id"],
                    "username": meta.get("username", "Customer"),
                    "template_id": meta.get("template_id"),
                    "template_status": meta.get("template_status", "Active"),
                    "similarity": round(float(sim), 4),
                })
        else:
            for cand in enrolled_templates:
                ref = cand.get("vector")
                if ref is None:
                    continue

                ref_arr = np.asarray(ref, dtype=np.float32)
                # Malformed, non-finite, or differently-sized legacy embeddings
                # cannot be compared to this query. Skip rather than crash or
                # accidentally match an incompatible biometric template.
                if (
                    ref_arr.ndim not in (1, 2)
                    or ref_arr.size == 0
                    or ref_arr.shape[-1] != q_unit.shape[0]
                    or not np.all(np.isfinite(ref_arr))
                ):
                    continue
                if ref_arr.ndim == 2:
                    # Multi-embedding reference set (centroid + medoids)
                    # Compute cosine similarity with each representative embedding
                    norms = np.linalg.norm(ref_arr, axis=1, keepdims=True)
                    valid_rows = norms[:, 0] > 1e-8
                    if not np.any(valid_rows):
                        continue
                    unit_refs = ref_arr[valid_rows] / norms[valid_rows]
                    sims = np.dot(unit_refs, q_unit)
                    sim = float(np.max(sims))
                else:
                    ref_norm = float(np.linalg.norm(ref_arr))
                    if ref_norm <= 1e-8:
                        continue
                    unit_ref = ref_arr / ref_norm
                    sim = float(np.dot(unit_ref, q_unit))
                if not np.isfinite(sim):
                    continue

                candidates.append({
                    "user_id": cand["user_id"],
                    "username": cand.get("username", "Customer"),
                    "template_id": cand.get("template_id"),
                    "template_status": cand.get("template_status", "Active"),
                    "similarity": round(sim, 4),
                })

        if not candidates:
            return {
                "matched": False,
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": thresh,
                "candidate_separation": 0.0,
                "candidates": [],
                "message": "No valid face templates available for comparison.",
            }

        # Sort descending by similarity
        candidates.sort(key=lambda x: x["similarity"], reverse=True)
        top = candidates[0]
        top_score = top["similarity"]

        # Compute candidate separation margin if 2 or more candidates exist
        separation = 0.0
        if len(candidates) > 1:
            second_score = candidates[1]["similarity"]
            separation = top_score - second_score

        # Rule 1: Calibrated threshold check
        if top_score < thresh:
            return {
                "matched": False,
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": top_score,
                "threshold": thresh,
                "candidate_separation": round(separation, 4),
                "candidates": candidates[:5],
                "message": f"Face not recognized (score {top_score:.3f} below required {thresh:.3f}).",
            }

        # Rule 2: Unvalidated Biometric Check
        # If candidate is in ReviewRequired status, block payment matching safely
        if top.get("template_status") == "ReviewRequired":
            return {
                "matched": False,
                "status": "UNVALIDATED_BIOMETRIC",
                "matched_user_id": top["user_id"],
                "matched_username": top["username"],
                "similarity_score": top_score,
                "threshold": thresh,
                "candidate_separation": round(separation, 4),
                "candidates": candidates[:5],
                "message": "Account biometric enrollment is pending administrative review. Face payments are disabled.",
            }

        # Rule 3: Candidate Ambiguity / Separation Check
        if len(candidates) > 1 and separation < margin:
            second = candidates[1]
            if second["user_id"] != top["user_id"]:
                # Check if second candidate is also above threshold
                if second["similarity"] >= thresh:
                    return {
                        "matched": False,
                        "status": "AMBIGUOUS_MATCH",
                        "matched_user_id": None,
                        "matched_username": None,
                        "similarity_score": top_score,
                        "threshold": thresh,
                        "candidate_separation": round(separation, 4),
                        "candidates": candidates[:5],
                        "message": (
                            f"Ambiguous match: separation ({separation:.3f}) between "
                            f"top candidates is below required margin ({margin:.3f})."
                        ),
                    }

        # Successful identification
        return {
            "matched": True,
            "status": "MATCHED",
            "matched_user_id": top["user_id"],
            "matched_username": top["username"],
            "similarity_score": top_score,
            "threshold": thresh,
            "candidate_separation": round(separation, 4),
            "candidates": candidates[:5],
            "message": f"Face identified successfully as {top['username']} ({top_score:.3f}).",
        }
