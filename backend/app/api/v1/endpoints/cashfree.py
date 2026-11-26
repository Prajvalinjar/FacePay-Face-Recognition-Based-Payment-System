import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.deps import get_current_user
from backend.app.core.events import event_bus
from backend.app.core.rate_limit import client_identifier, rate_limiter
from backend.app.db.models.audit import AuditLog
from backend.app.db.models.cashfree_order import CashfreeTopupOrder
from backend.app.db.models.ledger import LedgerEntry, LedgerTransaction
from backend.app.db.models.notification import Notification
from backend.app.db.models.user import User
from backend.app.db.models.wallet import Wallet
from backend.app.db.session import get_db
from backend.app.api.v1.endpoints.wallet import get_or_create_wallet
from backend.app.schemas.wallet import (
    CashfreeConfigResponse,
    CashfreeOrderCreateRequest,
    CashfreeOrderResponse,
    CashfreeOrderStatusItem,
    CashfreeVerifyResponse,
)
from backend.app.services import cashfree_service

router = APIRouter(tags=["Cashfree Sandbox Top-Up"])

SANDBOX_LABEL = "CASHFREE SANDBOX — NO REAL MONEY"


def _to_status_item(o: CashfreeTopupOrder) -> CashfreeOrderStatusItem:
    return CashfreeOrderStatusItem(
        id=o.id,
        order_id=o.order_id,
        cf_order_id=o.cf_order_id,
        cf_payment_id=o.cf_payment_id,
        amount_paise=o.amount_paise,
        amount_rupees=o.amount_paise / 100.0,
        currency=o.currency,
        provider_mode=getattr(o, "provider_mode", "cashfree_sandbox") or "cashfree_sandbox",
        order_status=o.order_status,
        attempt_status=getattr(o, "attempt_status", None),
        attempt_count=int(getattr(o, "attempt_count", 0) or 0),
        payment_method=o.payment_method,
        upi_sub_method=getattr(o, "upi_sub_method", None),
        dummy_instrument=getattr(o, "dummy_instrument", None),
        bank_reference=o.bank_reference,
        gateway_message=o.gateway_message,
        failure_reason=getattr(o, "failure_reason", None),
        receipt_number=getattr(o, "receipt_number", None),
        credited=bool(o.credited),
        ledger_transaction_id=o.ledger_transaction_id,
        verified_via=o.verified_via,
        expires_at=o.expires_at.isoformat() if getattr(o, "expires_at", None) else None,
        paid_at=o.paid_at.isoformat() if o.paid_at else None,
        completed_at=o.completed_at.isoformat() if getattr(o, "completed_at", None) else None,
        created_at=o.created_at.isoformat(),
        updated_at=o.updated_at.isoformat() if o.updated_at else None,
    )


