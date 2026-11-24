import uuid
from datetime import datetime
from sqlalchemy import String, BigInteger, Text, ForeignKey, DateTime
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.app.db.base import Base, TimestampMixin, utc_now

def generate_uuid() -> str:
    return str(uuid.uuid4())

class PaymentSession(Base, TimestampMixin):
    __tablename__ = "payment_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    store_id: Mapped[str] = mapped_column(String(36), ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    device_id: Mapped[str] = mapped_column(String(36), ForeignKey("devices.id", ondelete="CASCADE"), nullable=False, index=True)
    merchant_user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="CREATED", nullable=False, index=True)
    # CREATED, AWAITING_SCAN, IDENTIFIED, AWAITING_AUTHORIZATION, SUCCEEDED, FAILED, CANCELLED, EXPIRED, REFUNDED
    failure_reason: Mapped[str] = mapped_column(Text, nullable=True)
    
    identification_log_id: Mapped[str] = mapped_column(String(36), nullable=True)
    ledger_transaction_id: Mapped[str] = mapped_column(String(36), nullable=True)
    receipt_id: Mapped[str] = mapped_column(String(36), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    
    # PAD, Liveness & Challenge Nonce Binding
    challenge_nonce: Mapped[str] = mapped_column(String(64), nullable=True)
    capture_hash: Mapped[str] = mapped_column(String(64), nullable=True)
    capture_auth_token: Mapped[str] = mapped_column(String(128), nullable=True)
    liveness_status: Mapped[str] = mapped_column(String(30), nullable=True)
    liveness_score: Mapped[float] = mapped_column(nullable=True)
    attack_type: Mapped[str] = mapped_column(String(30), nullable=True)

    receipt = relationship("Receipt", back_populates="payment_session", uselist=False)
    audit_logs = relationship("PaymentAuditLog", back_populates="payment_session", cascade="all, delete-orphan")

class Receipt(Base):
    __tablename__ = "receipts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    payment_session_id: Mapped[str] = mapped_column(String(36), ForeignKey("payment_sessions.id", ondelete="CASCADE"), unique=True, nullable=False)
    receipt_number: Mapped[str] = mapped_column(String(30), unique=True, index=True, nullable=False)
    merchant_name: Mapped[str] = mapped_column(String(200), nullable=False)
    customer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    payment_session = relationship("PaymentSession", back_populates="receipt")
