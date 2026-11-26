import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.config import settings
from backend.app.core.deps import get_current_user
from backend.app.core.events import event_bus
from backend.app.core.rate_limit import client_identifier, rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models.audit import AuditLog
from backend.app.db.models.cashfree_order import CashfreeTopupOrder, DemoPaymentAttempt
from backend.app.db.models.ledger import LedgerEntry, LedgerTransaction
from backend.app.db.models.notification import Notification
from backend.app.db.models.user import User
from backend.app.db.models.wallet import Wallet
from backend.app.db.session import get_db
from backend.app.api.v1.endpoints.wallet import get_or_create_wallet
from backend.app.api.v1.endpoints.cashfree import _to_status_item
from backend.app.schemas.wallet import (
    CashfreeOrderStatusItem,
    DemoAttemptCreateRequest,
    DemoAttemptResponse,
    DemoAuthorizeRequest,
    DemoConfirmRequest,
    DemoPaymentMethodOption,
    DemoRetryRequest,
    GatewayConfigResponse,
    GatewayOrderCreateRequest,
    GatewayOrderResponse,
    GatewayOutcomeRequest,
    GatewayOutcomeResponse,
    GatewayReceipt,
)
from backend.app.services import cashfree_service

router = APIRouter(prefix="/wallet/gateway", tags=["Demo Payment Gateway"])

SIM_LABEL = "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED"
MAX_DEMO_ATTEMPTS = 5
DEMO_TREASURY_USER_ID = "USR-DEMO-FUNDING-POOL"
DEMO_TREASURY_WALLET_ID = "WLT-DEMO-FUNDING-POOL"
DEMO_TREASURY_INITIAL_PAISE = 100_000_000_00  # ₹100 Crore virtual demo treasury reserve

REAL_VPA_HANDLES = (
    "@okicici",
    "@okhdfcbank",
    "@oksbi",
    "@okaxis",
    "@ybl",
    "@ibl",
    "@axl",
    "@paytm",
    "@apl",
    "@upi",
    "@fbl",
    "@kotak",
)

DEMO_METHODS = [
    DemoPaymentMethodOption(
        id="demo_upi",
        label="UPI",
        dummy_hint="Demo UPI Apps, @facepay-demo ID, or Demo QR",
        badge="Recommended",
    ),
    DemoPaymentMethodOption(
        id="demo_card",
        label="Debit / Credit Card",
        dummy_hint="Fictional Card •••• 4242 (No real card/CVV)",
    ),
    DemoPaymentMethodOption(
        id="demo_netbanking",
        label="Net Banking",
        dummy_hint="Simulated Academic Banks (No password)",
    ),
    DemoPaymentMethodOption(
        id="demo_wallet",
        label="External Wallet",
        dummy_hint="Fictional Partner Wallets (Simulated)",
    ),
]


def is_demo_gateway_enabled() -> bool:
    pmode = (settings.PAYMENT_MODE or "development").strip().lower()
    return (
        pmode in ("development", "sandbox")
        and bool(settings.FACEPAY_DEMO_MODE)
        and not bool(settings.REAL_MONEY_PAYMENTS_ENABLED)
    )


def assert_demo_gateway_enabled() -> None:
    if not is_demo_gateway_enabled():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo payment simulation endpoints are disabled in this payment environment configuration.",
        )


def _method_display_name(method: str) -> str:
    return {
        "demo_upi": "Demo UPI",
        "demo_card": "Demo Debit / Credit Card",
        "demo_netbanking": "Demo Net Banking",
        "demo_wallet": "Demo External Wallet",
    }.get(method, "Demo UPI")


def _ledger_description(method: str) -> str:
    return {
        "demo_upi": "FacePay Demo UPI Wallet Top-Up",
        "demo_card": "FacePay Demo Card Wallet Top-Up",
        "demo_netbanking": "FacePay Demo Net Banking Wallet Top-Up",
        "demo_wallet": "FacePay Demo External Wallet Top-Up",
    }.get(method, "FacePay Demo UPI Wallet Top-Up")


def _default_instrument_label(method: str, sub_method: str, explicit_label: Optional[str], demo_upi_id: Optional[str]) -> str:
    if method == "demo_upi":
        if sub_method == "upi_id":
            raw = (demo_upi_id or "customer@facepay-demo").strip().lower()
            if not re.match(r"^[a-z0-9._-]{2,32}@[a-z0-9.-]{2,32}$", raw):
                raise HTTPException(
                    status_code=400,
                    detail="Enter a fictional Demo UPI ID such as customer@facepay-demo.",
                )
            for real_suffix in REAL_VPA_HANDLES:
                if raw.endswith(real_suffix):
                    raise HTTPException(
                        status_code=400,
                        detail="Real UPI handles are not allowed in Demo Mode. Use customer@facepay-demo.",
                    )
            if not (raw.endswith("@facepay-demo") or raw.endswith("@demo") or "demo" in raw):
                raw = raw.split("@")[0] + "@facepay-demo"
            return raw
        if sub_method == "demo_qr":
            return "Demo QR (Not a real payment QR)"
        chosen = (explicit_label or "Demo UPI App 1").strip()[:80]
        return chosen if chosen else "Demo UPI App 1"
    if method == "demo_card":
        return "Demo Debit Card (•••• 4242)"
    if method == "demo_netbanking":
        return (explicit_label or "FacePay Demo Bank (NetBanking)").strip()[:80]
    return (explicit_label or "PaySim Demo External Wallet").strip()[:80]


