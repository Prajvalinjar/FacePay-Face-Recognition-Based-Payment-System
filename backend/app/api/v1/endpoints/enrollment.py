import logging
import traceback
import uuid
import secrets
import hashlib
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Optional, Tuple, Set
import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy import select, update, delete, func
from pydantic import BaseModel
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter, client_identifier
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.biometric import (
    Enrollment, BiometricTemplate, BiometricSample, BiometricConsentRecord,
)
from backend.app.db.models.store import Device, Store
from backend.app.db.models.audit import AuditLog
from backend.app.schemas.biometric import (
    Job, EnrollmentStartRequest, EnrollmentCaptureRequest, ScannerItem, Capture
)
from backend.app.ml.adapter import ml_adapter
from backend.app.core.security import encrypt_biometric_template, decrypt_biometric_template

logger = logging.getLogger("facepay.enrollment")

router = APIRouter(tags=["Enrollment"])

# In-memory storage for active enrollment session frames before aggregation
_enrollment_frames: Dict[str, List[Any]] = {}
_enrollment_liveness: Dict[str, List[float]] = {}
# Frame image SHA-256 fingerprint tracking for intra-session replay prevention
_session_fingerprints: Dict[str, Set[str]] = {}


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _extend_active_session_deadline(enrollment: Enrollment, now: datetime) -> None:
    """Extend expires_at conservatively during slow mobile uploads without bypassing max cap."""
    exp = _ensure_utc(enrollment.expires_at)
    if not exp or (exp - now) >= timedelta(seconds=90):
        return
    created = _ensure_utc(enrollment.created_at) or now
    max_deadline = created + timedelta(seconds=600)
    enrollment.expires_at = min(max_deadline, now + timedelta(seconds=120))


CANONICAL_BIOMETRIC_LABELS: Dict[str, str] = {
    "NOT_ENROLLED": "Enroll Your Face",
    "ENROLLMENT_IN_PROGRESS": "Enrollment in Progress",
    "PENDING_REVIEW": "Face Enrollment Under Review",
    "ACTIVE": "Face Enrollment Active",
    "REJECTED": "Enrollment Rejected",
    "REVOKED": "Enrollment Revoked",
    "SUSPENDED": "Biometric Access Suspended",
    "RE_ENROLLMENT_REQUIRED": "Re-enrollment Required",
}


async def resolve_biometric_state(user: User, db: AsyncSession) -> Dict[str, Any]:
    """Authoritative server-side biometric status resolver scoped strictly to the authenticated user."""
    tmpl_res = await db.execute(
        select(BiometricTemplate)
        .where(
            BiometricTemplate.user_id == user.id,
            BiometricTemplate.status != "Superseded",
        )
        .order_by(BiometricTemplate.version.desc(), BiometricTemplate.created_at.desc())
        .limit(1)
    )
    tmpl = tmpl_res.scalar_one_or_none()

    enr_res = await db.execute(
        select(Enrollment)
        .where(
            Enrollment.user_id == user.id,
            Enrollment.status.in_(["capturing", "processing"]),
        )
        .order_by(Enrollment.created_at.desc())
        .limit(1)
    )
    open_enr = enr_res.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if open_enr and open_enr.expires_at and _ensure_utc(open_enr.expires_at) < now:
        open_enr = None

    canonical = "NOT_ENROLLED"
    raw_status = "NotEnrolled"
    lifecycle_state = "NOT_ENROLLED"

    # Active in-flight session supersedes prior Rejected/Revoked/ReEnrollmentRequired display
    open_enr_newer = bool(
        open_enr
        and (
            not tmpl
            or (_ensure_utc(open_enr.created_at) and _ensure_utc(tmpl.created_at) and _ensure_utc(open_enr.created_at) >= _ensure_utc(tmpl.created_at))
        )
    )

    if open_enr and open_enr_newer:
        canonical = "ENROLLMENT_IN_PROGRESS"
        raw_status = "EnrollmentInProgress"
        lifecycle_state = "PROCESSING" if open_enr.status == "processing" else "CAPTURING"
    elif tmpl:
        if user.status == "suspended" or tmpl.status == "Suspended":
            canonical = "SUSPENDED"
            raw_status = "Suspended"
            lifecycle_state = "REVOKED"
        elif tmpl.status == "Active":
            ret_exp = _ensure_utc(tmpl.retention_expires_at)
            compat = ml_adapter.assess_template_compatibility(
                model_version=getattr(tmpl, "model_version", None),
                preprocessing_version=getattr(tmpl, "preprocessing_version", None),
                encrypted_template=tmpl.template_data if len(tmpl.template_data or "") >= 32 else None,
            )
            if not compat["compatible"]:
                canonical = "RE_ENROLLMENT_REQUIRED"
                raw_status = "ReEnrollmentRequired"
                lifecycle_state = "REJECTED"
            elif ret_exp and ret_exp < now:
                canonical = "RE_ENROLLMENT_REQUIRED"
                raw_status = "ReEnrollmentRequired"
                lifecycle_state = "REJECTED"
            else:
                canonical = "ACTIVE"
                raw_status = "Active"
                lifecycle_state = "ACTIVE"
        elif tmpl.status == "ReviewRequired":
            canonical = "PENDING_REVIEW"
            raw_status = "ReviewRequired"
            lifecycle_state = "PENDING_REVIEW"
        elif tmpl.status == "ReEnrollmentRequired":
            canonical = "RE_ENROLLMENT_REQUIRED"
            raw_status = "ReEnrollmentRequired"
            lifecycle_state = "REJECTED"
        elif tmpl.status == "Rejected":
            canonical = "REJECTED"
            raw_status = "Rejected"
            lifecycle_state = "REJECTED"
        elif tmpl.status == "Revoked":
            canonical = "REVOKED"
            raw_status = "Revoked"
            lifecycle_state = "REVOKED"
    elif open_enr:
        canonical = "ENROLLMENT_IN_PROGRESS"
        raw_status = "EnrollmentInProgress"
        lifecycle_state = "PROCESSING" if open_enr.status == "processing" else "CAPTURING"

    return {
        "tmpl": tmpl,
        "canonical_status": canonical,
        "lifecycle_state": lifecycle_state,
        "display_label": CANONICAL_BIOMETRIC_LABELS.get(canonical, "Enroll Your Face"),
        "status": raw_status,
        "has_active": canonical == "ACTIVE",
        "open_enrollment_id": open_enr.id if open_enr else None,
    }


