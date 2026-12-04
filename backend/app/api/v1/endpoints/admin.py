import uuid
from typing import Any, Dict, List, Optional
from datetime import datetime, timezone, timedelta, date as date_cls
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, and_, text
from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.core.config import settings
from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.core.events import event_bus
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.payment import PaymentSession, Receipt
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.db.models.identification import IdentificationLog
from backend.app.db.models.audit import AuditLog, PaymentAuditLog
from backend.app.db.models.biometric import BiometricTemplate, Enrollment
from backend.app.db.models.notification import Notification
from backend.app.ml.adapter import ml_adapter

router = APIRouter(prefix="/admin", tags=["Super Admin Command Center"])

IST_TZ = timezone(timedelta(hours=5, minutes=30))


class HourlyPoint(BaseModel):
    hour: str
    amount_rupees: float
    transaction_count: int = 0


class SystemHealthSummary(BaseModel):
    api_status: str
    database_status: str
    scrfd_available: bool
    arcface_available: bool
    minifasnet_v2_available: bool
    minifasnet_v1se_available: bool
    pad_ensemble_ready: bool
    pending_biometric_reviews: int
    pending_store_approvals: int
    checked_at: str
    environment: str


class RecentActivityItem(BaseModel):
    id: str
    category: str
    title: str
    detail: str
    status: str
    timestamp: str


class AdminOverviewResponse(BaseModel):
    total_registered_users: int
    active_users: int
    pending_users: int
    active_merchants: int
    active_merchant_names: List[str] = Field(default_factory=list)
    pending_store_approvals: int
    transactions_today: int
    transactions_cleared: int
    transactions_volume_paise: int
    transactions_volume_rupees: float
    total_settled_volume_rupees: float
    biometric_match_rate_pct: Optional[float] = None
    total_identification_attempts: int
    matched_identifications: int
    active_pos_devices: int
    online_pos_devices: int
    selected_date: str
    peak_hour_label: Optional[str] = None
    has_hourly_transactions: bool = False
    hourly_volume: List[HourlyPoint]
    system_health: SystemHealthSummary
    recent_activity: List[RecentActivityItem]


class AdminTransactionItem(BaseModel):
    id: str
    session_id: Optional[str] = None
    transaction_type: str
    order_id: Optional[str] = None
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    merchant_name: Optional[str] = None
    store_name: Optional[str] = None
    device_id: Optional[str] = None
    amount_paise: int
    amount_rupees: float
    status: str
    receipt_number: Optional[str] = None
    created_at: str


def _parse_ist_day(raw_date: Optional[str]) -> tuple[date_cls, datetime, datetime, bool]:
    now_ist = datetime.now(IST_TZ)
    today_ist = now_ist.date()
    target_date = today_ist
    if raw_date:
        try:
            target_date = datetime.strptime(raw_date.strip(), "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_DATE", "message": "Date must use YYYY-MM-DD format."},
            )
    start_ist = datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0, tzinfo=IST_TZ)
    end_ist = start_ist + timedelta(days=1)
    return target_date, start_ist.astimezone(timezone.utc), end_ist.astimezone(timezone.utc), target_date == today_ist