def _make_fictional_ref(method: str) -> str:
    prefix = {
        "demo_upi": "UPI-DEMO",
        "demo_card": "CARD-DEMO",
        "demo_netbanking": "NB-DEMO",
        "demo_wallet": "WLT-DEMO",
    }.get(method, "UPI-DEMO")
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _to_attempt_resp(a: Optional[DemoPaymentAttempt]) -> Optional[DemoAttemptResponse]:
    if not a:
        return None
    return DemoAttemptResponse(
        id=a.id,
        order_id=a.order_id,
        attempt_number=a.attempt_number,
        provider=a.provider,
        payment_method=a.payment_method,
        sub_method=a.sub_method,
        instrument_label=a.instrument_label,
        fictional_reference=a.fictional_reference,
        attempt_status=a.attempt_status,
        failure_reason=a.failure_reason,
        authorized_at=a.authorized_at.isoformat() if a.authorized_at else None,
        completed_at=a.completed_at.isoformat() if a.completed_at else None,
        created_at=a.created_at.isoformat(),
    )


def _build_receipt(
    order: CashfreeTopupOrder,
    wallet_balance_paise: int,
    customer_name: Optional[str] = None,
    attempt: Optional[DemoPaymentAttempt] = None,
) -> Optional[GatewayReceipt]:
    if not order.credited or not order.ledger_transaction_id:
        return None
    paid_iso = (order.paid_at or order.completed_at or order.updated_at or order.created_at).isoformat()
    return GatewayReceipt(
        receipt_number=order.receipt_number or f"FP-RCP-{order.order_id[-8:]}",
        order_id=order.order_id,
        transaction_reference=order.cf_payment_id or order.order_id,
        fictional_upi_reference=attempt.fictional_reference if attempt else order.bank_reference,
        ledger_transaction_id=order.ledger_transaction_id,
        payment_method=_method_display_name(order.payment_method or "demo_upi"),
        sub_method=order.upi_sub_method or (attempt.sub_method if attempt else None),
        dummy_instrument=order.dummy_instrument or (attempt.instrument_label if attempt else "Demo UPI"),
        amount_paise=order.amount_paise,
        amount_rupees=order.amount_paise / 100.0,
        currency=order.currency,
        provider_mode=order.provider_mode,
        customer_name=customer_name,
        wallet_balance_rupees=wallet_balance_paise / 100.0,
        paid_at=paid_iso,
        disclaimer=SIM_LABEL,
    )


async def _get_owned_order(order_id: str, user_id: str, db: AsyncSession) -> CashfreeTopupOrder:
    res = await db.execute(select(CashfreeTopupOrder).where(CashfreeTopupOrder.order_id == order_id))
    order = res.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Payment order not found")
    if order.user_id != user_id:
        raise HTTPException(status_code=403, detail="Unauthorized access to payment order")
    return order


async def _get_latest_attempt(
    order_id: str,
    db: AsyncSession,
    attempt_id: Optional[str] = None,
) -> Optional[DemoPaymentAttempt]:
    stmt = select(DemoPaymentAttempt).where(DemoPaymentAttempt.order_id == order_id)
    if attempt_id:
        stmt = stmt.where(DemoPaymentAttempt.id == attempt_id)
    stmt = stmt.order_by(DemoPaymentAttempt.attempt_number.desc(), DemoPaymentAttempt.created_at.desc()).limit(1)
    return (await db.execute(stmt)).scalar_one_or_none()


async def _expire_if_needed(order: CashfreeTopupOrder, attempt: Optional[DemoPaymentAttempt], db: AsyncSession) -> bool:
    if order.credited or order.order_status in ("SUCCESS", "PAID", "FAILED", "CANCELLED", "EXPIRED"):
        return False
    now = datetime.now(timezone.utc)
    exp = _ensure_utc(order.expires_at)
    if exp and exp < now:
        order.order_status = "EXPIRED"
        order.attempt_status = "EXPIRED"
        order.failure_reason = "Simulated payment window expired before confirmation. Zero funds credited."
        order.gateway_message = "Order expired — no funds transferred"
        order.completed_at = now
        if attempt and attempt.attempt_status not in ("SUCCESS", "FAILED", "CANCELLED"):
            attempt.attempt_status = "EXPIRED"
            attempt.failure_reason = order.failure_reason
            attempt.completed_at = now
        await db.commit()
        await db.refresh(order)
        if attempt:
            await db.refresh(attempt)
        return True
    return False