class EnrollmentBurstRequest(BaseModel):
    id: str
    captures: List[Capture]
    challenge_nonce: Optional[str] = None


class EnrollmentCancelRequest(BaseModel):
    id: str


@router.get("/scanners", response_model=List[ScannerItem])
async def list_scanners(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """List available active scanners scoped to the merchant's owned active stores when role='store'."""
    stmt = (
        select(Device)
        .join(Store, Device.store_id == Store.id)
        .where(Device.status == "Active", Store.status == "Active")
    )
    if current_user.role == "store":
        stmt = stmt.where(Store.owner_id == current_user.id)
    result = await db.execute(stmt)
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
            ready=False,
            message="No dedicated hardware scanner connected; use Webcam RGB camera"
        ))
    return scanners


@router.post("/scanners/{device_id}/capture")
async def trigger_scanner_capture(
    device_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Trigger a capture on a registered hardware device or return capture token."""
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
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Start a short-lived, replay-resistant biometric enrollment session.
    ONE USER = ONE ACTIVE BIOMETRIC IDENTITY.
    """
    request_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or f"enr-{uuid.uuid4().hex[:8]}"
    rate_limiter.check("enrollment_start", client_identifier(request, current_user.id), 20, 300)

    if current_user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ENROLLMENT_NOT_ALLOWED",
                "message": f"Account is {current_user.status}. Enrollment is not allowed.",
            },
        )

    if current_user.role not in ("user", "agent", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ENROLLMENT_NOT_ALLOWED",
                "message": "Your role does not permit biometric enrollment.",
            },
        )

    if not req.consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "ENROLLMENT_NOT_ALLOWED",
                "message": "Informed biometric consent is required to begin enrollment.",
            },
        )

    # Self-registered customers must complete contact verification, privacy consent & identity proofing first
    if current_user.role == "user" and current_user.identity_verification_level == "none":
        if not (current_user.email_verified or current_user.phone_verified):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "USER_PROFILE_INCOMPLETE",
                    "message": "Verify your email or phone number before starting face enrollment.",
                },
            )
        if not current_user.privacy_notice_accepted_at:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "USER_PROFILE_INCOMPLETE",
                    "message": "Review and accept the FacePay biometric privacy notice first.",
                },
            )
        if not current_user.identity_verified:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "USER_PROFILE_INCOMPLETE",
                    "message": "Complete identity proofing before starting face enrollment.",
                },
            )

    if not (ml_adapter.is_model_available() and ml_adapter.pad.is_available()):
        logger.error(
            "enrollment.start blocked: ML models unavailable [request_id=%s] user_id=%s rec=%s pad=%s",
            request_id,
            current_user.id,
            ml_adapter.is_model_available(),
            ml_adapter.pad.is_available(),
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": "Facial recognition or anti-spoofing models are temporarily unavailable. Please try again.",
            },
        )

    job_id = f"ENR-{uuid.uuid4().hex[:10].upper()}"
    challenge_nonce = secrets.token_urlsafe(24)
    required = (
        req.required_samples
        if (req.required_samples is not None and 10 <= req.required_samples <= 50)
        else settings.ENROLLMENT_REQUIRED_FRAMES
    )
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.ENROLLMENT_TIMEOUT_SECONDS)

    hand_designation = (req.hand_designation or "Frontal").strip()[:20] or "Frontal"
    raw_channel = req.capture_channel or ("agent_workstation" if current_user.role == "agent" else "mobile_browser")
    capture_channel = raw_channel.strip()[:40] or "mobile_browser"
    consent_version = "facepay_biometric_v1.0"[:50]
    privacy_notice_version = (current_user.privacy_notice_version or "facepay_privacy_v1.0").strip()[:50]

    user_id = current_user.id
    try:
        # Cancel any previous in-flight capturing enrollment sessions for this user
        await db.execute(
            update(Enrollment)
            .where(
                Enrollment.user_id == user_id,
                Enrollment.status == "capturing"
            )
            .values(
                status="cancelled",
                message="Superseded by new enrollment session"
            )
        )

        enrollment = Enrollment(
            id=job_id,
            user_id=user_id,
            required_samples=required,
            accepted_samples=0,
            status="capturing",
            hand_designation=hand_designation,
            consent_given=True,
            consent_timestamp=now,
            consent_version=consent_version,
            quality_scores=[],
            challenge_nonce=challenge_nonce,
            expires_at=expires_at,
            capture_channel=capture_channel,
        )
        db.add(enrollment)

        client_ip = request.client.host if request.client else "unknown"
        ip_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{client_ip}".encode("utf-8")).hexdigest()
        db.add(BiometricConsentRecord(
            user_id=user_id,
            consent_given=True,
            consent_version=consent_version,
            privacy_notice_version=privacy_notice_version,
            purpose="biometric_enrollment",
            client_channel=capture_channel,
            ip_hash=ip_hash,
            user_agent=(request.headers.get("user-agent") or "")[:255],
            accepted_at=now,
        ))
        db.add(AuditLog(
            actor_id=user_id,
            action="enrollment.started",
            resource_type="enrollment",
            resource_id=job_id,
            details={"capture_channel": capture_channel, "required_samples": required, "request_id": request_id}
        ))
        await db.commit()
    except Exception as db_err:
        await db.rollback()
        logger.error(
            "enrollment.start DB failure [request_id=%s] user_id=%s error=%s\n%s",
            request_id,
            user_id,
            str(db_err),
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "ENROLLMENT_SESSION_FAILED",
                "message": "Could not start the enrollment session due to a server error. Please retry.",
            },
        )

    _enrollment_frames[job_id] = []
    _enrollment_liveness[job_id] = []
    _session_fingerprints[job_id] = set()

    logger.info(
        "enrollment.started [request_id=%s] job_id=%s user_id=%s channel=%s required=%s",
        request_id,
        job_id,
        user_id,
        capture_channel,
        required,
    )

    return Job(
        id=job_id,
        status="capturing",
        required=required,
        count=0,
        message="Position your face inside the oval guide for automatic live capture",
        challenge_nonce=challenge_nonce,
        expires_at=expires_at.isoformat(),
    )


