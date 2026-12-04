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
    # Lookup device and store strictly (never fall back to hardcoded STR-101)
    clean_device_id = (req.deviceId or "").strip()
    if not clean_device_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_DEVICE_ID", "message": "A valid POS device ID is required."},
        )

    device_result = await db.execute(select(Device).where(Device.id == clean_device_id))
    device = device_result.scalar_one_or_none()
    if not device:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "DEVICE_NOT_FOUND", "message": f"POS device '{clean_device_id}' is not registered."},
        )

    store_result = await db.execute(select(Store).where(Store.id == device.store_id))
    store = store_result.scalar_one_or_none()
    if not store:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "STORE_NOT_FOUND", "message": "Store associated with this POS device was not found."},
        )

    if current_user.role == "store" and store.owner_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "DEVICE_OWNERSHIP_DENIED", "message": "You are not authorized to run identification on another store's device."},
        )

    if (device.status or "").lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "DEVICE_NOT_ACTIVE", "message": f"POS device '{device.name}' is '{device.status}' and cannot run scans."},
        )

    store_id = store.id
    store_name = store.name
    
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
    
    # Load all active enrolled templates via high-performance vector cache
    enrolled_data, enrolled_matrix, enrolled_meta = await ml_adapter.get_enrolled_templates_cached(db)
    
    req_input_mode = getattr(req.capture, "input_mode", None)
    input_mode = str(req_input_mode) if req_input_mode else "RAW_RGB"

    # Perform open-set 1:N identification (BLAS accelerated)
    match_outcome = ml_adapter.identify(
        query_image=img,
        enrolled_templates=enrolled_data,
        threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
        input_mode=input_mode,
        enrolled_matrix=enrolled_matrix,
        enrolled_meta=enrolled_meta,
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
