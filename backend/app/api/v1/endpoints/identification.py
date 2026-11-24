import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.biometric import BiometricTemplate
from backend.app.db.models.identification import IdentificationLog
from backend.app.schemas.biometric import IdentificationRequest, IdentificationResponse
from backend.app.ml.adapter import ml_adapter
from backend.app.core.config import settings

router = APIRouter(tags=["Identification"])

@router.post("/identification", response_model=IdentificationResponse)
async def identify_face(
    req: IdentificationRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    # Lookup device and store
    device_result = await db.execute(select(Device).where(Device.id == req.deviceId))
    device = device_result.scalar_one_or_none()
    
    store_id = device.store_id if device else "STR-101"
    store_result = await db.execute(select(Store).where(Store.id == store_id))
    store = store_result.scalar_one_or_none()
    store_name = store.name if store else "Store Terminal"
    
    now = datetime.now(timezone.utc)
    log_id = f"ID-{uuid.uuid4().hex[:10].upper()}"
    
    # Check capture payload
    if not req.capture.image:
        # Rejected due to empty payload
        log_entry = IdentificationLog(
            id=log_id,
            user_id=None,
            store_id=store_id,
            device_id=req.deviceId,
            match_score=0.0,
            status="Rejected",
            sample_id=req.capture.sampleId,
            capture_source=req.capture.source,
            capture_time=now
        )
        db.add(log_entry)
        await db.commit()
        
        return IdentificationResponse(
            id=log_id,
            name="Rejected",
            detail=store_name,
            status="Rejected",
            created=now.isoformat(),
            deviceId=req.deviceId,
            storeId=store_id,
            userId=None,
            score=0.0
        )
    
    # Decode image
    img = ml_adapter.decode_base64_image(req.capture.image)
    if img is None:
        log_entry = IdentificationLog(
            id=log_id,
            user_id=None,
            store_id=store_id,
            device_id=req.deviceId,
            match_score=0.0,
            status="Rejected",
            sample_id=req.capture.sampleId,
            capture_source=req.capture.source,
            capture_time=now
        )
        db.add(log_entry)
        await db.commit()
        
        return IdentificationResponse(
            id=log_id,
            name="Rejected",
            detail=store_name,
            status="Rejected",
            created=now.isoformat(),
            deviceId=req.deviceId,
            storeId=store_id,
            userId=None,
            score=0.0
        )
    
    # Load all active enrolled templates
    stmt = (
        select(BiometricTemplate, User)
        .join(User, BiometricTemplate.user_id == User.id)
        .where(BiometricTemplate.status == "Active", User.status == "active")
    )
    templates_result = await db.execute(stmt)
    rows = templates_result.all()
    
    enrolled_data = [
        {
            "template_id": tmpl.id,
            "user_id": tmpl.user_id,
            "username": u.name,
            "encrypted_template": tmpl.template_data,
            "model_version": getattr(tmpl, "model_version", "sface_arcface_v1"),
            "preprocessing_version": getattr(tmpl, "preprocessing_version", "face_align_112_v1"),
        }
        for tmpl, u in rows
    ]
    
    req_input_mode = getattr(req.capture, "input_mode", None)
    input_mode = str(req_input_mode) if req_input_mode else "RAW_RGB"

    # Perform open-set 1:N identification
    match_outcome = ml_adapter.identify(
        query_image=img,
        enrolled_templates=enrolled_data,
        threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
        input_mode=input_mode,
    )
    
    score = match_outcome.get("similarity_score", 0.0)
    
    if match_outcome.get("status") in ["MATCH", "MATCHED"]:
        matched_user_id = match_outcome.get("matched_user_id")
        matched_name = match_outcome.get("matched_username", "Customer")
        status_val = "Matched"
    elif match_outcome.get("status") in ["REJECTED_QUALITY", "EXTRACTION_FAILED", "POOR_QUALITY"]:
        matched_user_id = None
        matched_name = "Quality Rejected"
        status_val = "Rejected"
    else:
        matched_user_id = None
        matched_name = "Unknown user"
        status_val = "Unknown"
        
    # Record identification attempt in database
    log_entry = IdentificationLog(
        id=log_id,
        user_id=matched_user_id,
        store_id=store_id,
        device_id=req.deviceId,
        match_score=score,
        status=status_val,
        sample_id=req.capture.sampleId,
        capture_source=req.capture.source,
        capture_time=now
    )
    db.add(log_entry)
    await db.commit()
    
    return IdentificationResponse(
        id=log_id,
        name=matched_name,
        detail=store_name,
        status=status_val,
        created=now.isoformat(),
        deviceId=req.deviceId,
        storeId=store_id,
        userId=matched_user_id,
        score=score
    )