async def _process_frame(enrollment: Enrollment, capture: Capture, current_user: User, db: AsyncSession) -> Tuple[bool, str]:
    """Process a single live camera frame: decoding, replay check, quality, MiniFASNet PAD, ArcFace extraction, and diversity."""
    # Reject fixture/gallery submissions in production mode
    if settings.ENV == "production" and capture.source == "fixture":
        return False, "REJECTED: Simulated captures are disabled in deployed environments."

    if not capture.image:
        return False, "Empty image payload"

    img = ml_adapter.decode_base64_image(capture.image)
    if img is None:
        return False, "Invalid image encoding"

    # Frame SHA-256 fingerprint for intra-session replay prevention (checked before ML inference)
    frame_bytes = img.tobytes()
    frame_hash = hashlib.sha256(frame_bytes).hexdigest()[:16]

    sess_hashes = _session_fingerprints.setdefault(enrollment.id, set())
    if frame_hash in sess_hashes:
        return False, "Near-duplicate frame detected (duplicate frame replay). Move slightly and keep face centered."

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
        if status_code in ["MODEL_UNAVAILABLE", "LIVENESS_UNAVAILABLE"]:
            return False, "MODEL_UNAVAILABLE: Biometric or liveness model unavailable"
        elif status_code in ["SPOOF", "SPOOF_DETECTED"]:
            attack = diag.get("attack_type", "PRESENTATION_ATTACK")
            return False, f"SPOOF_DETECTED ({attack}): Physical live face required. Photos and screens are prohibited."
        elif status_code in ["INCONCLUSIVE", "LIVENESS_INCONCLUSIVE"]:
            return False, "LIVENESS_INCONCLUSIVE: Lighting or optical reflection unclear. Face the camera evenly."
        elif status_code == "NO_FACE_DETECTED":
            return False, "RETRY_REQUIRED: Position your face inside the camera oval guide."
        elif status_code == "MULTIPLE_FACES":
            return False, "RETRY_REQUIRED: Multiple faces detected. Only one person may enroll."
        elif status_code == "POOR_QUALITY":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Image is blurry. Please hold steady.')}"
        elif status_code == "INVALID_FACE_POSE":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Keep your head upright.')}"
        elif status_code == "EXTREME_YAW":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Turn gently forward toward the camera.')}"
        elif status_code == "EXTREME_PITCH":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Keep your head level.')}"
        elif status_code == "FACE_TOO_FAR":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Move closer to the camera.')}"
        elif status_code == "FACE_TOO_CLOSE":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Hold the phone slightly further back.')}"
        elif status_code == "POOR_ILLUMINATION":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Improve lighting conditions.')}"
        elif status_code == "LIVENESS_FAILED":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Live face verification failed. Look naturally at the camera.')}"
        elif status_code == "ALIGNMENT_FAILED":
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Facial alignment failed. Center face inside guide.')}"
        else:
            return False, f"RETRY_REQUIRED: {diag.get('error', 'Align face steadily inside the oval guide.')}"

    frames = _enrollment_frames.setdefault(enrollment.id, [])
    if not ml_adapter.check_diversity(emb, frames):
        return False, "Near-duplicate sample detected. Turn or tilt your face slightly between frames."

    frames.append(emb)
    liveness_score = float(diag.get("liveness_score", 1.0))
    _enrollment_liveness.setdefault(enrollment.id, []).append(liveness_score)
    sess_hashes.add(frame_hash)
    enrollment.accepted_samples = len(frames)

    pose_meta = diag.get("roi_metrics") or {}
    if not isinstance(pose_meta, dict):
        pose_meta = {}
    pose_meta["liveness_score"] = round(liveness_score, 4)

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


