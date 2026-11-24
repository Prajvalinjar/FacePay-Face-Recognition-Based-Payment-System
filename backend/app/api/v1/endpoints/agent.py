from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel

from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.db.models.user import User
from backend.app.db.models.registration import AgentProfile, RegistrationAppointment
from backend.app.core.events import event_bus

router = APIRouter(prefix="/agent", tags=["Field Registration Agent"])

class AgentOverviewResponse(BaseModel):
    agent_code: str
    name: str
    certification: str
    hub: str
    scanner_id: str
    scanner_name: str
    battery_pct: int
    status: str
    todays_visits: int
    pending_requests: int
    active_assignments: int
    completed_registrations: int

class AssignmentResponse(BaseModel):
    id: str
    customer_id: str
    customer_name: str
    customer_phone: str
    complete_address: str
    preferred_date: str
    preferred_time: str
    appointment_type: str
    status: str
    notes: Optional[str] = None
    created_at: str

@router.get("/overview", response_model=AgentOverviewResponse)
async def get_agent_overview(
    current_user: User = Depends(require_role(["agent", "admin"])),
    db: AsyncSession = Depends(get_db)
):
    """Get field agent credentials, device telemetry, and queue metrics."""
    # Lookup profile
    prof_res = await db.execute(
        select(AgentProfile).where(
            (AgentProfile.user_id == current_user.id) | (AgentProfile.agent_code == "PP-AGT-4401")
        )
    )
    prof = prof_res.scalars().first()
    
    # Calculate queue counts
    appts_res = await db.execute(select(RegistrationAppointment))
    all_appts = appts_res.scalars().all()
    
    todays_visits = len([a for a in all_appts if a.appointment_type == "home_visit"])
    pending = len([a for a in all_appts if a.status == "REQUESTED"])
    active = len([a for a in all_appts if a.status in ["ASSIGNED", "IN_PROGRESS"]])
    completed = len([a for a in all_appts if a.status == "COMPLETED"])

    return AgentOverviewResponse(
        agent_code=prof.agent_code if prof else "PP-AGT-4401",
        name=prof.name if prof else current_user.name,
        certification=prof.certification if prof else "L2 CERTIFIED",
        hub=prof.hub if prof else "Koramangala Hub",
        scanner_id=prof.scanner_id if prof else "#AGT-04",
        scanner_name=prof.device_name if prof else "Portable USB Biometric Scanner",
        battery_pct=prof.battery_pct if prof else 94,
        status=prof.status if prof else "Active",
        todays_visits=todays_visits,
        pending_requests=pending,
        active_assignments=active,
        completed_registrations=completed
    )

@router.get("/assignments", response_model=List[AssignmentResponse])
async def get_agent_assignments(
    current_user: User = Depends(require_role(["agent", "admin"])),
    db: AsyncSession = Depends(get_db)
):
    """Get assigned doorstep home visits for the field agent."""
    stmt = (
        select(RegistrationAppointment)
        .order_by(RegistrationAppointment.created_at.desc())
    )
    res = await db.execute(stmt)
    appts = res.scalars().all()
    return [
        AssignmentResponse(
            id=a.id,
            customer_id=a.customer_id,
            customer_name=a.customer_name,
            customer_phone=a.customer_phone,
            complete_address=a.complete_address,
            preferred_date=a.preferred_date,
            preferred_time=a.preferred_time,
            appointment_type=a.appointment_type,
            status=a.status,
            notes=a.notes,
            created_at=a.created_at.isoformat()
        )
        for a in appts
    ]

@router.patch("/assignments/{assignment_id}", response_model=AssignmentResponse)
async def update_assignment(
    assignment_id: str,
    update_data: dict,
    current_user: User = Depends(require_role(["agent", "admin"])),
    db: AsyncSession = Depends(get_db)
):
    """Update visit status (e.g. IN_PROGRESS, COMPLETED)."""
    res = await db.execute(select(RegistrationAppointment).where(RegistrationAppointment.id == assignment_id))
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=404, detail="Assignment not found")
        
    if "status" in update_data:
        appt.status = update_data["status"]
    if "notes" in update_data:
        appt.notes = update_data["notes"]
        
    await db.commit()
    await db.refresh(appt)

    await event_bus.publish("APPOINTMENT_UPDATED", {
        "assignment_id": appt.id,
        "status": appt.status
    })

    return AssignmentResponse(
        id=appt.id,
        customer_id=appt.customer_id,
        customer_name=appt.customer_name,
        customer_phone=appt.customer_phone,
        complete_address=appt.complete_address,
        preferred_date=appt.preferred_date,
        preferred_time=appt.preferred_time,
        appointment_type=appt.appointment_type,
        status=appt.status,
        notes=appt.notes,
        created_at=appt.created_at.isoformat()
    )
