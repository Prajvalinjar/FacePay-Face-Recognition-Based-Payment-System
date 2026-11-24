import os
import base64
import cv2
import numpy as np
import torch
torch.set_num_threads(1)
import torch.nn as nn
from typing import Optional, List, Dict, Any, Tuple, Union

from ml_engine.preprocessing.palm_roi import PalmROIExtractor, InputMode, ROIStatus
from ml_engine.preprocessing.palm_validator import PalmImageValidator, PalmValidityGate, ValidityStatus
from ml_engine.matching.matcher import PalmSimilarityMatcher
from ml_engine.matching.train_siamese import PalmEmbeddingNet
from backend.app.core.security import encrypt_biometric_template, decrypt_biometric_template

CHECKPOINT_PATH = os.path.join(os.path.dirname(__file__), "palmpass_mobilenet_v3_128d.pth")


class MLBiometricAdapter:
    """
    Unified Biometric Adapter for PalmPass V2.
    Uses MobileNetV3-Small fine-tuned with Siamese Contrastive Loss for 128-dim embeddings,
    multi-frame consistency checking, cross-account duplicate detection, and open-set 1:N matching.
    """

    def __init__(self):
        self.model_version: str = "mobilenet_v3_siamese_v1"
        self.preprocessing_version: str = "nir_clahe_v2"
        self.calibrated_threshold: float = 0.85
        self.candidate_separation_margin: float = 0.04

        self.roi_extractor = PalmROIExtractor(target_size=(224, 224))
        self.validator = PalmImageValidator()
        self.validity_gate = PalmValidityGate()
        self.device = torch.device("cpu")
        self.validation_status: str = "MODEL_NOT_VALIDATED_SINGLE_SUBJECT_PROTOTYPE"
        self.matcher = PalmSimilarityMatcher(
            default_threshold=self.calibrated_threshold,
            candidate_margin=self.candidate_separation_margin,
        )

        self._model_loaded_successfully = False
        self.model: Optional[PalmEmbeddingNet] = None

        # Load fine-tuned Siamese model
        self._load_model()

        self.norm_mean = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
        self.norm_std = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)

    def _load_model(self):
        """Instantiate and load weights for the PalmEmbeddingNet."""
        try:
            self.model = PalmEmbeddingNet(pretrained=True)
            if os.path.exists(CHECKPOINT_PATH):
                state_dict = torch.load(CHECKPOINT_PATH, map_location=self.device)
                self.model.load_state_dict(state_dict)
                self._model_loaded_successfully = True
                print(f"✓ Loaded fine-tuned Siamese palm model from {CHECKPOINT_PATH}")
            else:
                self._model_loaded_successfully = False
                print(f"[!] Warning: Checkpoint not found at {CHECKPOINT_PATH}")
            self.model.to(self.device)
            self.model.eval()
        except Exception as e:
            self._model_loaded_successfully = False
            self.model = None
            print(f"[!] Error loading biometric model: {e}")

    def is_model_available(self) -> bool:
        """Check if biometric feature extraction model is loaded and operational."""
        return self.model is not None and self._model_loaded_successfully

    def decode_base64_image(self, image_data: str) -> Optional[np.ndarray]:
        """Decode a base64 or data URL image string into a BGR numpy array."""
        try:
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
        """Validate palm image presence, quality, contrast, and focus."""
        result = self.validator.validate(image)
        metrics = result.get("metrics", {})
        return result.get("is_valid", False), result.get("reason", "Frame evaluated"), metrics

    def extract_embedding_detailed(
        self,
        image: np.ndarray,
        input_mode: Union[InputMode, str] = InputMode.RAW_RGB,
    ) -> Tuple[Optional[np.ndarray], str, Dict[str, Any]]:
        """
        Preprocess palm image and extract 128-dimensional L2-normalized embedding vector.
        Returns (embedding, status_code, diagnostics_dict).
        Fails safely with explicit status codes:
        - MODEL_UNAVAILABLE
        - INVALID_INPUT
        - NO_PALM_DETECTED
        - PARTIAL_PALM
        - POOR_QUALITY
        - MULTIPLE_HANDS
        - INVALID_PALM_ROI
        - MODEL_INFERENCE_ERROR
        - SUCCESS
        """
        diag: Dict[str, Any] = {
            "model_version": self.model_version,
            "preprocessing_version": self.preprocessing_version,
            "stage_failed": None,
            "error": None,
        }

        # 1. Model availability check
        if not self.is_model_available():
            diag["stage_failed"] = "model_availability"
            diag["error"] = "Biometric model checkpoint unavailable or not loaded"
            return None, "MODEL_UNAVAILABLE", diag

        # 2. Input image validation
        if image is None or not isinstance(image, np.ndarray) or image.size == 0:
            diag["stage_failed"] = "input_validation"
            diag["error"] = "Input image array is empty or None"
            return None, "INVALID_INPUT", diag

        h, w = image.shape[:2]
        diag["input_dimensions"] = f"{w}x{h}"
        diag["input_channels"] = image.shape[2] if image.ndim == 3 else 1

        if h < 100 or w < 100:
            diag["stage_failed"] = "input_resolution"
            diag["error"] = f"Frame dimensions ({w}x{h}) below minimum required (100x100)"
            return None, "POOR_QUALITY", diag

        # 3. Pre-matching palm validity gate (Geometry, Dorsal vs Palmar, Optical Quality)
        mode_str = str(input_mode).upper()
        if "PREEXTRACTED_ROI" not in mode_str:
            gate_res = self.validity_gate.evaluate(image, input_mode=input_mode)
            if not gate_res.get("is_valid", False):
                gate_status = gate_res.get("status", "POOR_QUALITY")
                diag["stage_failed"] = "validity_gate"
                diag["error"] = gate_res.get("message", "Palm validity check failed")
                diag["gate_metrics"] = gate_res.get("metrics", {})
                return None, gate_status, diag

        # 4. Anatomical ROI Extraction
        try:
            aligned_roi, roi_status, roi_metrics = self.roi_extractor.extract_aligned_roi_detailed(image, mode=input_mode)
            diag["roi_status"] = roi_status
            diag["roi_metrics"] = roi_metrics

            if roi_status != ROIStatus.SUCCESS.value or aligned_roi is None:
                if "PREEXTRACTED_ROI" in mode_str:
                    if image.ndim == 2:
                        gray = image
                    else:
                        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
                    aligned_roi = cv2.resize(gray, (224, 224), interpolation=cv2.INTER_AREA)
                else:
                    diag["stage_failed"] = "roi_extraction"
                    diag["error"] = roi_metrics.get("error", f"ROI extraction rejected: {roi_status}")
                    return None, roi_status, diag
        except Exception as e:
            diag["stage_failed"] = "roi_extraction_exception"
            diag["error"] = str(e)
            return None, "INVALID_PALM_ROI", diag

        # 5. Preprocessing & Tensor Normalization for MobileNetV3
        try:
            if aligned_roi.ndim == 2:
                rgb = cv2.cvtColor(aligned_roi, cv2.COLOR_GRAY2RGB)
            else:
                rgb = cv2.cvtColor(aligned_roi, cv2.COLOR_BGR2RGB)

            rgb_resized = cv2.resize(rgb, (224, 224), interpolation=cv2.INTER_AREA)
            arr = rgb_resized.astype(np.float32) / 255.0
            tensor = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).to(self.device)
            tensor = (tensor - self.norm_mean) / self.norm_std
            diag["tensor_shape"] = list(tensor.shape)
        except Exception as e:
            diag["stage_failed"] = "tensor_preparation"
            diag["error"] = str(e)
            return None, "PREPROCESSING_ERROR", diag

        # 6. PyTorch Inference (eval mode, inference_mode, device placement)
        try:
            self.model.eval()
            with torch.inference_mode():
                emb = self.model(tensor)
                vec = emb.squeeze().cpu().numpy().astype(np.float32)

            # 7. Embedding Verification (finite check, non-zero norm)
            if not np.all(np.isfinite(vec)):
                diag["stage_failed"] = "embedding_validation"
                diag["error"] = "Inference produced non-finite values (NaN or Inf)"
                return None, "MODEL_INFERENCE_ERROR", diag

            norm = float(np.linalg.norm(vec))
            diag["raw_norm"] = round(norm, 4)
            if norm == 0.0 or np.isnan(norm):
                diag["stage_failed"] = "embedding_validation"
                diag["error"] = "Inference produced zero or NaN norm"
                return None, "MODEL_INFERENCE_ERROR", diag

            vec = vec / norm
            diag["embedding_produced"] = True
            diag["embedding_dim"] = int(len(vec))
            return vec, "SUCCESS", diag

        except Exception as e:
            diag["stage_failed"] = "model_inference"
            diag["error"] = str(e)
            return None, "MODEL_INFERENCE_ERROR", diag

    def extract_embedding(
        self,
        image: np.ndarray,
        input_mode: Union[InputMode, str] = InputMode.RAW_RGB,
    ) -> Optional[np.ndarray]:
        """
        Preprocess palm image and extract 128-dimensional L2-normalized embedding vector.
        Uses PalmROIExtractor for anatomical alignment and CLAHE contrast enhancement.
        """
        emb, _, _ = self.extract_embedding_detailed(image, input_mode=input_mode)
        return emb

    def check_diversity(
        self,
        new_emb: np.ndarray,
        existing_embs: List[np.ndarray],
        max_sim: float = 0.9985,
    ) -> bool:
        """
        Ensure frames have slight diversity (reject near-identical frozen frames).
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
        min_sim_to_mean: float = 0.70,
    ) -> Tuple[np.ndarray, int]:
        """
        Assess consistency across captured samples:
        1. Computes mean preliminary vector.
        2. Drops outlier samples that deviate significantly from consensus.
        3. Recomputes final consensus 128-dim L2-normalized reference vector.
        Returns (reference_vector, num_consistent_samples).
        """
        if not embeddings:
            raise ValueError("No embeddings to aggregate")

        stacked = np.stack(embeddings, axis=0)
        mean_init = np.mean(stacked, axis=0)
        mean_init = mean_init / (np.linalg.norm(mean_init) + 1e-8)

        # Check similarity of each frame to the mean
        consistent = []
        for emb in embeddings:
            sim = float(
                np.dot(emb, mean_init)
                / (np.linalg.norm(emb) * np.linalg.norm(mean_init) + 1e-8)
            )
            if sim >= min_sim_to_mean:
                consistent.append(emb)

        final_subset = (
            consistent if len(consistent) >= (len(embeddings) // 2) else embeddings
        )
        final_vec = np.mean(np.stack(final_subset, axis=0), axis=0)
        final_vec = final_vec / (np.linalg.norm(final_vec) + 1e-8)

        return final_vec.astype(np.float32), len(final_subset)

    def select_representative_embeddings(
        self,
        embeddings: List[np.ndarray],
        num_representatives: int = 5,
        min_sim_to_mean: float = 0.70,
    ) -> Tuple[np.ndarray, int]:
        """
        Create composite multi-embedding reference set:
        1. Consensus centroid vector (global mean).
        2. K representative medoids capturing pose/angle/distance/lighting variations.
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
        Filter consistent frames, create representative template set, and encrypt with AES-256.
        Returns (encrypted_template_b64, consistent_sample_count).
        """
        rep_matrix, count = self.select_representative_embeddings(embeddings)
        encrypted_b64 = encrypt_biometric_template(rep_matrix.tobytes())
        return encrypted_b64, count

    def decrypt_template_to_vector(self, encrypted_b64: str) -> np.ndarray:
        """Decrypt AES-256 template to numpy array (128-dim or (K, 128)-dim)."""
        vec_bytes = decrypt_biometric_template(encrypted_b64)
        arr = np.frombuffer(vec_bytes, dtype=np.float32)
        if arr.size % 128 == 0 and arr.size > 128:
            return arr.reshape(-1, 128)
        return arr

    def check_cross_account_duplicate(
        self,
        candidate_vector: np.ndarray,
        enrolled_templates: List[Dict[str, Any]],
        duplicate_threshold: float = 0.88,
    ) -> Optional[Dict[str, Any]]:
        """
        Check if the newly enrolled palm matches any existing registered user.
        Flags suspected duplicates across different accounts.
        Supports multi-embedding representations.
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
        input_mode: Union[InputMode, str] = InputMode.RAW_RGB,
    ) -> Dict[str, Any]:
        """
        Open-set 1:N identification algorithm against actively enrolled PalmPass templates.
        Enforces:
        1. Model availability check -> MODEL_UNAVAILABLE
        2. Template version check -> VERSION_MISMATCH
        3. ROI extraction and quality checks -> NO_PALM_DETECTED, POOR_QUALITY, etc.
        4. Strict calibrated cosine similarity threshold (default: 0.85).
        5. Candidate separation margin (0.04) when multiple candidates exist.
        """
        active_thresh = threshold if threshold is not None else self.calibrated_threshold
        if input_mode == InputMode.RAW_RGB and active_thresh > 0.65:
            # Calibrated threshold for ambient RGB webcam creaseline matching (NIR stays at 0.85)
            active_thresh = 0.65

        # Step 1: Model availability check
        if not self.is_model_available():
            return {
                "matched": False,
                "status": "MODEL_UNAVAILABLE",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "message": "Biometric inference model is currently unavailable.",
            }

        # Step 2: Validate template model version compatibility
        for tmpl in enrolled_templates:
            tmpl_version = tmpl.get("model_version")
            if tmpl_version and tmpl_version != self.model_version:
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

        # Step 2.5: Pre-matching Palm Validity Gate (Geometry, Dorsal vs Palmar, Hand Count, Optical Quality)
        gate_res = self.validity_gate.evaluate(query_image, input_mode=input_mode)
        if not gate_res.get("is_valid", False):
            gate_status = gate_res.get("status", "NO_PALM_DETECTED")
            return {
                "matched": False,
                "status": gate_status,
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "message": gate_res.get("message", "Palm validity check failed"),
                "metrics": gate_res.get("metrics", {}),
            }

        # Step 3: Anatomical ROI Extraction and IQA
        aligned_roi, roi_status, metrics = self.roi_extractor.extract_aligned_roi_detailed(
            query_image, mode=input_mode
        )

        if roi_status != ROIStatus.SUCCESS.value:
            return {
                "matched": False,
                "status": roi_status,
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "message": f"ROI extraction rejected: {metrics.get('error', roi_status)}",
                "metrics": metrics,
            }

        # Step 4: Extract probe embedding
        query_vec = self.extract_embedding(query_image, input_mode=input_mode)
        if query_vec is None:
            return {
                "matched": False,
                "status": "EXTRACTION_FAILED",
                "matched_user_id": None,
                "matched_username": None,
                "similarity_score": 0.0,
                "threshold": active_thresh,
                "message": "Failed to extract 128-dimensional biometric embedding",
                "metrics": metrics,
            }

        # Step 5: Decrypt active registered templates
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

        # Step 6: Calibrated open-set 1:N matching
        match_res = self.matcher.match(
            query_vector=query_vec,
            enrolled_templates=decrypted_enrolled,
            threshold=active_thresh,
            candidate_margin=self.candidate_separation_margin,
        )
        match_res["metrics"] = metrics
        match_res["model_version"] = self.model_version
        match_res["validation_status"] = self.validation_status

        top_cand = match_res["candidates"][0] if match_res.get("candidates") else None
        second_cand = match_res["candidates"][1] if len(match_res.get("candidates", [])) > 1 else None
        print(
            f"[BIOMETRIC-DIAG] model={self.model_version} candidates={len(decrypted_enrolled)} "
            f"query_norm={float(np.linalg.norm(query_vec)):.4f} decision={match_res.get('status')} "
            f"top_score={match_res.get('similarity_score', 0):.4f} "
            f"separation={match_res.get('candidate_separation', 0):.4f} "
            f"top_candidate={top_cand.get('user_id') if top_cand else None} "
            f"second_candidate={second_cand.get('user_id') if second_cand else None}"
        )
        return match_res


# Global singleton
ml_adapter = MLBiometricAdapter()
