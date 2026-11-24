import uuid
import hashlib
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional, Tuple, Set
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, func
from pydantic import BaseModel
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.biometric import Enrollment, BiometricTemplate, BiometricSample
from backend.app.db.models.store import Device
from backend.app.db.models.audit import AuditLog
from backend.app.schemas.biometric import (
    Job, EnrollmentStartRequest, EnrollmentCaptureRequest, ScannerItem, Capture
)
from backend.app.ml.adapter import ml_adapter
from backend.app.core.security import encrypt_biometric_template

router = APIRouter(tags=["Enrollment"])

# In-memory storage for active enrollment session frames before aggregation
_enrollment_frames: Dict[str, List[Any]] = {}
# Frame image SHA-256 fingerprint tracking for intra-session replay prevention
_session_fingerprints: Dict[str, Set[str]] = {}

class EnrollmentBurstRequest(BaseModel):
    id: str
    captures: List[Capture]

class EnrollmentCancelRequest(BaseModel):
    id: str

@router.get("/scanners", response_model=List[ScannerItem])
async def list_scanners(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """List available scanners for capture stations."""
    result = await db.execute(select(Device).where(Device.status == "Active"))
    devices = result.scalars().all()
    
    seen_ids = set()
    scanners = []
    for d in devices:
        if d.id not in seen_ids:
            seen_ids.add(d.id)
            scanners.append(
                ScannerItem(
                    id=d.id,
                    name=d.name,
                    ready=d.ready,
                    message=d.message
                )
            )
    if not scanners:
        scanners.append(ScannerItem(
            id="DEV-VIRTUAL-01",
            name="Integrated Camera (Browser WebRTC)",
            ready=True,
            message="Standard RGB webcam calibrated for development"
        ))
    return scanners

@router.post("/scanners/{device_id}/capture")
async def trigger_scanner_capture(
    device_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Trigger a capture on a registered NIR hardware device or return capture token."""
    sample_id = str(uuid.uuid4())
    capture_id = f"CAP-{sample_id[:8]}"
    return {
        "source": "nir-device",
        "sampleId": sample_id,
        "captureId": capture_id
    }

@router.post("/enrollment/start", response_model=Job)
async def start_enrollment(
    req: EnrollmentStartRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Start a biometric enrollment session.
    ONE USER = ONE ACTIVE BIOMETRIC IDENTITY.
    """
    if not req.consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informed biometric consent is required to begin enrollment"
        )
    
    job_id = f"ENR-{uuid.uuid4().hex[:10].upper()}"
    required = (
        req.required_samples
        if (req.required_samples is not None and 10 <= req.required_samples <= 50)
        else settings.ENROLLMENT_REQUIRED_FRAMES
    )
    now = datetime.now(timezone.utc)
    
    # Cancel any previous in-flight capturing enrollment sessions for this user
    await db.execute(
        update(Enrollment)
        .where(
            Enrollment.user_id == current_user.id,
            Enrollment.status == "capturing"
        )
        .values(
            status="cancelled",
            message="Superseded by new enrollment session"
        )
    )

    enrollment = Enrollment(
        id=job_id,
        user_id=current_user.id,
        required_samples=required,
        accepted_samples=0,
        status="capturing",
        hand_designation=req.hand_designation or "Frontal",
        consent_given=True,
        consent_timestamp=now,
        consent_version="facepay_v1.0",
        quality_scores=[]
    )
    db.add(enrollment)
    await db.commit()
    
    _enrollment_frames[job_id] = []
    _session_fingerprints[job_id] = set()
    
    return Job(
        id=job_id,
        status="capturing",
        required=required,
        count=0,
        message="Position your face inside the camera guide for automatic capture"
    )

async def _process_frame(enrollment: Enrollment, capture: Capture, current_user: User, db: AsyncSession) -> Tuple[bool, str]:
    """Helper to process a single frame: quality check, embedding extraction, and diversity."""
    if not capture.image:
        return False, "Empty image payload"
        
    img = ml_adapter.decode_base64_image(capture.image)
    if img is None:
        return False, "Invalid image encoding"
        
    is_valid, msg, _ = ml_adapter.validate_frame(img)
    if not is_valid:
        return False, f"Quality rejected: {msg}"

    # Frame SHA-256 fingerprint for intra-session replay prevention
    frame_bytes = img.tobytes()
    frame_hash = hashlib.sha256(frame_bytes).hexdigest()[:16]
    
    sess_hashes = _session_fingerprints.setdefault(enrollment.id, set())
    if frame_hash in sess_hashes:
        return False, "Near-duplicate sample detected (duplicate frame replay). Reposition your hand slightly."
        
    req_input_mode = getattr(capture, "input_mode", None)
    req_source = getattr(capture, "source", None)
    input_mode = f"{req_input_mode or ''} {req_source or ''}".strip() or "RAW_RGB"

    emb, status_code, diag = ml_adapter.extract_embedding_detailed(img, input_mode=input_mode)
    if emb is None:
        print(
            f"[ENROLLMENT-DIAG] job={enrollment.id} stage={diag.get('stage_failed')} "
            f"status={status_code} dims={diag.get('input_dimensions')} "
            f"error={diag.get('error')}"
        )
        if status_code == "MODEL_UNAVAILABLE":
            return False, "MODEL_UNAVAILABLE: Face recognition engine model unavailable"
        elif status_code == "NO_FACE_DETECTED":
            return False, "RETRY_REQUIRED: Position your face inside the camera guide."
        elif status_code == "MULTIPLE_FACES":
            return False, "RETRY_REQUIRED: Multiple faces detected. Only one user may scan."
        elif status_code == "POOR_QUALITY":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Image is blurry. Please hold steady.')}"
        elif status_code == "INVALID_FACE_POSE":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Keep your head upright.')}"
        elif status_code == "EXTREME_YAW":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Face the camera directly.')}"
        elif status_code == "EXTREME_PITCH":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Keep your head level.')}"
        elif status_code == "FACE_TOO_FAR":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Move closer to the camera.')}"
        elif status_code == "FACE_TOO_CLOSE":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Step back slightly from camera.')}"
        elif status_code == "POOR_ILLUMINATION":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Improve lighting conditions.')}"
        elif status_code == "LIVENESS_FAILED":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Presentation attack suspected. Present live face.')}"
        elif status_code == "ALIGNMENT_FAILED":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Facial alignment failed. Center face.')}"
        else:
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Align face steadily inside the guide.')}"
        
    frames = _enrollment_frames.setdefault(enrollment.id, [])
    # Check diversity against previous frames (reject frozen/identical frames)
    if not ml_adapter.check_diversity(emb, frames):
        return False, "Near-duplicate sample detected. Reposition your hand slightly."
        
    frames.append(emb)
    sess_hashes.add(frame_hash)
    enrollment.accepted_samples = len(frames)

    # Persist accepted sample record with pose metadata and encrypted embedding
    pose_meta = diag.get("roi_metrics") or {}
    if not isinstance(pose_meta, dict):
        pose_meta = {}
    sample_ciphertext = encrypt_biometric_template(emb.tobytes())
    sample_rec = BiometricSample(
        enrollment_id=enrollment.id,
        user_id=current_user.id,
        sample_index=len(frames),
        quality_status="VALID",
        pose_variation_metadata=pose_meta,
        model_version=ml_adapter.model_version,
        processing_version=ml_adapter.preprocessing_version,
        encrypted_embedding=sample_ciphertext
    )
    db.add(sample_rec)

    return True, f"Sample {enrollment.accepted_samples}/{enrollment.required_samples} accepted"

async def _finalize_enrollment(enrollment: Enrollment, current_user: User, db: AsyncSession) -> Job:
    """Finalize enrollment: consistency filtering, representative multi-embedding selection, duplicate check, and template versioning."""
    enrollment.status = "processing"
    await db.commit()
    
    frames = _enrollment_frames.get(enrollment.id, [])
    if not frames:
        enrollment.status = "failed"
        enrollment.message = "No valid frames available for enrollment"
        await db.commit()
        return Job(id=enrollment.id, status="failed", required=enrollment.required_samples, count=0, message=enrollment.message)
        
    # Representative multi-embedding selection (centroid + medoids spanning pose variations)
    rep_matrix, consistent_count = ml_adapter.select_representative_embeddings(frames)
    
    # Cross-account duplicate check
    other_tmpls_res = await db.execute(
        select(BiometricTemplate)
        .where(
            BiometricTemplate.status.in_(["Active", "ReviewRequired"]),
            BiometricTemplate.user_id != current_user.id
        )
    )
    other_templates = [
        {"user_id": t.user_id, "template_id": t.id, "encrypted_template": t.template_data}
        for t in other_tmpls_res.scalars().all()
    ]
    
    template_status = "Active"
    enrollment_msg = f"Face biometric enrolled ({consistent_count} consistent samples aggregated into Template v{{version}})."

    if other_templates:
        # 1. Strict duplicate clone (sim >= 0.95): Reject enrollment to prevent cross-account duplicate identity
        strict_dup = ml_adapter.check_cross_account_duplicate(rep_matrix, other_templates, duplicate_threshold=0.95)
        if strict_dup:
            enrollment.status = "failed"
            enrollment.message = f"Suspected duplicate biometric: matches existing registered account (similarity {strict_dup['similarity']}). Registration rejected."
            await db.commit()
            _enrollment_frames.pop(enrollment.id, None)
            _session_fingerprints.pop(enrollment.id, None)
            return Job(
                id=enrollment.id,
                status="failed",
                required=enrollment.required_samples,
                count=enrollment.accepted_samples,
                message=enrollment.message
            )

        # 2. Moderate similarity check (0.75 <= sim < 0.95):
        # Flag for administrative review instead of rejecting outright
        possible_dup = ml_adapter.check_cross_account_duplicate(rep_matrix, other_templates, duplicate_threshold=0.75)
        if possible_dup:
            template_status = "ReviewRequired"
            audit_entry = AuditLog(
                actor_id=current_user.id,
                action="DUPLICATE_REVIEW_REQUIRED",
                resource_type="enrollment",
                resource_id=enrollment.id,
                details={
                    "similarity": possible_dup['similarity'],
                    "matched_user_id": possible_dup['matched_user_id'],
                    "model_status": "VALIDATED_ARCFACE_SFACE_PRETRAINED",
                    "note": f"Enrollment {enrollment.id} face similarity {possible_dup['similarity']} with account {possible_dup['matched_user_id']}."
                }
            )
            db.add(audit_entry)
            enrollment_msg = (
                f"Face biometric enrolled ({consistent_count} samples). Template v{{version}} flagged for "
                f"administrative review due to similarity ({possible_dup['similarity']}) with existing account."
            )

    try:
        # Deactivate / Supersede any prior templates for this user (Enforce ONE active identity)
        await db.execute(
            update(BiometricTemplate)
            .where(BiometricTemplate.user_id == current_user.id)
            .values(status="Superseded")
        )
        
        # Get new version number
        prev_ver_res = await db.execute(
            select(func.max(BiometricTemplate.version))
            .where(BiometricTemplate.user_id == current_user.id)
        )
        max_ver = prev_ver_res.scalar_one_or_none() or 0
        new_version = max_ver + 1
        
        # Encrypt composite multi-embedding template set with AES-256
        encrypted_ciphertext = encrypt_biometric_template(rep_matrix.tobytes())
        
        # Create single active BiometricTemplate
        template = BiometricTemplate(
            user_id=current_user.id,
            template_data=encrypted_ciphertext,
            version=new_version,
            status=template_status,
            enrollment_id=enrollment.id,
            hand_designation=enrollment.hand_designation or "Frontal",
            modality="face",
            model_version=ml_adapter.model_version,
            preprocessing_version=ml_adapter.preprocessing_version
        )
        db.add(template)
        
        final_msg = enrollment_msg.format(version=new_version)
        enrollment.status = "completed"
        enrollment.message = final_msg
        await db.commit()
    except Exception as e:
        await db.rollback()
        enrollment.status = "failed"
        enrollment.message = f"TEMPLATE_STORAGE_FAILED: Database transaction error: {str(e)}"
        print(f"[ENROLLMENT-ERROR] job={enrollment.id} stage=template_storage error={str(e)}")
        try:
            await db.commit()
        except Exception:
            pass
        return Job(
            id=enrollment.id,
            status="failed",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message="TEMPLATE_STORAGE_FAILED: Failed to save reference template to secure storage."
        )
    
    # Clean up session memory
    _session_fingerprints.pop(enrollment.id, None)
    _enrollment_frames.pop(enrollment.id, None)

    return Job(
        id=enrollment.id,
        status="completed",
        required=enrollment.required_samples,
        count=enrollment.accepted_samples,
        message="Face identity successfully enrolled!" if template_status == "Active" else final_msg
    )

@router.post("/enrollment/capture", response_model=Job)
async def submit_enrollment_capture(
    req: EnrollmentCaptureRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(Enrollment).where(Enrollment.id == req.id))
    enrollment = result.scalar_one_or_none()
    
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
    if enrollment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this enrollment job")
    if enrollment.status != "capturing":
        return Job(
            id=enrollment.id,
            status=enrollment.status,
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message or "Enrollment is no longer active"
        )
        
    ok, msg = await _process_frame(enrollment, req.capture, current_user, db)
    if not ok:
        return Job(
            id=enrollment.id,
            status="capturing",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=msg
        )
        
    if enrollment.accepted_samples >= enrollment.required_samples:
        return await _finalize_enrollment(enrollment, current_user, db)
    else:
        await db.commit()
        return Job(
            id=enrollment.id,
            status="capturing",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=msg
        )

@router.post("/enrollment/batch", response_model=Job)
async def submit_enrollment_batch(
    req: EnrollmentBurstRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Automatic multi-frame burst submission: processes all 10-20 frames captured by the camera.
    Produces ONE active biometric template for the user.
    """
    result = await db.execute(select(Enrollment).where(Enrollment.id == req.id))
    enrollment = result.scalar_one_or_none()
    
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
    if enrollment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this enrollment job")
        
    _enrollment_frames[enrollment.id] = []
    
    for cap in req.captures:
        await _process_frame(enrollment, cap, current_user, db)
        if enrollment.accepted_samples >= enrollment.required_samples:
            break
            
    target_min = min(40, enrollment.required_samples) if enrollment.required_samples >= 40 else min(5, enrollment.required_samples)
    if enrollment.accepted_samples >= target_min:
        return await _finalize_enrollment(enrollment, current_user, db)
    else:
        enrollment.status = "failed"
        enrollment.message = f"Insufficient valid samples ({enrollment.accepted_samples}/{enrollment.required_samples}). Please position face steadily in camera guide."
        await db.commit()
        return Job(
            id=enrollment.id,
            status="failed",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message
        )

@router.post("/enrollment/cancel", response_model=Job)
async def cancel_enrollment(
    req: EnrollmentCancelRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Explicitly cancel an active enrollment session and release in-memory frames.
    """
    result = await db.execute(select(Enrollment).where(Enrollment.id == req.id))
    enrollment = result.scalar_one_or_none()
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
    if enrollment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this enrollment job")

    enrollment.status = "cancelled"
    enrollment.message = "Enrollment session cancelled by user"
    await db.commit()
    _enrollment_frames.pop(enrollment.id, None)
    _session_fingerprints.pop(enrollment.id, None)

    return Job(
        id=enrollment.id,
        status="cancelled",
        required=enrollment.required_samples,
        count=enrollment.accepted_samples,
        message=enrollment.message
    )

@router.get("/enrollment/status/{job_id}", response_model=Job)
async def get_enrollment_status(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(Enrollment).where(Enrollment.id == job_id))
    enrollment = result.scalar_one_or_none()
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
        
    return Job(
        id=enrollment.id,
        status=enrollment.status,
        required=enrollment.required_samples,
        count=enrollment.accepted_samples,
        message=enrollment.message
    )
