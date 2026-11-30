import asyncio
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.deps import get_current_user, require_role
from backend.app.core.events import event_bus
from backend.app.core.payment_auth import (
    EXPRESS_CHALLENGE_TYPES,
    compute_customer_approval_proof,
    compute_express_challenge_proof,
    ensure_customer_approval_challenge,
    ensure_utc,
    express_challenge_prompt,
)
from backend.app.core.pos_catalog import DEMOMART_CATALOG, calculate_pos_invoice_lines
from backend.app.core.rate_limit import client_identifier, rate_limiter
from backend.app.db.models.audit import AuditLog, PaymentAuditLog
from backend.app.db.models.biometric import BiometricConsentRecord, BiometricTemplate
from backend.app.db.models.identification import IdentificationLog
from backend.app.db.models.ledger import LedgerEntry, LedgerTransaction
from backend.app.db.models.notification import Notification
from backend.app.db.models.payment import POSInvoice, PaymentSession, Receipt
from backend.app.db.models.store import Device, Store
from backend.app.db.models.user import User
from backend.app.db.models.wallet import Wallet
from backend.app.db.session import get_db
from backend.app.ml.adapter import ml_adapter
from backend.app.schemas.payment import (
    ExpressAuthorizeRequest,
    ExpressConsentRequest,
    LivenessVerifyRequest,
    POSCatalogItemResponse,
    POSCheckoutCreateResponse,
    POSInvoiceCreateRequest,
    POSInvoiceLineResponse,
    POSInvoiceResponse,
    PaymentAuthorizeRequest,
    PaymentCreateRequest,
    PaymentScanRequest,
    PaymentSessionResponse,
    PendingApprovalItem,
    ReceiptResponse,
)

router = APIRouter(prefix="/merchant", tags=["Merchant Payment POS"])

SCAN_RETRYABLE_REASONS = (
    "RETRY_REQUIRED",
    "UNKNOWN_USER",
    "SPOOF",
    "SPOOF_DETECTED",
    "REPLAY_ATTACK_DETECTED",
    "INCONCLUSIVE",
    "LIVENESS_INCONCLUSIVE",
    "MODEL_UNAVAILABLE",
    "LIVENESS_UNAVAILABLE",
    "POOR_QUALITY",
    "NO_FACE",
    "MULTIPLE_FACES",
)


def _is_postgres(db: AsyncSession) -> bool:
    try:
        bind = db.get_bind()
        return getattr(getattr(bind, "dialect", None), "name", "") == "postgresql"
    except Exception:
        return False


def _select_session_stmt(session_id: str, db: AsyncSession, *, for_update: bool = False):
    stmt = select(PaymentSession).where(PaymentSession.id == session_id)
    if for_update and _is_postgres(db):
        stmt = stmt.with_for_update()
    return stmt


async def _begin_serialized_sqlite_if_needed(db: AsyncSession) -> None:
    """
    On SQLite, acquire a database-level IMMEDIATE write lock before reading balances/statuses
    so two concurrent async coroutines cannot read stale balances and fail on deferred upgrade.
    PostgreSQL skips this and uses true row-level SELECT ... FOR UPDATE instead.
    """
    if _is_postgres(db):
        return
    await db.rollback()
    await db.execute(text("PRAGMA busy_timeout = 5000"))
    for attempt in range(12):
        try:
            await db.execute(text("BEGIN IMMEDIATE"))
            return
        except OperationalError as exc:
            msg = str(exc).lower()
            if ("locked" in msg or "busy" in msg) and attempt < 11:
                await asyncio.sleep(0.015 * (attempt + 1))
                continue
            raise


async def _ensure_wallet_for_user(
    user_id: str,
    wallet_type: str,
    db: AsyncSession,
) -> Wallet:
    res = await db.execute(select(Wallet).where(Wallet.user_id == user_id))
    wallet = res.scalar_one_or_none()
    if wallet:
        return wallet
    try:
        async with db.begin_nested():
            wallet = Wallet(user_id=user_id, balance_paise=0, wallet_type=wallet_type, status="active")
            db.add(wallet)
            await db.flush()
            return wallet
    except IntegrityError:
        res2 = await db.execute(select(Wallet).where(Wallet.user_id == user_id))
        existing = res2.scalar_one_or_none()
        if existing:
            return existing
        raise


async def _resolve_authorized_terminal(
    device_id: str,
    current_user: User,
    db: AsyncSession,
) -> Tuple[Device, Store, User]:
    clean_dev_id = (device_id or "").strip()
    if not clean_dev_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_DEVICE_ID", "message": "Registered POS device_id is required."},
        )

    row = (
        await db.execute(
            select(Device, Store, User)
            .join(Store, Device.store_id == Store.id)
            .join(User, Store.owner_id == User.id)
            .where(Device.id == clean_dev_id)
        )
    ).first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "DEVICE_NOT_FOUND", "message": f"Terminal '{clean_dev_id}' is not registered."},
        )

    device, store, owner = row
    if (device.status or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "DEVICE_INACTIVE", "message": f"Terminal '{device.id}' is disabled or inactive."},
        )
    if (store.status or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "STORE_INACTIVE", "message": f"Merchant store '{store.id}' is not active."},
        )
    if current_user.role == "store" and store.owner_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "UNAUTHORIZED_DEVICE",
                "message": "Terminal belongs to a different merchant store.",
            },
        )
    if (owner.status or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "MERCHANT_INACTIVE", "message": "Store owner account is not active."},
        )

    merch_wallet = await _ensure_wallet_for_user(owner.id, "merchant", db)
    if (merch_wallet.status or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "WALLET_INACTIVE", "message": "Merchant settlement wallet is frozen or inactive."},
        )
    return device, store, owner


def _assert_session_participant(
    payment: PaymentSession,
    current_user: User,
    store: Optional[Store] = None,
) -> None:
    if current_user.role == "admin":
        return
    if current_user.role == "store":
        if payment.merchant_user_id == current_user.id or (store is not None and store.owner_id == current_user.id):
            return
    if payment.customer_user_id and current_user.id == payment.customer_user_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": "FORBIDDEN", "message": "Not authorized to access this payment session."},
    )


EXPRESS_CONSENT_PURPOSES = ("pos_kiosk_express_consent", "facepay_express_opt_in")


