import uuid
from typing import Optional, List, Dict, Tuple
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.payment_auth import ensure_customer_approval_challenge, ensure_utc
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.store import Store
from backend.app.db.models.payment import PaymentSession, Receipt
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.db.models.notification import Notification
from backend.app.db.models.cashfree_order import CashfreeTopupOrder
from backend.app.core.events import event_bus
from backend.app.schemas.payment import PendingApprovalItem
from backend.app.schemas.wallet import (
    WalletResponse, TopUpRequest, TransferRequest, TransactionResponse,
    LedgerEntryResponse, WalletHistoryResponse
)

router = APIRouter(prefix="/wallet", tags=["Wallet"])


async def get_or_create_wallet(user_id: str, role: str, db: AsyncSession) -> Wallet:
    result = await db.execute(select(Wallet).where(Wallet.user_id == user_id))
    wallet = result.scalar_one_or_none()
    if not wallet:
        wallet_type = "merchant" if role == "store" else "customer"
        wallet = Wallet(
            user_id=user_id,
            balance_paise=0,
            wallet_type=wallet_type,
            status="active"
        )
        db.add(wallet)
        await db.commit()
        await db.refresh(wallet)
    return wallet


def _build_entry_resp(entry: LedgerEntry) -> LedgerEntryResponse:
    return LedgerEntryResponse(
        id=entry.id,
        entry_type="credit" if entry.entry_type == "credit" else "debit",
        amount_paise=entry.amount_paise,
        amount_rupees=entry.amount_paise / 100.0,
        balance_after_paise=entry.balance_after_paise,
        balance_after_rupees=entry.balance_after_paise / 100.0,
        created_at=entry.created_at.isoformat(),
    )


