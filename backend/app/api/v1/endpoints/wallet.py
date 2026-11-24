import uuid
from typing import Optional, List
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.ledger import LedgerTransaction, LedgerEntry
from backend.app.db.models.notification import Notification
from backend.app.core.events import event_bus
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

@router.post("/topups", response_model=TransactionResponse)
@router.post("/topup", response_model=TransactionResponse)
async def top_up_wallet(
    req: TopUpRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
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
    key = req.idempotency_key or f"TOPUP-{uuid.uuid4().hex[:12]}"
    existing = await db.execute(
        select(LedgerTransaction).where(LedgerTransaction.idempotency_key == key)
    )
    dup = existing.scalar_one_or_none()
    if dup:
        return TransactionResponse(
            id=dup.id,
            transaction_type=dup.transaction_type,
            amount_paise=dup.amount_paise,
            amount_rupees=dup.amount_paise / 100.0,
            description=dup.description,
            status=dup.status,
            created_at=dup.created_at.isoformat(),
            entries=[]
        )
        
    # Execute atomic ledger credit
    now = datetime.now(timezone.utc)
    wallet.balance_paise += req.amount_paise
    
    tx = LedgerTransaction(
        transaction_type="topup",
        idempotency_key=key,
        description=f"Demo wallet funding (+₹{req.amount_paise / 100.0:.2f})",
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
        title="Wallet Funded",
        message=f"Added +₹{req.amount_paise / 100.0:.2f} via Sandbox UPI Gateway. Balance: ₹{wallet.balance_paise / 100.0:.2f}",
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
        amount_paise=tx.amount_paise,
        amount_rupees=tx.amount_paise / 100.0,
        description=tx.description,
        status=tx.status,
        created_at=now.isoformat(),
        entries=[
            LedgerEntryResponse(
                id=entry.id,
                entry_type=entry.entry_type,
                amount_paise=entry.amount_paise,
                amount_rupees=entry.amount_paise / 100.0,
                balance_after_rupees=entry.balance_after_paise / 100.0,
                created_at=entry.created_at.isoformat()
            )
        ]
    )

@router.get("/transactions", response_model=WalletHistoryResponse)
async def get_wallet_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    wallet = await get_or_create_wallet(current_user.id, current_user.role, db)
    
    stmt = (
        select(LedgerEntry, LedgerTransaction)
        .join(LedgerTransaction, LedgerEntry.transaction_id == LedgerTransaction.id)
        .where(LedgerEntry.wallet_id == wallet.id)
        .order_by(LedgerEntry.created_at.desc())
        .limit(50)
    )
    res = await db.execute(stmt)
    rows = res.all()
    
    tx_list = []
    for entry, tx in rows:
        tx_list.append(
            TransactionResponse(
                id=tx.id,
                transaction_type=tx.transaction_type,
                amount_paise=tx.amount_paise,
                amount_rupees=tx.amount_paise / 100.0,
                description=tx.description,
                status=tx.status,
                created_at=tx.created_at.isoformat(),
                entries=[
                    LedgerEntryResponse(
                        id=entry.id,
                        entry_type=entry.entry_type,
                        amount_paise=entry.amount_paise,
                        amount_rupees=entry.amount_paise / 100.0,
                        balance_after_rupees=entry.balance_after_paise / 100.0,
                        created_at=entry.created_at.isoformat()
                    )
                ]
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

    # Find recipient user
    recip_email = req.recipient_email.strip().lower()
    res = await db.execute(select(User).where(func.lower(User.email) == recip_email))
    recipient = res.scalar_one_or_none()
    if not recipient:
        raise HTTPException(status_code=404, detail=f"Recipient user '{req.recipient_email}' not found")
    if recipient.id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot transfer money to your own account")

    recipient_wallet = await get_or_create_wallet(recipient.id, recipient.role, db)

    now = datetime.now(timezone.utc)
    sender_wallet.balance_paise -= req.amount_paise
    recipient_wallet.balance_paise += req.amount_paise

    tx = LedgerTransaction(
        transaction_type="transfer",
        idempotency_key=f"TRANSFER-{uuid.uuid4().hex[:12]}",
        description=f"Transfer to {recipient.name} ({req.note})",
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

    return TransactionResponse(
        id=tx.id,
        transaction_type=tx.transaction_type,
        amount_paise=tx.amount_paise,
        amount_rupees=tx.amount_paise / 100.0,
        description=tx.description,
        status=tx.status,
        created_at=now.isoformat(),
        entries=[
            LedgerEntryResponse(
                id=debit_entry.id,
                entry_type=debit_entry.entry_type,
                amount_paise=debit_entry.amount_paise,
                amount_rupees=debit_entry.amount_paise / 100.0,
                balance_after_rupees=debit_entry.balance_after_paise / 100.0,
                created_at=debit_entry.created_at.isoformat()
            )
        ]
    )