async def _resolve_express_consent_state(
    customer_user: Optional[User],
    db: AsyncSession,
) -> Tuple[bool, bool]:
    """
    Verify Express-specific, unrevoked customer consent without silently opting in users
    who only accepted general privacy/biometric enrollment terms.
    Returns (has_express_consent, has_explicit_opt_out).
    """
    if not customer_user:
        return False, False

    express_rec = (
        await db.execute(
            select(BiometricConsentRecord)
            .where(
                BiometricConsentRecord.user_id == customer_user.id,
                BiometricConsentRecord.purpose.in_(EXPRESS_CONSENT_PURPOSES),
            )
            .order_by(BiometricConsentRecord.accepted_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    latest_rec = (
        await db.execute(
            select(BiometricConsentRecord)
            .where(BiometricConsentRecord.user_id == customer_user.id)
            .order_by(BiometricConsentRecord.accepted_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    pref_opt_out = (
        not bool(getattr(customer_user, "express_checkout_enabled", False))
        and (
            await db.execute(
                select(AuditLog.id)
                .where(
                    AuditLog.resource_id == customer_user.id,
                    AuditLog.action == "user.express_preference_updated",
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        is not None
    )

    if latest_rec is not None and (latest_rec.revoked_at is not None or not bool(latest_rec.consent_given)):
        return False, pref_opt_out

    has_express_consent = bool(
        express_rec is not None
        and express_rec.revoked_at is None
        and bool(express_rec.consent_given)
    )
    return has_express_consent, pref_opt_out


async def _has_valid_biometric_payment_consent(
    customer_user: Optional[User],
    db: AsyncSession,
) -> bool:
    has_express_consent, _ = await _resolve_express_consent_state(customer_user, db)
    return has_express_consent


def _resolve_express_eligibility(
    payment: PaymentSession,
    customer_user: Optional[User],
    *,
    has_consent: bool = True,
    has_explicit_opt_out: bool = False,
) -> Tuple[bool, Optional[str], int]:
    """Determine if a matched payment session qualifies for capped mobile-free FacePay Express."""
    sys_cap = settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE
    user_cap = int(getattr(customer_user, "express_max_amount_paise", sys_cap) or sys_cap) if customer_user else sys_cap
    effective_cap = min(sys_cap, user_cap)

    if not settings.is_express_checkout_enabled():
        return False, "EXPRESS_DISABLED_IN_CONFIG", effective_cap
    if not customer_user or customer_user.status != "active" or not bool(getattr(customer_user, "payment_eligible", False)):
        return False, "BIOMETRIC_PAYMENT_NOT_ELIGIBLE", effective_cap
    if has_explicit_opt_out:
        return False, "EXPRESS_OPT_IN_REQUIRED", effective_cap
    if not has_consent:
        return False, "EXPRESS_CONSENT_REQUIRED", effective_cap
    if not bool(getattr(customer_user, "express_checkout_enabled", False)):
        return False, "EXPRESS_OPT_IN_REQUIRED", effective_cap
    if payment.amount_paise > effective_cap:
        return False, "EXPRESS_AMOUNT_LIMIT_EXCEEDED", effective_cap
    return True, None, effective_cap


async def _build_payment_response(
    payment: PaymentSession,
    db: AsyncSession,
    *,
    include_challenge_nonce: bool = False,
    include_express_challenge: bool = False,
    include_liveness_challenge: bool = False,
) -> PaymentSessionResponse:
    receipt_resp: Optional[ReceiptResponse] = None
    if payment.receipt_id:
        r = await db.get(Receipt, payment.receipt_id)
        if r:
            receipt_resp = ReceiptResponse(
                id=r.id,
                receipt_number=r.receipt_number,
                merchant_name=r.merchant_name,
                customer_name=r.customer_name,
                amount_paise=r.amount_paise,
                amount_rupees=r.amount_paise / 100.0,
                timestamp=ensure_utc(r.timestamp).isoformat(),
            )

    cust_user: Optional[User] = None
    cust_name: Optional[str] = None
    if payment.customer_user_id:
        cust_user = await db.get(User, payment.customer_user_id)
        cust_name = cust_user.name if cust_user else None

    store_name = (
        await db.execute(select(Store.name).where(Store.id == payment.store_id))
    ).scalar_one_or_none()

    express_eligible = False
    express_consent_req = False
    express_reason: Optional[str] = None
    express_cap: Optional[int] = None
    express_type: Optional[str] = None
    express_prompt: Optional[str] = None
    express_proof: Optional[str] = None
    express_exp_iso: Optional[str] = None
    liveness_type: Optional[str] = None
    liveness_prompt: Optional[str] = None
    liveness_proof: Optional[str] = None
    liveness_exp_iso: Optional[str] = None

    if payment.customer_user_id:
        has_consent, has_opt_out = await _resolve_express_consent_state(cust_user, db)
        elig, reason, cap = _resolve_express_eligibility(
            payment,
            cust_user,
            has_consent=has_consent,
            has_explicit_opt_out=has_opt_out,
        )
        express_eligible = elig and bool(payment.express_challenge_nonce)
        express_consent_req = (
            payment.status == "AWAITING_AUTHORIZATION"
            and reason == "EXPRESS_CONSENT_REQUIRED"
            and settings.is_express_checkout_enabled()
        )
        express_reason = reason
        express_cap = cap
        if payment.status == "AWAITING_AUTHORIZATION" and payment.express_challenge_type:
            if elig:
                express_type = payment.express_challenge_type
                express_prompt = express_challenge_prompt(express_type)
                if payment.express_challenge_expires_at:
                    express_exp_iso = ensure_utc(payment.express_challenge_expires_at).isoformat()
                if include_express_challenge and payment.express_challenge_nonce:
                    express_proof = compute_express_challenge_proof(payment)
            if payment.liveness_status != "LIVE" and payment.express_challenge_nonce:
                liveness_type = payment.express_challenge_type
                liveness_prompt = express_challenge_prompt(liveness_type)
                if payment.express_challenge_expires_at:
                    liveness_exp_iso = ensure_utc(payment.express_challenge_expires_at).isoformat()
                if include_liveness_challenge:
                    liveness_proof = compute_express_challenge_proof(payment)

    updated_cust_bal_paise: Optional[int] = None
    updated_cust_bal_rupees: Optional[float] = None
    updated_merch_bal_paise: Optional[int] = None
    updated_merch_bal_rupees: Optional[float] = None
    if payment.status == "SUCCEEDED" and payment.ledger_transaction_id:
        entries = (
            await db.execute(
                select(LedgerEntry).where(LedgerEntry.transaction_id == payment.ledger_transaction_id)
            )
        ).scalars().all()
        for ent in entries:
            if ent.entry_type == "debit":
                updated_cust_bal_paise = ent.balance_after_paise
                updated_cust_bal_rupees = ent.balance_after_paise / 100.0
            elif ent.entry_type == "credit":
                updated_merch_bal_paise = ent.balance_after_paise
                updated_merch_bal_rupees = ent.balance_after_paise / 100.0

    return PaymentSessionResponse(
        id=payment.id,
        store_id=payment.store_id,
        store_name=store_name,
        device_id=payment.device_id,
        merchant_user_id=payment.merchant_user_id,
        customer_user_id=payment.customer_user_id,
        customer_name=cust_name,
        amount_paise=payment.amount_paise,
        amount_rupees=payment.amount_paise / 100.0,
        status=payment.status,
        failure_reason=payment.failure_reason,
        receipt=receipt_resp,
        challenge_nonce=payment.challenge_nonce if include_challenge_nonce else None,
        liveness_status=payment.liveness_status,
        liveness_score=payment.liveness_score,
        attack_type=payment.attack_type,
        liveness_challenge_type=liveness_type,
        liveness_challenge_prompt=liveness_prompt,
        liveness_challenge_nonce=liveness_proof,
        liveness_challenge_expires_at=liveness_exp_iso,
        capture_auth_token=None,
        pos_invoice_id=payment.pos_invoice_id,
        authorized_at=ensure_utc(payment.authorized_at).isoformat() if payment.authorized_at else None,
        express_eligible=express_eligible,
        express_consent_required=express_consent_req,
        express_ineligible_reason=express_reason,
        express_challenge_type=express_type,
        express_challenge_prompt=express_prompt,
        express_challenge_nonce=express_proof,
        express_challenge_expires_at=express_exp_iso,
        express_max_amount_paise=express_cap,
        updated_customer_balance_paise=updated_cust_bal_paise,
        updated_customer_balance_rupees=updated_cust_bal_rupees,
        updated_merchant_balance_paise=updated_merch_bal_paise,
        updated_merchant_balance_rupees=updated_merch_bal_rupees,
        expires_at=ensure_utc(payment.expires_at).isoformat(),
        created_at=ensure_utc(payment.created_at).isoformat(),
    )


def _to_pos_invoice_response(inv: POSInvoice, store_name: Optional[str] = None) -> POSInvoiceResponse:
    parsed_lines = [
        POSInvoiceLineResponse(
            sku=str(item.get("sku", "")),
            name=str(item.get("name", "")),
            subtitle=item.get("subtitle"),
            unit_price_paise=int(item.get("unit_price_paise", 0)),
            quantity=int(item.get("quantity", 1)),
            line_total_paise=int(item.get("line_total_paise", 0)),
        )
        for item in (inv.line_items or [])
    ]
    return POSInvoiceResponse(
        id=inv.id,
        invoice_reference=inv.invoice_reference,
        store_id=inv.store_id,
        store_name=store_name,
        device_id=inv.device_id,
        merchant_user_id=inv.merchant_user_id,
        payment_session_id=inv.payment_session_id,
        status=inv.status,
        currency=inv.currency,
        subtotal_paise=inv.subtotal_paise,
        total_paise=inv.total_paise,
        total_rupees=inv.total_paise / 100.0,
        line_items=parsed_lines,
        receipt_number=inv.receipt_number,
        paid_at=ensure_utc(inv.paid_at).isoformat() if inv.paid_at else None,
        created_at=ensure_utc(inv.created_at).isoformat(),
    )


async def _sync_linked_pos_invoice_status(
    payment: PaymentSession,
    new_status: str,
    db: AsyncSession,
    *,
    receipt_number: Optional[str] = None,
    paid_at: Optional[datetime] = None,
) -> None:
    if not payment.pos_invoice_id:
        return
    values: Dict[str, Any] = {
        "status": new_status,
        "updated_at": datetime.now(timezone.utc),
    }
    if receipt_number is not None:
        values["receipt_number"] = receipt_number
    if paid_at is not None:
        values["paid_at"] = paid_at
    await db.execute(
        update(POSInvoice)
        .where(POSInvoice.id == payment.pos_invoice_id)
        .values(**values)
    )


async def _decline_payment_session(
    payment: PaymentSession,
    actor_id: str,
    reason: str,
    db: AsyncSession,
) -> PaymentSessionResponse:
    now = datetime.now(timezone.utc)
    if payment.status == "SUCCEEDED":
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "ALREADY_SETTLED", "message": "Cannot decline or cancel an already settled payment."},
        )
    if payment.status in ("CANCELLED", "EXPIRED", "FAILED", "REFUNDED"):
        cur_status = payment.status
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SESSION_ALREADY_CLOSED",
                "message": f"Payment session is already {cur_status}.",
            },
        )

    payment_id = payment.id
    prev_state = payment.status
    res = await db.execute(
        update(PaymentSession)
        .where(
            PaymentSession.id == payment_id,
            PaymentSession.status.in_(["CREATED", "AWAITING_SCAN", "AWAITING_AUTHORIZATION"]),
        )
        .values(
            status="CANCELLED",
            failure_reason=reason,
            challenge_nonce=None,
            capture_auth_token=None,
            auth_token_expires_at=None,
            express_challenge_nonce=None,
            express_challenge_type=None,
            express_challenge_expires_at=None,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:
        await db.rollback()
        refreshed = await db.get(PaymentSession, payment_id)
        if refreshed and refreshed.status == "SUCCEEDED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "ALREADY_SETTLED", "message": "Payment already settled concurrently."},
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "STATE_CHANGED", "message": "Payment session state changed concurrently."},
        )

    payment.status = "CANCELLED"
    payment.failure_reason = reason
    payment.challenge_nonce = None
    payment.capture_auth_token = None
    payment.auth_token_expires_at = None
    payment.express_challenge_nonce = None
    payment.express_challenge_type = None
    payment.express_challenge_expires_at = None

    await _sync_linked_pos_invoice_status(payment, "CANCELLED", db)
    db.add(
        PaymentAuditLog(
            payment_session_id=payment.id,
            actor_id=actor_id,
            previous_state=prev_state,
            new_state="CANCELLED",
            reason=reason,
        )
    )
    await db.commit()
    await event_bus.publish(
        "PAYMENT_CANCELLED",
        {
            "payment_id": payment.id,
            "customer_id": payment.customer_user_id,
            "merchant_id": payment.merchant_user_id,
            "reason": reason,
        },
    )
    return await _build_payment_response(payment, db)


async def _settle_payment_atomically(
    *,
    session_id: str,
    authorizer_user_id: str,
    approval_proof: Optional[str],
    require_challenge_proof: bool,
    expected_amount_paise: Optional[int],
    expected_merchant_id: Optional[str],
    expected_store_id: Optional[str],
    idempotency_key: Optional[str],
    auth_reason: str,
    db: AsyncSession,
) -> PaymentSessionResponse:
    """
    Execute serialized/locked atomic settlement:
    - PostgreSQL: row locks payment session + wallets in deterministic sorted wallet.id order (FOR UPDATE)
    - SQLite: BEGIN IMMEDIATE serialization before reads/updates
    - Conditional SQL state transition AWAITING_AUTHORIZATION -> SUCCEEDED
    - Conditional SQL balance check balance_paise >= amount_paise (prevents negative balances)
    - Single LedgerTransaction (unique idempotency_key), 2 balanced LedgerEntry rows, single Receipt,
      and POSInvoice status='PAID' committed in ONE atomic transaction.
    """
    await _begin_serialized_sqlite_if_needed(db)

    now = datetime.now(timezone.utc)
    payment = (
        await db.execute(_select_session_stmt(session_id, db, for_update=True))
    ).scalar_one_or_none()
    if not payment:
        await db.rollback()
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    # Idempotent callback support strictly for identical settled request key
    clean_idem = (idempotency_key or "").strip() or None
    if payment.status == "SUCCEEDED":
        if payment.customer_user_id != authorizer_user_id:
            await db.rollback()
            raise HTTPException(
                status_code=403,
                detail={"code": "CUSTOMER_AUTHORIZATION_REQUIRED", "message": "Not authorized for this payment session."},
            )
        if clean_idem and payment.auth_idempotency_key and secrets.compare_digest(clean_idem, payment.auth_idempotency_key):
            await db.rollback()
            refreshed = await db.get(PaymentSession, session_id)
            return await _build_payment_response(refreshed, db)
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "APPROVAL_TOKEN_REUSED",
                "message": "This payment session was already settled; single-use approval token cannot be reused.",
            },
        )

    if payment.status != "AWAITING_AUTHORIZATION":
        current_status = payment.status
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SESSION_NOT_AWAITING_AUTHORIZATION",
                "message": f"Payment session {session_id} cannot be authorized (status: {current_status}).",
            },
        )

    if ensure_utc(payment.expires_at) <= now:
        await db.execute(
            update(PaymentSession)
            .where(PaymentSession.id == payment.id, PaymentSession.status == "AWAITING_AUTHORIZATION")
            .values(
                status="EXPIRED",
                failure_reason="Payment session expired before authorization",
                capture_auth_token=None,
                auth_token_expires_at=None,
                express_challenge_nonce=None,
                express_challenge_type=None,
                express_challenge_expires_at=None,
                updated_at=now,
            )
        )
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PAYMENT_SESSION_EXPIRED", "message": "Payment session timed out before customer approval."},
        )

    if not payment.customer_user_id or payment.customer_user_id != authorizer_user_id:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "CUSTOMER_AUTHORIZATION_REQUIRED",
                "message": "Authenticated matched customer consent is required.",
            },
        )

    if expected_amount_paise is not None and expected_amount_paise != payment.amount_paise:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "AMOUNT_MISMATCH",
                "message": "Requested confirmation amount does not match server payment session amount.",
            },
        )
    if expected_merchant_id is not None and expected_merchant_id != payment.merchant_user_id:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MERCHANT_MISMATCH", "message": "Merchant identifier does not match payment session."},
        )
    if expected_store_id is not None and expected_store_id != payment.store_id:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "STORE_MISMATCH", "message": "Store identifier does not match payment session."},
        )

    active_store = await db.get(Store, payment.store_id)
    active_device = await db.get(Device, payment.device_id)
    if (
        not active_store
        or (active_store.status or "").lower() != "active"
        or not active_device
        or (active_device.status or "").lower() != "active"
        or active_device.store_id != active_store.id
    ):
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "TERMINAL_UNAVAILABLE", "message": "Merchant store or terminal device is no longer active."},
        )

    if (
        payment.liveness_status != "LIVE"
        or float(payment.liveness_score or 0.0) < float(settings.BIOMETRIC_PAD_THRESHOLD)
    ):
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=authorizer_user_id,
                previous_state=payment.status,
                new_state=payment.status,
                reason=(
                    f"Blocked payment authorization: active liveness verification incomplete "
                    f"(status={payment.liveness_status}, score={payment.liveness_score})."
                ),
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "LIVENESS_INCOMPLETE",
                "message": "Active live-human liveness verification must be completed before authorizing payment.",
            },
        )

    if require_challenge_proof:
        token_exp = ensure_utc(payment.auth_token_expires_at) if payment.auth_token_expires_at else None
        expected_proof = compute_customer_approval_proof(payment) if payment.capture_auth_token else ""
        if (
            not approval_proof
            or not payment.capture_auth_token
            or not token_exp
            or token_exp < now
            or not secrets.compare_digest(approval_proof, expected_proof)
        ):
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=authorizer_user_id,
                    previous_state="AWAITING_AUTHORIZATION",
                    new_state="AWAITING_AUTHORIZATION",
                    reason="Rejected authorization attempt: missing, expired, or invalid single-use approval challenge.",
                )
            )
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "INVALID_APPROVAL_CHALLENGE",
                    "message": "Missing, expired, or invalid single-use customer approval token.",
                },
            )

    customer_id = payment.customer_user_id
    customer_user = await db.get(User, customer_id)
    active_tmpl_id = (
        await db.execute(
            select(BiometricTemplate.id)
            .where(BiometricTemplate.user_id == customer_id, BiometricTemplate.status == "Active")
            .limit(1)
        )
    ).scalar_one_or_none()
    if (
        not customer_user
        or customer_user.status != "active"
        or not bool(getattr(customer_user, "payment_eligible", False))
        or not active_tmpl_id
    ):
        payment.status = "FAILED"
        payment.failure_reason = "UNVALIDATED_BIOMETRIC: Customer biometric enrollment and security checks are not active."
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=authorizer_user_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="FAILED",
                reason="Blocked settlement: customer account lacks active template or payment eligibility.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE",
                "message": "Biometric payment authorization requires an active, approved face enrollment and eligible account.",
            },
        )

    cust_wallet = (await db.execute(select(Wallet).where(Wallet.user_id == customer_id))).scalar_one_or_none()
    if not cust_wallet or (cust_wallet.status or "").lower() != "active":
        payment.status = "FAILED"
        payment.failure_reason = (
            "WALLET_INACTIVE: Customer wallet is not active."
            if cust_wallet
            else "INSUFFICIENT_FUNDS: Available balance ₹0.00 is less than required "
            f"₹{payment.amount_paise / 100.0:.2f}"
        )
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        return await _build_payment_response(payment, db)

    merch_wallet = await _ensure_wallet_for_user(payment.merchant_user_id, "merchant", db)
    if (merch_wallet.status or "").lower() != "active":
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "WALLET_INACTIVE", "message": "Merchant settlement wallet is not active."},
        )

    cust_wallet_id = cust_wallet.id
    merch_wallet_id = merch_wallet.id
    payment_amount_paise = payment.amount_paise
    payment_customer_id = payment.customer_user_id
    payment_merchant_id = payment.merchant_user_id
    payment_store_id = payment.store_id
    payment_pos_invoice_id = payment.pos_invoice_id

    # PostgreSQL deterministic multi-wallet lock acquisition (ascending Wallet.id order avoids deadlocks)
    if _is_postgres(db):
        wallet_ids_sorted = sorted({cust_wallet_id, merch_wallet_id})
        (
            await db.execute(
                select(Wallet)
                .where(Wallet.id.in_(wallet_ids_sorted))
                .order_by(Wallet.id.asc())
                .with_for_update()
            )
        ).scalars().all()
        await db.refresh(cust_wallet)
        await db.refresh(merch_wallet)

    effective_idem = clean_idem or f"AUTO-{uuid.uuid4().hex[:12]}"

    # 1. Atomically transition PaymentSession from AWAITING_AUTHORIZATION -> SUCCEEDED & burn single-use token
    # Expiry is already verified under lock via ensure_utc(payment.expires_at) >= now above.
    claim_stmt = (
        update(PaymentSession)
        .where(
            PaymentSession.id == session_id,
            PaymentSession.status == "AWAITING_AUTHORIZATION",
        )
        .values(
            status="SUCCEEDED",
            capture_auth_token=None,
            auth_token_expires_at=None,
            express_challenge_nonce=None,
            express_challenge_type=None,
            express_challenge_expires_at=None,
            authorized_at=now,
            authorized_by_user_id=authorizer_user_id,
            auth_idempotency_key=effective_idem,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    claim_res = await db.execute(claim_stmt)
    if claim_res.rowcount != 1:
        await db.rollback()
        latest = await db.get(PaymentSession, session_id)
        if latest and latest.status == "SUCCEEDED":
            if clean_idem and latest.auth_idempotency_key and secrets.compare_digest(clean_idem, latest.auth_idempotency_key):
                return await _build_payment_response(latest, db)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "APPROVAL_TOKEN_REUSED", "message": "Payment session was already settled."},
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "CONCURRENT_STATE_CONFLICT", "message": "Payment session state changed concurrently."},
        )

    # 2. Conditional atomic customer wallet debit (DB enforces balance_paise >= amount_paise)
    debit_stmt = (
        update(Wallet)
        .where(
            Wallet.id == cust_wallet_id,
            Wallet.status == "active",
            Wallet.balance_paise >= payment_amount_paise,
        )
        .values(
            balance_paise=Wallet.balance_paise - payment_amount_paise,
            daily_spent_paise=Wallet.daily_spent_paise + payment_amount_paise,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    debit_res = await db.execute(debit_stmt)
    if debit_res.rowcount != 1:
        await db.rollback()
        # Re-open brief serialized update to record INSUFFICIENT_FUNDS cleanly without debiting
        await _begin_serialized_sqlite_if_needed(db)
        p_fail = (await db.execute(_select_session_stmt(session_id, db, for_update=True))).scalar_one_or_none()
        cw_now = (await db.execute(select(Wallet).where(Wallet.id == cust_wallet_id))).scalar_one_or_none()
        avail = (cw_now.balance_paise / 100.0) if cw_now else 0.0
        if p_fail and p_fail.status == "AWAITING_AUTHORIZATION":
            p_fail.status = "FAILED"
            p_fail.failure_reason = (
                f"INSUFFICIENT_FUNDS: Available balance ₹{avail:.2f} is less than required "
                f"₹{p_fail.amount_paise / 100.0:.2f}"
            )
            p_fail.capture_auth_token = None
            p_fail.auth_token_expires_at = None
            p_fail.express_challenge_nonce = None
            p_fail.express_challenge_type = None
            p_fail.express_challenge_expires_at = None
            await _sync_linked_pos_invoice_status(p_fail, "FAILED", db)
            db.add(
                PaymentAuditLog(
                    payment_session_id=p_fail.id,
                    actor_id=authorizer_user_id,
                    previous_state="AWAITING_AUTHORIZATION",
                    new_state="FAILED",
                    reason=p_fail.failure_reason,
                )
            )
            await db.commit()
            return await _build_payment_response(p_fail, db)
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "CONCURRENT_STATE_CONFLICT", "message": "Unable to complete payment debit."},
        )

    # 3. Conditional atomic merchant wallet credit
    credit_stmt = (
        update(Wallet)
        .where(Wallet.id == merch_wallet_id, Wallet.status == "active")
        .values(
            balance_paise=Wallet.balance_paise + payment_amount_paise,
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    credit_res = await db.execute(credit_stmt)
    if credit_res.rowcount != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MERCHANT_WALLET_INACTIVE", "message": "Merchant wallet could not be credited."},
        )

    # Read exact post-update balances inside transaction
    cust_after = int(
        (await db.execute(select(Wallet.balance_paise).where(Wallet.id == cust_wallet_id))).scalar_one()
    )
    merch_after = int(
        (await db.execute(select(Wallet.balance_paise).where(Wallet.id == merch_wallet_id))).scalar_one()
    )

    store = await db.get(Store, payment_store_id)
    store_name = store.name if store else "Retail Merchant"
    customer_name = customer_user.name or "Customer"

    tx_key = f"PAY-TX-{session_id}"
    ledger_tx = LedgerTransaction(
        transaction_type="payment",
        payment_session_id=session_id,
        idempotency_key=tx_key,
        description=f"FacePay Payment at {store_name}",
        amount_paise=payment_amount_paise,
        status="completed",
        created_at=now,
    )
    db.add(ledger_tx)
    await db.flush()

    debit_entry = LedgerEntry(
        transaction_id=ledger_tx.id,
        wallet_id=cust_wallet_id,
        entry_type="debit",
        amount_paise=payment_amount_paise,
        balance_after_paise=cust_after,
        created_at=now,
    )
    credit_entry = LedgerEntry(
        transaction_id=ledger_tx.id,
        wallet_id=merch_wallet_id,
        entry_type="credit",
        amount_paise=payment_amount_paise,
        balance_after_paise=merch_after,
        created_at=now,
    )
    db.add_all([debit_entry, credit_entry])

    receipt_num = f"RCP-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    receipt = Receipt(
        payment_session_id=session_id,
        receipt_number=receipt_num,
        merchant_name=store_name,
        customer_name=customer_name,
        amount_paise=payment_amount_paise,
        timestamp=now,
    )
    db.add(receipt)
    await db.flush()

    await db.execute(
        update(PaymentSession)
        .where(PaymentSession.id == session_id)
        .values(ledger_transaction_id=ledger_tx.id, receipt_id=receipt.id)
        .execution_options(synchronize_session=False)
    )
    if payment_pos_invoice_id:
        await db.execute(
            update(POSInvoice)
            .where(POSInvoice.id == payment_pos_invoice_id)
            .values(status="PAID", receipt_number=receipt_num, paid_at=now, updated_at=now)
            .execution_options(synchronize_session=False)
        )

    db.add(
        PaymentAuditLog(
            payment_session_id=session_id,
            actor_id=authorizer_user_id,
            previous_state="AWAITING_AUTHORIZATION",
            new_state="SUCCEEDED",
            reason=f"{auth_reason} ({customer_name}). Receipt {receipt_num} issued.",
        )
    )
    db.add_all(
        [
            Notification(
                user_id=customer_id,
                title="Payment Authorized",
                message=f"Debited -₹{payment_amount_paise / 100.0:.2f} at {store_name} via FacePay. Receipt: {receipt_num}",
                type="payment",
            ),
            Notification(
                user_id=payment_merchant_id,
                title="Payment Received",
                message=f"Credited +₹{payment_amount_paise / 100.0:.2f} from {customer_name}. Receipt: {receipt_num}",
                type="payment",
            ),
        ]
    )

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        latest = await db.get(PaymentSession, session_id)
        if latest and latest.status == "SUCCEEDED" and clean_idem and latest.auth_idempotency_key == clean_idem:
            return await _build_payment_response(latest, db)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "DUPLICATE_SETTLEMENT_BLOCKED", "message": "Duplicate settlement prevented at ledger constraint."},
        )

    latest_settled = await db.get(PaymentSession, session_id)
    await db.refresh(latest_settled)
    evt_id = f"EVT-PAY-{uuid.uuid4().hex[:10].upper()}"
    pay_event = {
        "eventType": "payment.succeeded",
        "type": "PAYMENT_SUCCEEDED",
        "event_type": "PAYMENT_SUCCEEDED",
        "eventId": evt_id,
        "event_id": evt_id,
        "payment_id": session_id,
        "transactionId": ledger_tx.id,
        "transaction_id": ledger_tx.id,
        "orderId": payment_pos_invoice_id or session_id,
        "order_id": payment_pos_invoice_id or session_id,
        "customerId": customer_id,
        "customer_id": customer_id,
        "merchantId": payment_merchant_id,
        "merchant_id": payment_merchant_id,
        "amountMinor": payment_amount_paise,
        "amount_paise": payment_amount_paise,
        "amount": payment_amount_paise / 100.0,
        "amount_rupees": payment_amount_paise / 100.0,
        "receipt_number": receipt_num,
        "store_name": store_name,
        "pos_invoice_id": payment_pos_invoice_id,
        "status": "SUCCEEDED",
        "currency": "INR",
        "timestamp": now.isoformat(),
    }
    if customer_name and customer_name != "Customer":
        pay_event["customerName"] = customer_name
        pay_event["customer_name"] = customer_name
    await event_bus.publish("PAYMENT_SUCCEEDED", pay_event)
    return await _build_payment_response(latest_settled, db)