@router.get("", response_model=WalletResponse)
async def get_wallet(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    return WalletResponse(
        id=wallet.id,
        user_id=wallet.user_id,
        balance_paise=wallet.balance_paise,
        balance_rupees=wallet.balance_paise / 100.0,
        currency="INR",
        wallet_type=wallet.wallet_type,
        status=wallet.status,
        daily_spent_paise=wallet.daily_spent_paise,
        daily_limit_paise=wallet.daily_limit_paise
    )


@router.get("/pending-approvals", response_model=List[PendingApprovalItem])
async def list_pending_payment_approvals(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Customer-only endpoint returning active face-matched POS payment sessions awaiting
    this authenticated customer's explicit approval. Mints/returns the customer-bound
    single-use HMAC approval token strictly to the owning customer session.
    """
    now = datetime.now(timezone.utc)
    stmt = (
        select(PaymentSession, Store)
        .outerjoin(Store, PaymentSession.store_id == Store.id)
        .where(
            PaymentSession.customer_user_id == current_user.id,
            PaymentSession.status == "AWAITING_AUTHORIZATION",
            PaymentSession.liveness_status == "LIVE",
        )
        .order_by(PaymentSession.created_at.desc())
        .limit(10)
    )
    rows = (await db.execute(stmt)).all()
    items: List[PendingApprovalItem] = []
    for payment, store in rows:
        if ensure_utc(payment.expires_at) <= now:
            payment.status = "EXPIRED"
            payment.failure_reason = "Payment session expired before customer authorization"
            payment.capture_auth_token = None
            payment.auth_token_expires_at = None
            await db.commit()
            continue

        proof, token_exp = await ensure_customer_approval_challenge(payment, db)
        items.append(
            PendingApprovalItem(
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
        )
    return items


@router.post("/topups", response_model=TransactionResponse)
@router.post("/topup", response_model=TransactionResponse)
async def top_up_wallet(
    req: TopUpRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if settings.ENV.strip().lower() == "production" or not settings.FACEPAY_DEMO_MODE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo payment simulation endpoints are disabled in production/live configuration.",
        )
    if req.amount_paise < settings.MIN_TOPUP_PAISE:
        raise HTTPException(
            status_code=400,
            detail=f"Minimum top-up amount is ₹{settings.MIN_TOPUP_PAISE / 100.0:.2f}"
        )
    if req.amount_paise > settings.MAX_TOPUP_PAISE:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum top-up amount is ₹{settings.MAX_TOPUP_PAISE / 100.0:.2f}"
        )

    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)

    # Check idempotency
    key = req.idempotency_key or f"TOPUP-{uuid.uuid4().hex[:12].upper()}"
    existing = await db.execute(
        select(LedgerTransaction).where(LedgerTransaction.idempotency_key == key)
    )
    dup = existing.scalar_one_or_none()
    if dup:
        entry_res = await db.execute(
            select(LedgerEntry).where(LedgerEntry.transaction_id == dup.id, LedgerEntry.wallet_id == wallet.id)
        )
        dup_entry = entry_res.scalar_one_or_none()
        return TransactionResponse(
            id=dup.id,
            transaction_type=dup.transaction_type,
            direction="credit",
            amount_paise=dup.amount_paise,
            amount_rupees=dup.amount_paise / 100.0,
            signed_amount_paise=dup.amount_paise,
            signed_amount_rupees=dup.amount_paise / 100.0,
            description=dup.description,
            display_description="Simulated Wallet Top-Up (Demo Funds)",
            reference=f"DEMO-{dup.id[:8].upper()}",
            counterparty="Simulated Demo Gateway",
            biometric_verified=False,
            status=dup.status,
            created_at=dup.created_at.isoformat(),
            entries=[_build_entry_resp(dup_entry)] if dup_entry else []
        )

    # Execute atomic ledger credit
    now = datetime.now(timezone.utc)
    wallet.balance_paise += req.amount_paise

    tx = LedgerTransaction(
        transaction_type="topup",
        idempotency_key=key,
        description="Simulated Wallet Top-Up (Demo Funds)",
        amount_paise=req.amount_paise,
        status="completed",
        created_at=now
    )
    db.add(tx)
    await db.flush()

    entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=wallet.id,
        entry_type="credit",
        amount_paise=req.amount_paise,
        balance_after_paise=wallet.balance_paise,
        created_at=now
    )
    db.add(entry)

    notif = Notification(
        user_id=current_user.id,
        title="Demo Wallet Funded",
        message=f"Added +₹{req.amount_paise / 100.0:.2f} in simulated demo funds. Balance: ₹{wallet.balance_paise / 100.0:.2f}",
        type="wallet"
    )
    db.add(notif)
    await db.commit()

    await event_bus.publish("WALLET_UPDATED", {
        "user_id": current_user.id,
        "amount_paise": req.amount_paise,
        "amount_rupees": req.amount_paise / 100.0,
        "new_balance_rupees": wallet.balance_paise / 100.0
    })

    return TransactionResponse(
        id=tx.id,
        transaction_type=tx.transaction_type,
        direction="credit",
        amount_paise=tx.amount_paise,
        amount_rupees=tx.amount_paise / 100.0,
        signed_amount_paise=tx.amount_paise,
        signed_amount_rupees=tx.amount_paise / 100.0,
        description=tx.description,
        display_description="Simulated Wallet Top-Up (Demo Funds)",
        reference=f"DEMO-{tx.id[:8].upper()}",
        counterparty="Simulated Demo Gateway",
        biometric_verified=False,
        status=tx.status,
        created_at=now.isoformat(),
        entries=[_build_entry_resp(entry)]
    )


@router.get("/transactions", response_model=WalletHistoryResponse)
async def get_wallet_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """
    Return the authenticated user's authoritative double-entry ledger history.
    Direction, signed amounts, references, and post-transaction balances are computed
    server-side from LedgerEntry + PaymentSession + Receipt + Store — never from string signs.
    """
    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)

    stmt = (
        select(LedgerEntry, LedgerTransaction)
        .join(LedgerTransaction, LedgerEntry.transaction_id == LedgerTransaction.id)
        .where(LedgerEntry.wallet_id == wallet.id)
        .order_by(LedgerEntry.created_at.desc())
        .limit(100)
    )
    rows = (await db.execute(stmt)).all()

    # Prefetch payment sessions, stores, receipts, and counterparty names
    session_ids = [tx.payment_session_id for _, tx in rows if tx.payment_session_id]
    payment_map: Dict[str, Tuple[PaymentSession, Optional[Store], Optional[Receipt], Optional[str]]] = {}
    if session_ids:
        p_stmt = (
            select(PaymentSession, Store, Receipt, User.name)
            .outerjoin(Store, PaymentSession.store_id == Store.id)
            .outerjoin(Receipt, PaymentSession.receipt_id == Receipt.id)
            .outerjoin(User, PaymentSession.customer_user_id == User.id)
            .where(PaymentSession.id.in_(session_ids))
        )
        for p, s, r, cname in (await db.execute(p_stmt)).all():
            payment_map[p.id] = (p, s, r, cname)

    transfer_tx_ids = [tx.id for _, tx in rows if tx.transaction_type == "transfer"]
    transfer_counterparty_map: Dict[str, str] = {}
    if transfer_tx_ids:
        cp_stmt = (
            select(LedgerEntry.transaction_id, User.name)
            .join(Wallet, LedgerEntry.wallet_id == Wallet.id)
            .join(User, Wallet.user_id == User.id)
            .where(
                LedgerEntry.transaction_id.in_(transfer_tx_ids),
                LedgerEntry.wallet_id != wallet.id,
            )
        )
        for tid, uname in (await db.execute(cp_stmt)).all():
            transfer_counterparty_map[tid] = uname

    topup_tx_ids = [tx.id for _, tx in rows if tx.transaction_type == "topup"]
    cashfree_map: Dict[str, CashfreeTopupOrder] = {}
    if topup_tx_ids:
        cf_stmt = select(CashfreeTopupOrder).where(CashfreeTopupOrder.ledger_transaction_id.in_(topup_tx_ids))
        for cf_row in (await db.execute(cf_stmt)).scalars().all():
            if cf_row.ledger_transaction_id:
                cashfree_map[cf_row.ledger_transaction_id] = cf_row

    tx_list: List[TransactionResponse] = []
    for entry, tx in rows:
        direction = "credit" if entry.entry_type == "credit" else "debit"
        signed_paise = entry.amount_paise if direction == "credit" else -entry.amount_paise
        signed_rupees = signed_paise / 100.0

        reference = f"TXN-{tx.id[:8].upper()}"
        counterparty = "FacePay"
        display_desc = tx.description
        receipt_num: Optional[str] = None
        bio_verified = False

        if tx.transaction_type == "payment":
            p_info = payment_map.get(tx.payment_session_id or "")
            payment_obj = p_info[0] if p_info else None
            store_obj = p_info[1] if p_info else None
            receipt_obj = p_info[2] if p_info else None
            customer_name = p_info[3] if p_info else None

            store_name = store_obj.name if store_obj else (receipt_obj.merchant_name if receipt_obj else "Retail Merchant")
            receipt_num = receipt_obj.receipt_number if receipt_obj else None
            reference = receipt_num or tx.payment_session_id or f"PAY-{tx.id[:8].upper()}"
            bio_verified = bool(payment_obj and payment_obj.identification_log_id)

            if direction == "debit":
                counterparty = store_name
                display_desc = f"FacePay Payment at {store_name}"
            else:
                counterparty = customer_name or (receipt_obj.customer_name if receipt_obj else "FacePay Customer")
                display_desc = f"FacePay Payment Received from {counterparty}"

        elif tx.transaction_type == "topup":
            cf_order = cashfree_map.get(tx.id)
            if cf_order:
                if getattr(cf_order, "provider_mode", "cashfree_sandbox") == "demo_simulator":
                    counterparty = "FacePay Demo Wallet"
                    pm = (cf_order.payment_method or "demo_upi").lower()
                    label_map = {
                        "demo_upi": "FacePay Demo UPI Wallet Top-Up",
                        "demo_card": "FacePay Demo Card Wallet Top-Up",
                        "demo_netbanking": "FacePay Demo Net Banking Wallet Top-Up",
                        "demo_wallet": "FacePay Demo External Wallet Top-Up",
                    }
                    display_desc = label_map.get(pm, "FacePay Demo UPI Wallet Top-Up")
                    reference = cf_order.order_id
                    receipt_num = cf_order.receipt_number
                else:
                    counterparty = "Cashfree Sandbox Gateway"
                    method_tag = f" ({cf_order.payment_method.upper()})" if cf_order.payment_method else ""
                    display_desc = f"Cashfree Sandbox Top-Up{method_tag} — Simulated Wallet"
                    reference = f"{cf_order.order_id}" + (f" / {cf_order.cf_payment_id}" if cf_order.cf_payment_id else "")
            else:
                counterparty = "Simulated Demo Gateway"
                display_desc = "Simulated Wallet Top-Up (Demo Funds)"
                reference = f"DEMO-{tx.id[:8].upper()}"
            bio_verified = False

        elif tx.transaction_type == "transfer":
            cp_name = transfer_counterparty_map.get(tx.id) or "FacePay User"
            counterparty = cp_name
            reference = f"TRF-{tx.id[:8].upper()}"
            bio_verified = False
            if direction == "debit":
                display_desc = f"Transfer to {cp_name}"
            else:
                display_desc = f"Transfer received from {cp_name}"

        elif tx.transaction_type == "refund":
            p_info = payment_map.get(tx.payment_session_id or "")
            store_obj = p_info[1] if p_info else None
            store_name = store_obj.name if store_obj else "Retail Merchant"
            reference = f"RFD-{(tx.payment_session_id or tx.id)[:10].upper()}"
            counterparty = store_name
            display_desc = f"Refund from {store_name}" if direction == "credit" else f"Merchant Refund ({tx.payment_session_id or tx.id[:8]})"
            bio_verified = False

        elif tx.transaction_type == "opening_balance":
            counterparty = "Historical Opening Seed"
            reference = f"OPEN-{tx.id[:8].upper()}"
            display_desc = tx.description or "Reconciled Opening Balance"
            bio_verified = False

        tx_list.append(
            TransactionResponse(
                id=tx.id,
                transaction_type=tx.transaction_type,
                direction=direction,
                amount_paise=entry.amount_paise,
                amount_rupees=entry.amount_paise / 100.0,
                signed_amount_paise=signed_paise,
                signed_amount_rupees=signed_rupees,
                description=tx.description,
                display_description=display_desc,
                reference=reference,
                counterparty=counterparty,
                payment_session_id=tx.payment_session_id,
                receipt_number=receipt_num,
                biometric_verified=bio_verified,
                status=tx.status,
                created_at=tx.created_at.isoformat(),
                entries=[_build_entry_resp(entry)]
            )
        )

    return WalletHistoryResponse(
        balance_paise=wallet.balance_paise,
        balance_rupees=wallet.balance_paise / 100.0,
        transactions=tx_list
    )


@router.post("/transfers", response_model=TransactionResponse)
async def transfer_money(
    req: TransferRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Authorized user-to-user atomic demo wallet transfer (Send Money)."""
    if req.amount_paise <= 0:
        raise HTTPException(status_code=400, detail="Transfer amount must be greater than zero")

    sender_wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    if sender_wallet.balance_paise < req.amount_paise:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient funds: available ₹{sender_wallet.balance_paise / 100.0:.2f} is less than required ₹{req.amount_paise / 100.0:.2f}"
        )

    # Find recipient user (support both @facepay.local and @palmpass.local demo email lookup)
    recip_email = req.recipient_email.strip().lower()
    alt_email = recip_email.replace("@palmpass.local", "@facepay.local") if "@palmpass.local" in recip_email else recip_email.replace("@facepay.local", "@palmpass.local")
    res = await db.execute(select(User).where(func.lower(User.email) == recip_email))
    recipient = res.scalar_one_or_none()
    if not recipient and alt_email != recip_email:
        res_alt = await db.execute(select(User).where(func.lower(User.email) == alt_email))
        recipient = res_alt.scalar_one_or_none()

    if not recipient:
        raise HTTPException(status_code=404, detail=f"Recipient user '{req.recipient_email}' not found")
    if recipient.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot transfer money to your own account")

    recipient_wallet = await get_or_create_wallet(recipient.id, recipient.role, db)

    now = datetime.now(timezone.utc)
    sender_wallet.balance_paise -= req.amount_paise
    recipient_wallet.balance_paise += req.amount_paise

    note_clean = (req.note or "P2P Transfer").strip()
    tx = LedgerTransaction(
        transaction_type="transfer",
        idempotency_key=f"TRANSFER-{uuid.uuid4().hex[:12].upper()}",
        description=f"Transfer to {recipient.name} ({note_clean})",
        amount_paise=req.amount_paise,
        status="completed",
        created_at=now
    )
    db.add(tx)
    await db.flush()

    debit_entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=sender_wallet.id,
        entry_type="debit",
        amount_paise=req.amount_paise,
        balance_after_paise=sender_wallet.balance_paise,
        created_at=now
    )
    credit_entry = LedgerEntry(
        transaction_id=tx.id,
        wallet_id=recipient_wallet.id,
        entry_type="credit",
        amount_paise=req.amount_paise,
        balance_after_paise=recipient_wallet.balance_paise,
        created_at=now
    )
    db.add_all([debit_entry, credit_entry])

    # Record notifications
    db.add(Notification(
        user_id=current_user.id,
        title="Money Sent",
        message=f"Sent ₹{req.amount_paise / 100.0:.2f} to {recipient.name}.",
        type="wallet"
    ))
    db.add(Notification(
        user_id=recipient.id,
        title="Money Received",
        message=f"Received +₹{req.amount_paise / 100.0:.2f} from {current_user.name}.",
        type="wallet"
    ))
    await db.commit()

    await event_bus.publish("WALLET_UPDATED", {"user_id": current_user.id})
    await event_bus.publish("WALLET_UPDATED", {"user_id": recipient.id})

    if getattr(recipient, "role", "") == "store":
        receipt_num = f"RCP-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        store_res = await db.execute(
            select(Store)
            .where(Store.owner_id == recipient.id)
            .order_by(Store.created_at.asc())
            .limit(1)
        )
        st = store_res.scalar_one_or_none()
        s_name = st.name if st else (recipient.workspace or recipient.name)
        p2p_evt_id = f"EVT-P2P-{uuid.uuid4().hex[:10].upper()}"
        p2p_event = {
            "eventType": "payment.succeeded",
            "type": "PAYMENT_SUCCEEDED",
            "event_type": "PAYMENT_SUCCEEDED",
            "eventId": p2p_evt_id,
            "event_id": p2p_evt_id,
            "payment_id": tx.id,
            "transactionId": tx.id,
            "transaction_id": tx.id,
            "orderId": tx.id,
            "order_id": tx.id,
            "customerId": current_user.id,
            "customer_id": current_user.id,
            "merchantId": recipient.id,
            "merchant_id": recipient.id,
            "amountMinor": tx.amount_paise,
            "amount_paise": tx.amount_paise,
            "amount": tx.amount_paise / 100.0,
            "amount_rupees": tx.amount_paise / 100.0,
            "receipt_number": receipt_num,
            "store_name": s_name,
            "status": "SUCCEEDED",
            "currency": "INR",
            "timestamp": now.isoformat()
        }
        if current_user and current_user.name:
            p2p_event["customerName"] = current_user.name
            p2p_event["customer_name"] = current_user.name
        await event_bus.publish("PAYMENT_SUCCEEDED", p2p_event)

    return TransactionResponse(
        id=tx.id,
        transaction_type=tx.transaction_type,
        direction="debit",
        amount_paise=tx.amount_paise,
        amount_rupees=tx.amount_paise / 100.0,
        signed_amount_paise=-tx.amount_paise,
        signed_amount_rupees=-(tx.amount_paise / 100.0),
        description=tx.description,
        display_description=f"Transfer to {recipient.name}",
        reference=f"TRF-{tx.id[:8].upper()}",
        counterparty=recipient.name,
        biometric_verified=False,
        status=tx.status,
        created_at=now.isoformat(),
        entries=[_build_entry_resp(debit_entry)]
    )
