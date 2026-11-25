import uuid
from datetime import datetime
from typing import Optional
from sqlalchemy import String, BigInteger, Boolean, Integer, Text, ForeignKey, DateTime, CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column
from backend.app.db.base import Base, TimestampMixin


def generate_uuid() -> str:
    return str(uuid.uuid4())


class CashfreeTopupOrder(Base, TimestampMixin):
    """
    Unified wallet top-up gateway order table supporting both:
    - demo_simulator / facepay_demo: CREATED -> AWAITING_AUTHORIZATION -> PROCESSING -> SUCCESS | FAILED | CANCELLED | EXPIRED
    - cashfree_sandbox: ACTIVE/PENDING -> PAID | FAILED | CANCELLED | USER_DROPPED | EXPIRED
    Stores strictly simulated ledger funding orders for auditability and duplicate-credit prevention.
    """
    __tablename__ = "cashfree_topup_orders"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="check_cashfree_positive_amount"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    order_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    cf_order_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    wallet_id: Mapped[str] = mapped_column(String(36), ForeignKey("wallets.id", ondelete="CASCADE"), nullable=False, index=True)

    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), default="INR", nullable=False)
    provider_mode: Mapped[str] = mapped_column(String(30), default="demo_simulator", nullable=False, index=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(64), unique=True, index=True, nullable=True)
    payment_session_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    order_status: Mapped[str] = mapped_column(String(30), default="CREATED", nullable=False, index=True)
    attempt_status: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    cf_payment_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    payment_method: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    upi_sub_method: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    dummy_instrument: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    bank_reference: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    gateway_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    failure_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    receipt_number: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)

    ledger_transaction_id: Mapped[Optional[str]] = mapped_column(String(36), unique=True, nullable=True)
    credited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    verified_via: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class DemoPaymentAttempt(Base, TimestampMixin):
    """
    Individual simulated payment attempt bound to a CashfreeTopupOrder.
    Separates repeated retries and method selections from the parent order and ledger transaction.
    """
    __tablename__ = "demo_payment_attempts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    order_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("cashfree_topup_orders.order_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    attempt_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    provider: Mapped[str] = mapped_column(String(30), default="facepay_demo", nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), default="demo_upi", nullable=False)
    sub_method: Mapped[str] = mapped_column(String(40), default="upi_app", nullable=False)
    instrument_label: Mapped[str] = mapped_column(String(120), nullable=False)
    fictional_reference: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    attempt_status: Mapped[str] = mapped_column(String(30), default="AWAITING_AUTHORIZATION", nullable=False, index=True)
    failure_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(80), unique=True, index=True, nullable=True)
    authorized_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