# ==============================================================================
# DemoMart Server Catalog & Persistent POS Invoice Endpoints
# ==============================================================================


@router.get("/pos/catalog", response_model=List[POSCatalogItemResponse])
async def get_pos_catalog(
    current_user: User = Depends(require_role(["store", "admin"])),
):
    """Return authoritative server-side DemoMart catalog with tax-inclusive integer paise pricing."""
    return [
        POSCatalogItemResponse(
            sku=item.sku,
            name=item.name,
            subtitle=item.subtitle,
            category=item.category,
            price_paise=item.price_paise,
            symbol=item.symbol,
        )
        for item in DEMOMART_CATALOG
    ]


@router.post("/pos/invoices", response_model=POSCheckoutCreateResponse)
async def create_pos_invoice_checkout(
    req: POSInvoiceCreateRequest,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Create a persistent DemoMart POS invoice from authoritative backend catalog prices
    and bind an immutable PaymentSession (AWAITING_SCAN) in a single transaction.
    """
    if settings.REAL_MONEY_PAYMENTS_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "REAL_MONEY_NOT_SUPPORTED",
                "message": "DemoMart POS only operates when REAL_MONEY_PAYMENTS_ENABLED is disabled.",
            },
        )

    device, store, owner = await _resolve_authorized_terminal(req.device_id, current_user, db)

    try:
        line_items, total_paise = calculate_pos_invoice_lines(
            [(entry.sku, entry.quantity) for entry in req.items]
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_INVOICE_ITEMS", "message": str(exc)},
        )

    if total_paise > settings.MAX_PAYMENT_PAISE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "AMOUNT_LIMIT_EXCEEDED",
                "message": f"Amount exceeds maximum per-transaction limit of ₹{settings.MAX_PAYMENT_PAISE / 100.0:.2f}",
            },
        )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.PAYMENT_AUTH_TIMEOUT_SECONDS)
    inv_id = f"INV-{uuid.uuid4().hex[:10].upper()}"
    raw_ref = (req.invoice_reference or "").strip()[:40]
    inv_ref = raw_ref or f"DM-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    session_id = f"PAY-{uuid.uuid4().hex[:10].upper()}"
    challenge_nonce = secrets.token_urlsafe(24)

    # Idempotent retry handling for existing invoice_reference
    if raw_ref:
        existing_row = (
            await db.execute(
                select(POSInvoice, Store.name)
                .outerjoin(Store, POSInvoice.store_id == Store.id)
                .where(POSInvoice.invoice_reference == raw_ref)
            )
        ).first()
        if existing_row:
            existing_inv, s_name = existing_row
            if existing_inv.merchant_user_id != owner.id or existing_inv.store_id != store.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"code": "FORBIDDEN", "message": "Invoice reference belongs to another store or merchant."},
                )
            if existing_inv.total_paise != total_paise:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"code": "INVOICE_AMOUNT_MISMATCH", "message": "Existing invoice reference total does not match requested cart total."},
                )
            # If linked payment session is still active and awaiting scan/authorization, return it idempotently
            if existing_inv.payment_session_id:
                existing_sess = await db.get(PaymentSession, existing_inv.payment_session_id)
                if existing_sess and existing_sess.status in ("CREATED", "AWAITING_SCAN", "AWAITING_AUTHORIZATION"):
                    if ensure_utc(existing_sess.expires_at) > now:
                        return POSCheckoutCreateResponse(
                            invoice=_to_pos_invoice_response(existing_inv, s_name),
                            payment_session=await _build_payment_response(existing_sess, db, include_challenge_nonce=True),
                        )

            # If closed (PAID, FAILED, CANCELLED, EXPIRED), generate a fresh, collision-resistant reference for the new checkout
            inv_ref = f"DM-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    invoice = POSInvoice(
        id=inv_id,
        invoice_reference=inv_ref,
        store_id=store.id,
        device_id=device.id,
        merchant_user_id=owner.id,
        payment_session_id=None,
        status="CHECKOUT_ACTIVE",
        currency="INR",
        subtotal_paise=total_paise,
        total_paise=total_paise,
        line_items=line_items,
        created_at=now,
        updated_at=now,
    )
    payment_session = PaymentSession(
        id=session_id,
        store_id=store.id,
        device_id=device.id,
        merchant_user_id=owner.id,
        customer_user_id=None,
        amount_paise=total_paise,
        status="AWAITING_SCAN",
        pos_invoice_id=inv_id,
        challenge_nonce=challenge_nonce,
        expires_at=expires_at,
        created_at=now,
        updated_at=now,
    )
    db.add(payment_session)
    db.add(invoice)
    await db.flush()
    invoice.payment_session_id = session_id

    db.add(
        PaymentAuditLog(
            payment_session_id=session_id,
            actor_id=current_user.id,
            previous_state="NONE",
            new_state="AWAITING_SCAN",
            reason=f"DemoMart invoice {inv_ref} created checkout for ₹{total_paise / 100.0:.2f}",
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="pos.invoice_created",
            resource_type="pos_invoice",
            resource_id=inv_id,
            details={
                "invoice_reference": inv_ref,
                "payment_session_id": session_id,
                "store_id": store.id,
                "device_id": device.id,
                "total_paise": total_paise,
                "item_count": sum(int(i["quantity"]) for i in line_items),
            },
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        # Safe collision recovery: retry with a fresh guaranteed unique invoice reference
        fresh_ref = f"DM-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"
        fresh_inv_id = f"INV-{uuid.uuid4().hex[:10].upper()}"
        fresh_sess_id = f"PAY-{uuid.uuid4().hex[:10].upper()}"
        fresh_invoice = POSInvoice(
            id=fresh_inv_id,
            invoice_reference=fresh_ref,
            store_id=store.id,
            device_id=device.id,
            merchant_user_id=owner.id,
            payment_session_id=None,
            status="CHECKOUT_ACTIVE",
            currency="INR",
            subtotal_paise=total_paise,
            total_paise=total_paise,
            line_items=line_items,
            created_at=now,
            updated_at=now,
        )
        fresh_session = PaymentSession(
            id=fresh_sess_id,
            store_id=store.id,
            device_id=device.id,
            merchant_user_id=owner.id,
            customer_user_id=None,
            amount_paise=total_paise,
            status="AWAITING_SCAN",
            pos_invoice_id=fresh_inv_id,
            challenge_nonce=secrets.token_urlsafe(24),
            expires_at=expires_at,
            created_at=now,
            updated_at=now,
        )
        db.add(fresh_session)
        db.add(fresh_invoice)
        await db.flush()
        fresh_invoice.payment_session_id = fresh_sess_id
        await db.commit()
        await db.refresh(fresh_invoice)
        await db.refresh(fresh_session)
        return POSCheckoutCreateResponse(
            invoice=_to_pos_invoice_response(fresh_invoice, store.name),
            payment_session=await _build_payment_response(fresh_session, db, include_challenge_nonce=True),
        )

    await db.refresh(invoice)
    await db.refresh(payment_session)
    return POSCheckoutCreateResponse(
        invoice=_to_pos_invoice_response(invoice, store.name),
        payment_session=await _build_payment_response(payment_session, db, include_challenge_nonce=True),
    )


@router.get("/pos/invoices", response_model=List[POSInvoiceResponse])
async def list_pos_invoices(
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """List persisted DemoMart POS invoices scoped strictly to the authenticated merchant store."""
    stmt = select(POSInvoice, Store.name).outerjoin(Store, POSInvoice.store_id == Store.id)
    if current_user.role != "admin":
        stmt = stmt.where(POSInvoice.merchant_user_id == current_user.id)
    stmt = stmt.order_by(POSInvoice.created_at.desc()).limit(50)
    rows = (await db.execute(stmt)).all()
    return [_to_pos_invoice_response(inv, sname) for inv, sname in rows]


@router.get("/pos/invoices/{invoice_id}", response_model=POSInvoiceResponse)
async def get_pos_invoice(
    invoice_id: str,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    row = (
        await db.execute(
            select(POSInvoice, Store.name)
            .outerjoin(Store, POSInvoice.store_id == Store.id)
            .where(POSInvoice.id == invoice_id)
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "POS invoice not found"})
    inv, sname = row
    if current_user.role != "admin" and inv.merchant_user_id != current_user.id:
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Access denied to invoice"})
    return _to_pos_invoice_response(inv, sname)


# ==============================================================================
# Core Merchant Payment Session Creation, Biometric Scan, Consent & Settlement
# ==============================================================================


@router.post("/payments", response_model=PaymentSessionResponse)
@router.post("", response_model=PaymentSessionResponse)
async def create_payment_session(
    req: PaymentCreateRequest,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Merchant action: create an immutable FacePay payment session bound strictly to
    an active terminal & store owned by the merchant. Customer identity is never passed here.
    """
    if req.amount_paise <= 0:
        raise HTTPException(status_code=400, detail={"code": "INVALID_AMOUNT", "message": "Payment amount must be greater than zero"})
    if req.amount_paise > settings.MAX_PAYMENT_PAISE:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "AMOUNT_LIMIT_EXCEEDED",
                "message": f"Amount exceeds maximum per-transaction limit of ₹{settings.MAX_PAYMENT_PAISE / 100.0:.2f}",
            },
        )

    device, store, owner = await _resolve_authorized_terminal(req.device_id, current_user, db)
    effective_amount_paise = req.amount_paise
    linked_invoice: Optional[POSInvoice] = None
    if req.pos_invoice_id:
        linked_invoice = await db.get(POSInvoice, req.pos_invoice_id)
        if not linked_invoice:
            raise HTTPException(status_code=404, detail={"code": "INVOICE_NOT_FOUND", "message": "POS invoice not found"})
        if linked_invoice.store_id != store.id or linked_invoice.merchant_user_id != owner.id:
            raise HTTPException(status_code=403, detail={"code": "UNAUTHORIZED_INVOICE", "message": "POS invoice belongs to a different store"})
        if linked_invoice.payment_session_id is not None or linked_invoice.status != "OPEN":
            raise HTTPException(status_code=409, detail={"code": "INVOICE_ALREADY_BOUND", "message": "POS invoice already has a payment session"})
        if linked_invoice.total_paise != req.amount_paise:
            raise HTTPException(status_code=400, detail={"code": "INVOICE_AMOUNT_MISMATCH", "message": "Session amount must match server invoice total"})
        effective_amount_paise = linked_invoice.total_paise

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=settings.PAYMENT_AUTH_TIMEOUT_SECONDS)

    session_id = f"PAY-{uuid.uuid4().hex[:10].upper()}"
    challenge_nonce = secrets.token_urlsafe(24)
    payment_session = PaymentSession(
        id=session_id,
        store_id=store.id,
        device_id=device.id,
        merchant_user_id=owner.id,
        customer_user_id=None,
        amount_paise=effective_amount_paise,
        status="AWAITING_SCAN",
        pos_invoice_id=linked_invoice.id if linked_invoice else None,
        challenge_nonce=challenge_nonce,
        expires_at=expires_at,
        created_at=now,
        updated_at=now,
    )
    db.add(payment_session)
    if linked_invoice:
        linked_invoice.payment_session_id = session_id
        linked_invoice.status = "CHECKOUT_ACTIVE"
        linked_invoice.updated_at = now

    db.add(
        PaymentAuditLog(
            payment_session_id=session_id,
            actor_id=current_user.id,
            previous_state="NONE",
            new_state="AWAITING_SCAN",
            reason=f"Merchant initiated checkout for ₹{effective_amount_paise / 100.0:.2f} on {device.id}",
        )
    )
    await db.commit()
    await db.refresh(payment_session)

    return await _build_payment_response(payment_session, db, include_challenge_nonce=True)


