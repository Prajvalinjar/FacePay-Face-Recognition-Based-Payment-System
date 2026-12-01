import asyncio
import uuid
from typing import Dict, List, Optional
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, and_
from pydantic import BaseModel

from backend.app.db.session import get_db
from backend.app.core.deps import get_current_user, require_role
from backend.app.core.events import event_bus
from backend.app.db.models.user import User
from backend.app.db.models.store import Store, Device
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.payment import PaymentSession, Receipt
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.db.models.identification import IdentificationLog
from backend.app.db.models.audit import AuditLog, PaymentAuditLog
from backend.app.db.models.biometric import BiometricTemplate, Enrollment
from backend.app.db.models.notification import Notification
from backend.app.ml.adapter import ml_adapter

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
            user.express_checkout_enabled = False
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
            user.express_checkout_enabled = False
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
            user.express_checkout_enabled = False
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
    ml_adapter.invalidate_template_cache(tmpl.id)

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


_merchant_approval_locks: Dict[str, asyncio.Lock] = {}


def _get_merchant_lock(user_id: str) -> asyncio.Lock:
    lock = _merchant_approval_locks.get(user_id)
    if lock is None:
        lock = asyncio.Lock()
        _merchant_approval_locks[user_id] = lock
    return lock


def _is_postgres_session(db: AsyncSession) -> bool:
    try:
        bind = db.get_bind()
        return bind is not None and bind.dialect.name.startswith("postgres")
    except Exception:
        return False


class MerchantDecisionRequest(BaseModel):
    decision: str  # "approve" or "reject"
    notes: Optional[str] = None
    store_name: Optional[str] = None
    store_address: Optional[str] = None