async def _get_or_create_demo_funding_wallet(db: AsyncSession, required_paise: int) -> Wallet:
    treasury_wallet = (
        await db.execute(select(Wallet).where(Wallet.id == DEMO_TREASURY_WALLET_ID))
    ).scalar_one_or_none()
    if not treasury_wallet:
        treasury_user = await db.get(User, DEMO_TREASURY_USER_ID)
        if not treasury_user:
            treasury_user = User(
                id=DEMO_TREASURY_USER_ID,
                name="FacePay Demo Treasury Pool",
                email="demo-funding-pool@facepay.internal",
                phone="",
                password_hash=hash_password(uuid.uuid4().hex),
                role="system",
                status="system",
                workspace="FacePay Simulated Treasury",
            )
            db.add(treasury_user)
            await db.flush()
        treasury_wallet = Wallet(
            id=DEMO_TREASURY_WALLET_ID,
            user_id=DEMO_TREASURY_USER_ID,
            balance_paise=max(DEMO_TREASURY_INITIAL_PAISE, required_paise * 10),
            wallet_type="demo_funding_source",
            status="active",
            daily_limit_paise=DEMO_TREASURY_INITIAL_PAISE,
        )
        db.add(treasury_wallet)
        await db.flush()
    elif treasury_wallet.balance_paise < required_paise:
        treasury_wallet.balance_paise += DEMO_TREASURY_INITIAL_PAISE + required_paise
    return treasury_wallet