async def _settle_cashfree_order(
    *,
    order: CashfreeTopupOrder,
    cf_order_status: str,
    cf_order_amount: Optional[float],
    cf_currency: Optional[str],
    payment_info: Optional[Dict[str, Any]],
    verified_via: str,
    db: AsyncSession,
) -> tuple[bool, Wallet]:
    """
    Atomically verify and settle a Cashfree Sandbox payment into the customer's SIMULATED wallet.
    Guarantees:
    - Non-paid / failed / cancelled / dropped orders NEVER credit the wallet.
    - Confirmed success credits strictly once using atomic conditional UPDATE + idempotency key.
    """
    wallet_res = await db.execute(select(Wallet).where(Wallet.id == order.wallet_id))
    wallet = wallet_res.scalar_one()

    pay_status = (payment_info or {}).get("payment_status", "")
    cf_pay_id = str((payment_info or {}).get("cf_payment_id") or "") or None
    bank_ref = (payment_info or {}).get("bank_reference") or None
    pay_msg = (payment_info or {}).get("payment_message") or None
    pay_group = (payment_info or {}).get("payment_group") or None

    normalized_status = (cf_order_status or "").upper()
    if normalized_status == "ACTIVE" and pay_status in ("FAILED", "USER_DROPPED", "CANCELLED"):
        normalized_status = pay_status

    if cf_pay_id:
        order.cf_payment_id = cf_pay_id
    if bank_ref:
        order.bank_reference = bank_ref
    if pay_msg:
        order.gateway_message = pay_msg
    if pay_group:
        order.payment_method = str(pay_group)

    is_confirmed_paid = normalized_status == "PAID" or pay_status == "SUCCESS"
    if not is_confirmed_paid:
        if normalized_status:
            order.order_status = normalized_status
        order.verified_via = verified_via
        db.add(
            AuditLog(
                actor_id=order.user_id,
                action="cashfree.order_non_paid",
                resource_type="cashfree_topup_order",
                resource_id=order.id,
                details={
                    "order_id": order.order_id,
                    "order_status": order.order_status,
                    "payment_status": pay_status,
                    "verified_via": verified_via,
                },
            )
        )
        await db.commit()
        await db.refresh(order)
        return False, wallet

    # Validate currency & exact paise match before crediting
    if cf_currency and cf_currency.upper() != order.currency.upper():
        raise HTTPException(status_code=400, detail="Currency mismatch during Cashfree order verification")
    if cf_order_amount is not None and abs(round(float(cf_order_amount) * 100) - order.amount_paise) > 1:
        raise HTTPException(status_code=400, detail="Amount mismatch during Cashfree order verification")

    # Idempotency Check #1: Existing ledger transaction
    idem_key = f"CASHFREE-TOPUP-{order.order_id}"
    existing_tx = (
        await db.execute(select(LedgerTransaction).where(LedgerTransaction.idempotency_key == idem_key))
    ).scalar_one_or_none()
    if existing_tx or order.credited:
        order.order_status = "PAID"
        order.credited = True
        if existing_tx and not order.ledger_transaction_id:
            order.ledger_transaction_id = existing_tx.id
        await db.commit()
        await db.refresh(order)
        await db.refresh(wallet)
        return False, wallet

    # Idempotency Check #2: Atomic row-level claim to prevent concurrent webhook + verify double-credit
    now = datetime.now(timezone.utc)
    claim = await db.execute(
        update(CashfreeTopupOrder)
        .where(CashfreeTopupOrder.id == order.id, CashfreeTopupOrder.credited == False)  # noqa: E712
        .values(
            credited=True,
            order_status="PAID",
            verified_via=verified_via,
            paid_at=now,
        )
    )
    if claim.rowcount == 0:
        await db.commit()
        await db.refresh(order)
        await db.refresh(wallet)
        return False, wallet

    # Atomic simulated wallet credit + double-entry ledger transaction
    wallet.balance_paise += order.amount_paise

    tx = LedgerTransaction(
        transaction_type="topup",
        idempotency_key=idem_key,
        description=f"Cashfree Sandbox Top-Up ({order.order_id})",
        amount_paise=order.amount_paise,
        status="completed",
        created_at=now,
    )
    db.add(tx)
    await db.flush()

    entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=wallet.id,
        entry_type="credit",
        amount_paise=order.amount_paise,
        balance_after_paise=wallet.balance_paise,
        created_at=now,
    )
    db.add(entry)

    order.order_status = "PAID"
    order.credited = True
    order.ledger_transaction_id = tx.id
    order.receipt_number = order.receipt_number or f"CF-RCP-{order.order_id[-8:]}"
    order.verified_via = verified_via
    order.paid_at = now
    order.completed_at = now
    if not order.dummy_instrument:
        order.dummy_instrument = f"Cashfree Sandbox ({order.payment_method or 'Checkout'})"

    db.add(
        Notification(
            user_id=order.user_id,
            title="Cashfree Sandbox Top-Up Credited",
            message=(
                f"Added +₹{order.amount_paise / 100.0:.2f} to your simulated wallet via "
                f"Cashfree Sandbox (Order {order.order_id}). Balance: ₹{wallet.balance_paise / 100.0:.2f}"
            ),
            type="wallet",
        )
    )
    db.add(
        AuditLog(
            actor_id=order.user_id,
            action="cashfree.order_credited",
            resource_type="cashfree_topup_order",
            resource_id=order.id,
            details={
                "order_id": order.order_id,
                "cf_payment_id": order.cf_payment_id,
                "amount_paise": order.amount_paise,
                "ledger_transaction_id": tx.id,
                "verified_via": verified_via,
                "mode": "sandbox",
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    await db.refresh(wallet)

    await event_bus.publish(
        "WALLET_UPDATED",
        {
            "user_id": order.user_id,
            "order_id": order.order_id,
            "amount_paise": order.amount_paise,
            "amount_rupees": order.amount_paise / 100.0,
            "new_balance_rupees": wallet.balance_paise / 100.0,
            "source": "cashfree_sandbox",
        },
    )
    return True, wallet


@router.get("/wallet/cashfree/config", response_model=CashfreeConfigResponse)
async def get_cashfree_sandbox_config(current_user: User = Depends(get_current_user)):
    """Expose Cashfree SANDBOX availability without leaking secret keys."""
    cashfree_service.assert_sandbox_only()
    configured = cashfree_service.is_cashfree_sandbox_configured()
    return CashfreeConfigResponse(
        enabled=configured,
        configured=configured,
        mode="sandbox",
        label=SANDBOX_LABEL,
    )


@router.get("/wallet/cashfree/orders", response_model=List[CashfreeOrderStatusItem])
async def list_my_cashfree_orders(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List the authenticated customer's Cashfree Sandbox top-up orders."""
    res = await db.execute(
        select(CashfreeTopupOrder)
        .where(CashfreeTopupOrder.user_id == current_user.id)
        .order_by(CashfreeTopupOrder.created_at.desc())
        .limit(20)
    )
    return [_to_status_item(o) for o in res.scalars().all()]


@router.post("/wallet/cashfree/orders", response_model=CashfreeOrderResponse)
async def create_cashfree_sandbox_order(
    req: CashfreeOrderCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Cashfree SANDBOX order server-side for simulated wallet funding."""
    rate_limiter.check("cashfree_create", client_identifier(request, current_user.id), 20, 60)
    cashfree_service.assert_sandbox_only()

    if req.amount_paise < settings.MIN_TOPUP_PAISE:
        raise HTTPException(
            status_code=400,
            detail=f"Minimum top-up amount is ₹{settings.MIN_TOPUP_PAISE / 100.0:.2f}",
        )
    if req.amount_paise > settings.MAX_TOPUP_PAISE:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum top-up amount is ₹{settings.MAX_TOPUP_PAISE / 100.0:.2f}",
        )

    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    order_id = f"CF-TOPUP-{uuid.uuid4().hex[:12].upper()}"

    return_url = None
    if req.return_origin and req.return_origin.startswith(("http://localhost", "http://127.0.0.1", "https://")):
        clean_origin = req.return_origin.rstrip("/")
        return_url = f"{clean_origin}/user/wallet?cashfree_order_id={{order_id}}"

    cf_resp = await cashfree_service.create_sandbox_order(
        order_id=order_id,
        amount_paise=req.amount_paise,
        customer_id=current_user.id,
        customer_name=current_user.name,
        customer_email=current_user.email,
        customer_phone=current_user.phone,
        return_url=return_url,
    )

    now = datetime.now(timezone.utc)
    order_row = CashfreeTopupOrder(
        order_id=order_id,
        cf_order_id=str(cf_resp.get("cf_order_id") or "") or None,
        user_id=current_user.id,
        wallet_id=wallet.id,
        amount_paise=req.amount_paise,
        currency="INR",
        provider_mode="cashfree_sandbox",
        idempotency_key=f"CF-ORD-{uuid.uuid4().hex[:14].upper()}",
        payment_session_id=cf_resp["payment_session_id"],
        order_status=str(cf_resp.get("order_status") or "ACTIVE").upper(),
        dummy_instrument="Cashfree Sandbox Gateway",
        expires_at=now + timedelta(minutes=settings.GATEWAY_ORDER_EXPIRY_MINUTES),
        credited=False,
    )
    db.add(order_row)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="cashfree.order_created",
            resource_type="cashfree_topup_order",
            resource_id=order_id,
            details={"amount_paise": req.amount_paise, "mode": "sandbox"},
        )
    )
    await db.commit()
    await db.refresh(order_row)

    return CashfreeOrderResponse(
        id=order_row.id,
        order_id=order_row.order_id,
        cf_order_id=order_row.cf_order_id,
        payment_session_id=order_row.payment_session_id or "",
        amount_paise=order_row.amount_paise,
        amount_rupees=order_row.amount_paise / 100.0,
        currency="INR",
        order_status=order_row.order_status,
        mode="sandbox",
        label=SANDBOX_LABEL,
        created_at=order_row.created_at.isoformat(),
    )


@router.post("/wallet/cashfree/orders/{order_id}/verify", response_model=CashfreeVerifyResponse)
async def verify_cashfree_sandbox_order(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Verify Cashfree SANDBOX order status directly from Cashfree's server API.
    Only credits the customer's simulated wallet after confirmed sandbox payment success.
    """
    cashfree_service.assert_sandbox_only()
    res = await db.execute(select(CashfreeTopupOrder).where(CashfreeTopupOrder.order_id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Cashfree top-up order not found")
    if order.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Unauthorized for this top-up order")

    cf_order = await cashfree_service.fetch_sandbox_order(order_id)
    cf_payments = await cashfree_service.fetch_sandbox_order_payments(order_id)

    best_payment: Optional[Dict[str, Any]] = None
    for p in cf_payments:
        if str(p.get("payment_status", "")).upper() == "SUCCESS":
            best_payment = p
            break
    if best_payment is None and cf_payments:
        best_payment = cf_payments[0]

    credited_now, wallet = await _settle_cashfree_order(
        order=order,
        cf_order_status=str(cf_order.get("order_status") or order.order_status),
        cf_order_amount=cf_order.get("order_amount"),
        cf_currency=cf_order.get("order_currency"),
        payment_info=best_payment,
        verified_via="backend_verify",
        db=db,
    )

    return CashfreeVerifyResponse(
        order=_to_status_item(order),
        balance_paise=wallet.balance_paise,
        balance_rupees=wallet.balance_paise / 100.0,
        credited_now=credited_now,
        label=SANDBOX_LABEL,
    )


@router.post("/webhooks/cashfree")
@router.post("/wallet/cashfree/webhook")
async def handle_cashfree_sandbox_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Authenticated Cashfree PG Sandbox Webhook handler.
    Evaluates HMAC-SHA256 signature over raw timestamp + raw body bytes before processing.
    """
    cashfree_service.assert_sandbox_only()
    raw_body = await request.body()
    ts = request.headers.get("x-webhook-timestamp")
    sig = request.headers.get("x-webhook-signature")

    if not cashfree_service.verify_webhook_signature(raw_body=raw_body, timestamp=ts, signature=sig):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Cashfree webhook signature")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid webhook JSON payload")

    event_type = str(payload.get("type") or "").upper()
    data = payload.get("data") or {}
    order_data = data.get("order") or {}
    payment_data = data.get("payment") or {}

    order_id = order_data.get("order_id")
    if not order_id:
        return {"received": True, "ignored": "missing_order_id"}

    res = await db.execute(select(CashfreeTopupOrder).where(CashfreeTopupOrder.order_id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        return {"received": True, "ignored": "unknown_order_id", "order_id": order_id}

    pay_status = str(payment_data.get("payment_status") or "").upper()
    if event_type == "PAYMENT_SUCCESS_WEBHOOK" or pay_status == "SUCCESS":
        target_order_status = "PAID"
    elif event_type == "PAYMENT_USER_DROPPED_WEBHOOK" or pay_status == "USER_DROPPED":
        target_order_status = "USER_DROPPED"
    else:
        target_order_status = pay_status or "FAILED"

    credited_now, _ = await _settle_cashfree_order(
        order=order,
        cf_order_status=target_order_status,
        cf_order_amount=order_data.get("order_amount"),
        cf_currency=order_data.get("order_currency"),
        payment_info=payment_data,
        verified_via="webhook",
        db=db,
    )

    return {
        "received": True,
        "order_id": order.order_id,
        "order_status": order.order_status,
        "credited_now": credited_now,
        "duplicate_ignored": (not credited_now and order.credited),
        "mode": "sandbox",
    }