@router.post("/payments/{session_id}/scan", response_model=PaymentSessionResponse)
@router.post("/{session_id}/scan", response_model=PaymentSessionResponse)
async def scan_customer_face(
    session_id: str,
    req: PaymentScanRequest,
    request: Request,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Biometric identification + PAD pipeline for an owning merchant's active checkout session.
    Strictly enforces single-use challenge_nonce, anti-replay, live PAD, active template/eligibility,
    and balance check. Identification NEVER debits funds; valid matches stop at AWAITING_AUTHORIZATION.
    """
    rate_limiter.check("merchant_scan", client_identifier(request, current_user.id), settings.RATE_LIMIT_SCAN_PER_MIN, 60)
    actor_id = current_user.id
    actor_role = current_user.role

    payment = (
        await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))
    ).scalar_one_or_none()
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    device = await db.get(Device, payment.device_id)
    store_name_safe = store.name if store else "Retail Merchant"
    if current_user.role == "store":
        if payment.merchant_user_id != current_user.id or not store or store.owner_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "Not authorized to scan for another merchant's payment session."},
            )
    if not store or (store.status or "").lower() != "active" or not device or (device.status or "").lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "TERMINAL_UNAVAILABLE", "message": "Merchant store or terminal device is inactive."},
        )

    if payment.status == "SUCCEEDED":
        return await _build_payment_response(payment, db, include_challenge_nonce=False)
    if payment.status == "AWAITING_AUTHORIZATION":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "SESSION_ALREADY_MATCHED", "message": "Customer identity already matched; awaiting customer approval."},
        )

    retryable_failed = (
        payment.status == "FAILED"
        and bool(payment.failure_reason)
        and any(code in (payment.failure_reason or "") for code in SCAN_RETRYABLE_REASONS)
    )
    if payment.status not in ("CREATED", "AWAITING_SCAN") and not retryable_failed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_SCAN_STATE", "message": f"Cannot scan in session status '{payment.status}'."},
        )

    now = datetime.now(timezone.utc)
    if ensure_utc(payment.expires_at) < now:
        payment.status = "EXPIRED"
        payment.failure_reason = "Payment session timed out before scan"
        payment.challenge_nonce = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=False)

    # Mandatory single-use challenge nonce validation BEFORE processing frames
    provided_nonce = (req.challenge_nonce or "").strip()
    expected_nonce = (payment.challenge_nonce or "").strip()
    if not provided_nonce or not expected_nonce or not secrets.compare_digest(provided_nonce, expected_nonce):
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=current_user.id,
                previous_state=payment.status,
                new_state=payment.status,
                reason="Rejected scan: missing, reused, or invalid single-use security challenge_nonce.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "INVALID_CHALLENGE_NONCE",
                "message": "Missing, expired, or invalid security challenge nonce. Replay rejected.",
            },
        )

    source_str = str(getattr(req.capture, "source", "") or "")
    source_lower = source_str.strip().lower()
    if settings.ENV.strip().lower() == "production" and ("fixture" in source_lower or "dataset" in source_lower):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "FIXTURE_CAPTURE_FORBIDDEN",
                "message": "Synthetic or dataset capture sources are forbidden in production checkout.",
            },
        )

    if not req.capture.image:
        raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Missing face image payload"})

    img = ml_adapter.decode_base64_image(req.capture.image)
    if img is None:
        raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Invalid image encoding"})

    # Atomically consume single-use challenge_nonce BEFORE slow ML inference so concurrent
    # scans cannot race with the same nonce under either PostgreSQL or SQLite.
    await _begin_serialized_sqlite_if_needed(db)
    claim_stmt = (
        update(PaymentSession)
        .where(
            PaymentSession.id == session_id,
            PaymentSession.challenge_nonce == expected_nonce,
            PaymentSession.status.in_(["CREATED", "AWAITING_SCAN", "FAILED"]),
        )
        .values(challenge_nonce=None, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if (await db.execute(claim_stmt)).rowcount != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "INVALID_CHALLENGE_NONCE",
                "message": "Security challenge nonce was already consumed by a concurrent scan.",
            },
        )
    await db.commit()

    # Reload cleanly after atomic claim commit
    payment = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one()

    def _next_retry_nonce() -> str:
        nonce = secrets.token_urlsafe(24)
        payment.challenge_nonce = nonce
        return nonce

    # Anti-Replay: reject identical frame byte re-submission
    raw_img_bytes = req.capture.image.encode("utf-8")
    img_hash = hashlib.sha256(raw_img_bytes).hexdigest()
    if payment.capture_hash and secrets.compare_digest(payment.capture_hash, img_hash):
        payment.status = "FAILED"
        payment.failure_reason = "REPLAY_ATTACK_DETECTED: Replay of previous biometric frame rejected."
        payment.liveness_status = "SPOOF_DETECTED"
        payment.attack_type = "VIDEO_REPLAY"
        payment.liveness_score = 0.0
        _next_retry_nonce()
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_SCAN",
                new_state="FAILED",
                reason="Security alert: Identical biometric frame re-submitted (VIDEO_REPLAY). Zero debit.",
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=True)

    payment.capture_hash = img_hash

    if req.auxiliary_captures:
        aux_imgs = [img]
        aux_hashes = {img_hash}
        for aux in req.auxiliary_captures:
            aux_src = str(getattr(aux, "source", "") or "")
            if settings.ENV.strip().lower() == "production" and (
                "fixture" in aux_src.lower() or "dataset" in aux_src.lower()
            ):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"code": "FIXTURE_CAPTURE_FORBIDDEN", "message": "Synthetic capture sources are forbidden in production."},
                )
            if not aux.image:
                continue
            aux_hash = hashlib.sha256(aux.image.encode("utf-8")).hexdigest()
            if aux_hash in aux_hashes or (payment.capture_hash and secrets.compare_digest(payment.capture_hash, aux_hash)):
                payment.status = "FAILED"
                payment.failure_reason = "REPLAY_ATTACK_DETECTED: Duplicate frame bytes submitted across scan burst."
                payment.liveness_status = "SPOOF_DETECTED"
                payment.attack_type = "VIDEO_REPLAY"
                payment.liveness_score = 0.0
                _next_retry_nonce()
                db.add(
                    PaymentAuditLog(
                        payment_session_id=payment.id,
                        actor_id=actor_id,
                        previous_state="AWAITING_SCAN",
                        new_state="FAILED",
                        reason="Security alert: Duplicate frame bytes in scan burst rejected (VIDEO_REPLAY). Zero debit.",
                    )
                )
                await db.commit()
                return await _build_payment_response(payment, db, include_challenge_nonce=True)
            aux_img = ml_adapter.decode_base64_image(aux.image)
            if aux_img is None:
                raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Invalid base64 image in auxiliary captures."})
            det_aux = ml_adapter.detector.detect(aux_img)
            if det_aux.count == 1:
                aux_live, aux_stat, aux_atk, aux_score, aux_reasons, _ = ml_adapter.evaluate_liveness(
                    aux_img, face_box=det_aux.faces[0].box
                )
                if not aux_live:
                    payment.status = "FAILED"
                    payment.liveness_status = "SPOOF_DETECTED" if aux_stat == "SPOOF" else aux_stat
                    payment.attack_type = aux_atk
                    payment.liveness_score = float(aux_score)
                    payment.failure_reason = (
                        f"SPOOF_DETECTED: Presentation attack ({aux_atk}) detected in live scan burst."
                        if aux_stat == "SPOOF"
                        else f"LIVENESS_INCONCLUSIVE: {aux_reasons[0] if aux_reasons else 'Auxiliary frame failed liveness check.'}"
                    )
                    _next_retry_nonce()
                    await db.commit()
                    return await _build_payment_response(payment, db, include_challenge_nonce=True)
            aux_imgs.append(aux_img)
            aux_hashes.add(aux_hash)

        if len(aux_imgs) >= 2:
            if ml_adapter.measure_structural_frame_motion(aux_imgs) < 0.45:
                payment.status = "FAILED"
                payment.failure_reason = "STATIC_OR_REPLAY_REJECTED: No natural camera motion detected between scan frames. Static photos are rejected."
                payment.liveness_status = "SPOOF_DETECTED"
                payment.attack_type = "STATIC_PHOTO"
                payment.liveness_score = 0.0
                _next_retry_nonce()
                db.add(
                    PaymentAuditLog(
                        payment_session_id=payment.id,
                        actor_id=actor_id,
                        previous_state="AWAITING_SCAN",
                        new_state="FAILED",
                        reason="Security alert: Zero inter-frame motion across scan burst (STATIC_PHOTO). Zero debit.",
                    )
                )
                await db.commit()
                return await _build_payment_response(payment, db, include_challenge_nonce=True)

    # Load enrolled FacePay customer templates (Active + ReviewRequired for explicit unvalidated failure)
    stmt = (
        select(BiometricTemplate, User)
        .join(User, BiometricTemplate.user_id == User.id)
        .where(BiometricTemplate.status.in_(["Active", "ReviewRequired"]), User.status == "active")
    )
    rows = (await db.execute(stmt)).all()
    enrolled_data = [
        {
            "template_id": tmpl.id,
            "user_id": tmpl.user_id,
            "username": u.name,
            "encrypted_template": tmpl.template_data,
            "template_status": tmpl.status,
            "model_version": getattr(tmpl, "model_version", "insightface_buffalo_s_mbf_v1"),
            "preprocessing_version": getattr(tmpl, "preprocessing_version", "insightface_5pt_align_112_v1"),
        }
        for tmpl, u in rows
    ]

    req_input_mode = getattr(req.capture, "input_mode", None)
    input_mode = f"{req_input_mode or ''} {source_str}".strip() or "RAW_RGB"

    match_outcome = ml_adapter.identify(
        query_image=img,
        enrolled_templates=enrolled_data,
        threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
        input_mode=input_mode,
    )

    log_id = f"ID-{uuid.uuid4().hex[:10].upper()}"
    status_str = "Matched" if match_outcome.get("status") in ["MATCH", "MATCHED"] else "Unknown"
    ident_log = IdentificationLog(
        id=log_id,
        user_id=match_outcome.get("matched_user_id"),
        store_id=payment.store_id,
        device_id=payment.device_id,
        match_score=match_outcome.get("similarity_score", 0.0),
        status=status_str,
        sample_id=req.capture.sampleId,
        capture_source=req.capture.source,
        capture_time=now,
    )
    db.add(ident_log)
    payment.identification_log_id = log_id

    match_status = match_outcome.get("status")
    attack_type = match_outcome.get("attack_type", "NONE")
    liveness_score = match_outcome.get("liveness_score", 0.0)
    liveness_status = match_outcome.get("liveness_status", "UNKNOWN")

    payment.liveness_status = liveness_status
    payment.liveness_score = liveness_score
    payment.attack_type = attack_type

    if match_status not in ["MATCH", "MATCHED"]:
        payment.status = "FAILED"
        if match_status in ["SPOOF", "SPOOF_DETECTED"]:
            failure_reason = f"SPOOF_DETECTED: Physical live face required ({attack_type}). Printed photos and screen displays are prohibited."
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=actor_id,
                    previous_state="AWAITING_SCAN",
                    new_state="FAILED",
                    reason=f"Presentation attack ({attack_type}) detected (liveness={liveness_score:.3f}). Zero debit.",
                )
            )
        elif match_status in ["INCONCLUSIVE", "LIVENESS_INCONCLUSIVE"]:
            failure_reason = "LIVENESS_INCONCLUSIVE: Optical reflection inconclusive. Please adjust lighting and face the camera directly."
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=actor_id,
                    previous_state="AWAITING_SCAN",
                    new_state="FAILED",
                    reason="Liveness inconclusive. Zero debit.",
                )
            )
        elif match_status in ["MODEL_UNAVAILABLE", "LIVENESS_UNAVAILABLE"]:
            failure_reason = "LIVENESS_UNAVAILABLE: Presentation-attack detection model unavailable. Authorization declined."
        elif match_status == "UNVALIDATED_BIOMETRIC":
            failure_reason = "UNVALIDATED_BIOMETRIC: Account biometric enrollment is pending administrative review. Face payments are disabled."
        elif match_status == "VERSION_MISMATCH":
            failure_reason = "VERSION_MISMATCH: Face template version incompatible with engine"
        elif match_status in ["NO_FACE_DETECTED", "NO_FACE"]:
            failure_reason = "NO_FACE: Position face within camera guide."
        elif match_status == "MULTIPLE_FACES":
            failure_reason = "MULTIPLE_FACES: Multiple faces detected. Only one user may scan."
        elif match_status in ["POOR_QUALITY", "FACE_TOO_FAR"]:
            failure_reason = f"POOR_QUALITY: {match_outcome.get('message', 'Face quality check failed. Hold steady.')}"
        elif match_status in ["INVALID_FACE_POSE", "EXTREME_YAW", "EXTREME_PITCH"]:
            failure_reason = f"POOR_QUALITY: {match_outcome.get('message', 'Face the camera directly.')}"
        elif match_status == "AMBIGUOUS_MATCH":
            failure_reason = f"UNKNOWN_USER: {match_outcome.get('message', 'Ambiguous face candidate separation')}"
        else:
            failure_reason = "UNKNOWN_USER: Face not recognized or confidence below threshold"

        payment.failure_reason = failure_reason
        retryable = any(code in failure_reason for code in SCAN_RETRYABLE_REASONS)
        if retryable:
            _next_retry_nonce()
        else:
            await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=retryable)

    # Matched Customer Eligibility & Wallet Precheck
    customer_id = match_outcome["matched_user_id"]
    customer_name = match_outcome.get("matched_username", "Customer")
    customer_user = await db.get(User, customer_id)
    active_tmpl = (
        await db.execute(
            select(BiometricTemplate.id)
            .where(BiometricTemplate.user_id == customer_id, BiometricTemplate.status == "Active")
            .limit(1)
        )
    ).scalar_one_or_none()

    if (
        not customer_user
        or customer_user.status != "active"
        or not bool(getattr(customer_user, "payment_eligible", False))
        or not active_tmpl
    ):
        payment.status = "FAILED"
        payment.failure_reason = "UNVALIDATED_BIOMETRIC: Customer biometric enrollment is awaiting supervised verification. Face payments are disabled."
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_SCAN",
                new_state="FAILED",
                reason="Blocked payment: customer account not payment-eligible or lacking active template. Zero debit.",
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=False)

    customer_wallet = await _ensure_wallet_for_user(customer_id, "customer", db)
    if (customer_wallet.status or "").lower() != "active":
        payment.status = "FAILED"
        payment.failure_reason = "WALLET_INACTIVE: Customer wallet is frozen or closed."
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=False)

    if customer_wallet.balance_paise < payment.amount_paise:
        payment.status = "FAILED"
        payment.customer_user_id = customer_id
        payment.failure_reason = (
            f"INSUFFICIENT_FUNDS: Available balance ₹{customer_wallet.balance_paise / 100.0:.2f} "
            f"is less than ₹{payment.amount_paise / 100.0:.2f}"
        )
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_SCAN",
                new_state="FAILED",
                reason=payment.failure_reason,
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db, include_challenge_nonce=False)

    # Decouple identification from payment and from active liveness:
    # A single-frame match NEVER declares LIVE ("Live Human"); randomized active liveness
    # gesture verification is strictly required before payment authorization.
    payment.status = "AWAITING_AUTHORIZATION"
    payment.customer_user_id = customer_id
    payment.failure_reason = None
    payment.liveness_status = "PENDING_ACTIVE_LIVENESS"
    payment.liveness_score = match_outcome.get("liveness_score", 0.0)
    payment.attack_type = "NONE"
    payment.capture_auth_token = secrets.token_urlsafe(32)
    payment.auth_token_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=180))

    has_consent, has_opt_out = await _resolve_express_consent_state(customer_user, db)
    express_allowed, express_reason, express_cap = _resolve_express_eligibility(
        payment,
        customer_user,
        has_consent=has_consent,
        has_explicit_opt_out=has_opt_out,
    )
    payment.express_challenge_type = secrets.choice(EXPRESS_CHALLENGE_TYPES)
    payment.express_challenge_nonce = secrets.token_urlsafe(24)
    payment.express_challenge_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=60))
    payment.express_baseline_pose = match_outcome.get("geometry") or {}

    payment.updated_at = now

    db.add(
        PaymentAuditLog(
            payment_session_id=payment.id,
            actor_id=customer_id,
            previous_state="AWAITING_SCAN",
            new_state="AWAITING_AUTHORIZATION",
            reason=(
                f"Identity and passive PAD matched ({customer_name}, score {match_outcome['similarity_score']:.2f}). "
                f"Issued randomized active liveness challenge ({payment.express_challenge_type}); "
                + (
                    f"Express eligible (cap ₹{express_cap / 100.0:.2f})."
                    if express_allowed
                    else (
                        "Express consent required before gesture payment."
                        if express_reason == "EXPRESS_CONSENT_REQUIRED"
                        else f"Active liveness + customer confirmation required ({express_reason})."
                    )
                )
            ),
        )
    )
    await db.commit()
    await db.refresh(payment)

    await event_bus.publish(
        "PAYMENT_APPROVAL_REQUESTED",
        {
            "payment_id": payment.id,
            "customer_id": customer_id,
            "merchant_id": payment.merchant_user_id,
            "store_id": payment.store_id,
            "store_name": store_name_safe,
            "amount_paise": payment.amount_paise,
            "amount_rupees": payment.amount_paise / 100.0,
            "pos_invoice_id": payment.pos_invoice_id,
            "express_eligible": express_allowed,
            "liveness_status": payment.liveness_status,
            "expires_at": ensure_utc(payment.expires_at).isoformat(),
        },
    )

    recog_evt_id = f"EVT-REC-{uuid.uuid4().hex[:10].upper()}"
    recog_payload = {
        "eventType": "customer.recognized",
        "type": "CUSTOMER_RECOGNIZED",
        "event_type": "CUSTOMER_RECOGNIZED",
        "eventId": recog_evt_id,
        "event_id": recog_evt_id,
        "sessionId": payment.id,
        "session_id": payment.id,
        "merchantId": payment.merchant_user_id,
        "merchant_id": payment.merchant_user_id,
        "customerId": customer_id,
        "customer_id": customer_id,
        "timestamp": now.isoformat(),
    }
    if customer_name and customer_name != "Customer":
        recog_payload["customerName"] = customer_name
        recog_payload["customer_name"] = customer_name
    await event_bus.publish("CUSTOMER_RECOGNIZED", recog_payload)

    return await _build_payment_response(
        payment,
        db,
        include_challenge_nonce=False,
        include_express_challenge=express_allowed,
        include_liveness_challenge=True,
    )


@router.post("/payments/{session_id}/verify-liveness", response_model=PaymentSessionResponse)
async def verify_payment_liveness(
    session_id: str,
    req: LivenessVerifyRequest,
    request: Request,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Separate active liveness verification step (does NOT authorize or debit wallet):
    Validates >= 2 fresh frames against randomized head movement, MiniFASNet PAD (>= BIOMETRIC_PAD_THRESHOLD),
    temporal pixel motion, and customer identity continuity before unlocking customer authorization.
    """
    rate_limiter.check("merchant_liveness", client_identifier(request, current_user.id), settings.RATE_LIMIT_SCAN_PER_MIN, 60)
    actor_id = current_user.id
    actor_role = current_user.role
    now = datetime.now(timezone.utc)

    payment = await db.get(PaymentSession, session_id)
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    if actor_role != "admin" and (not store or store.owner_id != actor_id or payment.merchant_user_id != actor_id):
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Not authorized for this payment session."})

    if payment.status == "SUCCEEDED" or payment.liveness_status == "LIVE":
        return await _build_payment_response(payment, db)

    if ensure_utc(payment.expires_at) <= now:
        payment.status = "EXPIRED"
        payment.failure_reason = "Payment session timed out before active liveness verification."
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        return await _build_payment_response(payment, db)

    if payment.status != "AWAITING_AUTHORIZATION" or not payment.customer_user_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "INVALID_SESSION_STATE", "message": "Active liveness requires a matched session in AWAITING_AUTHORIZATION."},
        )

    if (
        not payment.express_challenge_nonce
        or not payment.express_challenge_type
        or not payment.express_challenge_expires_at
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "INVALID_LIVENESS_CHALLENGE", "message": "No active liveness challenge exists for this session."},
        )

    if ensure_utc(payment.express_challenge_expires_at) <= now:
        payment.express_challenge_type = secrets.choice(EXPRESS_CHALLENGE_TYPES)
        payment.express_challenge_nonce = secrets.token_urlsafe(24)
        payment.express_challenge_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=60))
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "LIVENESS_CHALLENGE_EXPIRED", "message": "Active liveness challenge expired; a fresh challenge was issued."},
        )

    expected_proof = compute_express_challenge_proof(payment)
    provided_proof = (req.liveness_challenge_nonce or "").strip()
    if not provided_proof or not secrets.compare_digest(provided_proof, expected_proof):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "INVALID_LIVENESS_CHALLENGE", "message": "Missing or invalid active liveness challenge proof."},
        )

    cust_id_val = payment.customer_user_id
    customer_user = await db.get(User, cust_id_val)
    tmpl = (
        await db.execute(
            select(BiometricTemplate)
            .where(BiometricTemplate.user_id == cust_id_val, BiometricTemplate.status == "Active")
            .order_by(BiometricTemplate.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not customer_user or customer_user.status != "active" or not bool(customer_user.payment_eligible) or not tmpl:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE", "message": "Customer biometric payment eligibility is inactive."},
        )

    enrolled_template_dict = {
        "template_id": tmpl.id,
        "user_id": tmpl.user_id,
        "username": customer_user.name,
        "encrypted_template": tmpl.template_data,
    }

    decoded_frames = []
    frame_hashes = []
    source_parts = []
    req_input_modes = []
    for cap in req.captures:
        source_str = str(getattr(cap, "source", "") or "")
        if settings.ENV.strip().lower() == "production" and (
            "fixture" in source_str.lower() or "dataset" in source_str.lower()
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FIXTURE_CAPTURE_FORBIDDEN", "message": "Synthetic capture sources are forbidden in production."},
            )
        if not cap.image:
            raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Liveness frame missing image data."})
        img = ml_adapter.decode_base64_image(cap.image)
        if img is None:
            raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Invalid base64 liveness image."})
        decoded_frames.append(img)
        frame_hashes.append(hashlib.sha256(cap.image.encode("utf-8")).hexdigest())
        if source_str:
            source_parts.append(source_str)
        cap_mode = getattr(cap, "input_mode", None)
        if cap_mode:
            req_input_modes.append(str(cap_mode))

    if len(set(frame_hashes)) != len(frame_hashes) or (
        payment.capture_hash and any(secrets.compare_digest(payment.capture_hash, fh) for fh in frame_hashes)
    ):
        payment.status = "FAILED"
        payment.failure_reason = "REPLAY_ATTACK_DETECTED: Static or replayed frame rejected during active liveness."
        payment.liveness_status = "SPOOF_DETECTED"
        payment.attack_type = "VIDEO_REPLAY"
        payment.liveness_score = 0.0
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="FAILED",
                reason="Security alert: Duplicate or replayed frame bytes rejected during active liveness. Zero debit.",
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db)

    expected_seed = payment.express_challenge_nonce
    expected_type = payment.express_challenge_type
    expected_baseline = payment.express_baseline_pose
    expected_exp = ensure_utc(payment.express_challenge_expires_at)

    await _begin_serialized_sqlite_if_needed(db)
    claim_stmt = (
        update(PaymentSession)
        .where(
            PaymentSession.id == session_id,
            PaymentSession.status == "AWAITING_AUTHORIZATION",
            PaymentSession.express_challenge_nonce == expected_seed,
        )
        .values(express_challenge_nonce=None, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if (await db.execute(claim_stmt)).rowcount != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "INVALID_LIVENESS_CHALLENGE", "message": "Liveness challenge was already consumed concurrently."},
        )
    await db.commit()

    payment = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one()
    input_mode = f"{' '.join(req_input_modes)} {' '.join(source_parts)}".strip() or "RAW_RGB"

    try:
        verify_res = ml_adapter.verify_express_consent_sequence(
            frames=decoded_frames,
            challenge_type=expected_type,
            baseline_pose=expected_baseline,
            enrolled_template=enrolled_template_dict,
            match_threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
            input_mode=input_mode,
        )
    except Exception:
        verify_res = {
            "verified": False,
            "status": "EXPRESS_POSE_UNAVAILABLE",
            "message": "Facial pose orientation could not be calculated reliably. Keep your face centered and retry.",
        }

    if not verify_res.get("verified"):
        v_status = str(verify_res.get("status") or "LIVENESS_FAILED")
        v_msg = str(verify_res.get("message") or "Active live-human verification failed.")
        is_hard_spoof = v_status in ("SPOOF", "SPOOF_DETECTED", "STATIC_OR_REPLAY_REJECTED", "MODEL_UNAVAILABLE", "LIVENESS_UNAVAILABLE", "INCONCLUSIVE", "LIVENESS_INCONCLUSIVE")
        payment.capture_hash = frame_hashes[-1]
        payment.attack_type = str(verify_res.get("attack_type") or ("STATIC_PHOTO" if v_status == "STATIC_OR_REPLAY_REJECTED" else "NONE"))
        if verify_res.get("liveness_score") is not None:
            payment.liveness_score = float(verify_res["liveness_score"])

        if is_hard_spoof:
            payment.status = "FAILED"
            payment.liveness_status = "SPOOF_DETECTED" if v_status in ("SPOOF", "SPOOF_DETECTED", "STATIC_OR_REPLAY_REJECTED") else v_status
            payment.failure_reason = f"{v_status}: {v_msg}"
            payment.capture_auth_token = None
            payment.auth_token_expires_at = None
            payment.express_challenge_nonce = None
            payment.express_challenge_type = None
            payment.express_challenge_expires_at = None
            await _sync_linked_pos_invoice_status(payment, "FAILED", db)
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=actor_id,
                    previous_state="AWAITING_AUTHORIZATION",
                    new_state="FAILED",
                    reason=f"Blocked spoof/static presentation during active liveness ({v_status}): {v_msg}. Zero debit.",
                )
            )
            await db.commit()
            return await _build_payment_response(payment, db)

        # Transient movement/pose/framing prompt -> keep session AWAITING_AUTHORIZATION with PENDING_ACTIVE_LIVENESS & rotated nonce
        payment.liveness_status = "PENDING_ACTIVE_LIVENESS"
        payment.failure_reason = f"{v_status}: {v_msg}"
        payment.express_challenge_type = expected_type
        payment.express_challenge_nonce = secrets.token_urlsafe(24)
        payment.express_challenge_expires_at = expected_exp
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=cust_id_val,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="AWAITING_AUTHORIZATION",
                reason=f"Active liveness gesture pending ({v_status}, {expected_type}). Zero debit.",
            )
        )
        await db.commit()
        await db.refresh(payment)
        return await _build_payment_response(payment, db, include_liveness_challenge=True)

    customer_user = await db.get(User, cust_id_val)
    has_consent, has_opt_out = await _resolve_express_consent_state(customer_user, db)
    express_allowed, _, _ = _resolve_express_eligibility(
        payment,
        customer_user,
        has_consent=has_consent,
        has_explicit_opt_out=has_opt_out,
    )

    payment.capture_hash = frame_hashes[-1]
    payment.liveness_status = "LIVE"
    payment.liveness_score = float(verify_res.get("liveness_score", 1.0))
    payment.attack_type = "NONE"
    payment.failure_reason = None
    if express_allowed:
        payment.express_challenge_type = secrets.choice(EXPRESS_CHALLENGE_TYPES)
        payment.express_challenge_nonce = secrets.token_urlsafe(24)
        payment.express_challenge_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=60))
    else:
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
    payment.capture_auth_token = secrets.token_urlsafe(32)
    payment.auth_token_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=180))
    payment.updated_at = now
    db.add(
        PaymentAuditLog(
            payment_session_id=payment.id,
            actor_id=cust_id_val,
            previous_state="AWAITING_AUTHORIZATION",
            new_state="AWAITING_AUTHORIZATION",
            reason=(
                f"Active randomized liveness verified ({expected_type}, "
                f"liveness={payment.liveness_score:.2f}, metrics={verify_res.get('metrics', {})}). "
                f"Awaiting genuine customer consent."
            ),
        )
    )
    await db.commit()
    await db.refresh(payment)
    return await _build_payment_response(payment, db, include_express_challenge=express_allowed)


