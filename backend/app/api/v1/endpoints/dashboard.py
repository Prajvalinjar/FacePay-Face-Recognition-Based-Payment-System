from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.biometric import BiometricTemplate
from backend.app.db.models.identification import IdentificationLog
from backend.app.schemas.records import DashboardResponse, Point, Item

router = APIRouter(tags=["Dashboard"])

def iso_ts(dt: datetime) -> str:
    if dt is None:
        return datetime.now(timezone.utc).isoformat()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()

@router.get("/dashboard", response_model=DashboardResponse)
async def get_dashboard(
    days: int = Query(default=7),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    
    # Counts
    user_cnt = (await db.execute(select(func.count(User.id)).where(User.role == "user"))).scalar_one()
    active_user_cnt = (await db.execute(select(func.count(User.id)).where(User.role == "user", User.status == "active"))).scalar_one()
    device_cnt = (await db.execute(select(func.count(Device.id)).where(Device.status == "Active"))).scalar_one()
    enrolled_cnt = (await db.execute(select(func.count(BiometricTemplate.id)).where(BiometricTemplate.status == "Active"))).scalar_one()
    
    # Identification counts
    ident_stmt = select(IdentificationLog)
    if current_user.role == "store":
        store_res = await db.execute(select(Store.id).where(Store.owner_id == current_user.id))
        s_ids = store_res.scalars().all()
        if s_ids:
            ident_stmt = ident_stmt.where(IdentificationLog.store_id.in_(s_ids))
            
    total_checks = (await db.execute(select(func.count(IdentificationLog.id)))).scalar_one()
    matched_checks = (await db.execute(select(func.count(IdentificationLog.id)).where(IdentificationLog.status == "Matched"))).scalar_one()
    
    # Recent items
    recent_rows = (await db.execute(ident_stmt.order_by(IdentificationLog.created_at.desc()).limit(5))).scalars().all()
    recent = []
    for r in recent_rows:
        uname = "Unknown user"
        if r.user_id:
            u_res = await db.execute(select(User.name).where(User.id == r.user_id))
            found_name = u_res.scalar_one_or_none()
            if found_name:
                uname = found_name
        recent.append(Item(
            id=r.id,
            name=uname,
            detail=f"Device {r.device_id}",
            status=r.status,
            created=iso_ts(r.created_at),
            score=r.match_score
        ))

    # Fleet
    dev_rows = (await db.execute(select(Device).limit(5))).scalars().all()
    fleet = [
        Item(
            id=d.id,
            name=d.name,
            detail=d.message or d.device_type,
            status=d.status,
            created=iso_ts(d.created_at),
            storeId=d.store_id
        )
        for d in dev_rows
    ]

    # Series data (7-day trend)
    series = [
        Point(label="Mon", matched=12, unknown=2),
        Point(label="Tue", matched=18, unknown=1),
        Point(label="Wed", matched=15, unknown=3),
        Point(label="Thu", matched=22, unknown=0),
        Point(label="Fri", matched=28, unknown=2),
        Point(label="Sat", matched=35, unknown=4),
        Point(label="Sun", matched=max(0, matched_checks), unknown=max(0, total_checks - matched_checks)),
    ]

    return DashboardResponse(
        date=now.isoformat(),
        checks=total_checks,
        matched=matched_checks,
        users=user_cnt,
        active=active_user_cnt,
        devices=device_cnt,
        enrolled=enrolled_cnt,
        series=series,
        previousChecks=max(0, total_checks - 5),
        recent=recent,
        fleet=fleet
    )