@router.get("/overview", response_model=AdminOverviewResponse)
async def get_admin_overview(
    date: Optional[str] = Query(default=None, description="Selected IST date (YYYY-MM-DD)"),
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Real database-backed Platform Governance & Telemetry metrics for Super Admin HQ."""
    now_utc = datetime.now(timezone.utc)
    now_ist = now_utc.astimezone(IST_TZ)
    target_date, start_utc, end_utc, is_today = _parse_ist_day(date)

    # 1. Registered non-system user counts
    user_status_rows = (
        await db.execute(
            select(User.status, func.count(User.id))
            .where(User.role != "system")
            .group_by(User.status)
        )
    ).all()
    user_by_status = {str(st): int(cnt) for st, cnt in user_status_rows}
    total_users = sum(user_by_status.values())
    active_users = user_by_status.get("active", 0)
    pending_users = user_by_status.get("pending", 0)

    pending_stores_cnt = int(
        (
            await db.execute(
                select(func.count(User.id)).where(User.role == "store", User.status == "pending")
            )
        ).scalar_one()
    )

    # 2. Active Merchants & names
    active_store_rows = (
        await db.execute(
            select(Store.name)
            .where(Store.status == "Active")
            .order_by(Store.created_at.asc())
        )
    ).scalars().all()
    active_merchants = len(active_store_rows)
    active_merchant_names = [str(name) for name in active_store_rows[:5]]

    # 3. Demo Transactions on selected IST date + all-time cleared demo volume
    day_sessions = (
        await db.execute(
            select(PaymentSession.status, PaymentSession.amount_paise, PaymentSession.created_at)
            .where(PaymentSession.created_at >= start_utc, PaymentSession.created_at < end_utc)
        )
    ).all()
    transactions_today = len(day_sessions)
    cleared_day = [row for row in day_sessions if row[0] == "SUCCEEDED"]
    transactions_cleared = len(cleared_day)
    day_volume_paise = sum(int(row[1] or 0) for row in cleared_day)

    total_settled_paise = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(PaymentSession.amount_paise), 0)).where(
                    PaymentSession.status == "SUCCEEDED"
                )
            )
        ).scalar_one()
    )

    # Group settled transactions by IST hour (never invent future hours or fake data)
    hourly_totals_paise: Dict[int, int] = {}
    hourly_counts: Dict[int, int] = {}
    for _, amt_paise, created_at in cleared_day:
        if created_at is None:
            continue
        dt_utc = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
        hr = dt_utc.astimezone(IST_TZ).hour
        hourly_totals_paise[hr] = hourly_totals_paise.get(hr, 0) + int(amt_paise or 0)
        hourly_counts[hr] = hourly_counts.get(hr, 0) + 1

    has_hourly = len(hourly_counts) > 0
    hourly_volume: List[HourlyPoint] = []
    peak_hour_label: Optional[str] = None
    if has_hourly:
        max_hr = now_ist.hour if is_today else 23
        max_hr = max(max_hr, max(hourly_totals_paise.keys()))
        for hr in range(0, max_hr + 1):
            hourly_volume.append(
                HourlyPoint(
                    hour=f"{hr:02d}:00",
                    amount_rupees=round(hourly_totals_paise.get(hr, 0) / 100.0, 2),
                    transaction_count=hourly_counts.get(hr, 0),
                )
            )
        best_hr = max(hourly_totals_paise.items(), key=lambda item: (item[1], hourly_counts.get(item[0], 0)))[0]
        peak_hour_label = f"Peak: {best_hr:02d}:00–{(best_hr + 1) % 24:02d}:00 IST"

    # 4. Biometric Match Rate (real denominator; None when zero attempts)
    ident_rows = (
        await db.execute(
            select(IdentificationLog.status, func.count(IdentificationLog.id)).group_by(IdentificationLog.status)
        )
    ).all()
    ident_counts = {str(st): int(cnt) for st, cnt in ident_rows}
    total_idents = sum(ident_counts.values())
    matched_idents = ident_counts.get("Matched", 0)
    match_rate: Optional[float] = round((matched_idents / total_idents) * 100.0, 1) if total_idents > 0 else None

    # 5. Active & Ready POS Devices
    dev_rows = (
        await db.execute(select(Device.status, Device.ready))
    ).all()
    active_devices = sum(1 for st, _ in dev_rows if st == "Active")
    online_devices = sum(1 for st, ready in dev_rows if st == "Active" and bool(ready))

    # 6. Pending biometric reviews + live system health
    pending_bio_reviews = int(
        (
            await db.execute(
                select(func.count(BiometricTemplate.id))
                .join(User, BiometricTemplate.user_id == User.id)
                .where(
                    or_(
                        BiometricTemplate.status == "ReviewRequired",
                        and_(BiometricTemplate.status == "Active", User.payment_eligible.is_(False)),
                    )
                )
            )
        ).scalar_one()
    )

    db_connected = False
    try:
        await db.execute(text("SELECT 1"))
        db_connected = True
    except Exception:
        db_connected = False

    scrfd_ok = ml_adapter.detector.is_available()
    arcface_ok = ml_adapter.recognizer.is_available()
    pad_v2_ok = ml_adapter.pad.model_v2 is not None
    pad_v1se_ok = ml_adapter.pad.model_v1se is not None
    pad_ok = ml_adapter.pad.is_available()

    system_health = SystemHealthSummary(
        api_status="Healthy",
        database_status="Connected" if db_connected else "Unavailable",
        scrfd_available=scrfd_ok,
        arcface_available=arcface_ok,
        minifasnet_v2_available=pad_v2_ok,
        minifasnet_v1se_available=pad_v1se_ok,
        pad_ensemble_ready=pad_ok,
        pending_biometric_reviews=pending_bio_reviews,
        pending_store_approvals=pending_stores_cnt,
        checked_at=now_utc.isoformat(),
        environment=settings.ENV,
    )

    # 7. Compact Recent Activity Feed from real payment, identification, and audit logs
    activity_pool: List[tuple[datetime, RecentActivityItem]] = []

    recent_payments = (
        await db.execute(
            select(PaymentSession, Store.name)
            .outerjoin(Store, PaymentSession.store_id == Store.id)
            .order_by(PaymentSession.created_at.desc())
            .limit(4)
        )
    ).all()
    for pay, sname in recent_payments:
        dt = pay.created_at if pay.created_at.tzinfo else pay.created_at.replace(tzinfo=timezone.utc)
        activity_pool.append(
            (
                dt,
                RecentActivityItem(
                    id=f"pay-{pay.id}",
                    category="payment",
                    title=f"Demo Payment {pay.status}",
                    detail=f"₹{pay.amount_paise / 100.0:,.2f} at {sname or pay.store_id}",
                    status=pay.status,
                    timestamp=dt.isoformat(),
                ),
            )
        )

    recent_idents = (
        await db.execute(
            select(IdentificationLog).order_by(IdentificationLog.created_at.desc()).limit(4)
        )
    ).scalars().all()
    for ident in recent_idents:
        dt = ident.created_at if ident.created_at.tzinfo else ident.created_at.replace(tzinfo=timezone.utc)
        activity_pool.append(
            (
                dt,
                RecentActivityItem(
                    id=f"id-{ident.id}",
                    category="recognition",
                    title=f"Biometric Scan {ident.status}",
                    detail=f"Terminal {ident.device_id} · score {round(float(ident.match_score or 0.0), 3)}",
                    status=ident.status,
                    timestamp=dt.isoformat(),
                ),
            )
        )

    recent_audits = (
        await db.execute(
            select(AuditLog)
            .where(
                AuditLog.action.in_(
                    [
                        "user.self_registered",
                        "admin.store_approved",
                        "admin.store_rejected",
                        "biometric.review_approved",
                        "biometric.review_rejected",
                        "biometric.reenrollment_requested",
                    ]
                )
            )
            .order_by(AuditLog.created_at.desc())
            .limit(4)
        )
    ).scalars().all()
    for aud in recent_audits:
        dt = aud.created_at if aud.created_at.tzinfo else aud.created_at.replace(tzinfo=timezone.utc)
        details = aud.details if isinstance(aud.details, dict) else {}
        label = aud.action.replace(".", " · ").replace("_", " ").title()
        detail_msg = (
            details.get("store_user_name")
            or details.get("reason")
            or (f"Role: {details['role']}" if details.get("role") else None)
            or aud.resource_type
        )
        activity_pool.append(
            (
                dt,
                RecentActivityItem(
                    id=f"aud-{aud.id}",
                    category="governance",
                    title=label,
                    detail=str(detail_msg),
                    status="Recorded",
                    timestamp=dt.isoformat(),
                ),
            )
        )

    activity_pool.sort(key=lambda pair: pair[0], reverse=True)
    recent_activity = [item for _, item in activity_pool[:8]]

    return AdminOverviewResponse(
        total_registered_users=total_users,
        active_users=active_users,
        pending_users=pending_users,
        active_merchants=active_merchants,
        active_merchant_names=active_merchant_names,
        pending_store_approvals=pending_stores_cnt,
        transactions_today=transactions_today,
        transactions_cleared=transactions_cleared,
        transactions_volume_paise=day_volume_paise,
        transactions_volume_rupees=round(day_volume_paise / 100.0, 2),
        total_settled_volume_rupees=round(total_settled_paise / 100.0, 2),
        biometric_match_rate_pct=match_rate,
        total_identification_attempts=total_idents,
        matched_identifications=matched_idents,
        active_pos_devices=active_devices,
        online_pos_devices=online_devices,
        selected_date=target_date.isoformat(),
        peak_hour_label=peak_hour_label,
        has_hourly_transactions=has_hourly,
        hourly_volume=hourly_volume,
        system_health=system_health,
        recent_activity=recent_activity,
    )


@router.get("/transactions", response_model=List[AdminTransactionItem])
async def list_admin_transactions(
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """System-wide transaction monitor for all cleared and pending demo payments."""
    stmt = (
        select(PaymentSession, Receipt, Store, User)
        .outerjoin(Receipt, PaymentSession.receipt_id == Receipt.id)
        .outerjoin(Store, PaymentSession.store_id == Store.id)
        .outerjoin(User, PaymentSession.customer_user_id == User.id)
        .order_by(PaymentSession.created_at.desc())
        .limit(limit)
    )
    res = await db.execute(stmt)
    rows = res.all()

    txns = []
    for payment, receipt, store, customer in rows:
        receipt_num = receipt.receipt_number if receipt else None
        store_name = store.name if store else payment.store_id
        cust_name = customer.name if customer else payment.customer_user_id
        cust_email = customer.email if customer else None
        dt = payment.created_at if payment.created_at.tzinfo else payment.created_at.replace(tzinfo=timezone.utc)

        txns.append(
            AdminTransactionItem(
                id=payment.id,
                session_id=payment.id,
                transaction_type="biometric_payment",
                order_id=f"ORD-{payment.id[-6:]}",
                customer_name=cust_name,
                customer_email=cust_email,
                merchant_name=store_name,
                store_name=store_name,
                device_id=payment.device_id,
                amount_paise=payment.amount_paise,
                amount_rupees=payment.amount_paise / 100.0,
                status=payment.status,
                receipt_number=receipt_num,
                created_at=dt.isoformat(),
            )
        )
    return txns


class ReviewDecisionRequest(BaseModel):
    decision: str  # "approve", "reject", "request_reenrollment", or "revoke"
    notes: Optional[str] = None


def _map_review_status(raw_status: str) -> str:
    return {
        "ReviewRequired": "PENDING_REVIEW",
        "Active": "ACTIVE",
        "Rejected": "REJECTED",
        "Revoked": "REVOKED",
        "ReEnrollmentRequired": "RE_ENROLLMENT_REQUIRED",
    }.get(raw_status, raw_status.upper())


@router.get("/reviews")
async def list_pending_biometric_reviews(
    status_filter: str = "pending",
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    List remote self-enrollments & duplicate-flagged biometric templates for Super Admin Review.
    Never returns raw biometric template bytes or unencrypted embeddings.
    """
    stmt = (
        select(BiometricTemplate, User, Enrollment)
        .join(User, BiometricTemplate.user_id == User.id)
        .outerjoin(Enrollment, BiometricTemplate.enrollment_id == Enrollment.id)
    )
    if status_filter != "all":
        stmt = stmt.where(
            or_(
                BiometricTemplate.status == "ReviewRequired",
                and_(
                    BiometricTemplate.status == "Active",
                    User.payment_eligible.is_(False),
                ),
            )
        )
    else:
        stmt = stmt.where(BiometricTemplate.status != "Superseded")

    stmt = stmt.order_by(BiometricTemplate.created_at.desc()).limit(100)
    rows = (await db.execute(stmt)).all()
    items = []
    for tmpl, u, enr in rows:
        reason_lower = (tmpl.review_reason or "").lower()
        is_dup_flagged = "similarity" in reason_lower or "duplicate" in reason_lower
        duplicate_result = (
            tmpl.review_reason
            if is_dup_flagged
            else "Clear — No Cross-Account Duplicate"
        )
        security_flags: List[str] = []
        if (tmpl.capture_channel or "").endswith("_browser"):
            security_flags.append("REMOTE_SELF_ENROLLMENT")
        if u.identity_verification_level == "self_id_proofed":
            security_flags.append("SELF_ID_PROOFED")
        elif u.identity_verification_level == "admin_approved":
            security_flags.append("ADMIN_APPROVED")
        if is_dup_flagged:
            security_flags.append("DUPLICATE_SIMILARITY_FLAG")
        if enr and enr.liveness_status != "LIVE":
            security_flags.append(f"LIVENESS_{enr.liveness_status}")
        if not u.payment_eligible:
            security_flags.append("CHECKOUT_LOCKED_PENDING_REVIEW")

        items.append({
            "template_id": tmpl.id,
            "enrollment_id": tmpl.enrollment_id,
            "masked_id": f"FP-BIO-{tmpl.id[:4].upper()}-{tmpl.id[-4:].upper()}",
            "user_id": u.id,
            "user_name": u.name,
            "user_email": u.email,
            "identity_verification_level": u.identity_verification_level,
            "identity_document_ref": u.identity_document_last4,
            "email_verified": bool(u.email_verified),
            "phone_verified": bool(u.phone_verified),
            "capture_channel": tmpl.capture_channel,
            "hand_designation": tmpl.hand_designation,
            "accepted_samples": enr.accepted_samples if enr else None,
            "required_samples": enr.required_samples if enr else None,
            "enrollment_validation_status": "PASSED_LIVE_CAPTURE" if tmpl.status != "Failed" else "FAILED",
            "liveness_status": enr.liveness_status if enr else ("LIVE" if (tmpl.liveness_score or 0) >= 0.65 else "INCONCLUSIVE"),
            "liveness_score": tmpl.liveness_score,
            "min_liveness_score": enr.min_liveness_score if enr else tmpl.liveness_score,
            "duplicate_detection_result": duplicate_result,
            "security_flags": security_flags,
            "review_status": _map_review_status(tmpl.status),
            "raw_status": tmpl.status,
            "status": tmpl.status,
            "review_reason": tmpl.review_reason,
            "payment_eligible": bool(u.payment_eligible) and tmpl.status == "Active",
            "model_version": tmpl.model_version,
            "version": tmpl.version,
            "reviewed_by": tmpl.reviewed_by,
            "reviewed_at": tmpl.reviewed_at.isoformat() if tmpl.reviewed_at else None,
            "created_at": tmpl.created_at.isoformat(),
        })
    return items


@router.post("/reviews/{template_id}/decision")
async def decide_biometric_review(
    template_id: str,
    req: ReviewDecisionRequest,
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Approve, reject, revoke, or request re-enrollment for a customer biometric template."""
    allowed_decisions = ("approve", "reject", "request_reenrollment", "revoke")
    if req.decision not in allowed_decisions:
        raise HTTPException(
            status_code=400,
            detail="Decision must be 'approve', 'reject', 'request_reenrollment', or 'revoke'.",
        )

    tmpl = await db.get(BiometricTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=404, detail="Biometric template not found")

    user = await db.get(User, tmpl.user_id)
    if user and user.status != "active" and req.decision == "approve":
        raise HTTPException(status_code=400, detail="Cannot approve biometrics for an inactive account.")

    now = datetime.now(timezone.utc)
    note_text = (req.notes or "").strip()

    if req.decision == "approve":
        tmpl.status = "Active"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        tmpl.review_reason = note_text or "Verified and approved by administrator."
        if user:
            user.payment_eligible = True
            if user.identity_verification_level in ("none", "self_id_proofed"):
                user.identity_verification_level = "admin_approved"
                user.identity_verified = True
        action = "biometric.review_approved"
        notif_title = "Face Identity Active"
        notif_msg = "Your FacePay enrollment has been approved. Biometric retail checkout is now active."
        canonical_result = "ACTIVE"
    elif req.decision == "request_reenrollment":
        tmpl.status = "ReEnrollmentRequired"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        tmpl.review_reason = note_text or "Administrator requested a fresh front-camera capture under clearer lighting."
        if user:
            user.payment_eligible = False
        action = "biometric.reenrollment_requested"
        notif_title = "Re-enrollment Required"
        notif_msg = f"Administrator requested a new face capture: {tmpl.review_reason}"
        canonical_result = "RE_ENROLLMENT_REQUIRED"
    elif req.decision == "revoke":
        tmpl.status = "Revoked"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        tmpl.review_reason = note_text or "Biometric template revoked by administrator."
        if user:
            user.payment_eligible = False
        action = "biometric.review_revoked"
        notif_title = "Biometric Access Revoked"
        notif_msg = f"Your biometric payment access was revoked: {tmpl.review_reason}"
        canonical_result = "REVOKED"
    else:
        tmpl.status = "Rejected"
        tmpl.reviewed_by = current_user.id
        tmpl.reviewed_at = now
        tmpl.review_reason = note_text or "Rejected during administrator review."
        if user:
            user.payment_eligible = False
        action = "biometric.review_rejected"
        notif_title = "Enrollment Rejected"
        notif_msg = f"Your recent face enrollment was rejected: {tmpl.review_reason}"
        canonical_result = "REJECTED"

    db.add(AuditLog(
        actor_id=current_user.id,
        action=action,
        resource_type="biometric_template",
        resource_id=tmpl.id,
        details={
            "user_id": tmpl.user_id,
            "notes": note_text,
            "decision": req.decision,
            "resulting_status": tmpl.status,
            "canonical_status": canonical_result,
        },
    ))
    if user:
        db.add(Notification(
            user_id=user.id,
            title=notif_title,
            message=notif_msg,
            type="security",
        ))
    await db.commit()

    await event_bus.publish(
        "BIOMETRIC_REVIEW_UPDATED",
        {
            "user_id": tmpl.user_id,
            "template_id": tmpl.id,
            "status": tmpl.status,
            "canonical_status": canonical_result,
            "payment_eligible": bool(user.payment_eligible) if user else False,
        },
    )

    return {
        "template_id": tmpl.id,
        "status": tmpl.status,
        "canonical_status": canonical_result,
        "review_reason": tmpl.review_reason,
        "payment_eligible": bool(user.payment_eligible) if user else False,
    }


def _iso_utc(dt: Optional[datetime]) -> str:
    if dt is None:
        return datetime.now(timezone.utc).isoformat()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


class PendingStoreItem(BaseModel):
    user_id: str
    name: str
    email: str
    phone: str = ""
    workspace: Optional[str] = None
    status: str
    registered_at: str
    store_id: Optional[str] = None
    store_name: Optional[str] = None
    store_status: Optional[str] = None


class StoreRejectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def validate_non_empty_reason(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if len(cleaned) < 3:
            raise ValueError("Please provide a meaningful rejection reason (at least 3 characters).")
        return cleaned


class StoreDecisionResponse(BaseModel):
    user_id: str
    name: str
    email: str
    status: str
    decision: str
    store_id: Optional[str] = None
    store_name: Optional[str] = None
    store_status: Optional[str] = None
    device_id: Optional[str] = None
    reason: Optional[str] = None
    audit_log_id: str
    message: str


def _apply_for_update_if_postgres(stmt, db: AsyncSession):
    bind = getattr(db, "bind", None)
    dialect_name = getattr(getattr(bind, "dialect", None), "name", None)
    if dialect_name == "postgresql":
        return stmt.with_for_update()
    return stmt


async def _load_store_user_for_decision(user_id: str, db: AsyncSession) -> User:
    stmt = _apply_for_update_if_postgres(
        select(User).where(User.id == user_id),
        db,
    )
    user = (await db.execute(stmt)).scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "STORE_USER_NOT_FOUND", "message": "Store account not found."},
        )
    if user.role != "store":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "NOT_A_STORE_ACCOUNT",
                "message": "Only store accounts can be approved or rejected via this endpoint.",
            },
        )
    if user.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "STORE_ALREADY_DECIDED",
                "message": f"Store account is already '{user.status}' and is not pending approval.",
            },
        )
    return user


@router.get("/stores/pending", response_model=List[PendingStoreItem])
async def list_pending_stores(
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    List pending store registrations awaiting administrator review.
    Returns only non-sensitive account & linked store metadata.
    """
    store_users = (
        await db.execute(
            select(User)
            .where(User.role == "store", User.status == "pending")
            .order_by(User.created_at.desc())
        )
    ).scalars().all()

    if not store_users:
        return []

    owner_ids = [u.id for u in store_users]
    linked_stores = (
        await db.execute(
            select(Store)
            .where(Store.owner_id.in_(owner_ids))
            .order_by(Store.created_at.asc())
        )
    ).scalars().all()
    store_by_owner: dict[str, Store] = {}
    for st in linked_stores:
        if st.owner_id not in store_by_owner:
            store_by_owner[st.owner_id] = st

    items: List[PendingStoreItem] = []
    for u in store_users:
        st = store_by_owner.get(u.id)
        items.append(
            PendingStoreItem(
                user_id=u.id,
                name=u.name,
                email=u.email,
                phone=u.phone or "",
                workspace=u.workspace,
                status=u.status,
                registered_at=_iso_utc(u.created_at),
                store_id=st.id if st else None,
                store_name=st.name if st else None,
                store_status=st.status if st else None,
            )
        )
    return items


@router.post("/stores/{user_id}/approve", response_model=StoreDecisionResponse)
async def approve_pending_store(
    user_id: str,
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Approve a pending store registration:
    - Updates store user status from 'pending' -> 'active'
    - Activates an existing linked Store or provisions one + default terminal safely
    - Writes an atomic AuditLog + Notification
    """
    target = await _load_store_user_for_decision(user_id, db)
    now = datetime.now(timezone.utc)

    from sqlalchemy import update
    res = await db.execute(
        update(User)
        .where(User.id == target.id, User.role == "store", User.status == "pending")
        .values(status="active", updated_at=now)
    )
    if getattr(res, "rowcount", 0) != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "STORE_ALREADY_DECIDED",
                "message": "Store registration was already processed by another request.",
            },
        )
    target.status = "active"
    target.updated_at = now

    existing_stores = (
        await db.execute(
            _apply_for_update_if_postgres(
                select(Store).where(Store.owner_id == target.id).order_by(Store.created_at.asc()),
                db,
            )
        )
    ).scalars().all()

    provisioned_store_created = False
    if existing_stores:
        store = existing_stores[0]
        if store.status != "Active":
            store.status = "Active"
            store.updated_at = now
    else:
        provisioned_store_created = True
        store = Store(
            id=f"STR-{uuid.uuid4().hex[:8].upper()}",
            name=target.name,
            owner_id=target.id,
            address="Registered Merchant Storefront",
            status="Active",
            created_at=now,
            updated_at=now,
        )
        db.add(store)
        await db.flush()

    existing_device = (
        await db.execute(
            select(Device).where(Device.store_id == store.id).order_by(Device.created_at.asc()).limit(1)
        )
    ).scalar_one_or_none()
    if existing_device is None:
        device = Device(
            id=f"DEV-{uuid.uuid4().hex[:8].upper()}",
            store_id=store.id,
            name=f"{store.name} Terminal #01",
            device_type="browser-rgb",
            hardware_id="",
            status="Active",
            ready=True,
            message="Device online and ready",
            created_at=now,
            updated_at=now,
        )
        db.add(device)
    else:
        device = existing_device
        if device.status != "Active":
            device.status = "Active"
            device.ready = True
            device.updated_at = now

    audit_id = str(uuid.uuid4())
    db.add(
        AuditLog(
            id=audit_id,
            actor_id=current_user.id,
            action="admin.store_approved",
            resource_type="user",
            resource_id=target.id,
            details={
                "store_user_id": target.id,
                "store_user_email": target.email,
                "store_user_name": target.name,
                "previous_status": "pending",
                "new_status": "active",
                "store_id": store.id,
                "store_name": store.name,
                "store_created": provisioned_store_created,
                "device_id": device.id,
            },
        )
    )
    db.add(
        Notification(
            user_id=target.id,
            title="Store Registration Approved",
            message=f"Your merchant account for {store.name} has been approved by an administrator. You can now sign in.",
            type="system",
        )
    )
    await db.commit()

    return StoreDecisionResponse(
        user_id=target.id,
        name=target.name,
        email=target.email,
        status=target.status,
        decision="approve",
        store_id=store.id,
        store_name=store.name,
        store_status=store.status,
        device_id=device.id,
        audit_log_id=audit_id,
        message=f"Store '{target.name}' approved and activated.",
    )


@router.post("/stores/{user_id}/reject", response_model=StoreDecisionResponse)
async def reject_pending_store(
    user_id: str,
    req: StoreRejectRequest,
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Reject a pending store registration without deleting the account or historical data:
    - Validates mandatory rejection reason
    - Updates store user status from 'pending' -> 'rejected'
    - Marks any linked Store as 'Suspended'
    - Writes an atomic AuditLog + Notification
    """
    target = await _load_store_user_for_decision(user_id, db)
    now = datetime.now(timezone.utc)
    clean_reason = req.reason

    from sqlalchemy import update
    res = await db.execute(
        update(User)
        .where(User.id == target.id, User.role == "store", User.status == "pending")
        .values(status="rejected", updated_at=now)
    )
    if getattr(res, "rowcount", 0) != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "STORE_ALREADY_DECIDED",
                "message": "Store registration was already processed by another request.",
            },
        )
    target.status = "rejected"
    target.updated_at = now

    linked_stores = (
        await db.execute(select(Store).where(Store.owner_id == target.id).order_by(Store.created_at.asc()))
    ).scalars().all()
    primary_store = linked_stores[0] if linked_stores else None
    for st in linked_stores:
        if st.status != "Suspended":
            st.status = "Suspended"
            st.updated_at = now

    audit_id = str(uuid.uuid4())
    db.add(
        AuditLog(
            id=audit_id,
            actor_id=current_user.id,
            action="admin.store_rejected",
            resource_type="user",
            resource_id=target.id,
            details={
                "store_user_id": target.id,
                "store_user_email": target.email,
                "store_user_name": target.name,
                "previous_status": "pending",
                "new_status": "rejected",
                "reason": clean_reason,
                "store_id": primary_store.id if primary_store else None,
            },
        )
    )
    db.add(
        Notification(
            user_id=target.id,
            title="Store Registration Rejected",
            message=f"Your merchant registration was not approved: {clean_reason}",
            type="security",
        )
    )
    await db.commit()

    return StoreDecisionResponse(
        user_id=target.id,
        name=target.name,
        email=target.email,
        status=target.status,
        decision="reject",
        store_id=primary_store.id if primary_store else None,
        store_name=primary_store.name if primary_store else None,
        store_status=primary_store.status if primary_store else None,
        reason=clean_reason,
        audit_log_id=audit_id,
        message=f"Store '{target.name}' registration rejected.",
    )


class EngineComponentStatus(BaseModel):
    key: str
    name: str
    stage: str
    checkpoint: str
    available: bool
    protection: str
    detail: str


class BiometricDiagnosticsResponse(BaseModel):
    engine_status: List[EngineComponentStatus]
    pad_ensemble_ready: bool
    recognition_diagnostics: Dict[str, Any]
    model_info: Dict[str, Any]
    enrollment_status_counts: Dict[str, int]
    pending_reviews_count: int
    recent_outcomes: List[Dict[str, Any]]
    recent_security_events: List[Dict[str, Any]]
    checked_at: str


@router.get("/biometrics/diagnostics", response_model=BiometricDiagnosticsResponse)
async def get_biometric_diagnostics(
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Technical biometric system monitoring & audit summary for Super Admin HQ.
    Never exposes raw facial embeddings or template ciphertexts.
    """
    now = datetime.now(timezone.utc)
    scrfd_ok = ml_adapter.detector.is_available()
    arcface_ok = ml_adapter.recognizer.is_available()
    pad_v2_ok = ml_adapter.pad.model_v2 is not None
    pad_v1se_ok = ml_adapter.pad.model_v1se is not None
    pad_ok = ml_adapter.pad.is_available()
    emb_dim = int(getattr(ml_adapter.recognizer, "embedding_dim", 512) or 512)

    engine_status = [
        EngineComponentStatus(
            key="scrfd",
            name="SCRFD Face Detector",
            stage="Detection",
            checkpoint="det_500m.onnx",
            available=scrfd_ok,
            protection="Single-Face & 5-Point Alignment Gate",
            detail="InsightFace buffalo_s 640x640 single-stage detector",
        ),
        EngineComponentStatus(
            key="arcface",
            name="MobileFaceNet ArcFace",
            stage="Recognition",
            checkpoint="w600k_mbf.onnx",
            available=arcface_ok,
            protection="AES-256-GCM Encrypted Templates",
            detail=f"{emb_dim}-d L2-normalized embedding extractor",
        ),
        EngineComponentStatus(
            key="minifasnet_v2",
            name="MiniFASNet V2 (2.7x)",
            stage="Anti-Spoofing",
            checkpoint="2.7_80x80_MiniFASNetV2.pth",
            available=pad_v2_ok,
            protection="Fail-Closed PAD Gate",
            detail="Silent-Face optical texture spoof classifier (scale 2.7x)",
        ),
        EngineComponentStatus(
            key="minifasnet_v1se",
            name="MiniFASNet V1SE (4.0x)",
            stage="Anti-Spoofing",
            checkpoint="4_0_0_80x80_MiniFASNetV1SE.pth",
            available=pad_v1se_ok,
            protection="Fail-Closed PAD Gate",
            detail="Silent-Face wide-context spoof classifier (scale 4.0x)",
        ),
    ]

    # IdentificationLog status breakdown
    ident_rows = (
        await db.execute(
            select(IdentificationLog.status, func.count(IdentificationLog.id)).group_by(IdentificationLog.status)
        )
    ).all()
    ident_by_status = {str(st): int(cnt) for st, cnt in ident_rows}
    total_attempts = sum(ident_by_status.values())
    matched_count = ident_by_status.get("Matched", 0)
    unknown_count = ident_by_status.get("Unknown", 0)
    rejected_count = ident_by_status.get("Rejected", 0)

    # Recorded spoof / liveness & quality / model failure reasons across payment sessions & audit logs
    spoof_sessions = int(
        (
            await db.execute(
                select(func.count(PaymentSession.id)).where(
                    or_(
                        PaymentSession.liveness_status.in_(["SPOOF", "SPOOF_DETECTED"]),
                        PaymentSession.failure_reason.ilike("%SPOOF%"),
                        PaymentSession.failure_reason.ilike("%LIVENESS%"),
                    )
                )
            )
        ).scalar_one()
    )
    quality_sessions = int(
        (
            await db.execute(
                select(func.count(PaymentSession.id)).where(
                    or_(
                        PaymentSession.failure_reason.ilike("%QUALITY%"),
                        PaymentSession.failure_reason.ilike("%NO_FACE%"),
                        PaymentSession.failure_reason.ilike("%MULTIPLE_FACES%"),
                    )
                )
            )
        ).scalar_one()
    )
    model_failures = int(
        (
            await db.execute(
                select(func.count(PaymentSession.id)).where(
                    PaymentSession.failure_reason.ilike("%MODEL_UNAVAILABLE%")
                )
            )
        ).scalar_one()
    )

    match_rate_pct = round((matched_count / total_attempts) * 100.0, 1) if total_attempts > 0 else None

    # Enrollment template status breakdown
    tmpl_rows = (
        await db.execute(
            select(BiometricTemplate.status, func.count(BiometricTemplate.id)).group_by(BiometricTemplate.status)
        )
    ).all()
    enrollment_status_counts = {str(st): int(cnt) for st, cnt in tmpl_rows}

    pending_reviews_count = int(
        (
            await db.execute(
                select(func.count(BiometricTemplate.id))
                .join(User, BiometricTemplate.user_id == User.id)
                .where(
                    or_(
                        BiometricTemplate.status == "ReviewRequired",
                        and_(BiometricTemplate.status == "Active", User.payment_eligible.is_(False)),
                    )
                )
            )
        ).scalar_one()
    )

    recent_ident_rows = (
        await db.execute(
            select(IdentificationLog).order_by(IdentificationLog.created_at.desc()).limit(10)
        )
    ).scalars().all()
    recent_outcomes = [
        {
            "id": row.id,
            "status": row.status,
            "match_score": round(float(row.match_score or 0.0), 4),
            "store_id": row.store_id,
            "device_id": row.device_id,
            "created_at": _iso_utc(row.created_at),
        }
        for row in recent_ident_rows
    ]

    sec_audits = (
        await db.execute(
            select(AuditLog)
            .where(
                or_(
                    AuditLog.action.ilike("biometric.%"),
                    AuditLog.action.ilike("admin.store_%"),
                    AuditLog.action == "auth.login_failed",
                )
            )
            .order_by(AuditLog.created_at.desc())
            .limit(8)
        )
    ).scalars().all()
    recent_security_events = [
        {
            "id": a.id,
            "action": a.action,
            "resource_type": a.resource_type,
            "created_at": _iso_utc(a.created_at),
            "summary": (
                (a.details or {}).get("reason")
                or (a.details or {}).get("canonical_status")
                or (a.details or {}).get("resulting_status")
                or (a.details or {}).get("new_status")
                or "Recorded"
            ),
        }
        for a in sec_audits
    ]

    return BiometricDiagnosticsResponse(
        engine_status=engine_status,
        pad_ensemble_ready=pad_ok,
        recognition_diagnostics={
            "total_attempts": total_attempts,
            "matched": matched_count,
            "unknown_user": unknown_count,
            "rejected": rejected_count,
            "liveness_rejections": spoof_sessions,
            "quality_rejections": quality_sessions,
            "model_failures": model_failures,
            "match_rate_pct": match_rate_pct,
        },
        model_info={
            "model_version": settings.BIOMETRIC_MODEL_VERSION,
            "preprocessing_version": settings.BIOMETRIC_PREPROCESSING_VERSION,
            "embedding_dim": emb_dim,
            "similarity_threshold": settings.BIOMETRIC_MATCH_THRESHOLD,
            "candidate_separation_margin": settings.BIOMETRIC_CANDIDATE_MARGIN,
            "duplicate_threshold": settings.BIOMETRIC_DUPLICATE_THRESHOLD,
            "pad_threshold": settings.BIOMETRIC_PAD_THRESHOLD,
            "thresholds_editable": False,
        },
        enrollment_status_counts=enrollment_status_counts,
        pending_reviews_count=pending_reviews_count,
        recent_outcomes=recent_outcomes,
        recent_security_events=recent_security_events,
        checked_at=_iso_utc(now),
    )


class AdminSystemInfoResponse(BaseModel):
    environment: str
    backend_version: str
    api_status: str
    database_status: str
    payment_mode: str
    demo_mode: bool
    real_money_payments_enabled: bool
    automatic_wallet_settlement_enabled: bool
    biometric_recognition_ready: bool
    cookie_secure: bool
    session_max_age_seconds: int
    admin_account: Dict[str, Any]
    checked_at: str


@router.get("/system-info", response_model=AdminSystemInfoResponse)
async def get_admin_system_info(
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Read-only safe operational configuration & session summary for System Settings."""
    now = datetime.now(timezone.utc)
    db_ok = False
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    bio_ready = (
        ml_adapter.detector.is_available()
        and ml_adapter.recognizer.is_available()
        and ml_adapter.pad.is_available()
    )

    return AdminSystemInfoResponse(
        environment=settings.ENV,
        backend_version=settings.VERSION,
        api_status="Healthy",
        database_status="Connected" if db_ok else "Unavailable",
        payment_mode=settings.PAYMENT_MODE,
        demo_mode=settings.FACEPAY_DEMO_MODE,
        real_money_payments_enabled=settings.REAL_MONEY_PAYMENTS_ENABLED,
        automatic_wallet_settlement_enabled=settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED,
        biometric_recognition_ready=bio_ready,
        cookie_secure=settings.COOKIE_SECURE,
        session_max_age_seconds=settings.SESSION_MAX_AGE_SECONDS,
        admin_account={
            "id": current_user.id,
            "name": current_user.name,
            "email": current_user.email,
            "role": current_user.role,
            "status": current_user.status,
        },
        checked_at=_iso_utc(now),
    )
