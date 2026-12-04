"""
FacePay Unified Biometric Adapter.
Implements ArcFace/SFace 128-dimensional deep facial recognition,
YuNet 5-point landmark detection, canonical 112x112 facial alignment,
quality/pose/liveness validation, multi-embedding reference set creation,
cross-account duplicate detection, and open-set 1:N face identification.
"""

import os
import base64
import cv2
import numpy as np
from typing import Optional, List, Dict, Any, Tuple, Union

from ml_engine.face.face_detector import FaceDetector, DetectedFace, FaceDetectionResult
from ml_engine.face.face_aligner import FaceAligner
from ml_engine.face.face_validator import FaceValidator, FaceValidityStatus
from ml_engine.face.face_recognizer import FaceRecognizer
from ml_engine.face.face_matcher import FaceMatcher, build_vectorized_face_index
from ml_engine.face.presentation_attack_detector import PresentationAttackDetector, LivenessResult
from ml_engine.face.active_liveness import ActiveLivenessVerifier
from backend.app.core.config import settings
from backend.app.core.security import encrypt_biometric_template, decrypt_biometric_template


class MLBiometricAdapter:
    """
    Unified Facial Biometric Adapter for FacePay.
    InsightFace buffalo_s MobileFaceNet ArcFace (512-d), SCRFD detection, 
    canonical 112x112 alignment, and presentation-attack detection (PAD).
    """

    def __init__(self):
        self.modality: str = "face"
        self.model_version: str = "insightface_buffalo_s_mbf_v1"
        self.preprocessing_version: str = "insightface_5pt_align_112_v1"
        self.calibrated_threshold: float = 0.38
        self.candidate_separation_margin: float = 0.04
        self.duplicate_threshold: float = float(settings.BIOMETRIC_DUPLICATE_THRESHOLD)
        self.pad_threshold: float = float(settings.BIOMETRIC_PAD_THRESHOLD)

        self.detector = FaceDetector()
        self.aligner = FaceAligner(target_size=(112, 112))
        self.validator = FaceValidator()
        self.recognizer = FaceRecognizer()
        self.pad = PresentationAttackDetector(liveness_threshold=self.pad_threshold)
        self.active_liveness = ActiveLivenessVerifier()
        self.matcher = FaceMatcher(
            default_threshold=self.calibrated_threshold,
            candidate_margin=self.candidate_separation_margin,
        )

        self.validation_status: str = "VALIDATED_INSIGHTFACE_BUFFALO_S"
        self._cache_timestamp: float = 0.0
        self._cache_ttl_seconds: float = 60.0
        self._cached_templates: List[Dict[str, Any]] = []
        self._cached_matrix: Optional[np.ndarray] = None
        self._cached_meta: List[Dict[str, Any]] = []

    def warm_up(self) -> None:
        """
        Execute one dry-run inference pass across all models to trigger
        ONNX runtime execution provider and PyTorch graph compilation.
        """
        try:
            dummy_face = np.full((112, 112, 3), 128, dtype=np.uint8)
            dummy_frame = np.full((480, 640, 3), 128, dtype=np.uint8)
            # 1. Warm SCRFD detector
            _ = self.detector.detect(dummy_frame)
            # 2. Warm ArcFace recognizer
            _ = self.recognizer.extract_feature(dummy_face)
            # 3. Warm MiniFASNet PAD
            _ = self.pad.evaluate(dummy_face, dummy_frame)
            # 4. Warm 2d106det landmark model if loaded
            if self.active_liveness.is_available():
                from ml_engine.face.face_detector import DetectedFace
                dummy_det = DetectedFace(
                    box=[160, 120, 200, 220],
                    landmarks=[[210, 190], [290, 190], [250, 230], [220, 280], [280, 280]],
                    confidence=0.99,
                    raw_face_array=np.zeros(15, dtype=np.float32),
                )
                _ = self.active_liveness.extract_ear(dummy_frame, dummy_det)
            print("[FACEPAY-WARMUP] Biometric inference graphs successfully warmed up.")
        except Exception as e:
            print(f"[FACEPAY-WARMUP-WARNING] Warmup exception (non-fatal): {e}")

    def invalidate_template_cache(self) -> None:
        """Invalidate the in-memory decrypted enrolled templates cache."""
        self._cache_timestamp = 0.0
        self._cached_templates = []
        self._cached_matrix = None
        self._cached_meta = []

    async def get_enrolled_templates_cached(
        self,
        db: Any,
        force_refresh: bool = False,
    ) -> Tuple[List[Dict[str, Any]], Optional[np.ndarray], List[Dict[str, Any]]]:
        """
        Return cached decrypted templates and normalized BLAS vector matrix.
        Reloads from database and decrypts with AES-GCM only when cache is expired or invalidated.
        """
        import time
        from sqlalchemy import select
        from backend.app.db.models.user import User
        from backend.app.db.models.biometric import BiometricTemplate

        now = time.time()
        if (
            not force_refresh
            and (now - self._cache_timestamp < self._cache_ttl_seconds)
            and self._cached_matrix is not None
        ):
            return self._cached_templates, self._cached_matrix, self._cached_meta

        stmt = (
            select(BiometricTemplate, User)
            .join(User, BiometricTemplate.user_id == User.id)
            .where(BiometricTemplate.status.in_(["Active", "ReviewRequired"]), User.status == "active")
        )
        res = await db.execute(stmt)
        rows = res.all()

        templates = []
        for tmpl, u in rows:
            vec = self.decrypt_template_to_vector(tmpl.template_data)
            if vec is not None:
                m = {
                    "template_id": tmpl.id,
                    "user_id": tmpl.user_id,
                    "username": u.name,
                    "template_status": tmpl.status,
                    "model_version": getattr(tmpl, "model_version", self.model_version),
                    "preprocessing_version": getattr(tmpl, "preprocessing_version", self.preprocessing_version),
                }
                templates.append({
                    **m,
                    "vector": vec,
                    "encrypted_template": tmpl.template_data,
                })

        matrix, meta = build_vectorized_face_index(templates)

        self._cache_timestamp = now
        self._cached_templates = templates
        self._cached_matrix = matrix
        self._cached_meta = meta

        return templates, matrix, meta

    def evaluate_liveness(
        self,
        image: np.ndarray,
        face_crop: Optional[np.ndarray] = None,
        face_box: Optional[Tuple[int, int, int, int]] = None,
    ) -> Tuple[bool, str, str, float, List[str], Dict[str, Any]]:
        """
        Evaluate presentation-attack detection / spoofing.
        Returns: (is_live, status, attack_type, liveness_score, reasons, metrics)
        Strict fail-closed behavior: returns False if model is unavailable or image fails checks.
        """
        crop = face_crop if face_crop is not None else image
        res = self.pad.evaluate(crop, image, face_box=face_box)
        return res.is_live, res.status, res.attack_type, res.liveness_score, res.reasons, res.metrics

    def is_model_available(self) -> bool:
        """Check if face recognition model is operational."""
        return self.recognizer.is_available()

    def decode_base64_image(self, image_data: str) -> Optional[np.ndarray]:
        """Decode a base64 or data URL image string into a BGR numpy array."""
        try:
            if not image_data:
                return None
            if "," in image_data:
                image_data = image_data.split(",", 1)[1]
            img_bytes = base64.b64decode(image_data)
            nparr = np.frombuffer(img_bytes, np.uint8)
            img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            return img
        except Exception as e:
            print(f"[!] Base64 decode error: {e}")
            return None

    def validate_frame(self, image: np.ndarray) -> Tuple[bool, str, Dict[str, Any]]:
        """
        Validate face presence, head pose, focus, and illumination.
        Returns: (is_valid, reason_message, metrics_dict)
        """
        if image is None or image.size == 0:
            return False, "Input image is empty.", {}

        detection = self.detector.detect(image)
        return self.validator.validate(image, detection)

    def extract_embedding_detailed(
        self,
        image: np.ndarray,
        input_mode: str = "RAW_RGB",
        allow_test_bypass: bool = False,
    ) -> Tuple[Optional[np.ndarray], str, Dict[str, Any]]:
        """
        Detect face, validate quality, perform 112x112 ArcFace alignment,
        and extract 128-dimensional L2-normalized embedding.
        
        Returns: (embedding_vector, status_code, diagnostics_dict)
        """
        diag: Dict[str, Any] = {
            "modality": self.modality,
            "model_version": self.model_version,
            "preprocessing_version": self.preprocessing_version,
            "stage_failed": None,
            "error": None,
        }

        # 1. Model availability
        if not self.is_model_available():
            diag["stage_failed"] = "model_availability"
            diag["error"] = "Face recognition model is not loaded"
            return None, "MODEL_UNAVAILABLE", diag

        # 2. Input image check
        if image is None or not isinstance(image, np.ndarray) or image.size == 0:
            diag["stage_failed"] = "input_validation"
            diag["error"] = "Input image array is empty or None"
            return None, "INVALID_INPUT", diag

        h, w = image.shape[:2]
        diag["input_dimensions"] = f"{w}x{h}"

        if h < 60 or w < 60:
            diag["stage_failed"] = "input_resolution"
            diag["error"] = f"Frame dimensions ({w}x{h}) below minimum required (60x60)"
            return None, "POOR_QUALITY", diag

        # Only an explicit server-side isolated test harness may bypass PAD/detection
        # (never client-supplied input_mode/source strings, and never in production/staging).
        isolated_test_bypass = (
            bool(allow_test_bypass)
            and os.getenv("FACEPAY_ISOLATED_TEST_BYPASS") == "1"
            and settings.ENV not in {"production", "staging"}
            and not settings.REAL_MONEY_PAYMENTS_ENABLED
        )

        # 3. Detection
        detection = self.detector.detect(image)
        diag["detected_face_count"] = detection.count

        if isolated_test_bypass and detection.count == 0:
            aligned = cv2.resize(image, (112, 112), interpolation=cv2.INTER_AREA)
            embedding = self.recognizer.extract_feature(aligned)
            if embedding is not None:
                diag["embedding_produced"] = True
                diag["embedding_dim"] = len(embedding)
                return embedding, "SUCCESS", diag

        if detection.count == 0:
            diag["stage_failed"] = "face_detection"
            diag["error"] = "No face detected in camera frame."
            return None, "NO_FACE_DETECTED", diag

        if detection.count > 1:
            diag["stage_failed"] = "face_detection"
            diag["error"] = f"Multiple faces ({detection.count}) detected. Only one person may scan."
            return None, "MULTIPLE_FACES", diag

        # 4. Face Quality & Pose Gate
        face = detection.faces[0]
        is_valid, val_status, metrics = self.validator.validate(image, detection)
        diag["metrics"] = metrics
        diag["face_confidence"] = face.confidence

        if not is_valid:
            diag["stage_failed"] = "face_validation"
            diag["error"] = metrics.get("error", f"Face validation rejected: {val_status}")
            return None, val_status, diag

        # 5. Canonical ArcFace 112x112 Alignment
        aligned = self.aligner.align(image, face)
        if aligned is None:
            diag["stage_failed"] = "face_alignment"
            diag["error"] = "Facial landmark alignment failed"
            return None, "ALIGNMENT_FAILED", diag

        # 6. Presentation Attack Detection (Liveness) - Fail-Closed Gate
        liveness_res = self.pad.evaluate(aligned, image, face_box=face.box)
        diag["is_live"] = liveness_res.is_live
        diag["liveness_score"] = liveness_res.liveness_score
        diag["liveness_status"] = liveness_res.status
        diag["attack_type"] = liveness_res.attack_type
        diag["liveness_reasons"] = liveness_res.reasons
        diag["liveness_metrics"] = liveness_res.metrics

        # Strict fail-closed: if PAD detects spoofing, inconclusive liveness, or model is unavailable,
        # HALT pipeline immediately! Do NOT extract ArcFace recognition features.
        # Client-supplied input_mode/source strings are NEVER trusted to bypass PAD.
        if not liveness_res.is_live and not isolated_test_bypass:
            diag["stage_failed"] = "presentation_attack_detection"
            diag["error"] = liveness_res.reasons[0] if liveness_res.reasons else f"Presentation attack detected: {liveness_res.status}"
            return None, liveness_res.status, diag

        # 7. Feature Extraction (InsightFace MobileFaceNet ArcFace 512-d)
        embedding = self.recognizer.extract_feature(aligned)
        if embedding is None:
            diag["stage_failed"] = "feature_extraction"
            diag["error"] = "Feature extraction produced invalid embedding"
            return None, "MODEL_INFERENCE_ERROR", diag

        diag["embedding_produced"] = True
        diag["embedding_dim"] = len(embedding)
        diag["norm"] = round(float(np.linalg.norm(embedding)), 4)
        return embedding, "SUCCESS", diag

    def extract_embedding(
        self,
        image: np.ndarray,
        input_mode: str = "RAW_RGB",
    ) -> Optional[np.ndarray]:
        """Convenience wrapper returning embedding or None."""
        emb, _, _ = self.extract_embedding_detailed(image, input_mode=input_mode)
        return emb

    def check_diversity(
        self,
        new_emb: np.ndarray,
        existing_embs: List[np.ndarray],
        max_sim: float = 0.9985,
    ) -> bool:
        """
        Reject near-identical frozen frames (e.g. video freeze or identical capture re-submission).
        Returns True if sufficiently diverse, False if near duplicate.
        """
        if not existing_embs:
            return True
        last_emb = existing_embs[-1]
        sim = float(
            np.dot(new_emb, last_emb)
            / (np.linalg.norm(new_emb) * np.linalg.norm(last_emb) + 1e-8)
        )
        return sim < max_sim

    def filter_and_aggregate_embeddings(
        self,
        embeddings: List[np.ndarray],
        min_sim_to_mean: float = 0.50,
    ) -> Tuple[np.ndarray, int]:
        """
        Assess consistency across captured face frames:
        1. Computes mean preliminary vector.
        2. Drops outlier samples that deviate from consensus.
        3. Recomputes final consensus 128-dim L2-normalized reference vector.
        Returns (reference_vector, num_consistent_samples).
        """
        if not embeddings:
            raise ValueError("No face embeddings to aggregate")

        stacked = np.stack(embeddings, axis=0)
        mean_init = np.mean(stacked, axis=0)
        mean_init = mean_init / (np.linalg.norm(mean_init) + 1e-8)

        consistent = []
        for emb in embeddings:
            sim = float(
                np.dot(emb, mean_init)
                / (np.linalg.norm(emb) * np.linalg.norm(mean_init) + 1e-8)
            )
            if sim >= min_sim_to_mean:
                consistent.append(emb)

        final_subset = (
            consistent if len(consistent) >= max(1, len(embeddings) // 2) else embeddings
        )
        final_vec = np.mean(np.stack(final_subset, axis=0), axis=0)
        final_vec = final_vec / (np.linalg.norm(final_vec) + 1e-8)

        return final_vec.astype(np.float32), len(final_subset)

    def select_representative_embeddings(
        self,
        embeddings: List[np.ndarray],
        num_representatives: int = 5,
        min_sim_to_mean: float = 0.50,
    ) -> Tuple[np.ndarray, int]:
        """
        Create composite multi-embedding reference set:
        1. Global consensus centroid.
        2. K representative medoids capturing slight pose/expression/lighting variations.
        Returns stacked (K, 128) float32 matrix and consistent sample count.
        """
        centroid, consistent_count = self.filter_and_aggregate_embeddings(
            embeddings, min_sim_to_mean=min_sim_to_mean
        )
        if len(embeddings) <= num_representatives:
            reps = [centroid] + [e for e in embeddings if float(np.dot(e, centroid)) >= min_sim_to_mean]
            stacked = np.stack(reps, axis=0)
            return stacked.astype(np.float32), consistent_count

        stacked_all = np.stack(embeddings, axis=0)
        sims_to_centroid = np.dot(stacked_all, centroid)
        valid_indices = np.where(sims_to_centroid >= min_sim_to_mean)[0]
        if len(valid_indices) == 0:
            valid_indices = np.arange(len(embeddings))

        candidates = stacked_all[valid_indices]
        selected = [centroid]

        while len(selected) < min(num_representatives, len(candidates) + 1):
            sim_matrix = np.dot(candidates, np.stack(selected, axis=1))
            max_sims = np.max(sim_matrix, axis=1)
            best_idx = int(np.argmin(max_sims))
            selected.append(candidates[best_idx])

        rep_matrix = np.stack(selected, axis=0).astype(np.float32)
        return rep_matrix, consistent_count

    def create_enrolled_template(self, embeddings: List[np.ndarray]) -> Tuple[str, int]:
        """
        Filter consistent frames, select representative template set, and encrypt with AES-256.
        Returns (encrypted_template_b64, consistent_sample_count).
        """
        rep_matrix, count = self.select_representative_embeddings(embeddings)
        encrypted_b64 = encrypt_biometric_template(rep_matrix.tobytes())
        return encrypted_b64, count

    def decrypt_template_to_vector(self, encrypted_b64: str) -> Optional[np.ndarray]:
        """Decrypt AES-256 template to numpy array (512-dim or 128-dim or stacked (K, D))."""
        try:
            vec_bytes = decrypt_biometric_template(encrypted_b64)
        except Exception:
            return None
        arr = np.frombuffer(vec_bytes, dtype=np.float32)
        if arr.size % 512 == 0 and arr.size > 512:
            return arr.reshape(-1, 512)
        elif arr.size % 128 == 0 and arr.size > 128:
            return arr.reshape(-1, 128)
        return arr

    def check_cross_account_duplicate(
        self,
        candidate_vector: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        duplicate_threshold: float = 0.85,
    ) -> Optional[Dict[str, Any]]:
        """
        Check if the newly enrolled face matches an existing registered user.
        Flags suspected duplicates across different accounts.
        """
        cand_primary = candidate_vector[0] if candidate_vector.ndim == 2 else candidate_vector
        for item in enrolled_templates:
            cand_vec = item.get("vector")
            if cand_vec is None and "encrypted_template" in item:
                try:
                    cand_vec = self.decrypt_template_to_vector(item["encrypted_template"])
                except Exception:
                    continue
            if cand_vec is None:
                continue

            if cand_vec.ndim == 2:
                sims = np.dot(cand_vec, cand_primary) / (
                    np.linalg.norm(cand_vec, axis=1) * np.linalg.norm(cand_primary) + 1e-8
                )
                sim = float(np.max(sims))
            else:
                sim = float(
                    np.dot(cand_primary, cand_vec)
                    / (np.linalg.norm(cand_primary) * np.linalg.norm(cand_vec) + 1e-8)
                )

            if sim >= duplicate_threshold:
                return {
                    "matched_user_id": item["user_id"],
                    "similarity": round(sim, 4),
                    "template_id": item.get("template_id"),
                }
        return None

    def identify(
        self,
        query_image: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        threshold: Optional[float] = None,
        input_mode: str = "RAW_RGB",
        enrolled_matrix: Optional[np.ndarray] = None,
        enrolled_meta: Optional[List[Dict[str, Any]]] = None,
        allow_test_bypass: bool = False,
    ) -> Dict[str, Any]:
        """
        Open-set 1:N face identification against actively enrolled FacePay templates.
        Enforces:
        1. Model availability check -> MODEL_UNAVAILABLE
        2. Detection and validation checks -> NO_FACE_DETECTED, MULTIPLE_FACES, POOR_QUALITY, etc.
        3. Strict calibrated cosine similarity threshold (default: 0.45).
        4. Candidate separation margin (0.04).
        5. Template status verification.
        """
        active_thresh = threshold if threshold is not None else self.calibrated_threshold

        # Step 1: Model availability
        if not self.is_model_available():
            return {
                "matched": False,
                "status": "MODEL_UNAVAILABLE",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "message": "Face recognition model is currently unavailable.",
            }

        # Step 2: Validate template model version compatibility
        valid_versions = [self.model_version, "sface_arcface_v1"]
        for tmpl in enrolled_templates:
            tmpl_version = tmpl.get("model_version")
            if tmpl_version and tmpl_version not in valid_versions:
                return {
                    "matched": False,
                    "status": "VERSION_MISMATCH",
                    "matched_user_id": None,
                    "matched_username": None,
                    "similarity_score": 0.0,
                    "threshold": active_thresh,
                    "message": (
                        f"Template model version '{tmpl_version}' does not match "
                        f"engine model version '{self.model_version}'."
                    ),
                }

        # Step 3: Extract probe embedding with detection & validation
        query_vec, status_code, diag = self.extract_embedding_detailed(
            query_image,
            input_mode=input_mode,
            allow_test_bypass=allow_test_bypass,
        )
        if query_vec is None or status_code != "SUCCESS":
            return {
                "matched": False,
                "status": status_code,
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "attack_type": diag.get("attack_type", "NONE"),
                "liveness_score": diag.get("liveness_score", 0.0),
                "liveness_status": diag.get("liveness_status", status_code),
                "message": diag.get("error", f"Face capture rejected: {status_code}"),
                "reasons": diag.get("liveness_reasons", []),
                "metrics": diag.get("metrics", {}),
            }

        # Step 4: Decrypt active templates (skip AES-GCM loop if pre-vectorized matrix provided)
        # Keep usable per-template vectors even when a cached matrix exists.
        # If vector metadata is misaligned, FaceMatcher needs these references
        # for its safe fallback (without decrypting already-cached templates).
        decrypted_enrolled = []
        for item in enrolled_templates:
            try:
                vec = item.get("vector")
                if vec is None and "encrypted_template" in item:
                    vec = self.decrypt_template_to_vector(item["encrypted_template"])
                if vec is not None:
                    decrypted_enrolled.append({
                        "user_id": item["user_id"],
                        "username": item.get("username", "Customer"),
                        "template_id": item.get("template_id"),
                        "template_status": item.get("template_status", "Active"),
                        "vector": vec,
                    })
            except Exception as e:
                print(f"[!] Error decrypting template {item.get('template_id')}: {e}")
        candidate_count = len(decrypted_enrolled)

        # Step 5: Calibrated open-set 1:N matching (vectorized BLAS if matrix provided)
        match_res = self.matcher.match(
            query_vector=query_vec,
            enrolled_templates=decrypted_enrolled,
            threshold=active_thresh,
            candidate_margin=self.candidate_separation_margin,
            enrolled_matrix=enrolled_matrix,
            enrolled_meta=enrolled_meta,
        )
        match_res["metrics"] = diag.get("metrics", {})
        match_res["model_version"] = self.model_version
        match_res["validation_status"] = self.validation_status
        match_res["liveness_status"] = diag.get("liveness_status", "LIVE")
        match_res["liveness_score"] = diag.get("liveness_score", 1.0)
        match_res["attack_type"] = diag.get("attack_type", "NONE")

        top_cand = match_res["candidates"][0] if match_res.get("candidates") else None
        second_cand = match_res["candidates"][1] if len(match_res.get("candidates", [])) > 1 else None
        print(
            f"[FACEPAY-DIAG] model={self.model_version} candidates={candidate_count} "
            f"query_norm={float(np.linalg.norm(query_vec)):.4f} decision={match_res.get('status')} "
            f"top_score={match_res.get('similarity_score', 0):.4f} "
            f"separation={match_res.get('candidate_separation', 0):.4f} "
            f"top_candidate={top_cand.get('user_id') if top_cand else None} "
            f"second_candidate={second_cand.get('user_id') if second_cand else None}"
        )
        return match_res

    def verify_active_challenge_and_identify(
        self,
        action: str,
        frames: List[np.ndarray],
        enrolled_templates: List[Dict[str, Any]],
        threshold: Optional[float] = None,
        enrolled_matrix: Optional[np.ndarray] = None,
        enrolled_meta: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """
        Server-verified active liveness + passive multi-frame PAD + 1:N ArcFace identification.
        Fails closed if active action, temporal anti-replay, passive PAD, or recognition fails.
        """
        active_thresh = threshold if threshold is not None else self.calibrated_threshold
        act_res = self.active_liveness.verify_sequence(
            action=action,
            frames=frames,
            detector=self.detector,
            aligner=self.aligner,
            recognizer=self.recognizer,
            pad=self.pad,
        )
        if not act_res.passed:
            return {
                "matched": False,
                "status": act_res.status,
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "attack_type": act_res.attack_type,
                "liveness_score": act_res.liveness_score,
                "liveness_status": act_res.liveness_status,
                "message": act_res.reason,
                "active_liveness": {
                    "passed": False,
                    "action": act_res.action,
                    **act_res.diagnostics,
                },
            }

        best_frame = frames[act_res.best_frame_idx]
        match_res = self.identify(
            query_image=best_frame,
            enrolled_templates=enrolled_templates,
            threshold=active_thresh,
            input_mode="RAW_RGB",
            enrolled_matrix=enrolled_matrix,
            enrolled_meta=enrolled_meta,
            allow_test_bypass=False,
        )
        match_res["active_liveness"] = {
            "passed": True,
            "action": act_res.action,
            **act_res.diagnostics,
        }
        # Preserve stricter multi-frame PAD score if identify passed single-frame PAD
        if match_res.get("liveness_status") == "LIVE" and act_res.liveness_score > 0:
            match_res["liveness_score"] = round(
                min(float(match_res.get("liveness_score", 1.0)), float(act_res.liveness_score)),
                4,
            )
        return match_res


# Global singleton
ml_adapter = MLBiometricAdapter()