@router.get("/payments/{session_id}/approval-challenge", response_model=PendingApprovalItem)
async def get_customer_approval_challenge(
    session_id: str,
    rotate: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Customer-only endpoint returning the customer's single-use HMAC approval token for a
    matched AWAITING_AUTHORIZATION payment session. Merchants and other customers are denied (403).
    """
    payment = await db.get(PaymentSession, session_id)
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    if not payment.customer_user_id or current_user.id != payment.customer_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "CUSTOMER_AUTHORIZATION_REQUIRED",
                "message": "Only the matched authenticated customer may retrieve this approval challenge.",
            },
        )

    now = datetime.now(timezone.utc)
    if ensure_utc(payment.expires_at) <= now:
        payment.status = "EXPIRED"
        payment.failure_reason = "Payment session expired before customer approval"
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PAYMENT_SESSION_EXPIRED", "message": "Payment session expired."},
        )

    if payment.status != "AWAITING_AUTHORIZATION":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SESSION_NOT_AWAITING_AUTHORIZATION",
                "message": f"Payment session is in status '{payment.status}'.",
            },
        )

    if (
        payment.liveness_status != "LIVE"
        or float(payment.liveness_score or 0.0) < float(settings.BIOMETRIC_PAD_THRESHOLD)
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "LIVENESS_INCOMPLETE",
                "message": "Active live-human liveness verification must be completed before accessing customer approval challenge.",
            },
        )

    store = await db.get(Store, payment.store_id)
    proof, token_exp = await ensure_customer_approval_challenge(payment, db, rotate=rotate)
    return PendingApprovalItem(
        session_id=payment.id,
        store_id=payment.store_id,
        store_name=store.name if store else "Retail Merchant",
        merchant_user_id=payment.merchant_user_id,
        device_id=payment.device_id,
        amount_paise=payment.amount_paise,
        amount_rupees=payment.amount_paise / 100.0,
        status=payment.status,
        pos_invoice_id=payment.pos_invoice_id,
        capture_auth_token=proof,
        liveness_status=payment.liveness_status,
        liveness_score=payment.liveness_score,
        token_expires_at=token_exp.isoformat(),
        expires_at=ensure_utc(payment.expires_at).isoformat(),
        created_at=ensure_utc(payment.created_at).isoformat(),
    )


@router.post("/payments/{session_id}/authorize", response_model=PaymentSessionResponse)
@router.post("/{session_id}/authorize", response_model=PaymentSessionResponse)
async def authorize_payment_by_customer(
    session_id: str,
    req: PaymentAuthorizeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Genuine customer-authenticated payment authorization/decline endpoint.
    Requires:
    - Authenticated FacePay session matching payment.customer_user_id (merchants/other customers are rejected 403),
    - Single-use unexpired HMAC approval challenge (capture_auth_token),
    - Bound amount/merchant verification when provided.
    """
    authorizer_id = current_user.id
    authorizer_role = current_user.role

    payment = await db.get(PaymentSession, session_id)
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    if not payment.customer_user_id:
        raise HTTPException(status_code=400, detail={"code": "NO_CUSTOMER_MATCHED", "message": "No customer matched on this payment session."})

    if authorizer_id != payment.customer_user_id:
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=authorizer_id,
                previous_state=payment.status,
                new_state=payment.status,
                reason=f"Blocked unauthorized /authorize caller role={authorizer_role} id={authorizer_id}.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "CUSTOMER_AUTHORIZATION_REQUIRED",
                "message": "Customer session authentication is required. A merchant cannot authorize on a customer's behalf.",
            },
        )

    if not req.confirmed:
        if req.expected_amount_paise is not None and req.expected_amount_paise != payment.amount_paise:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "AMOUNT_MISMATCH", "message": "Decline amount does not match payment session."},
            )
        if req.expected_merchant_id is not None and req.expected_merchant_id != payment.merchant_user_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "MERCHANT_MISMATCH", "message": "Decline merchant ID does not match payment session."},
            )
        if req.expected_store_id is not None and req.expected_store_id != payment.store_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "STORE_MISMATCH", "message": "Decline store ID does not match payment session."},
            )
        # If token provided on decline, ensure it is valid; allow authenticated customer decline from their own device.
        if req.capture_auth_token and payment.capture_auth_token:
            expected_proof = compute_customer_approval_proof(payment)
            if not secrets.compare_digest(req.capture_auth_token, expected_proof):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"code": "INVALID_APPROVAL_CHALLENGE", "message": "Invalid approval token for decline."},
                )
        await _begin_serialized_sqlite_if_needed(db)
        locked = (await db.execute(_select_session_stmt(session_id, db, for_update=True))).scalar_one_or_none()
        if not locked:
            await db.rollback()
            raise HTTPException(status_code=404, detail="Payment session not found")
        return await _decline_payment_session(
            locked,
            authorizer_id,
            "Customer explicitly declined checkout authorization",
            db,
        )

    return await _settle_payment_atomically(
        session_id=session_id,
        authorizer_user_id=authorizer_id,
        approval_proof=req.capture_auth_token,
        require_challenge_proof=True,
        expected_amount_paise=req.expected_amount_paise,
        expected_merchant_id=req.expected_merchant_id,
        expected_store_id=req.expected_store_id,
        idempotency_key=req.idempotency_key,
        auth_reason="Payment explicitly authorized from authenticated customer session",
        db=db,
    )