async def _hydrate_session_from_db(enrollment: Enrollment, db: AsyncSession) -> None:
    """Hydrate in-memory enrollment embeddings from encrypted DB samples if memory was reset."""
    if _enrollment_frames.get(enrollment.id):
        return
    if enrollment.accepted_samples <= 0:
        return
    res = await db.execute(
        select(BiometricSample)
        .where(BiometricSample.enrollment_id == enrollment.id)
        .order_by(BiometricSample.sample_index.asc())
    )
    rows = res.scalars().all()
    if not rows:
        return
    restored_frames: List[Any] = []
    restored_liveness: List[float] = []
    for row in rows:
        try:
            raw = decrypt_biometric_template(row.encrypted_embedding)
            dtype = np.float32 if len(raw) == 512 * 4 else np.float64
            vec = np.frombuffer(raw, dtype=dtype).astype(np.float32).copy()
            if vec.shape == (512,):
                restored_frames.append(vec)
                meta = row.pose_variation_metadata if isinstance(row.pose_variation_metadata, dict) else {}
                restored_liveness.append(float(meta.get("liveness_score", 1.0)))
        except Exception as err:
            logger.warning("Failed hydrating sample %s for enrollment %s: %s", row.id, enrollment.id, err)
    if restored_frames:
        _enrollment_frames[enrollment.id] = restored_frames
        _enrollment_liveness[enrollment.id] = restored_liveness


