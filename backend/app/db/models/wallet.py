import uuid
from sqlalchemy import String, BigInteger, CheckConstraint, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.app.db.base import Base, TimestampMixin

def generate_uuid() -> str:
    return str(uuid.uuid4())

class Wallet(Base, TimestampMixin):
    __tablename__ = "wallets"
    __table_args__ = (
        CheckConstraint("balance_paise >= 0", name="check_positive_balance"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    balance_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    wallet_type: Mapped[str] = mapped_column(String(20), default="customer", nullable=False)  # customer, merchant
    status: Mapped[str] = mapped_column(String(20), default="active", nullable=False)  # active, frozen, closed
    daily_spent_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    daily_limit_paise: Mapped[int] = mapped_column(BigInteger, default=2500000, nullable=False)  # ₹25,000.00 default

    user = relationship("User", back_populates="wallet")
    entries = relationship("LedgerEntry", back_populates="wallet")