@router.post("/payments/{session_id}/customer-consent", response_model=PaymentSessionResponse)
async def customer_credential_consent_at_kiosk(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Disabled cashier-terminal customer password consent fallback.
    Public and POS checkouts strictly require the customer's own authenticated FacePay session
    via /wallet/pending-approvals and POST /merchant/payments/{session_id}/authorize.
    """
    payment = await db.get(PaymentSession, session_id)
    if payment:
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=current_user.id,
                previous_state=payment.status,
                new_state=payment.status,
                reason="Blocked disabled cashier-terminal /customer-consent attempt. Customer session required.",
            )
        )
        await db.commit()
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={
            "code": "CUSTOMER_SESSION_REQUIRED",
            "message": (
                "Cashier-terminal customer password fallback is disabled for checkout security. "
                "The customer must approve this exact transaction from their own authenticated FacePay session."
            ),
        },
    )


@router.post("/payments/{session_id}/express-consent", response_model=PaymentSessionResponse)
async def express_consent_at_terminal(
    session_id: str,
    req: ExpressConsentRequest,
    request: Request,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    Non-mobile one-time biometric/payment consent capture right at the POS terminal when an
    otherwise payment-eligible customer does not yet have a valid unrevoked consent record.
    Requires live customer camera verification matching the identified session customer and
    NEVER debits wallet funds (always proceeds to randomized head-gesture verification).
    """
    rate_limiter.check("merchant_scan", client_identifier(request, current_user.id), settings.RATE_LIMIT_SCAN_PER_MIN, 60)
    actor_id = current_user.id
    actor_role = current_user.role

    if not settings.is_express_checkout_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "EXPRESS_DISABLED_IN_CONFIG",
                "message": "FacePay Express contactless confirmation is disabled in this environment configuration.",
            },
        )

    if not req.consent_given:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit consent acceptance is required before enabling contactless Express confirmation.",
            },
        )

    payment = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one_or_none()
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    device = await db.get(Device, payment.device_id)
    if actor_role == "store":
        if payment.merchant_user_id != actor_id or not store or store.owner_id != actor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "Not authorized for another merchant's payment session."},
            )
    if (
        not store
        or (store.status or "").lower() != "active"
        or not device
        or (device.status or "").lower() != "active"
        or device.store_id != store.id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "TERMINAL_UNAVAILABLE", "message": "Merchant store or terminal device is inactive."},
        )

    if payment.status != "AWAITING_AUTHORIZATION" or not payment.customer_user_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SESSION_NOT_AWAITING_AUTHORIZATION",
                "message": "Payment session must have an identified customer awaiting authorization.",
            },
        )

    now = datetime.now(timezone.utc)
    if ensure_utc(payment.expires_at) <= now:
        payment.status = "EXPIRED"
        payment.failure_reason = "Payment session expired before consent"
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PAYMENT_SESSION_EXPIRED", "message": "Payment session expired before consent."},
        )

    cust_id_val = payment.customer_user_id
    customer_user = await db.get(User, cust_id_val)
    if not customer_user or customer_user.status != "active" or not bool(getattr(customer_user, "payment_eligible", False)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE",
                "message": "Customer requires an active, payment-eligible FacePay account.",
            },
        )

    tmpl = (
        await db.execute(
            select(BiometricTemplate)
            .where(BiometricTemplate.user_id == cust_id_val, BiometricTemplate.status == "Active")
            .order_by(BiometricTemplate.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not tmpl:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE",
                "message": "Customer requires an active facial biometric template.",
            },
        )

    source_str = str(getattr(req.capture, "source", "") or "")
    source_lower = source_str.strip().lower()
    if settings.ENV.strip().lower() == "production" and ("fixture" in source_lower or "dataset" in source_lower):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "FIXTURE_CAPTURE_FORBIDDEN",
                "message": "Synthetic capture sources are forbidden in production.",
            },
        )
    if not req.capture.image:
        raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Live camera image is required."})
    img = ml_adapter.decode_base64_image(req.capture.image)
    if img is None:
        raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Invalid base64 image."})

    img_hash = hashlib.sha256(req.capture.image.encode("utf-8")).hexdigest()
    if payment.capture_hash and secrets.compare_digest(payment.capture_hash, img_hash):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "REPLAY_ATTACK_DETECTED",
                "message": "Live camera verification failed: cannot reuse previous scan frame for consent.",
            },
        )

    req_input_mode = getattr(req.capture, "input_mode", None)
    input_mode = f"{req_input_mode or ''} {source_str}".strip() or "RAW_RGB"
    match_res = ml_adapter.identify(
        query_image=img,
        enrolled_templates=[
            {
                "template_id": tmpl.id,
                "user_id": tmpl.user_id,
                "username": customer_user.name,
                "encrypted_template": tmpl.template_data,
                "template_status": tmpl.status,
                "model_version": getattr(tmpl, "model_version", "insightface_buffalo_s_mbf_v1"),
                "preprocessing_version": getattr(tmpl, "preprocessing_version", "insightface_5pt_align_112_v1"),
            }
        ],
        threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
        input_mode=input_mode,
    )
    if match_res.get("status") not in ("MATCH", "MATCHED") or match_res.get("matched_user_id") != cust_id_val:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": str(match_res.get("status") or "IDENTITY_MISMATCH"),
                "message": str(
                    match_res.get("message")
                    or "Live camera check must confirm the paying customer is present before recording consent."
                ),
            },
        )

    privacy_ver = (req.privacy_notice_version or "facepay_privacy_v1.0").strip()[:50] or "facepay_privacy_v1.0"
    consent_ver = (req.consent_version or "facepay_biometric_v1.0").strip()[:50] or "facepay_biometric_v1.0"
    client_ip = request.client.host if request.client else "unknown"
    ip_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{client_ip}".encode("utf-8")).hexdigest()
    ua = (request.headers.get("user-agent") or "")[:255]

    customer_user.privacy_notice_version = privacy_ver
    customer_user.privacy_notice_accepted_at = now
    customer_user.express_checkout_enabled = True

    db.add(
        BiometricConsentRecord(
            user_id=cust_id_val,
            consent_given=True,
            consent_version=consent_ver,
            privacy_notice_version=privacy_ver,
            purpose="pos_kiosk_express_consent",
            client_channel="pos_terminal",
            ip_hash=ip_hash,
            user_agent=ua,
            accepted_at=now,
        )
    )
    db.add(
        AuditLog(
            actor_id=cust_id_val,
            action="biometric.pos_consent_accepted",
            resource_type="biometric_consent_record",
            resource_id=cust_id_val,
            details={
                "session_id": payment.id,
                "consent_version": consent_ver,
                "privacy_notice_version": privacy_ver,
                "merchant_id": payment.merchant_user_id,
            },
        )
    )

    payment.capture_hash = img_hash
    payment.liveness_status = "PENDING_ACTIVE_LIVENESS"
    payment.liveness_score = float(match_res.get("liveness_score", 0.0))
    payment.failure_reason = None

    express_allowed, express_reason, effective_cap = _resolve_express_eligibility(
        payment,
        customer_user,
        has_consent=True,
    )
    payment.express_challenge_type = secrets.choice(EXPRESS_CHALLENGE_TYPES)
    payment.express_challenge_nonce = secrets.token_urlsafe(24)
    payment.express_challenge_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=60))
    if match_res.get("geometry"):
        payment.express_baseline_pose = match_res["geometry"]
    payment.updated_at = now

    db.add(
        PaymentAuditLog(
            payment_session_id=payment.id,
            actor_id=cust_id_val,
            previous_state="AWAITING_AUTHORIZATION",
            new_state="AWAITING_AUTHORIZATION",
            reason=(
                f"One-time POS biometric consent accepted; "
                + (
                    f"issued Express challenge {payment.express_challenge_type}."
                    if express_allowed
                    else f"Express not active ({express_reason}, cap ₹{effective_cap / 100.0:.2f})."
                )
            ),
        )
    )
    await db.commit()
    await db.refresh(payment)
    return await _build_payment_response(
        payment,
        db,
        include_express_challenge=express_allowed,
        include_liveness_challenge=True,
    )


