import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Boolean, DateTime, ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.app.db.base import Base, TimestampMixin, utc_now

def generate_uuid() -> str:
    return str(uuid.uuid4())

class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="user")  # user, store, agent, admin
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")  # active, pending, suspended
    workspace: Mapped[str] = mapped_column(String(100), nullable=True)

    # Verification, Consent, Identity Proofing & Payment Eligibility
    email_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    identity_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    identity_verification_level: Mapped[str] = mapped_column(String(30), default="seed_verified", nullable=False)
    identity_document_last4: Mapped[str] = mapped_column(String(40), nullable=True)
    privacy_notice_version: Mapped[str] = mapped_column(String(50), nullable=True)
    privacy_notice_accepted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_eligible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    express_checkout_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    express_max_amount_paise: Mapped[int] = mapped_column(Integer, default=200000, nullable=False)
    verification_code_hash: Mapped[str] = mapped_column(String(64), nullable=True)
    verification_code_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    verification_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Relationships
    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")
    password_reset_tokens = relationship("PasswordResetToken", back_populates="user", cascade="all, delete-orphan")
    biometric_templates = relationship("BiometricTemplate", back_populates="user", cascade="all, delete-orphan")
    consent_records = relationship("BiometricConsentRecord", back_populates="user", cascade="all, delete-orphan")
    wallet = relationship("Wallet", back_populates="user", uselist=False, cascade="all, delete-orphan")
    owned_stores = relationship("Store", back_populates="owner")

class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    session_token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="sessions")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    user = relationship("User", back_populates="password_reset_tokens")
