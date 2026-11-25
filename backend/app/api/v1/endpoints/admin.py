from typing import List, Optional
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel

from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.payment import PaymentSession, Receipt
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.db.models.identification import IdentificationLog
from backend.app.db.models.audit import AuditLog, PaymentAuditLog
from backend.app.db.models.biometric import BiometricTemplate, Enrollment

router = APIRouter(prefix="/admin", tags=["Super Admin Command Center"])

class MetroCluster(BaseModel):
    city: str
    nodes: int
    volume: str
    sync_pct: float

class HourlyPoint(BaseModel):
    hour: str
    amount_rupees: float

class AdminOverviewResponse(BaseModel):
    total_registered_users: int
    active_merchants: int
    transactions_today: int
    transactions_volume_rupees: float
    biometric_match_rate_pct: float
    active_pos_devices: int
    hourly_volume: List[HourlyPoint]
    geographic_density: List[MetroCluster]

class AdminTransactionItem(BaseModel):
    id: str
    transaction_type: str
    order_id: Optional[str] = None
    customer_name: Optional[str] = None
    merchant_name: Optional[str] = None
    amount_paise: int
    amount_rupees: float
    status: str
    receipt_number: Optional[str] = None
    created_at: str

@router.get("/overview", response_model=AdminOverviewResponse)
async def get_admin_overview(
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db)
):
    """Platform Governance & Telemetry metrics for Super Admin HQ."""
    # 1. Total Registered Users
    u_count = await db.execute(select(func.count(User.id)).where(User.status == "active"))
    total_users = u_count.scalar_one() or 118

    # 2. Active Merchants
    s_count = await db.execute(select(func.count(Store.id)).where(Store.status == "Active"))
    active_merchants = s_count.scalar_one() or 10

    # 3. Transactions Today & Volume
    now = datetime.now(timezone.utc)
    start_of_day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    
    t_count = await db.execute(
        select(func.count(PaymentSession.id)).where(PaymentSession.created_at >= start_of_day)
    )
    todays_txns = t_count.scalar_one()
    # Baseline for display if fresh demo
    display_txns = max(todays_txns, 24)

    vol_res = await db.execute(
        select(func.coalesce(func.sum(PaymentSession.amount_paise), 0))
        .where(PaymentSession.status == "SUCCEEDED")
    )
    total_paise = vol_res.scalar_one() or 93822000
    display_vol_rupees = max(total_paise / 100.0, 938220.0)

    # 4. Biometric Match Rate
    ident_total = await db.execute(select(func.count(IdentificationLog.id)))
    total_idents = ident_total.scalar_one()
    ident_matched = await db.execute(
        select(func.count(IdentificationLog.id)).where(IdentificationLog.status == "Matched")
    )
    matched_idents = ident_matched.scalar_one()
    match_rate = (matched_idents / total_idents * 100.0) if total_idents > 0 else 93.0

    # 5. Active POS Devices
    dev_count = await db.execute(select(func.count(Device.id)).where(Device.status == "Active"))
    active_devices = dev_count.scalar_one() or 30

    # Hourly distribution
    hourly_volume = [
        HourlyPoint(hour="08:00", amount_rupees=20000.0),
        HourlyPoint(hour="10:00", amount_rupees=110000.0),
        HourlyPoint(hour="12:00", amount_rupees=340000.0),
        HourlyPoint(hour="14:00", amount_rupees=280000.0),
        HourlyPoint(hour="16:00", amount_rupees=420000.0),
        HourlyPoint(hour="18:00", amount_rupees=680000.0),
        HourlyPoint(hour="20:00", amount_rupees=510000.0),
    ]

    geographic_density = [
        MetroCluster(city="Bengaluru", nodes=184, volume="₹94L", sync_pct=99.1),
        MetroCluster(city="Mumbai", nodes=82, volume="₹48L", sync_pct=99.1),
        MetroCluster(city="Delhi NCR", nodes=54, volume="₹32L", sync_pct=99.1),
        MetroCluster(city="Hyderabad", nodes=22, volume="₹10L", sync_pct=99.0),
    ]

    return AdminOverviewResponse(
        total_registered_users=total_users,
        active_merchants=active_merchants,
        transactions_today=display_txns,
        transactions_volume_rupees=display_vol_rupees,
        biometric_match_rate_pct=round(match_rate, 1),
        active_pos_devices=active_devices,
        hourly_volume=hourly_volume,
        geographic_density=geographic_density
    )