async def _finalize_enrollment(enrollment: Enrollment, current_user: User, db: AsyncSession) -> Job:
    """Finalize enrollment: consistency filtering, duplicate check, liveness/demo activation policy, and AES-256 storage."""
    enrollment.status = "processing"

    await _hydrate_session_from_db(enrollment, db)
    frames = _enrollment_frames.get(enrollment.id, [])
    liveness_scores = _enrollment_liveness.get(enrollment.id, [])
    if not frames:
        enrollment.status = "failed"
        enrollment.message = "No valid frames available for enrollment"
        await db.commit()
        return Job(id=enrollment.id, status="failed", required=enrollment.required_samples, count=0, message=enrollment.message)

    min_liveness = min(liveness_scores) if liveness_scores else 0.0
    avg_liveness = sum(liveness_scores) / len(liveness_scores) if liveness_scores else 0.0
    enrollment.min_liveness_score = round(min_liveness, 4)
    enrollment.liveness_status = "LIVE" if min_liveness >= settings.BIOMETRIC_PAD_THRESHOLD else "INCONCLUSIVE"

    rep_matrix, consistent_count = ml_adapter.select_representative_embeddings(frames)

    # Cross-account duplicate check (skips incompatible/corrupted legacy records cleanly)
    other_tmpls_res = await db.execute(
        select(BiometricTemplate)
        .where(
            BiometricTemplate.status.in_(["Active", "ReviewRequired"]),
            BiometricTemplate.user_id != current_user.id,
        )
    )
    other_templates = [
        {
            "user_id": t.user_id,
            "template_id": t.id,
            "encrypted_template": t.template_data,
            "model_version": t.model_version,
            "preprocessing_version": t.preprocessing_version,
        }
        for t in other_tmpls_res.scalars().all()
    ]

    template_status = "Active"
    review_reason: Optional[str] = None
    enrollment_msg = f"Face Enrollment Successful ({consistent_count} consistent samples aggregated into Template v{{version}})."

    best_dup: Optional[Dict[str, Any]] = None
    if other_templates:
        cand_primary = rep_matrix[0] if rep_matrix.ndim == 2 else rep_matrix
        cand_norm = float(np.linalg.norm(cand_primary)) + 1e-8
        for item in other_templates:
            compat = ml_adapter.assess_template_compatibility(
                model_version=item.get("model_version"),
                preprocessing_version=item.get("preprocessing_version"),
                encrypted_template=item["encrypted_template"],
            )
            if not compat["compatible"] or compat["vector"] is None:
                continue
            cand_vec = compat["vector"]
            sims = np.dot(cand_vec, cand_primary) / (np.linalg.norm(cand_vec, axis=1) * cand_norm + 1e-8)
            sim = float(np.max(sims))
            if best_dup is None or sim > best_dup["similarity"]:
                best_dup = {
                    "matched_user_id": item["user_id"],
                    "similarity": round(sim, 4),
                    "template_id": item.get("template_id"),
                }

    if best_dup and best_dup["similarity"] >= 0.95:
        enrollment.status = "failed"
        enrollment.message = f"Suspected duplicate biometric: matches an existing registered account (similarity {best_dup['similarity']}). Registration rejected."
        db.add(AuditLog(
            actor_id=current_user.id,
            action="enrollment.duplicate_rejected",
            resource_type="enrollment",
            resource_id=enrollment.id,
            details={"similarity": best_dup["similarity"], "matched_user_id": best_dup["matched_user_id"]}
        ))
        await db.commit()
        _enrollment_frames.pop(enrollment.id, None)
        _enrollment_liveness.pop(enrollment.id, None)
        _session_fingerprints.pop(enrollment.id, None)
        return Job(
            id=enrollment.id,
            status="failed",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message
        )

    if best_dup and best_dup["similarity"] >= settings.BIOMETRIC_DUPLICATE_THRESHOLD:
        template_status = "ReviewRequired"
        review_reason = f"Moderate cross-account similarity ({best_dup['similarity']}) requires administrative review."
        db.add(AuditLog(
            actor_id=current_user.id,
            action="DUPLICATE_REVIEW_REQUIRED",
            resource_type="enrollment",
            resource_id=enrollment.id,
            details={
                "similarity": best_dup["similarity"],
                "matched_user_id": best_dup["matched_user_id"],
                "model_status": ml_adapter.validation_status,
            }
        ))
        enrollment_msg = (
            f"Face samples captured ({consistent_count} samples). Template v{{version}} is queued for "
            f"supervised review due to similarity ({best_dup['similarity']}) with an existing account."
        )

    # Strict liveness / anti-spoofing gate: never auto-activate inconclusive liveness
    if template_status == "Active" and enrollment.liveness_status != "LIVE":
        template_status = "ReviewRequired"
        review_reason = (
            f"Liveness check was {enrollment.liveness_status} (min score {min_liveness:.2f}); "
            "administrative review is required before activation."
        )
        db.add(AuditLog(
            actor_id=current_user.id,
            action="LIVENESS_REVIEW_REQUIRED",
            resource_type="enrollment",
            resource_id=enrollment.id,
            details={"min_liveness_score": round(min_liveness, 4), "liveness_status": enrollment.liveness_status},
        ))
        enrollment_msg = (
            "Face samples captured, but liveness confidence requires review before template activation."
        )

    # Scoped academic demo convenience: when DEMO_AUTO_ACTIVATE_TEMPLATE + FACEPAY_DEMO_MODE
    # are active in non-real-money sandbox/development mode and all consent, identity, quality,
    # liveness, and duplicate checks pass, activate template directly without routine Admin approval.
    # Retail payment_eligible remains separately protected below.
    demo_auto_activate = settings.is_demo_template_auto_activation_enabled()
    is_remote_self_enrolled = (
        current_user.identity_verification_level == "self_id_proofed"
        and enrollment.capture_channel in ("mobile_browser", "desktop_browser", "web_browser")
        and not (settings.REMOTE_AUTO_ACTIVATE_ELIGIBILITY or demo_auto_activate)
    )
    if is_remote_self_enrolled and template_status == "Active":
        template_status = "ReviewRequired"
        review_reason = "Remote browser self-enrollment requires supervised approval before retail FacePay checkout activation."
        db.add(AuditLog(
            actor_id=current_user.id,
            action="REMOTE_ENROLLMENT_REVIEW_REQUIRED",
            resource_type="enrollment",
            resource_id=enrollment.id,
            details={
                "capture_channel": enrollment.capture_channel,
                "min_liveness_score": round(min_liveness, 4),
                "avg_liveness_score": round(avg_liveness, 4),
            }
        ))
        enrollment_msg = (
            "Face enrollment submitted successfully. Your biometric identity is awaiting "
            "verification before it can be used for merchant payments."
        )
    elif template_status == "Active" and demo_auto_activate and current_user.identity_verification_level == "self_id_proofed":
        db.add(AuditLog(
            actor_id=current_user.id,
            action="enrollment.auto_activated_demo",
            resource_type="enrollment",
            resource_id=enrollment.id,
            details={
                "capture_channel": enrollment.capture_channel,
                "min_liveness_score": round(min_liveness, 4),
                "avg_liveness_score": round(avg_liveness, 4),
                "payment_eligible": bool(current_user.payment_eligible),
            },
        ))

    job_id = enrollment.id
    req_samples = enrollment.required_samples
    acc_samples = enrollment.accepted_samples
    liveness_status_val = enrollment.liveness_status

    try:
        # Supersede ONLY this user's previous templates
        await db.execute(
            update(BiometricTemplate)
            .where(BiometricTemplate.user_id == current_user.id)
            .values(status="Superseded")
        )

        prev_ver_res = await db.execute(
            select(func.max(BiometricTemplate.version))
            .where(BiometricTemplate.user_id == current_user.id)
        )
        max_ver = prev_ver_res.scalar_one_or_none() or 0
        new_version = max_ver + 1

        encrypted_ciphertext = encrypt_biometric_template(rep_matrix.tobytes())
        retention_exp = datetime.now(timezone.utc) + timedelta(days=settings.BIOMETRIC_RETENTION_DAYS)

        template = BiometricTemplate(
            user_id=current_user.id,
            template_data=encrypted_ciphertext,
            version=new_version,
            status=template_status,
            enrollment_id=job_id,
            hand_designation=(enrollment.hand_designation or "Frontal")[:20],
            modality="face",
            model_version=ml_adapter.model_version,
            preprocessing_version=ml_adapter.preprocessing_version,
            capture_channel=(enrollment.capture_channel or "mobile_browser")[:40],
            liveness_score=round(avg_liveness, 4),
            review_reason=review_reason,
            retention_expires_at=retention_exp,
        )
        db.add(template)

        # Keep payment eligibility separately protected: never automatically unlock
        # biometric wallet debits merely because enrollment succeeded unless explicitly enabled.
        if template_status != "Active":
            current_user.payment_eligible = False
            is_payment_eligible = False
        elif settings.REMOTE_AUTO_ACTIVATE_ELIGIBILITY and current_user.identity_verification_level in ("seed_verified", "agent_in_person", "admin_approved"):
            current_user.payment_eligible = True
            is_payment_eligible = True
        else:
            is_payment_eligible = bool(current_user.payment_eligible)

        final_msg = enrollment_msg.format(version=new_version)
        enrollment.status = "completed"
        enrollment.message = final_msg
        await db.commit()
        ml_adapter.invalidate_template_cache()
    except Exception as e:
        await db.rollback()
        try:
            enrollment.status = "failed"
            enrollment.message = "TEMPLATE_STORAGE_FAILED: Database transaction error."
            await db.commit()
        except Exception:
            await db.rollback()
        logger.error("[ENROLLMENT-ERROR] job=%s stage=template_storage error=%s", job_id, str(e))
        return Job(
            id=job_id,
            status="failed",
            required=req_samples,
            count=acc_samples,
            message="TEMPLATE_STORAGE_FAILED: Database transaction error."
        )

    _session_fingerprints.pop(job_id, None)
    _enrollment_frames.pop(job_id, None)
    _enrollment_liveness.pop(job_id, None)

    return Job(
        id=job_id,
        status="completed",
        required=req_samples,
        count=acc_samples,
        message="Face Enrollment Successful" if template_status == "Active" else final_msg,
        template_status=template_status,
        payment_eligible=is_payment_eligible,
        liveness_status=liveness_status_val,
    )