async def _settle_demo_success(
    *,
    order: CashfreeTopupOrder,
    attempt: Optional[DemoPaymentAttempt],
    wallet: Wallet,
    current_user: User,
    db: AsyncSession,
) -> GatewayOutcomeResponse:
    now = datetime.now(timezone.utc)
    tx_idem_key = f"DEMO-GW-{order.order_id}"
    dup_tx = (
        await db.execute(select(LedgerTransaction).where(LedgerTransaction.idempotency_key == tx_idem_key))
    ).scalar_one_or_none()
    if dup_tx:
        order.order_status = "SUCCESS"
        order.attempt_status = "SUCCESS"
        order.credited = True
        order.ledger_transaction_id = dup_tx.id
        await db.commit()
        await db.refresh(order)
        await db.refresh(wallet)
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=True,
            receipt=_build_receipt(order, wallet.balance_paise, current_user.name, attempt),
            label=SIM_LABEL,
        )

    receipt_num = f"FP-RCP-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    demo_pay_ref = f"DEMO-PAY-{uuid.uuid4().hex[:8].upper()}"

    claim = await db.execute(
        update(CashfreeTopupOrder)
        .where(
            CashfreeTopupOrder.id == order.id,
            CashfreeTopupOrder.credited == False,  # noqa: E712
            CashfreeTopupOrder.order_status.in_(["CREATED", "AWAITING_AUTHORIZATION", "PROCESSING", "PENDING"]),
        )
        .values(
            credited=True,
            order_status="SUCCESS",
            attempt_status="SUCCESS",
            verified_via="facepay_demo_processor",
            receipt_number=receipt_num,
            cf_payment_id=demo_pay_ref,
            paid_at=now,
            completed_at=now,
        )
    )
    if claim.rowcount == 0:
        await db.commit()
        await db.refresh(order)
        await db.refresh(wallet)
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=True,
            receipt=_build_receipt(order, wallet.balance_paise, current_user.name, attempt),
            label=SIM_LABEL,
        )

    treasury_wallet = await _get_or_create_demo_funding_wallet(db, order.amount_paise)
    treasury_wallet.balance_paise -= order.amount_paise
    wallet.balance_paise += order.amount_paise

    method_key = order.payment_method or "demo_upi"
    tx = LedgerTransaction(
        transaction_type="topup",
        idempotency_key=tx_idem_key,
        description=_ledger_description(method_key),
        amount_paise=order.amount_paise,
        status="completed",
        created_at=now,
    )
    db.add(tx)
    await db.flush()

    # Balanced double-entry postings: debit simulated demo funding source, credit customer wallet
    source_debit_entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=treasury_wallet.id,
        entry_type="debit",
        amount_paise=order.amount_paise,
        balance_after_paise=treasury_wallet.balance_paise,
        created_at=now,
    )
    customer_credit_entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=wallet.id,
        entry_type="credit",
        amount_paise=order.amount_paise,
        balance_after_paise=wallet.balance_paise,
        created_at=now,
    )
    db.add_all([source_debit_entry, customer_credit_entry])

    if attempt:
        attempt.attempt_status = "SUCCESS"
        attempt.authorized_at = attempt.authorized_at or now
        attempt.completed_at = now
        order.bank_reference = attempt.fictional_reference

    order.order_status = "SUCCESS"
    order.attempt_status = "SUCCESS"
    order.credited = True
    order.ledger_transaction_id = tx.id
    order.receipt_number = receipt_num
    order.cf_payment_id = demo_pay_ref
    order.gateway_message = f"FacePay Demo Processor approved simulated payment ({order.dummy_instrument or 'Demo UPI'})"
    order.verified_via = "facepay_demo_processor"
    order.paid_at = now
    order.completed_at = now

    db.add(
        Notification(
            user_id=current_user.id,
            title="Simulated Wallet Top-Up Successful",
            message=(
                f"+₹{order.amount_paise / 100.0:.2f} added via {order.dummy_instrument or 'Demo UPI'}. "
                f"Order: {order.order_id} • Receipt: {receipt_num}. Balance: ₹{wallet.balance_paise / 100.0:.2f}"
            ),
            type="wallet",
        )
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="gateway.demo_credited",
            resource_type="cashfree_topup_order",
            resource_id=order.order_id,
            details={
                "order_id": order.order_id,
                "receipt_number": receipt_num,
                "ledger_transaction_id": tx.id,
                "amount_paise": order.amount_paise,
                "processor": "facepay_demo_processor",
                "provider_mode": order.provider_mode,
                "payment_method": method_key,
                "fictional_reference": attempt.fictional_reference if attempt else None,
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    await db.refresh(wallet)
    if attempt:
        await db.refresh(attempt)

    await event_bus.publish(
        "WALLET_UPDATED",
        {
            "user_id": current_user.id,
            "order_id": order.order_id,
            "receipt_number": receipt_num,
            "amount_paise": order.amount_paise,
            "amount_rupees": order.amount_paise / 100.0,
            "new_balance_rupees": wallet.balance_paise / 100.0,
            "source": "facepay_demo_processor",
        },
    )

    return GatewayOutcomeResponse(
        order=_to_status_item(order),
        attempt=_to_attempt_resp(attempt),
        balance_paise=wallet.balance_paise,
        balance_rupees=wallet.balance_paise / 100.0,
        credited_now=True,
        duplicate_ignored=False,
        receipt=_build_receipt(order, wallet.balance_paise, current_user.name, attempt),
        label=SIM_LABEL,
    )


async def _apply_non_success(
    *,
    order: CashfreeTopupOrder,
    attempt: Optional[DemoPaymentAttempt],
    wallet: Wallet,
    current_user: User,
    new_status: str,
    attempt_status: str,
    reason: str,
    db: AsyncSession,
) -> GatewayOutcomeResponse:
    now = datetime.now(timezone.utc)
    order.order_status = new_status
    order.attempt_status = attempt_status
    order.failure_reason = reason if new_status != "PROCESSING" else None
    order.gateway_message = reason
    order.verified_via = "facepay_demo_processor"
    if new_status in ("FAILED", "CANCELLED", "EXPIRED"):
        order.completed_at = now
    if attempt:
        attempt.attempt_status = attempt_status
        attempt.failure_reason = reason
        if attempt_status in ("FAILED", "CANCELLED", "EXPIRED", "TIMED_OUT"):
            attempt.completed_at = now
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action=f"gateway.demo_{new_status.lower()}",
            resource_type="cashfree_topup_order",
            resource_id=order.order_id,
            details={
                "order_status": new_status,
                "attempt_status": attempt_status,
                "amount_paise": order.amount_paise,
                "credited": False,
                "processor": "facepay_demo_processor",
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    if attempt:
        await db.refresh(attempt)
    return GatewayOutcomeResponse(
        order=_to_status_item(order),
        attempt=_to_attempt_resp(attempt),
        balance_paise=wallet.balance_paise,
        balance_rupees=wallet.balance_paise / 100.0,
        credited_now=False,
        duplicate_ignored=False,
        receipt=None,
        label=SIM_LABEL,
    )


@router.get("/config", response_model=GatewayConfigResponse)
async def get_gateway_config(current_user: User = Depends(get_current_user)):
    """
    Expose active server-side payment environment, provider configuration, and supported methods.
    Never derives payment mode from client NODE_ENV and never exposes external secrets.
    """
    payment_mode = (settings.PAYMENT_MODE or "development").strip().lower()
    if payment_mode not in ("development", "sandbox", "production"):
        payment_mode = "sandbox"

    cashfree_ok = cashfree_service.is_cashfree_sandbox_configured()
    demo_ok = is_demo_gateway_enabled()
    configured_default = (settings.PAYMENT_PROVIDER_MODE or "demo_simulator").strip().lower()
    if configured_default not in ("demo_simulator", "cashfree_sandbox"):
        configured_default = "demo_simulator"

    if configured_default == "cashfree_sandbox" and cashfree_ok:
        active_mode = "cashfree_sandbox"
    elif demo_ok:
        active_mode = "demo_simulator"
    elif cashfree_ok:
        active_mode = "cashfree_sandbox"
    else:
        active_mode = "demo_simulator"

    cf_msg = (
        "Cashfree Sandbox Configured (Test Mode Only)"
        if cashfree_ok
        else "Cashfree Sandbox Not Configured"
    )
    return GatewayConfigResponse(
        payment_mode=payment_mode,  # type: ignore[arg-type]
        default_provider_mode=configured_default,  # type: ignore[arg-type]
        active_provider_mode=active_mode,  # type: ignore[arg-type]
        demo_mode_enabled=demo_ok,
        cashfree_configured=cashfree_ok,
        cashfree_env="sandbox",
        cashfree_sdk_mode="sandbox",
        cashfree_status_message=cf_msg,
        demo_simulator_available=demo_ok,
        default_method="demo_upi",
        label=SIM_LABEL,
        payment_methods=DEMO_METHODS,
    )


@router.get("/orders", response_model=List[CashfreeOrderStatusItem])
async def list_my_gateway_orders(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List top-up gateway orders scoped strictly to the authenticated user."""
    res = await db.execute(
        select(CashfreeTopupOrder)
        .where(CashfreeTopupOrder.user_id == current_user.id)
        .order_by(CashfreeTopupOrder.created_at.desc())
        .limit(25)
    )
    orders = res.scalars().all()
    now = datetime.now(timezone.utc)
    changed = False
    for o in orders:
        exp = _ensure_utc(o.expires_at)
        if not o.credited and o.order_status in ("CREATED", "AWAITING_AUTHORIZATION", "PROCESSING", "PENDING") and exp and exp < now:
            o.order_status = "EXPIRED"
            o.attempt_status = "EXPIRED"
            o.failure_reason = "Top-up checkout session expired before completion"
            o.completed_at = now
            changed = True
    if changed:
        await db.commit()
    return [_to_status_item(o) for o in orders]


@router.get("/orders/{order_id}", response_model=GatewayOrderResponse)
async def get_gateway_order_status(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Fetch authoritative server status of a gateway order and its latest attempt (for Refresh Status)."""
    order = await _get_owned_order(order_id, current_user.id, db)
    attempt = await _get_latest_attempt(order.order_id, db)
    await _expire_if_needed(order, attempt, db)
    return GatewayOrderResponse(
        order=_to_status_item(order),
        latest_attempt=_to_attempt_resp(attempt),
        customer_name=current_user.name,
        payment_session_id=order.payment_session_id,
        label=SIM_LABEL if order.provider_mode != "cashfree_sandbox" else "CASHFREE SANDBOX — NO REAL MONEY",
    )


@router.post("/orders", response_model=GatewayOrderResponse)
async def create_gateway_topup_order(
    req: GatewayOrderCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Create a pending simulated wallet top-up order for the authenticated customer.
    State upon creation: CREATED (UPI selected by default).
    Never trusts customer ID from browser and NEVER credits the wallet on order creation.
    """
    rate_limiter.check("gateway_create", client_identifier(request, current_user.id), 30, 60)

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

    selected_mode = req.provider_mode or "demo_simulator"

    if selected_mode == "cashfree_sandbox":
        cashfree_service.assert_sandbox_only()
        if not cashfree_service.is_cashfree_sandbox_configured():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Cashfree Sandbox Not Configured. Select FacePay Demo Simulator explicitly.",
            )
        wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
        idem_key = (req.idempotency_key or "").strip() or f"CF-ORD-{uuid.uuid4().hex[:14].upper()}"
        existing = (
            await db.execute(
                select(CashfreeTopupOrder).where(
                    CashfreeTopupOrder.idempotency_key == idem_key,
                    CashfreeTopupOrder.user_id == current_user.id,
                )
            )
        ).scalar_one_or_none()
        if existing:
            return GatewayOrderResponse(
                order=_to_status_item(existing),
                customer_name=current_user.name,
                payment_session_id=existing.payment_session_id,
                label="CASHFREE SANDBOX — NO REAL MONEY",
            )

        order_id = f"CF-TOPUP-{uuid.uuid4().hex[:12].upper()}"
        return_url = None
        if req.return_origin and req.return_origin.startswith(("http://localhost", "http://127.0.0.1", "https://")):
            return_url = f"{req.return_origin.rstrip('/')}/user/wallet?cashfree_order_id={{order_id}}"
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
        expires_at = now + timedelta(minutes=settings.GATEWAY_ORDER_EXPIRY_MINUTES)
        order_row = CashfreeTopupOrder(
            order_id=order_id,
            cf_order_id=str(cf_resp.get("cf_order_id") or "") or None,
            user_id=current_user.id,
            wallet_id=wallet.id,
            amount_paise=req.amount_paise,
            currency="INR",
            provider_mode="cashfree_sandbox",
            idempotency_key=idem_key,
            payment_session_id=cf_resp["payment_session_id"],
            order_status=str(cf_resp.get("order_status") or "ACTIVE").upper(),
            payment_method=req.payment_method,
            dummy_instrument="Cashfree Sandbox Gateway",
            credited=False,
            expires_at=expires_at,
        )
        db.add(order_row)
        db.add(
            AuditLog(
                actor_id=current_user.id,
                action="gateway.cashfree_order_created",
                resource_type="cashfree_topup_order",
                resource_id=order_id,
                details={"amount_paise": req.amount_paise, "provider_mode": "cashfree_sandbox"},
            )
        )
        await db.commit()
        await db.refresh(order_row)
        return GatewayOrderResponse(
            order=_to_status_item(order_row),
            customer_name=current_user.name,
            payment_session_id=order_row.payment_session_id,
            label="CASHFREE SANDBOX — NO REAL MONEY",
        )

    # Demo payment simulation order (disabled in production config)
    assert_demo_gateway_enabled()
    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)

    idem_key = (req.idempotency_key or "").strip() or f"GW-ORD-{uuid.uuid4().hex[:14].upper()}"
    existing = (
        await db.execute(
            select(CashfreeTopupOrder).where(
                CashfreeTopupOrder.idempotency_key == idem_key,
                CashfreeTopupOrder.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if existing:
        latest = await _get_latest_attempt(existing.order_id, db)
        return GatewayOrderResponse(
            order=_to_status_item(existing),
            latest_attempt=_to_attempt_resp(latest),
            customer_name=current_user.name,
            payment_session_id=existing.payment_session_id,
            label=SIM_LABEL,
        )

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.GATEWAY_ORDER_EXPIRY_MINUTES)
    order_id = f"FP-DEMO-{uuid.uuid4().hex[:8].upper()}"

    order_row = CashfreeTopupOrder(
        order_id=order_id,
        user_id=current_user.id,
        wallet_id=wallet.id,
        amount_paise=req.amount_paise,
        currency="INR",
        provider_mode="demo_simulator",
        idempotency_key=idem_key,
        payment_session_id=f"demo_session_{uuid.uuid4().hex[:16]}",
        order_status="CREATED",
        attempt_status="NONE",
        attempt_count=0,
        payment_method=req.payment_method or "demo_upi",
        dummy_instrument="Demo UPI",
        gateway_message="Demo checkout order created — awaiting method selection",
        credited=False,
        expires_at=expires_at,
    )
    db.add(order_row)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="gateway.demo_order_created",
            resource_type="cashfree_topup_order",
            resource_id=order_id,
            details={
                "amount_paise": req.amount_paise,
                "provider_mode": "demo_simulator",
                "default_method": req.payment_method or "demo_upi",
                "state": "CREATED",
            },
        )
    )
    await db.commit()
    await db.refresh(order_row)

    return GatewayOrderResponse(
        order=_to_status_item(order_row),
        latest_attempt=None,
        customer_name=current_user.name,
        payment_session_id=order_row.payment_session_id,
        label=SIM_LABEL,
    )


@router.post("/orders/{order_id}/attempt", response_model=GatewayOrderResponse)
async def select_method_and_create_attempt(
    order_id: str,
    req: DemoAttemptCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Create a DemoPaymentAttempt when the customer chooses UPI (App/ID/QR) or Card/NetBanking/Wallet.
    Validates transition: CREATED | AWAITING_AUTHORIZATION -> AWAITING_AUTHORIZATION.
    """
    assert_demo_gateway_enabled()
    order = await _get_owned_order(order_id, current_user.id, db)
    if order.provider_mode != "demo_simulator":
        raise HTTPException(status_code=400, detail="Only FacePay Demo orders support simulated method attempts.")

    latest = await _get_latest_attempt(order.order_id, db)
    if await _expire_if_needed(order, latest, db):
        raise HTTPException(status_code=409, detail="Order expired before payment method authorization.")

    if order.order_status == "SUCCESS" or order.credited:
        raise HTTPException(status_code=409, detail="Order is already completed and credited.")
    if order.order_status in ("CANCELLED", "EXPIRED", "FAILED", "PROCESSING"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot start attempt from state {order.order_status}. Explicit retry required on failure.",
        )

    idem = (req.idempotency_key or "").strip() or None
    if idem:
        dup_attempt = (
            await db.execute(
                select(DemoPaymentAttempt).where(
                    DemoPaymentAttempt.idempotency_key == idem,
                    DemoPaymentAttempt.order_id == order.order_id,
                )
            )
        ).scalar_one_or_none()
        if dup_attempt:
            return GatewayOrderResponse(
                order=_to_status_item(order),
                latest_attempt=_to_attempt_resp(dup_attempt),
                customer_name=current_user.name,
                payment_session_id=order.payment_session_id,
                label=SIM_LABEL,
            )

    if order.attempt_count >= MAX_DEMO_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Maximum demo payment attempts reached for this order.")

    instrument = _default_instrument_label(req.payment_method, req.sub_method, req.instrument_label, req.demo_upi_id)
    fictional_ref = _make_fictional_ref(req.payment_method)
    next_num = int(order.attempt_count or 0) + 1

    attempt = DemoPaymentAttempt(
        order_id=order.order_id,
        user_id=current_user.id,
        attempt_number=next_num,
        provider="facepay_demo",
        payment_method=req.payment_method,
        sub_method=req.sub_method,
        instrument_label=instrument,
        fictional_reference=fictional_ref,
        attempt_status="AWAITING_AUTHORIZATION",
        idempotency_key=idem,
    )
    db.add(attempt)

    order.order_status = "AWAITING_AUTHORIZATION"
    order.attempt_status = "AWAITING_AUTHORIZATION"
    order.attempt_count = next_num
    order.payment_method = req.payment_method
    order.upi_sub_method = req.sub_method
    order.dummy_instrument = instrument
    order.bank_reference = fictional_ref
    order.gateway_message = f"Awaiting simulated customer authorization via {instrument}"

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="gateway.demo_attempt_created",
            resource_type="cashfree_topup_order",
            resource_id=order.order_id,
            details={
                "attempt_number": next_num,
                "payment_method": req.payment_method,
                "sub_method": req.sub_method,
                "instrument_label": instrument,
                "fictional_reference": fictional_ref,
            },
        )
    )
    await db.commit()
    await db.refresh(order)
    await db.refresh(attempt)

    return GatewayOrderResponse(
        order=_to_status_item(order),
        latest_attempt=_to_attempt_resp(attempt),
        customer_name=current_user.name,
        payment_session_id=order.payment_session_id,
        label=SIM_LABEL,
    )


@router.post("/orders/{order_id}/authorize", response_model=GatewayOrderResponse)
async def authorize_demo_attempt(
    order_id: str,
    req: DemoAuthorizeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Transition AWAITING_AUTHORIZATION -> PROCESSING after explicit customer demo confirmation.
    Prevents invalid state transitions such as SUCCESS -> PROCESSING or FAILED -> PROCESSING.
    """
    assert_demo_gateway_enabled()
    order = await _get_owned_order(order_id, current_user.id, db)
    if order.provider_mode != "demo_simulator":
        raise HTTPException(status_code=400, detail="Only FacePay Demo orders use demo authorization.")

    attempt = await _get_latest_attempt(order.order_id, db, req.attempt_id)
    if await _expire_if_needed(order, attempt, db):
        raise HTTPException(status_code=409, detail="Order expired before authorization.")

    if order.order_status == "SUCCESS" or order.credited:
        raise HTTPException(status_code=409, detail="Invalid transition: SUCCESS order cannot transition to PROCESSING.")
    if order.order_status != "AWAITING_AUTHORIZATION":
        raise HTTPException(
            status_code=409,
            detail=f"Invalid transition: cannot authorize order in state {order.order_status}.",
        )

    now = datetime.now(timezone.utc)
    order.order_status = "PROCESSING"
    order.attempt_status = "PROCESSING"
    order.gateway_message = f"Processing simulated {order.dummy_instrument or 'Demo UPI'} authorization..."
    if attempt:
        attempt.attempt_status = "PROCESSING"
        attempt.authorized_at = now

    await db.commit()
    await db.refresh(order)
    if attempt:
        await db.refresh(attempt)

    return GatewayOrderResponse(
        order=_to_status_item(order),
        latest_attempt=_to_attempt_resp(attempt),
        customer_name=current_user.name,
        payment_session_id=order.payment_session_id,
        label=SIM_LABEL,
    )


@router.post("/orders/{order_id}/confirm", response_model=GatewayOutcomeResponse)
async def confirm_demo_payment(
    order_id: str,
    req: DemoConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Finalize simulated PROCESSING order to SUCCESS | FAILED | CANCELLED | PROCESSING(timeout).
    - Credits customer wallet strictly once only on valid PROCESSING -> SUCCESS transition.
    - Rejects FAILED -> SUCCESS directly (must use explicit /retry flow).
    - Repeating SUCCESS on already credited order returns idempotent duplicate_ignored=True.
    """
    assert_demo_gateway_enabled()
    order = await _get_owned_order(order_id, current_user.id, db)
    if order.provider_mode != "demo_simulator":
        raise HTTPException(status_code=400, detail="External Cashfree Sandbox orders use server verification, not demo confirm.")

    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    attempt = await _get_latest_attempt(order.order_id, db, req.attempt_id)

    # Idempotent repeat of completed SUCCESS order -> never double-credit
    if order.credited or order.order_status == "SUCCESS":
        if req.action != "success":
            raise HTTPException(status_code=409, detail="Completed order cannot be altered.")
        await db.refresh(wallet)
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=True,
            receipt=_build_receipt(order, wallet.balance_paise, current_user.name, attempt),
            label=SIM_LABEL,
        )

    if await _expire_if_needed(order, attempt, db):
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=False,
            receipt=None,
            label=SIM_LABEL,
        )

    if order.order_status in ("CANCELLED", "EXPIRED"):
        raise HTTPException(status_code=409, detail=f"Order in terminal state {order.order_status} cannot be processed.")

    if order.order_status == "FAILED":
        raise HTTPException(
            status_code=409,
            detail="Invalid transition: FAILED order cannot transition to SUCCESS without explicit retry.",
        )

    if order.order_status not in ("PROCESSING", "AWAITING_AUTHORIZATION") and req.action != "cancel":
        raise HTTPException(
            status_code=409,
            detail=f"Invalid transition from {order.order_status} to {req.action.upper()}.",
        )

    if req.action == "fail":
        return await _apply_non_success(
            order=order,
            attempt=attempt,
            wallet=wallet,
            current_user=current_user,
            new_status="FAILED",
            attempt_status="FAILED",
            reason="Simulated payment declined by Demo Test Mode. Zero funds were transferred.",
            db=db,
        )

    if req.action == "cancel":
        return await _apply_non_success(
            order=order,
            attempt=attempt,
            wallet=wallet,
            current_user=current_user,
            new_status="CANCELLED",
            attempt_status="CANCELLED",
            reason="Checkout cancelled by customer. Zero funds credited.",
            db=db,
        )

    if req.action == "timeout":
        return await _apply_non_success(
            order=order,
            attempt=attempt,
            wallet=wallet,
            current_user=current_user,
            new_status="PROCESSING",
            attempt_status="TIMED_OUT",
            reason="Simulated bank/UPI confirmation pending verification. Wallet NOT credited while pending.",
            db=db,
        )

    # Transition to SUCCESS & post balanced ledger credit atomically
    return await _settle_demo_success(
        order=order,
        attempt=attempt,
        wallet=wallet,
        current_user=current_user,
        db=db,
    )


@router.post("/orders/{order_id}/retry", response_model=GatewayOrderResponse)
async def retry_demo_order(
    order_id: str,
    req: DemoRetryRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Explicit permitted retry flow for FAILED or timed-out PROCESSING demo orders.
    Creates a new DemoPaymentAttempt and resets order to AWAITING_AUTHORIZATION.
    """
    assert_demo_gateway_enabled()
    order = await _get_owned_order(order_id, current_user.id, db)
    if order.provider_mode != "demo_simulator":
        raise HTTPException(status_code=400, detail="Retry is only supported for FacePay Demo orders.")

    latest = await _get_latest_attempt(order.order_id, db)
    if await _expire_if_needed(order, latest, db):
        raise HTTPException(status_code=409, detail="Order expired and cannot be retried.")

    if order.order_status == "SUCCESS" or order.credited:
        raise HTTPException(status_code=409, detail="Completed orders cannot be retried.")
    if order.order_status not in ("FAILED", "PROCESSING"):
        raise HTTPException(status_code=409, detail=f"Cannot retry order in state {order.order_status}.")
    if order.attempt_count >= MAX_DEMO_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Maximum retry limit reached for this demo order.")

    method = req.payment_method or order.payment_method or "demo_upi"
    sub = req.sub_method or order.upi_sub_method or ("upi_app" if method == "demo_upi" else "card")
    instrument = _default_instrument_label(method, sub, req.instrument_label or order.dummy_instrument, req.demo_upi_id)
    fictional_ref = _make_fictional_ref(method)
    next_num = int(order.attempt_count or 0) + 1

    attempt = DemoPaymentAttempt(
        order_id=order.order_id,
        user_id=current_user.id,
        attempt_number=next_num,
        provider="facepay_demo",
        payment_method=method,
        sub_method=sub,
        instrument_label=instrument,
        fictional_reference=fictional_ref,
        attempt_status="AWAITING_AUTHORIZATION",
    )
    db.add(attempt)

    order.order_status = "AWAITING_AUTHORIZATION"
    order.attempt_status = "AWAITING_AUTHORIZATION"
    order.attempt_count = next_num
    order.payment_method = method
    order.upi_sub_method = sub
    order.dummy_instrument = instrument
    order.bank_reference = fictional_ref
    order.failure_reason = None
    order.gateway_message = f"Retry attempt #{next_num} awaiting authorization"

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="gateway.demo_retry",
            resource_type="cashfree_topup_order",
            resource_id=order.order_id,
            details={"attempt_number": next_num, "payment_method": method, "sub_method": sub},
        )
    )
    await db.commit()
    await db.refresh(order)
    await db.refresh(attempt)

    return GatewayOrderResponse(
        order=_to_status_item(order),
        latest_attempt=_to_attempt_resp(attempt),
        customer_name=current_user.name,
        payment_session_id=order.payment_session_id,
        label=SIM_LABEL,
    )


@router.post("/orders/{order_id}/outcome", response_model=GatewayOutcomeResponse)
async def submit_demo_gateway_outcome(
    order_id: str,
    req: GatewayOutcomeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Unified state-validated outcome endpoint.
    Supports cancel/expire from any non-terminal state, fail/timeout, and idempotent success.
    Explicitly rejects FAILED -> SUCCESS without /retry.
    """
    assert_demo_gateway_enabled()
    order = await _get_owned_order(order_id, current_user.id, db)
    if order.provider_mode != "demo_simulator":
        raise HTTPException(
            status_code=400,
            detail="Demo outcome actions are disabled on external Cashfree Sandbox orders. Use server verification instead.",
        )

    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    attempt = await _get_latest_attempt(order.order_id, db, req.attempt_id)

    if order.credited or order.order_status == "SUCCESS":
        await db.refresh(wallet)
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=True,
            receipt=_build_receipt(order, wallet.balance_paise, current_user.name, attempt),
            label=SIM_LABEL,
        )

    if order.order_status in ("CANCELLED", "EXPIRED"):
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=True,
            receipt=None,
            label=SIM_LABEL,
        )

    if order.order_status == "FAILED":
        if req.action == "cancel":
            return await _apply_non_success(
                order=order,
                attempt=attempt,
                wallet=wallet,
                current_user=current_user,
                new_status="CANCELLED",
                attempt_status="CANCELLED",
                reason="Order closed after failed attempt. Zero funds credited.",
                db=db,
            )
        raise HTTPException(
            status_code=409,
            detail="Invalid transition: FAILED order cannot transition to SUCCESS without explicit retry.",
        )

    if await _expire_if_needed(order, attempt, db):
        return GatewayOutcomeResponse(
            order=_to_status_item(order),
            attempt=_to_attempt_resp(attempt),
            balance_paise=wallet.balance_paise,
            balance_rupees=wallet.balance_paise / 100.0,
            credited_now=False,
            duplicate_ignored=False,
            receipt=None,
            label=SIM_LABEL,
        )

    if req.action in ("fail", "cancel", "expire", "timeout"):
        new_status = {
            "fail": "FAILED",
            "cancel": "CANCELLED",
            "expire": "EXPIRED",
            "timeout": "PROCESSING",
        }[req.action]
        att_status = "TIMED_OUT" if req.action == "timeout" else new_status
        msg_map = {
            "FAILED": "Simulated bank/UPI decline in FacePay Demo Checkout. Zero funds credited.",
            "CANCELLED": "Payment cancelled by customer before completion. Zero funds credited.",
            "EXPIRED": "Checkout session expired. Zero funds credited.",
            "PROCESSING": "Payment status pending confirmation. Wallet NOT credited while pending.",
        }
        return await _apply_non_success(
            order=order,
            attempt=attempt,
            wallet=wallet,
            current_user=current_user,
            new_status=new_status,
            attempt_status=att_status,
            reason=msg_map[new_status],
            db=db,
        )

    return await _settle_demo_success(
        order=order,
        attempt=attempt,
        wallet=wallet,
        current_user=current_user,
        db=db,
    )