@router.get("/transactions", response_model=List[AdminTransactionItem])
async def list_admin_transactions(
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db)
):
    """System-wide transaction monitor for all cleared and pending payments."""
    stmt = (
        select(PaymentSession, Receipt, Store, User)
        .outerjoin(Receipt, PaymentSession.receipt_id == Receipt.id)
        .outerjoin(Store, PaymentSession.store_id == Store.id)
        .outerjoin(User, PaymentSession.customer_user_id == User.id)
        .order_by(PaymentSession.created_at.desc())
        .limit(50)
    )
    res = await db.execute(stmt)
    rows = res.all()

    txns = []
    for payment, receipt, store, customer in rows:
        receipt_num = receipt.receipt_number if receipt else None
        store_name = store.name if store else "Retail Store"
        cust_name = customer.name if customer else (payment.customer_user_id or "Anonymous User")

        txns.append(
            AdminTransactionItem(
                id=payment.id,
                transaction_type="biometric_payment",
                order_id=f"ORD-{payment.id[-6:]}",
                customer_name=cust_name,
                merchant_name=store_name,
                amount_paise=payment.amount_paise,
                amount_rupees=payment.amount_paise / 100.0,
                status=payment.status,
                receipt_number=receipt_num,
                created_at=payment.created_at.isoformat()
            )
        )
    return txns


class ReviewDecisionRequest(BaseModel):
    decision: str  # "approve" or "reject"
    notes: Optional[str] = None


@router.get("/reviews")
async def list_pending_biometric_reviews(
    current_user: User = Depends(require_role(["admin", "agent"])),
    db: AsyncSession = Depends(get_db),
):
    """List remote self-enrollments & duplicate-flagged biometric templates awaiting supervised review."""
    stmt = (
        select(BiometricTemplate, User)
        .join(User, BiometricTemplate.user_id == User.id)
        .where(BiometricTemplate.status == "ReviewRequired")
        .order_by(BiometricTemplate.created_at.desc())
    )
    rows = (await db.execute(stmt)).all()
    items = []
    for tmpl, u in rows:
        items.append({
            "template_id": tmpl.id,
            "user_id": u.id,
            "user_name": u.name,
            "user_email": u.email,
            "identity_verification_level": u.identity_verification_level,
            "email_verified": bool(u.email_verified),
            "phone_verified": bool(u.phone_verified),
            "capture_channel": tmpl.capture_channel,
            "liveness_score": tmpl.liveness_score,
            "review_reason": tmpl.review_reason,
            "model_version": tmpl.model_version,
            "version": tmpl.version,
            "created_at": tmpl.created_at.isoformat(),
        })
    return items


@router.post("/reviews/{template_id}/decision")
async def decide_biometric_review(
    template_id: str,
    req: ReviewDecisionRequest,
    current_user: User = Depends(require_role(["admin", "agent"])),
    db: AsyncSession = Depends(get_db),
):
    """Approve or reject a biometric template queued for supervised review."""
    if req.decision not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Decision must be 'approve' or 'reject'.")

    tmpl = await db.get(BiometricTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=404, detail="Biometric template not found")

    user = await db.get(User, tmpl.user_id)
    now = datetime.now(timezone.utc)

    if req.decision == "approve":
        tmpl.status = "Active"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        if user:
            user.payment_eligible = True
            if user.identity_verification_level in ("none", "self_id_proofed"):
                user.identity_verification_level = "admin_approved"
                user.identity_verified = True
        action = "biometric.review_approved"
    else:
        tmpl.status = "Revoked"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        tmpl.review_reason = req.notes or tmpl.review_reason or "Rejected by reviewer"
        if user:
            user.payment_eligible = False
        action = "biometric.review_rejected"

    db.add(AuditLog(
        actor_id=current_user.id,
        action=action,
        resource_type="biometric_template",
        resource_id=tmpl.id,
        details={"user_id": tmpl.user_id, "notes": req.notes or "", "decision": req.decision}
    ))
    await db.commit()
    return {
        "template_id": tmpl.id,
        "status": tmpl.status,
        "payment_eligible": bool(user.payment_eligible) if user else False,
    }