@router.post("/enrollment/capture", response_model=Job)
async def submit_enrollment_capture(
    req: EnrollmentCaptureRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    rate_limiter.check("enrollment_capture", client_identifier(request, current_user.id), settings.RATE_LIMIT_ENROLL_PER_MIN, 60)

    result = await db.execute(select(Enrollment).where(Enrollment.id == req.id))
    enrollment = result.scalar_one_or_none()

    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
    if enrollment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this enrollment job")

    now = datetime.now(timezone.utc)
    exp = _ensure_utc(enrollment.expires_at)
    if exp and exp < now and enrollment.status == "capturing":
        enrollment.status = "expired"
        enrollment.message = "Enrollment session expired. Start a fresh capture session."
        await db.commit()
        _enrollment_frames.pop(enrollment.id, None)
        _enrollment_liveness.pop(enrollment.id, None)
        _session_fingerprints.pop(enrollment.id, None)
        return Job(
            id=enrollment.id,
            status="expired",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message,
        )

    if req.challenge_nonce and enrollment.challenge_nonce and req.challenge_nonce != enrollment.challenge_nonce:
        raise HTTPException(status_code=403, detail="Invalid enrollment session challenge nonce")

    if enrollment.status != "capturing":
        return Job(
            id=enrollment.id,
            status=enrollment.status,
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message or "Enrollment is no longer active"
        )

    if not (ml_adapter.is_model_available() and ml_adapter.pad.is_available()):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": "Biometric recognition or anti-spoofing models are currently unavailable.",
            },
        )

    await _hydrate_session_from_db(enrollment, db)
    ok, msg = await _process_frame(enrollment, req.capture, current_user, db)
    if not ok:
        if msg.startswith("MODEL_UNAVAILABLE"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"code": "MODEL_UNAVAILABLE", "message": msg},
            )
        return Job(
            id=enrollment.id,
            status="capturing",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=msg,
            accepted_in_batch=0,
            rejected_in_batch=1,
            last_rejection=msg,
        )

    if enrollment.accepted_samples >= enrollment.required_samples:
        job = await _finalize_enrollment(enrollment, current_user, db)
        job.accepted_in_batch = 1
        job.rejected_in_batch = 0
        return job
    else:
        request_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or "capture"
        job_id = enrollment.id
        _extend_active_session_deadline(enrollment, now)
        try:
            await db.commit()
        except SQLAlchemyError as db_err:
            await db.rollback()
            logger.error(
                "enrollment.capture DB failure [request_id=%s] job=%s\n%s",
                request_id,
                job_id,
                traceback.format_exc(),
            )
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={
                    "code": "ENROLLMENT_CAPTURE_FAILED",
                    "message": f"Failed saving captured biometric frame: {type(db_err).__name__}",
                },
            )
        return Job(
            id=enrollment.id,
            status="capturing",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=msg,
            accepted_in_batch=1,
            rejected_in_batch=0,
        )