@router.post("/payments/{session_id}/express-authorize", response_model=PaymentSessionResponse)
async def express_authorize_payment(
    session_id: str,
    req: ExpressAuthorizeRequest,
    request: Request,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """
    FacePay Express — Mobile-Free Contactless Customer Consent Endpoint.
    Requires:
    - Demo/sandbox Express mode enabled (`settings.is_express_checkout_enabled()`).
    - Verified matched customer with explicit Express opt-in and amount <= effective Express cap.
    - Unexpired session + unexpired single-use HMAC-bound `express_challenge_nonce`.
    - Live multi-frame gesture sequence (>= 2 distinct frames, none replaying `/scan`) verified via:
      MiniFASNet PAD live check on every frame + ArcFace identity continuity + pixel motion + deliberate
      landmark displacement matching the server-issued `HEAD_NOD` / `HEAD_TURN` / `HEAD_TILT` challenge.
    Atomic settlement runs strictly through `_settle_payment_atomically` after burning the Express nonce.
    """
    rate_limiter.check("merchant_scan", client_identifier(request, current_user.id), settings.RATE_LIMIT_SCAN_PER_MIN, 60)
    actor_id = current_user.id
    actor_role = current_user.role

    if not settings.is_express_checkout_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "EXPRESS_DISABLED_IN_CONFIG",
                "message": "FacePay Express contactless confirmation is disabled in this environment configuration.",
            },
        )

    payment = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one_or_none()
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    device = await db.get(Device, payment.device_id)
    if actor_role == "store":
        if payment.merchant_user_id != actor_id or not store or store.owner_id != actor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "Not authorized to authorize another merchant's session."},
            )
    if (
        not store
        or (store.status or "").lower() != "active"
        or not device
        or (device.status or "").lower() != "active"
        or device.store_id != store.id
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "TERMINAL_UNAVAILABLE", "message": "Merchant store or terminal device is inactive."},
        )

    if payment.status != "AWAITING_AUTHORIZATION":
        if payment.status == "SUCCEEDED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "APPROVAL_TOKEN_REUSED", "message": "Payment session was already settled."},
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "SESSION_NOT_AWAITING_AUTHORIZATION",
                "message": f"Payment session {session_id} cannot use Express consent in status '{payment.status}'.",
            },
        )

    now = datetime.now(timezone.utc)
    if ensure_utc(payment.expires_at) <= now:
        payment.status = "EXPIRED"
        payment.failure_reason = "Payment session expired before contactless Express consent"
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PAYMENT_SESSION_EXPIRED", "message": "Payment session expired before customer confirmation."},
        )

    if req.expected_amount_paise is not None and req.expected_amount_paise != payment.amount_paise:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "AMOUNT_MISMATCH", "message": "Requested confirmation amount does not match server payment session."},
        )
    if req.expected_merchant_id is not None and req.expected_merchant_id != payment.merchant_user_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MERCHANT_MISMATCH", "message": "Merchant identifier does not match payment session."},
        )
    if req.expected_store_id is not None and req.expected_store_id != payment.store_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "STORE_MISMATCH", "message": "Store identifier does not match payment session."},
        )

    if not payment.customer_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "CUSTOMER_AUTHORIZATION_REQUIRED", "message": "Identify the customer via live scan first."},
        )

    cust_id_val = payment.customer_user_id
    customer_user = await db.get(User, cust_id_val)
    has_consent, has_opt_out = await _resolve_express_consent_state(customer_user, db)
    express_allowed, express_reason, effective_cap = _resolve_express_eligibility(
        payment,
        customer_user,
        has_consent=has_consent,
        has_explicit_opt_out=has_opt_out,
    )
    if not express_allowed:
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="AWAITING_AUTHORIZATION",
                reason=f"Blocked Express confirmation: {express_reason or 'NOT_ELIGIBLE'} (cap ₹{effective_cap / 100.0:.2f}).",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": express_reason or "EXPRESS_NOT_ELIGIBLE",
                "message": (
                    f"Account or amount (₹{payment.amount_paise / 100.0:.2f}) is not eligible for FacePay Express "
                    f"(limit ₹{effective_cap / 100.0:.2f}); complete one-time POS consent or approve via customer session."
                ),
            },
        )

    cust_name_safe = customer_user.name if customer_user else "Customer"
    tmpl = (
        await db.execute(
            select(BiometricTemplate)
            .where(BiometricTemplate.user_id == cust_id_val, BiometricTemplate.status == "Active")
            .order_by(BiometricTemplate.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not tmpl:
        payment.status = "FAILED"
        payment.failure_reason = "UNVALIDATED_BIOMETRIC: Customer biometric enrollment is no longer active."
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="FAILED",
                reason="Blocked Express confirmation: no Active BiometricTemplate found.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "BIOMETRIC_PAYMENT_NOT_ELIGIBLE",
                "message": "Customer requires an active approved facial template before payment authorization.",
            },
        )

    tmpl_id = tmpl.id
    tmpl_user_id = tmpl.user_id
    tmpl_data = tmpl.template_data

    if (
        not payment.express_challenge_nonce
        or not payment.express_challenge_type
        or not payment.express_challenge_expires_at
    ):
        if payment.express_challenge_type and not payment.express_challenge_nonce:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "INVALID_EXPRESS_CHALLENGE",
                    "message": "Express challenge nonce was already consumed by a concurrent request.",
                },
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "INVALID_EXPRESS_CHALLENGE",
                "message": "Express challenge has already been consumed or was not issued for this session.",
            },
        )

    if ensure_utc(payment.express_challenge_expires_at) <= now:
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="AWAITING_AUTHORIZATION",
                reason="Rejected Express confirmation: contactless gesture challenge expired.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "EXPRESS_CHALLENGE_EXPIRED",
                "message": "Contactless consent challenge expired. Restart checkout or approve from your phone.",
            },
        )

    expected_proof = compute_express_challenge_proof(payment)
    provided_proof = (req.express_challenge_nonce or "").strip()
    if not provided_proof or not secrets.compare_digest(provided_proof, expected_proof):
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="AWAITING_AUTHORIZATION",
                reason="Rejected Express confirmation: missing, forged, or mismatched HMAC express_challenge_nonce.",
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "INVALID_EXPRESS_CHALLENGE",
                "message": "Missing, tampered, or invalid Express challenge proof.",
            },
        )

    if len(req.captures) < 2:
        raise HTTPException(
            status_code=422,
            detail={"code": "INSUFFICIENT_GESTURE_FRAMES", "message": "At least 2 gesture frames are required."},
        )

    decoded_frames = []
    frame_hashes = []
    source_parts = []
    req_input_modes = []
    for cap in req.captures:
        source_str = str(getattr(cap, "source", "") or "")
        source_lower = source_str.strip().lower()
        if settings.ENV.strip().lower() == "production" and ("fixture" in source_lower or "dataset" in source_lower):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "FIXTURE_CAPTURE_FORBIDDEN",
                    "message": "Synthetic or dataset capture sources are forbidden in production checkout.",
                },
            )
        if not cap.image:
            raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Gesture frame missing image data."})
        img = ml_adapter.decode_base64_image(cap.image)
        if img is None:
            raise HTTPException(status_code=422, detail={"code": "INVALID_IMAGE", "message": "Invalid base64 gesture image."})
        img_hash = hashlib.sha256(cap.image.encode("utf-8")).hexdigest()
        decoded_frames.append(img)
        frame_hashes.append(img_hash)
        if source_str:
            source_parts.append(source_str)
        cap_mode = getattr(cap, "input_mode", None)
        if cap_mode:
            req_input_modes.append(str(cap_mode))

    if len(set(frame_hashes)) != len(frame_hashes) or (
        payment.capture_hash and any(secrets.compare_digest(payment.capture_hash, fh) for fh in frame_hashes)
    ):
        payment.status = "FAILED"
        payment.failure_reason = "REPLAY_ATTACK_DETECTED: Static or replayed frame rejected during contactless Express consent."
        payment.liveness_status = "SPOOF_DETECTED"
        payment.attack_type = "VIDEO_REPLAY"
        payment.liveness_score = 0.0
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="FAILED",
                reason="Security alert: Duplicate or replayed frame bytes rejected in Express authorization. Zero debit.",
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db)

    expected_seed = payment.express_challenge_nonce
    expected_type = payment.express_challenge_type
    expected_baseline = payment.express_baseline_pose
    expected_exp = ensure_utc(payment.express_challenge_expires_at)

    await _begin_serialized_sqlite_if_needed(db)
    claim_express_stmt = (
        update(PaymentSession)
        .where(
            PaymentSession.id == session_id,
            PaymentSession.status == "AWAITING_AUTHORIZATION",
            PaymentSession.express_challenge_nonce == expected_seed,
        )
        .values(express_challenge_nonce=None, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if (await db.execute(claim_express_stmt)).rowcount != 1:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "INVALID_EXPRESS_CHALLENGE",
                "message": "Express challenge nonce was already consumed by a concurrent confirmation.",
            },
        )
    await db.commit()

    payment = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one()

    input_mode = f"{' '.join(req_input_modes)} {' '.join(source_parts)}".strip() or "RAW_RGB"
    try:
        verify_res = ml_adapter.verify_express_consent_sequence(
            frames=decoded_frames,
            challenge_type=expected_type,
            baseline_pose=expected_baseline,
            enrolled_template={
                "template_id": tmpl_id,
                "user_id": tmpl_user_id,
                "username": cust_name_safe,
                "encrypted_template": tmpl_data,
            },
            match_threshold=settings.BIOMETRIC_MATCH_THRESHOLD,
            input_mode=input_mode,
        )
    except Exception:
        verify_res = {
            "verified": False,
            "status": "EXPRESS_POSE_UNAVAILABLE",
            "message": "Facial pose orientation could not be calculated reliably. Keep your face centered and retry.",
        }

    if not verify_res.get("verified"):
        v_status = str(verify_res.get("status") or "EXPRESS_CONSENT_FAILED")
        v_msg = str(verify_res.get("message") or "Contactless gesture consent verification failed.")
        if verify_res.get("liveness_status"):
            payment.liveness_status = str(verify_res["liveness_status"])
        if verify_res.get("liveness_score") is not None:
            payment.liveness_score = float(verify_res["liveness_score"])
        if verify_res.get("attack_type"):
            payment.attack_type = str(verify_res["attack_type"])
        payment.updated_at = now

        if v_status == "EXPRESS_POSE_UNAVAILABLE":
            payment.failure_reason = f"EXPRESS_POSE_UNAVAILABLE: {v_msg}"
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=cust_id_val,
                    previous_state="AWAITING_AUTHORIZATION",
                    new_state="AWAITING_AUTHORIZATION",
                    reason=f"Express pose unavailable ({expected_type}): {v_msg}. Zero debit.",
                )
            )
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "code": "EXPRESS_POSE_UNAVAILABLE",
                    "message": v_msg,
                },
            )

        if v_status in ("EXPRESS_GESTURE_NOT_DETECTED", "STATIC_OR_REPLAY_REJECTED") and expected_exp > datetime.now(timezone.utc):
            payment.failure_reason = f"{v_status}: {v_msg}"
            payment.express_challenge_type = expected_type
            payment.express_challenge_nonce = secrets.token_urlsafe(24)
            payment.express_challenge_expires_at = expected_exp
            db.add(
                PaymentAuditLog(
                    payment_session_id=payment.id,
                    actor_id=cust_id_val,
                    previous_state="AWAITING_AUTHORIZATION",
                    new_state="AWAITING_AUTHORIZATION",
                    reason=f"Express movement check not satisfied ({v_status}, {expected_type}, metrics={verify_res.get('metrics', {})}). Rotated challenge issued. Zero debit.",
                )
            )
            await db.commit()
            await db.refresh(payment)
            return await _build_payment_response(payment, db, include_express_challenge=True)

        payment.capture_hash = frame_hashes[-1]
        payment.status = "FAILED"
        payment.failure_reason = f"{v_status}: {v_msg}"
        payment.capture_auth_token = None
        payment.auth_token_expires_at = None
        payment.express_challenge_nonce = None
        payment.express_challenge_type = None
        payment.express_challenge_expires_at = None
        await _sync_linked_pos_invoice_status(payment, "FAILED", db)
        db.add(
            PaymentAuditLog(
                payment_session_id=payment.id,
                actor_id=actor_id,
                previous_state="AWAITING_AUTHORIZATION",
                new_state="FAILED",
                reason=f"Express consent declined ({v_status}): {v_msg}. Zero debit.",
            )
        )
        await db.commit()
        return await _build_payment_response(payment, db)

    payment.capture_hash = frame_hashes[-1]
    payment.liveness_status = str(verify_res.get("liveness_status", "LIVE"))
    payment.liveness_score = float(verify_res.get("liveness_score", 1.0))
    payment.attack_type = str(verify_res.get("attack_type", "NONE"))
    payment.failure_reason = None
    if (
        not payment.capture_auth_token
        or not payment.auth_token_expires_at
        or ensure_utc(payment.auth_token_expires_at) < now
    ):
        payment.capture_auth_token = secrets.token_urlsafe(32)
        payment.auth_token_expires_at = min(ensure_utc(payment.expires_at), now + timedelta(seconds=180))
    payment.updated_at = now
    db.add(
        PaymentAuditLog(
            payment_session_id=payment.id,
            actor_id=cust_id_val,
            previous_state="AWAITING_AUTHORIZATION",
            new_state="AWAITING_AUTHORIZATION",
            reason=(
                f"FacePay Express gesture consent verified ({expected_type}, "
                f"min_sim={verify_res.get('similarity_min', 0):.2f}, "
                f"liveness={verify_res.get('liveness_score', 1.0):.2f}, "
                f"metrics={verify_res.get('metrics', {})})."
            ),
        )
    )
    await db.commit()
    await db.refresh(payment)

    approval_proof = compute_customer_approval_proof(payment)
    return await _settle_payment_atomically(
        session_id=session_id,
        authorizer_user_id=cust_id_val,
        db=db,
        approval_proof=approval_proof,
        require_challenge_proof=True,
        expected_amount_paise=req.expected_amount_paise,
        expected_merchant_id=req.expected_merchant_id,
        expected_store_id=req.expected_store_id,
        idempotency_key=req.idempotency_key,
        auth_reason=f"FacePay Express contactless gesture consent ({expected_type}, min_sim={verify_res.get('similarity_min', 0):.2f})",
    )


