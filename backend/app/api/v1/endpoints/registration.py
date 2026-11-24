import uuid
from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from pydantic import BaseModel

from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.db.models.user import User
from backend.app.db.models.registration import RegistrationCenter, RegistrationAppointment, AgentProfile
from backend.app.core.events import event_bus

router = APIRouter(prefix="/registration", tags=["Registration & Onboarding"])

class CenterResponse(BaseModel):
    id: str
    name: str
    address: str
    city: str
    hub_group: str
    distance_km: float
    available_slots: int
    status: str

class AppointmentCreateRequest(BaseModel):
    complete_address: str
    preferred_date: str
    preferred_time: str
    customer_phone: str
    appointment_type: str = "home_visit"  # home_visit or center_visit
    center_id: Optional[str] = None
    notes: Optional[str] = None

class AppointmentResponse(BaseModel):
    id: str
    customer_id: str
    customer_name: str
    customer_phone: str
    complete_address: str
    preferred_date: str
    preferred_time: str
    appointment_type: str
    center_id: Optional[str] = None
    agent_id: Optional[str] = None
    agent_name: str
    status: str
    notes: Optional[str] = None
    created_at: str

@router.get("/centers", response_model=List[CenterResponse])
async def list_registration_centers(
    db: AsyncSession = Depends(get_db)
):
    """List certified biometric enrollment lounges and kiosks."""
    res = await db.execute(select(RegistrationCenter).where(RegistrationCenter.status == "Active"))
    centers = res.scalars().all()
    return [
        CenterResponse(
            id=c.id,
            name=c.name,
            address=c.address,
            city=c.city,
            hub_group=c.hub_group,
            distance_km=c.distance_km,
            available_slots=c.available_slots,
            status=c.status
        )
        for c in centers
    ]

@router.get("/appointments/me", response_model=List[AppointmentResponse])
async def get_my_appointments(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Get appointments booked by the current customer."""
    res = await db.execute(
        select(RegistrationAppointment)
        .where(RegistrationAppointment.customer_id == current_user.id)
        .order_by(RegistrationAppointment.created_at.desc())
    )
    appts = res.scalars().all()
    return [
        AppointmentResponse(
            id=a.id,
            customer_id=a.customer_id,
            customer_name=a.customer_name,
            customer_phone=a.customer_phone,
            complete_address=a.complete_address,
            preferred_date=a.preferred_date,
            preferred_time=a.preferred_time,
            appointment_type=a.appointment_type,
            center_id=a.center_id,
            agent_id=a.agent_id,
            agent_name=a.agent_name,
            status=a.status,
            notes=a.notes,
            created_at=a.created_at.isoformat()
        )
        for a in appts
    ]

@router.post("/appointments", response_model=AppointmentResponse)
async def create_appointment(
    req: AppointmentCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Schedule a home biometric enrollment visit or center visit."""
    # Lookup active field agent to assign
    agent_res = await db.execute(select(AgentProfile).where(AgentProfile.status == "Active"))
    agent = agent_res.scalars().first()
    agent_id = agent.user_id if agent else "USR-AGENT-01"
    agent_name = agent.name if agent else "Vikram Patel"

    appt = RegistrationAppointment(
        customer_id=current_user.id,
        customer_name=current_user.name,
        customer_phone=req.customer_phone or current_user.phone or "+91 98765 43210",
        complete_address=req.complete_address,
        preferred_date=req.preferred_date,
        preferred_time=req.preferred_time,
        appointment_type=req.appointment_type,
        center_id=req.center_id,
        agent_id=agent_id,
        agent_name=agent_name,
        status="ASSIGNED",
        notes=req.notes or f"Customer booked {req.appointment_type} onboarding."
    )
    db.add(appt)
    await db.commit()
    await db.refresh(appt)

    await event_bus.publish("APPOINTMENT_SCHEDULED", {
        "appointment_id": appt.id,
        "customer_name": appt.customer_name,
        "date": appt.preferred_date,
        "time": appt.preferred_time,
        "status": appt.status
    })

    return AppointmentResponse(
        id=appt.id,
        customer_id=appt.customer_id,
        customer_name=appt.customer_name,
        customer_phone=appt.customer_phone,
        complete_address=appt.complete_address,
        preferred_date=appt.preferred_date,
        preferred_time=appt.preferred_time,
        appointment_type=appt.appointment_type,
        center_id=appt.center_id,
        agent_id=appt.agent_id,
        agent_name=appt.agent_name,
        status=appt.status,
        notes=appt.notes,
        created_at=appt.created_at.isoformat()
    )

@router.get("/appointments", response_model=List[AppointmentResponse])
async def list_all_appointments(
    current_user: User = Depends(require_role(["admin", "agent"])),
    db: AsyncSession = Depends(get_db)
):
    """Admin / Agent endpoint to list appointments."""
    stmt = select(RegistrationAppointment).order_by(RegistrationAppointment.created_at.desc())
    if current_user.role == "agent":
        stmt = stmt.where(RegistrationAppointment.agent_id == current_user.id)
    res = await db.execute(stmt)
    appts = res.scalars().all()
    return [
        AppointmentResponse(
            id=a.id,
            customer_id=a.customer_id,
            customer_name=a.customer_name,
            customer_phone=a.customer_phone,
            complete_address=a.complete_address,
            preferred_date=a.preferred_date,
            preferred_time=a.preferred_time,
            appointment_type=a.appointment_type,
            center_id=a.center_id,
            agent_id=a.agent_id,
            agent_name=a.agent_name,
            status=a.status,
            notes=a.notes,
            created_at=a.created_at.isoformat()
        )
        for a in appts
    ]

@router.patch("/appointments/{appointment_id}", response_model=AppointmentResponse)
async def update_appointment_status(
    appointment_id: str,
    status_update: dict,
    current_user: User = Depends(require_role(["admin", "agent"])),
    db: AsyncSession = Depends(get_db)
):
    """Update appointment status (CONFIRMED, ASSIGNED, IN_PROGRESS, COMPLETED, CANCELLED)."""
    res = await db.execute(select(RegistrationAppointment).where(RegistrationAppointment.id == appointment_id))
    appt = res.scalar_one_or_none()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")
        
    new_status = status_update.get("status")
    if new_status:
        appt.status = new_status
    if "notes" in status_update:
        appt.notes = status_update["notes"]
        
    await db.commit()
    await db.refresh(appt)

    await event_bus.publish("APPOINTMENT_UPDATED", {
        "appointment_id": appt.id,
        "status": appt.status
    })

    return AppointmentResponse(
        id=appt.id,
        customer_id=appt.customer_id,
        customer_name=appt.customer_name,
        customer_phone=appt.customer_phone,
        complete_address=appt.complete_address,
        preferred_date=appt.preferred_date,
        preferred_time=appt.preferred_time,
        appointment_type=appt.appointment_type,
        center_id=appt.center_id,
        agent_id=appt.agent_id,
        agent_name=appt.agent_name,
        status=appt.status,
        notes=appt.notes,
        created_at=appt.created_at.isoformat()
    )