@router.post("/enrollment/batch", response_model=Job)
async def submit_enrollment_batch(
    req: EnrollmentBurstRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Process an incremental verified live micro-batch without resetting samples or finalizing early."""
    rate_limiter.check("enrollment_batch", client_identifier(request, current_user.id), settings.RATE_LIMIT_ENROLL_PER_MIN, 60)

    if not req.captures or len(req.captures) > 8:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "INVALID_BATCH_SIZE",
                "message": "Provide between 1 and 8 frames per capture batch.",
            },
        )

    result = await db.execute(select(Enrollment).where(Enrollment.id == req.id))
    enrollment = result.scalar_one_or_none()

    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment job not found")
    if enrollment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this enrollment job")

    now = datetime.now(timezone.utc)
    exp = _ensure_utc(enrollment.expires_at)
    if exp and exp < now and enrollment.status == "capturing":
        enrollment.status = "expired"
        enrollment.message = "Enrollment session expired. Start a fresh capture session."
        await db.commit()
        _enrollment_frames.pop(enrollment.id, None)
        _enrollment_liveness.pop(enrollment.id, None)
        _session_fingerprints.pop(enrollment.id, None)
        return Job(
            id=enrollment.id,
            status="expired",
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message,
        )

    if req.challenge_nonce and enrollment.challenge_nonce and req.challenge_nonce != enrollment.challenge_nonce:
        raise HTTPException(status_code=403, detail="Invalid enrollment session challenge nonce")

    if enrollment.status != "capturing":
        return Job(
            id=enrollment.id,
            status=enrollment.status,
            required=enrollment.required_samples,
            count=enrollment.accepted_samples,
            message=enrollment.message or "Enrollment is no longer active",
        )

    if not (ml_adapter.is_model_available() and ml_adapter.pad.is_available()):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": "Biometric recognition or anti-spoofing models are currently unavailable.",
            },
        )

    await _hydrate_session_from_db(enrollment, db)

    accepted_in_batch = 0
    rejected_in_batch = 0
    rejection_reasons: List[str] = []

    for cap in req.captures:
        if enrollment.accepted_samples >= enrollment.required_samples:
            break
        ok, msg = await _process_frame(enrollment, cap, current_user, db)
        if ok:
            accepted_in_batch += 1
        else:
            if msg.startswith("MODEL_UNAVAILABLE"):
                await db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail={"code": "MODEL_UNAVAILABLE", "message": msg},
                )
            rejected_in_batch += 1
            rejection_reasons.append(msg)

    last_rejection = rejection_reasons[-1] if rejection_reasons else None

    if enrollment.accepted_samples >= enrollment.required_samples:
        job = await _finalize_enrollment(enrollment, current_user, db)
        job.accepted_in_batch = accepted_in_batch
        job.rejected_in_batch = rejected_in_batch
        job.last_rejection = last_rejection
        return job

    if accepted_in_batch > 0:
        _extend_active_session_deadline(enrollment, now)
        request_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or "batch"
        try:
            await db.commit()
        except SQLAlchemyError as db_err:
            await db.rollback()
            logger.error(
                "enrollment.batch DB failure [request_id=%s] job=%s\n%s",
                request_id,
                enrollment.id,
                traceback.format_exc(),
            )
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={
                    "code": "ENROLLMENT_CAPTURE_FAILED",
                    "message": f"Failed saving captured biometric batch: {type(db_err).__name__}",
                },
            )

    progress_msg = (
        f"Sample {enrollment.accepted_samples}/{enrollment.required_samples} accepted"
        if accepted_in_batch > 0 and not last_rejection
        else last_rejection or f"Sample {enrollment.accepted_samples}/{enrollment.required_samples} accepted"
    )
    if accepted_in_batch > 0 and last_rejection:
        progress_msg = (
            f"Sample {enrollment.accepted_samples}/{enrollment.required_samples} accepted "
            f"({last_rejection})"
        )

    return Job(
        id=enrollment.id,
        status="capturing",
        required=enrollment.required_samples,
        count=enrollment.accepted_samples,
        message=progress_msg,
        accepted_in_batch=accepted_in_batch,
        rejected_in_batch=rejected_in_batch,
        last_rejection=last_rejection,
    )


@router.post("/enrollment/cancel", response_model=Job)
async def cancel_enrollment(
    req: EnrollmentCancelRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Explicitly cancel an active enrollment session and release in-memory frames."""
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
    _enrollment_liveness.pop(enrollment.id, None)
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
    if enrollment.user_id != current_user.id and current_user.role not in ("admin", "agent"):
        raise HTTPException(status_code=403, detail="Unauthorized")

    return Job(
        id=enrollment.id,
        status=enrollment.status,
        required=enrollment.required_samples,
        count=enrollment.accepted_samples,
        message=enrollment.message,
        liveness_status=enrollment.liveness_status,
    )


@router.get("/biometrics/status")
async def get_my_biometric_status(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return authenticated user's authoritative biometric status, template metadata, and retention window."""
    state = await resolve_biometric_state(current_user, db)
    tmpl = state["tmpl"]
    has_template = tmpl is not None
    return {
        "user_id": current_user.id,
        "has_template": has_template,
        "template_id": tmpl.id if tmpl else None,
        "masked_id": f"FP-BIO-{tmpl.id[:4].upper()}-{tmpl.id[-4:].upper()}" if tmpl else None,
        "status": state["status"],
        "canonical_status": state["canonical_status"],
        "lifecycle_state": state.get("lifecycle_state", state["canonical_status"]),
        "display_label": state["display_label"],
        "open_enrollment_id": state["open_enrollment_id"],
        "version": tmpl.version if tmpl else 0,
        "model_version": tmpl.model_version if tmpl else ml_adapter.model_version,
        "capture_channel": tmpl.capture_channel if tmpl else None,
        "liveness_score": tmpl.liveness_score if tmpl else None,
        "review_reason": tmpl.review_reason if tmpl else None,
        "reviewed_at": tmpl.reviewed_at.isoformat() if (tmpl and tmpl.reviewed_at) else None,
        "reviewed_by": tmpl.reviewed_by if tmpl else None,
        "retention_days": settings.BIOMETRIC_RETENTION_DAYS,
        "retention_expires_at": tmpl.retention_expires_at.isoformat() if (tmpl and tmpl.retention_expires_at) else None,
        "created_at": tmpl.created_at.isoformat() if tmpl else None,
        "payment_eligible": bool(current_user.payment_eligible) and state["canonical_status"] == "ACTIVE",
        "express_checkout_enabled": bool(getattr(current_user, "express_checkout_enabled", False)) and settings.is_express_checkout_enabled(),
        "express_max_amount_paise": min(
            settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE,
            int(getattr(current_user, "express_max_amount_paise", settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE) or settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE),
        ),
        "express_system_enabled": settings.is_express_checkout_enabled(),
        "express_system_cap_paise": settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE,
        "identity_verified": bool(current_user.identity_verified),
        "identity_verification_level": current_user.identity_verification_level,
        "email_verified": bool(current_user.email_verified),
        "phone_verified": bool(current_user.phone_verified),
        "privacy_notice_accepted": bool(current_user.privacy_notice_accepted_at or current_user.identity_verification_level == "seed_verified"),
        "privacy_notice_version": current_user.privacy_notice_version,
    }


class ExpressPreferencesRequest(BaseModel):
    enabled: bool
    max_amount_paise: Optional[int] = None


@router.patch("/biometrics/express-preferences")
async def update_express_preferences(
    req: ExpressPreferencesRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Allow an authenticated customer with an active eligible face identity to explicitly
    opt into (or out of) FacePay Express mobile-free contactless checkout up to the capped limit.
    """
    if current_user.role != "user":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "CUSTOMER_ONLY", "message": "Only customer accounts can opt into FacePay Express."},
        )

    if req.enabled:
        if not settings.is_express_checkout_enabled():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "EXPRESS_DISABLED",
                    "message": "FacePay Express is restricted to demo/simulated wallet environments and is disabled here.",
                },
            )
        state = await resolve_biometric_state(current_user, db)
        if current_user.status != "active" or not bool(current_user.payment_eligible) or state["canonical_status"] != "ACTIVE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE",
                    "message": "FacePay Express requires an active verified face enrollment and payment-eligible account.",
                },
            )

    cap = settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE
    next_limit = int(req.max_amount_paise if req.max_amount_paise is not None else (getattr(current_user, "express_max_amount_paise", cap) or cap))
    if next_limit < 100 or next_limit > cap:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "EXPRESS_LIMIT_INVALID",
                "message": f"Express transaction cap must be between ₹1.00 and ₹{cap / 100.0:.2f}.",
            },
        )

    now = datetime.now(timezone.utc)
    client_ip = request.client.host if request.client else "unknown"
    ip_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{client_ip}".encode("utf-8")).hexdigest()
    ua = (request.headers.get("user-agent") or "")[:255]

    current_user.express_checkout_enabled = bool(req.enabled)
    current_user.express_max_amount_paise = next_limit
    if req.enabled:
        db.add(
            BiometricConsentRecord(
                user_id=current_user.id,
                consent_given=True,
                consent_version="facepay_express_v1.0",
                privacy_notice_version=current_user.privacy_notice_version or "facepay_privacy_v1.0",
                purpose="facepay_express_opt_in",
                client_channel="user_preferences",
                ip_hash=ip_hash,
                user_agent=ua,
                accepted_at=now,
            )
        )
    else:
        await db.execute(
            update(BiometricConsentRecord)
            .where(
                BiometricConsentRecord.user_id == current_user.id,
                BiometricConsentRecord.purpose.in_(("pos_kiosk_express_consent", "facepay_express_opt_in")),
                BiometricConsentRecord.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="user.express_preference_updated",
            resource_type="user",
            resource_id=current_user.id,
            details={
                "express_checkout_enabled": current_user.express_checkout_enabled,
                "express_max_amount_paise": current_user.express_max_amount_paise,
            },
        )
    )
    await db.commit()
    return {
        "express_checkout_enabled": current_user.express_checkout_enabled and settings.is_express_checkout_enabled(),
        "express_max_amount_paise": current_user.express_max_amount_paise,
        "express_system_cap_paise": cap,
        "message": (
            f"FacePay Express enabled up to ₹{next_limit / 100.0:.2f} (gesture confirmation required on terminal)."
            if current_user.express_checkout_enabled
            else "FacePay Express disabled. Mobile approval will be required for retail checkouts."
        ),
    }


@router.delete("/biometrics/my-data")
async def delete_my_biometric_data(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete/revoke the authenticated user's biometric templates, samples, and revoke consent."""
    now = datetime.now(timezone.utc)
    await db.execute(delete(BiometricSample).where(BiometricSample.user_id == current_user.id))
    await db.execute(delete(BiometricTemplate).where(BiometricTemplate.user_id == current_user.id))
    await db.execute(
        update(BiometricConsentRecord)
        .where(BiometricConsentRecord.user_id == current_user.id, BiometricConsentRecord.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    current_user.payment_eligible = False
    current_user.express_checkout_enabled = False

    db.add(AuditLog(
        actor_id=current_user.id,
        action="biometric.data_deleted",
        resource_type="user",
        resource_id=current_user.id,
        details={"deleted_at": now.isoformat(), "reason": "user_self_deletion"}
    ))
    await db.commit()
    ml_adapter.invalidate_template_cache()

    return {
        "deleted": True,
        "message": "All your facial biometric templates and sample embeddings have been permanently deleted.",
        "payment_eligible": False,
    }