@router.get("/merchants")
async def list_merchant_approvals(
    status_filter: str = "pending",
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    List merchant (store) accounts for Admin approval governance.
    Default status_filter='pending' surfaces all pending store registrations,
    including any existing pending store accounts such as store@facepay.local.
    """
    norm_filter = (status_filter or "pending").strip().lower()
    stmt = select(User).where(User.role == "store")
    if norm_filter != "all":
        stmt = stmt.where(func.lower(User.status) == norm_filter)
    stmt = stmt.order_by(User.created_at.desc()).limit(200)

    merchants = (await db.execute(stmt)).scalars().all()
    if not merchants:
        return []

    merchant_ids = [m.id for m in merchants]

    stores = (
        await db.execute(
            select(Store)
            .where(Store.owner_id.in_(merchant_ids))
            .order_by(Store.created_at.asc())
        )
    ).scalars().all()
    store_by_owner: Dict[str, Store] = {}
    store_ids: List[str] = []
    for st in stores:
        store_ids.append(st.id)
        if st.owner_id not in store_by_owner:
            store_by_owner[st.owner_id] = st

    devices_by_store: Dict[str, List[Device]] = {}
    if store_ids:
        devices = (
            await db.execute(
                select(Device)
                .where(Device.store_id.in_(store_ids))
                .order_by(Device.created_at.asc())
            )
        ).scalars().all()
        for dev in devices:
            devices_by_store.setdefault(dev.store_id, []).append(dev)

    wallets = (
        await db.execute(select(Wallet).where(Wallet.user_id.in_(merchant_ids)))
    ).scalars().all()
    wallet_by_user: Dict[str, Wallet] = {w.user_id: w for w in wallets}

    items = []
    for m in merchants:
        st = store_by_owner.get(m.id)
        devs = devices_by_store.get(st.id, []) if st else []
        primary_dev = devs[0] if devs else None
        w = wallet_by_user.get(m.id)
        items.append({
            "user_id": m.id,
            "name": m.name,
            "email": m.email,
            "phone": m.phone or "",
            "workspace": m.workspace or "",
            "status": (m.status or "pending").lower(),
            "email_verified": bool(m.email_verified),
            "store_id": st.id if st else None,
            "store_name": st.name if st else None,
            "store_status": st.status if st else None,
            "device_id": primary_dev.id if primary_dev else None,
            "device_name": primary_dev.name if primary_dev else None,
            "device_status": primary_dev.status if primary_dev else None,
            "device_count": len(devs),
            "wallet_id": w.id if w else None,
            "wallet_status": w.status if w else None,
            "wallet_balance_paise": w.balance_paise if w else 0,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        })
    return items


@router.post("/merchants/{user_id}/decision")
async def decide_merchant_approval(
    user_id: str,
    req: MerchantDecisionRequest,
    current_user: User = Depends(require_role(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Approve or reject a merchant (store) registration.
    On approval, transitions status to 'active' and idempotently provisions
    an active Store, an authorized DemoMart POS Device, and an active merchant Wallet
    within a single atomic transaction.
    """
    decision = (req.decision or "").strip().lower()
    if decision not in ("approve", "reject"):
        raise HTTPException(
            status_code=400,
            detail="Decision must be 'approve' or 'reject'.",
        )

    note_text = (req.notes or "").strip()

    async with _get_merchant_lock(user_id):
        user_stmt = select(User).where(User.id == user_id)
        if _is_postgres_session(db):
            user_stmt = user_stmt.with_for_update()

        merchant = (await db.execute(user_stmt)).scalar_one_or_none()
        if not merchant:
            raise HTTPException(status_code=404, detail="Merchant account not found.")
        if (merchant.role or "").strip().lower() != "store":
            raise HTTPException(
                status_code=400,
                detail="Account is not a merchant (store) registration.",
            )

        was_status = (merchant.status or "").strip().lower()
        store: Optional[Store] = None
        device: Optional[Device] = None
        wallet: Optional[Wallet] = None
        store_provisioned = False
        device_provisioned = False
        already_approved = False

        if decision == "approve":
            already_approved = was_status == "active"
            merchant.status = "active"

            # 1. Provision or activate Store (strictly 1 store per merchant approval)
            store_stmt = (
                select(Store)
                .where(Store.owner_id == merchant.id)
                .order_by(Store.created_at.asc())
                .limit(1)
            )
            if _is_postgres_session(db):
                store_stmt = store_stmt.with_for_update()
            store = (await db.execute(store_stmt)).scalar_one_or_none()

            if store:
                if (store.status or "").strip().lower() != "active":
                    store.status = "Active"
            else:
                derived_name = (
                    (req.store_name or "").strip()
                    or (merchant.workspace or "").replace("'s Workspace", "").strip()
                    or f"{merchant.name} - DemoMart Store"
                )[:200]
                store = Store(
                    id=f"STR-{uuid.uuid4().hex[:8].upper()}",
                    name=derived_name,
                    owner_id=merchant.id,
                    address=(req.store_address or "").strip() or "DemoMart Retail Terminal",
                    status="Active",
                )
                db.add(store)
                await db.flush()
                store_provisioned = True

            # 2. Provision or activate authorized DemoMart POS Device
            dev_stmt = (
                select(Device)
                .where(Device.store_id == store.id)
                .order_by(Device.created_at.asc())
                .limit(1)
            )
            if _is_postgres_session(db):
                dev_stmt = dev_stmt.with_for_update()
            device = (await db.execute(dev_stmt)).scalar_one_or_none()

            if device:
                device.status = "Active"
                device.ready = True
                if not device.message or "inactive" in device.message.lower() or "suspended" in device.message.lower():
                    device.message = "Online and ready for DemoMart POS checkout"
            else:
                device = Device(
                    id=f"DEV-{uuid.uuid4().hex[:8].upper()}",
                    store_id=store.id,
                    name=f"{store.name[:160]} - POS Terminal #01",
                    device_type="browser-rgb",
                    hardware_id=f"HW-POS-{uuid.uuid4().hex[:6].upper()}",
                    status="Active",
                    ready=True,
                    message="Online and ready for DemoMart POS checkout",
                )
                db.add(device)
                await db.flush()
                device_provisioned = True

            # 3. Ensure active merchant Wallet association
            wallet = (
                await db.execute(select(Wallet).where(Wallet.user_id == merchant.id))
            ).scalar_one_or_none()
            if wallet is None:
                wallet = Wallet(
                    user_id=merchant.id,
                    balance_paise=0,
                    wallet_type="merchant",
                    status="active",
                )
                db.add(wallet)
                await db.flush()
            elif (wallet.status or "").strip().lower() != "active":
                wallet.status = "active"

            # 4. Audit logs & merchant notification (avoid duplicate logs on idempotent re-approve)
            if not already_approved:
                db.add(
                    AuditLog(
                        actor_id=current_user.id,
                        action="merchant.approved",
                        resource_type="user",
                        resource_id=merchant.id,
                        details={
                            "merchant_email": merchant.email,
                            "previous_status": was_status,
                            "resulting_status": "active",
                            "store_id": store.id,
                            "device_id": device.id,
                            "wallet_id": wallet.id,
                            "notes": note_text,
                        },
                    )
                )
            if store_provisioned:
                db.add(
                    AuditLog(
                        actor_id=current_user.id,
                        action="merchant.store_provisioned",
                        resource_type="store",
                        resource_id=store.id,
                        details={
                            "owner_id": merchant.id,
                            "store_name": store.name,
                            "status": store.status,
                        },
                    )
                )
            if device_provisioned:
                db.add(
                    AuditLog(
                        actor_id=current_user.id,
                        action="merchant.terminal_assigned",
                        resource_type="device",
                        resource_id=device.id,
                        details={
                            "store_id": store.id,
                            "owner_id": merchant.id,
                            "device_name": device.name,
                            "device_type": device.device_type,
                            "hardware_id": device.hardware_id,
                        },
                    )
                )

            if not already_approved or store_provisioned or device_provisioned:
                db.add(
                    Notification(
                        user_id=merchant.id,
                        title="Merchant Account Approved",
                        message=(
                            f"Your merchant account is now active. Store '{store.name}' "
                            f"and DemoMart POS terminal '{device.id}' are ready for checkout."
                        ),
                        type="merchant_approval",
                    )
                )

            await db.commit()

            await event_bus.publish(
                "MERCHANT_APPROVAL_UPDATED",
                {
                    "user_id": merchant.id,
                    "status": merchant.status,
                    "store_id": store.id,
                    "device_id": device.id,
                    "decision": "approve",
                },
            )

            return {
                "user_id": merchant.id,
                "name": merchant.name,
                "email": merchant.email,
                "status": merchant.status,
                "store_id": store.id,
                "store_name": store.name,
                "store_status": store.status,
                "device_id": device.id,
                "device_name": device.name,
                "device_status": device.status,
                "wallet_id": wallet.id,
                "store_provisioned": store_provisioned,
                "device_provisioned": device_provisioned,
                "idempotent": already_approved and not store_provisioned and not device_provisioned,
            }

        # Reject path
        merchant.status = "rejected"
        existing_stores = (
            await db.execute(select(Store).where(Store.owner_id == merchant.id))
        ).scalars().all()
        for st in existing_stores:
            st.status = "Suspended"
            st_devices = (
                await db.execute(select(Device).where(Device.store_id == st.id))
            ).scalars().all()
            for dev in st_devices:
                dev.status = "Inactive"
                dev.ready = False
                dev.message = "Terminal deactivated after merchant rejection"

        db.add(
            AuditLog(
                actor_id=current_user.id,
                action="merchant.rejected",
                resource_type="user",
                resource_id=merchant.id,
                details={
                    "merchant_email": merchant.email,
                    "previous_status": was_status,
                    "resulting_status": "rejected",
                    "notes": note_text,
                },
            )
        )
        db.add(
            Notification(
                user_id=merchant.id,
                title="Merchant Registration Rejected",
                message=note_text or "Your merchant registration was rejected by the administrator.",
                type="merchant_approval",
            )
        )
        await db.commit()

        await event_bus.publish(
            "MERCHANT_APPROVAL_UPDATED",
            {
                "user_id": merchant.id,
                "status": merchant.status,
                "decision": "reject",
            },
        )

        return {
            "user_id": merchant.id,
            "name": merchant.name,
            "email": merchant.email,
            "status": merchant.status,
            "store_id": None,
            "device_id": None,
            "store_provisioned": False,
            "device_provisioned": False,
            "idempotent": False,
        }
