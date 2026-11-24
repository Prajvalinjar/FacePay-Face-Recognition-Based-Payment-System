"""
PalmPass - Calibrated Open-Set Biometric Similarity Matcher
==========================================================
Computes normalized cosine similarity between 128-dimensional biometric embeddings.
Enforces open-set 1:N matching:
1. Strict decision threshold (default calibrated: 0.85).
2. Candidate separation margin (default: 0.04) between top candidate and second candidate.
3. Explicit 'UNKNOWN_USER' rejection. Never defaults to nearest candidate when conditions fail.
"""

from typing import Any, Dict, List, Optional
import numpy as np
from .base import BaseBiometricMatcher


class PalmSimilarityMatcher(BaseBiometricMatcher):
    """
    Open-set 1:N cosine similarity biometric matcher with threshold calibration
    and candidate separation margin checks.
    """

    def __init__(self, default_threshold: float = 0.85, candidate_margin: float = 0.04):
        self.default_threshold = default_threshold
        self.candidate_margin = candidate_margin

    def compute_similarity(self, template_a: np.ndarray, template_b: np.ndarray) -> float:
        """
        Compute normalized cosine similarity in range [0.0, 1.0].
        Supports multi-embedding representative template sets (K, 128).
        """
        a = np.asarray(template_a, dtype=np.float32)
        b = np.asarray(template_b, dtype=np.float32)

        if a.ndim == 2 and b.ndim == 1:
            a, b = b, a

        if b.ndim == 2:
            a_flat = a.flatten()
            norm_a = np.linalg.norm(a_flat)
            if norm_a == 0.0:
                return 0.0
            norm_b = np.linalg.norm(b, axis=1)
            sims = np.dot(b, a_flat) / (norm_b * norm_a + 1e-8)
            sims = np.clip(sims, 0.0, 1.0)
            return float(np.max(sims))

        a = a.flatten()
        b = b.flatten()
        norm_a = np.linalg.norm(a)
        norm_b = np.linalg.norm(b)

        if norm_a == 0.0 or norm_b == 0.0:
            return 0.0

        cos_sim = float(np.dot(a, b) / (norm_a * norm_b))
        # Clamp to [0.0, 1.0] for biometric scoring
        return max(0.0, min(1.0, (cos_sim + 1.0) / 2.0 if cos_sim < 0 else cos_sim))

    def match(
        self,
        query_vector: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        threshold: Optional[float] = None,
        candidate_margin: Optional[float] = None,
    ) -> Dict[str, Any]:
        """
        Compare query against enrolled templates and determine match.
        Never defaults to nearest neighbor:
        - If top score < threshold -> UNKNOWN_USER
        - If len(candidates) > 1 and (top_score - second_score) < candidate_margin -> AMBIGUOUS_MATCH (rejected)

        Args:
            query_vector: Extracted feature vector from probe image.
            enrolled_templates: List of dicts, each with keys 'user_id', 'username', 'vector'.
            threshold: Match decision threshold. Uses default_threshold (0.85) if None.
            candidate_margin: Required separation between 1st and 2nd candidate (0.04).

        Returns:
            Dictionary with matching result, top candidates, and status.
        """
        active_threshold = threshold if threshold is not None else self.default_threshold
        active_margin = candidate_margin if candidate_margin is not None else self.candidate_margin

        if not enrolled_templates:
            return {
                "matched": False,
                "status": "NO_ENROLLED_TEMPLATES",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_threshold,
                "candidate_separation": 0.0,
                "message": "No active enrolled palm templates found in system.",
                "candidates": [],
                "scientific_notice": (
                    "Open-set 1:N palm matching with calibrated threshold and separation margin."
                ),
            }

        scored_candidates = []
        for tmpl in enrolled_templates:
            cand_vec = tmpl.get("vector")
            if cand_vec is None:
                continue

            score = self.compute_similarity(query_vector, cand_vec)
            scored_candidates.append({
                "user_id": tmpl.get("user_id"),
                "username": tmpl.get("username", "Unknown"),
                "similarity_score": round(score, 4),
                "template_id": tmpl.get("template_id"),
                "template_status": tmpl.get("template_status", "Active"),
                "algorithm": tmpl.get("algorithm", "mobilenet_v3_siamese_v1"),
            })

        # Sort by similarity descending
        scored_candidates.sort(key=lambda x: x["similarity_score"], reverse=True)

        if not scored_candidates:
            return {
                "matched": False,
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_threshold,
                "candidate_separation": 0.0,
                "message": "No valid template vectors evaluated.",
                "candidates": [],
            }

        top_match = scored_candidates[0]
        top_score = top_match["similarity_score"]

        # Calculate candidate separation if 2 or more candidates exist
        candidate_separation = 1.0
        if len(scored_candidates) > 1:
            second_score = scored_candidates[1]["similarity_score"]
            candidate_separation = round(top_score - second_score, 4)

        # Rule 1: Below decision threshold -> UNKNOWN_USER (Even if only 1 user enrolled!)
        if top_score < active_threshold:
            return {
                "matched": False,
                "status": "UNKNOWN_USER",
                "matched_user_id": None,
                "matched_username": "Unknown User",
                "similarity_score": top_score,
                "threshold": active_threshold,
                "candidate_separation": candidate_separation,
                "message": (
                    f"Unknown User. Closest score {top_score * 100:.1f}% is below "
                    f"security threshold {active_threshold * 100:.1f}%."
                ),
                "candidates": scored_candidates[:5],
            }

        # Rule 2: Check for unvalidated / ReviewRequired candidates among top matches
        if top_match.get("template_status") == "ReviewRequired" or (
            len(scored_candidates) > 1
            and candidate_separation < active_margin
            and any(c.get("template_status") == "ReviewRequired" for c in scored_candidates[:2])
        ):
            return {
                "matched": False,
                "status": "UNVALIDATED_BIOMETRIC",
                "matched_user_id": top_match["user_id"],
                "matched_username": top_match["username"],
                "similarity_score": top_score,
                "threshold": active_threshold,
                "candidate_separation": candidate_separation,
                "message": (
                    "Account biometric enrollment is pending administrative review. Biometric payments are disabled."
                ),
                "candidates": scored_candidates[:5],
            }

        # Rule 2.5: Multiple candidates, but separation between top 2 is insufficient -> AMBIGUOUS_MATCH
        if len(scored_candidates) > 1 and candidate_separation < active_margin:
            return {
                "matched": False,
                "status": "AMBIGUOUS_MATCH",
                "matched_user_id": None,
                "matched_username": "Ambiguous Match",
                "similarity_score": top_score,
                "threshold": active_threshold,
                "candidate_separation": candidate_separation,
                "message": (
                    f"Ambiguous biometric match. Separation margin ({candidate_separation:.4f}) "
                    f"between top candidates is below required margin ({active_margin:.4f})."
                ),
                "candidates": scored_candidates[:5],
            }

        # Rule 3: Valid match satisfying all criteria
        return {
            "matched": True,
            "status": "MATCH",
            "matched_user_id": top_match["user_id"],
            "matched_username": top_match["username"],
            "similarity_score": top_score,
            "threshold": active_threshold,
            "candidate_separation": candidate_separation,
            "message": f"Identity verified: {top_match['username']} (Score: {top_score * 100:.1f}%)",
            "candidates": scored_candidates[:5],
        }