@router.post("/payments/{session_id}/cancel", response_model=PaymentSessionResponse)
async def cancel_merchant_payment_session(
    session_id: str,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Merchant/admin cancellation of an unpaid checkout session (never voids SUCCEEDED sessions)."""
    actor_id = current_user.id
    actor_role = current_user.role

    await _begin_serialized_sqlite_if_needed(db)
    payment = (await db.execute(_select_session_stmt(session_id, db, for_update=True))).scalar_one_or_none()
    if not payment:
        await db.rollback()
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    if actor_role == "store" and (payment.merchant_user_id != actor_id or not store or store.owner_id != actor_id):
        await db.rollback()
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Cannot cancel another merchant's session"})

    return await _decline_payment_session(
        payment,
        actor_id,
        "Checkout session cancelled before authorization",
        db,
    )


# ==============================================================================
# Merchant Transactions, Analytics, Session Retrieval & Atomic Refunds
# ==============================================================================


@router.get("/transactions")
async def get_merchant_transactions(
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """List transactions strictly for the authenticated merchant (or all for admin)."""
    stmt = (
        select(PaymentSession, Receipt, User, POSInvoice)
        .outerjoin(Receipt, PaymentSession.receipt_id == Receipt.id)
        .outerjoin(User, PaymentSession.customer_user_id == User.id)
        .outerjoin(POSInvoice, PaymentSession.pos_invoice_id == POSInvoice.id)
    )
    if current_user.role != "admin":
        stmt = stmt.where(PaymentSession.merchant_user_id == current_user.id)

    stmt = stmt.order_by(PaymentSession.created_at.desc()).limit(50)
    rows = (await db.execute(stmt)).all()
    items = []
    for payment, receipt, customer, invoice in rows:
        items.append(
            {
                "id": payment.id,
                "session_id": payment.id,
                "order_id": invoice.invoice_reference if invoice else f"DMART-2026-{payment.id[-5:]}",
                "pos_invoice_id": payment.pos_invoice_id,
                "customer_name": customer.name if customer else (payment.customer_user_id or "Customer"),
                "amount_paise": payment.amount_paise,
                "amount_rupees": payment.amount_paise / 100.0,
                "status": payment.status,
                "terminal_id": payment.device_id,
                "receipt_number": receipt.receipt_number if receipt else None,
                "created_at": ensure_utc(payment.created_at).isoformat(),
            }
        )
    return items


@router.get("/analytics")
async def get_merchant_analytics(
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Calculate merchant dashboard KPIs scoped to the authenticated merchant's store."""
    now = datetime.now(timezone.utc)
    start_of_day = now.replace(hour=0, minute=0, second=0, microsecond=0)

    stmt_today = select(PaymentSession).where(
        PaymentSession.merchant_user_id == current_user.id,
        PaymentSession.status == "SUCCEEDED",
        PaymentSession.created_at >= start_of_day,
    )
    today_succeeded = (await db.execute(stmt_today)).scalars().all()
    today_sales_paise = sum(p.amount_paise for p in today_succeeded)

    all_payments = (
        await db.execute(
            select(PaymentSession).where(PaymentSession.merchant_user_id == current_user.id)
        )
    ).scalars().all()

    total_count = len(all_payments)
    succ_count = len([p for p in all_payments if p.status == "SUCCEEDED"])
    fail_count = len([p for p in all_payments if p.status in ["FAILED", "CANCELLED", "EXPIRED"]])
    total_paise = sum(p.amount_paise for p in all_payments if p.status == "SUCCEEDED")
    avg_txn = (total_paise / succ_count / 100.0) if succ_count > 0 else 0.0

    stmt_feed = (
        select(PaymentSession, Receipt, User)
        .outerjoin(Receipt, PaymentSession.receipt_id == Receipt.id)
        .outerjoin(User, PaymentSession.customer_user_id == User.id)
        .where(PaymentSession.merchant_user_id == current_user.id)
        .order_by(PaymentSession.created_at.desc())
        .limit(10)
    )
    feed_items = []
    for p, _r, u in (await db.execute(stmt_feed)).all():
        feed_items.append(
            {
                "id": p.id,
                "customer_name": u.name if u else (p.customer_user_id or "Customer"),
                "amount_rupees": p.amount_paise / 100.0,
                "status": p.status,
                "terminal_id": p.device_id,
                "created_at": ensure_utc(p.created_at).isoformat(),
            }
        )

    owned_store = (
        await db.execute(
            select(Store)
            .where(Store.owner_id == current_user.id)
            .order_by(Store.created_at.asc())
            .limit(1)
        )
    ).scalar_one_or_none()
    owned_device = None
    if owned_store:
        owned_device = (
            await db.execute(
                select(Device)
                .where(Device.store_id == owned_store.id)
                .order_by(Device.created_at.asc())
                .limit(1)
            )
        ).scalar_one_or_none()

    latest_notif = (
        await db.execute(
            select(Notification)
            .where(
                Notification.user_id == current_user.id,
                Notification.type == "merchant_approval",
            )
            .order_by(Notification.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    return {
        "today_sales_rupees": today_sales_paise / 100.0,
        "total_transactions": total_count,
        "successful_transactions": succ_count,
        "failed_transactions": fail_count,
        "average_txn_rupees": avg_txn,
        "feed": feed_items,
        "store": {
            "id": owned_store.id,
            "name": owned_store.name,
            "status": owned_store.status,
        } if owned_store else None,
        "approval_notification": {
            "id": latest_notif.id,
            "title": latest_notif.title,
            "message": latest_notif.message,
            "created_at": ensure_utc(latest_notif.created_at).isoformat(),
        } if latest_notif else None,
        "terminal_node": {
            "device_id": owned_device.id if owned_device else "PALMPAY-TERM-001",
            "esp32_controller": "Connected (COM4)",
            "tof_sensor": "112mm Calibrated",
            "camera_stream": "30 FPS Stream OK",
            "firmware": "v3.2.1-esp32-s3",
            "health_pct": 98,
        },
    }


@router.get("/payments/{session_id}", response_model=PaymentSessionResponse)
async def get_payment_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    payment = await db.get(PaymentSession, session_id)
    if not payment:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Payment session not found"})

    store = await db.get(Store, payment.store_id)
    _assert_session_participant(payment, current_user, store)
    can_view_liveness = current_user.role in ("store", "admin") and payment.liveness_status != "LIVE"
    return await _build_payment_response(
        payment,
        db,
        include_challenge_nonce=False,
        include_liveness_challenge=can_view_liveness,
    )


@router.post("/refunds")
async def process_refund(
    req: dict,
    current_user: User = Depends(require_role(["store", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    """Process serialized atomic double-entry ledger refund scoped to the owning merchant."""
    payment_id = (req.get("payment_session_id") or "").strip()
    reason = str(req.get("reason") or "Customer requested return / refund")[:200]
    if not payment_id:
        raise HTTPException(status_code=400, detail={"code": "MISSING_PAYMENT_ID", "message": "payment_session_id is required"})

    actor_id = current_user.id
    actor_role = current_user.role

    await _begin_serialized_sqlite_if_needed(db)
    payment = (await db.execute(_select_session_stmt(payment_id, db, for_update=True))).scalar_one_or_none()
    if not payment:
        await db.rollback()
        raise HTTPException(status_code=404, detail="Payment session not found")

    store = await db.get(Store, payment.store_id)
    if actor_role == "store" and (payment.merchant_user_id != actor_id or not store or store.owner_id != actor_id):
        await db.rollback()
        raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Not authorized to refund another merchant's payment."})

    payment_status = payment.status
    if payment_status != "SUCCEEDED":
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT if payment_status == "REFUNDED" else status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot refund payment with status '{payment_status}'",
        )

    merch_wallet = (await db.execute(select(Wallet).where(Wallet.user_id == payment.merchant_user_id))).scalar_one_or_none()
    cust_wallet = (
        (await db.execute(select(Wallet).where(Wallet.user_id == payment.customer_user_id))).scalar_one_or_none()
        if payment.customer_user_id
        else None
    )
    if not merch_wallet:
        await db.rollback()
        raise HTTPException(status_code=400, detail="Merchant wallet missing")

    merch_wallet_id = merch_wallet.id
    cust_wallet_id = cust_wallet.id if cust_wallet else None
    payment_amount_paise = payment.amount_paise
    payment_customer_id = payment.customer_user_id

    if _is_postgres(db):
        lock_ids = sorted([w.id for w in [merch_wallet, cust_wallet] if w is not None])
        (await db.execute(select(Wallet).where(Wallet.id.in_(lock_ids)).order_by(Wallet.id.asc()).with_for_update())).scalars().all()
        await db.refresh(merch_wallet)
        if cust_wallet:
            await db.refresh(cust_wallet)

    now = datetime.now(timezone.utc)
    claim_ref = await db.execute(
        update(PaymentSession)
        .where(PaymentSession.id == payment_id, PaymentSession.status == "SUCCEEDED")
        .values(status="REFUNDED", updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if claim_ref.rowcount != 1:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Payment session already refunded or state changed")

    debit_merch = await db.execute(
        update(Wallet)
        .where(Wallet.id == merch_wallet_id, Wallet.balance_paise >= payment_amount_paise)
        .values(balance_paise=Wallet.balance_paise - payment_amount_paise, updated_at=now)
        .execution_options(synchronize_session=False)
    )
    if debit_merch.rowcount != 1:
        await db.rollback()
        raise HTTPException(status_code=400, detail="Insufficient merchant balance for refund")

    if cust_wallet_id:
        await db.execute(
            update(Wallet)
            .where(Wallet.id == cust_wallet_id)
            .values(balance_paise=Wallet.balance_paise + payment_amount_paise, updated_at=now)
            .execution_options(synchronize_session=False)
        )

    merch_after = int((await db.execute(select(Wallet.balance_paise).where(Wallet.id == merch_wallet_id))).scalar_one())
    cust_after = (
        int((await db.execute(select(Wallet.balance_paise).where(Wallet.id == cust_wallet_id))).scalar_one())
        if cust_wallet_id
        else None
    )

    ref_tx = LedgerTransaction(
        transaction_type="refund",
        payment_session_id=payment_id,
        idempotency_key=f"REFUND-{payment_id}",
        description=f"Refund: {payment_id} ({reason})",
        amount_paise=payment_amount_paise,
        status="completed",
        created_at=now,
    )
    db.add(ref_tx)
    await db.flush()

    db.add(
        LedgerEntry(
            transaction_id=ref_tx.id,
            wallet_id=merch_wallet_id,
            entry_type="debit",
            amount_paise=payment_amount_paise,
            balance_after_paise=merch_after,
            created_at=now,
        )
    )
    if cust_wallet_id and cust_after is not None:
        db.add(
            LedgerEntry(
                transaction_id=ref_tx.id,
                wallet_id=cust_wallet_id,
                entry_type="credit",
                amount_paise=payment_amount_paise,
                balance_after_paise=cust_after,
                created_at=now,
            )
        )

    await _sync_linked_pos_invoice_status(payment, "CANCELLED", db)
    db.add(
        PaymentAuditLog(
            payment_session_id=payment_id,
            actor_id=actor_id,
            previous_state="SUCCEEDED",
            new_state="REFUNDED",
            reason=reason,
        )
    )
    await db.commit()

    await event_bus.publish(
        "PAYMENT_REFUNDED",
        {
            "payment_id": payment_id,
            "amount_paise": payment_amount_paise,
            "amount_rupees": payment_amount_paise / 100.0,
            "customer_id": payment_customer_id,
        },
    )

    return {
        "status": "REFUNDED",
        "payment_session_id": payment_id,
        "amount_rupees": payment_amount_paise / 100.0,
        "ledger_transaction_id": ref_tx.id,
    }
