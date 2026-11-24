import uuid
from datetime import datetime
from sqlalchemy import String, Integer, Float, Boolean, Text, ForeignKey, DateTime
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.app.db.base import Base, TimestampMixin, utc_now

def generate_uuid() -> str:
    return str(uuid.uuid4())

class RegistrationCenter(Base, TimestampMixin):
    __tablename__ = "registration_centers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False, default="Bengaluru")
    hub_group: Mapped[str] = mapped_column(String(100), nullable=False, default="Bengaluru Metro Hubs")
    distance_km: Mapped[float] = mapped_column(Float, default=2.5, nullable=False)
    available_slots: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="Active", nullable=False)

class AgentProfile(Base, TimestampMixin):
    __tablename__ = "agent_profiles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    agent_code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)  # e.g. PP-AGT-4401
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    certification: Mapped[str] = mapped_column(String(50), default="L2 CERTIFIED", nullable=False)
    hub: Mapped[str] = mapped_column(String(100), default="Koramangala Hub", nullable=False)
    device_name: Mapped[str] = mapped_column(String(100), default="Portable USB Biometric Scanner", nullable=False)
    scanner_id: Mapped[str] = mapped_column(String(50), default="#AGT-04", nullable=False)
    battery_pct: Mapped[int] = mapped_column(Integer, default=94, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="Active", nullable=False)

class RegistrationAppointment(Base, TimestampMixin):
    __tablename__ = "registration_appointments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    customer_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    customer_phone: Mapped[str] = mapped_column(String(20), nullable=False)
    complete_address: Mapped[str] = mapped_column(Text, nullable=False)
    preferred_date: Mapped[str] = mapped_column(String(30), nullable=False)  # YYYY-MM-DD or DD-MM-YYYY
    preferred_time: Mapped[str] = mapped_column(String(50), nullable=False)  # e.g. Afternoon: 02:00 PM - 04:00 PM
    appointment_type: Mapped[str] = mapped_column(String(20), default="home_visit", nullable=False)  # home_visit, center_visit
    center_id: Mapped[str] = mapped_column(String(36), nullable=True)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=True)
    agent_name: Mapped[str] = mapped_column(String(100), default="Vikram Patel", nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="ASSIGNED", nullable=False)  # REQUESTED, CONFIRMED, ASSIGNED, IN_PROGRESS, COMPLETED, CANCELLED
    notes: Mapped[str] = mapped_column(Text, nullable=True)
