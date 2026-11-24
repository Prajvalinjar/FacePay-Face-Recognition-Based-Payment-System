from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime

class WalletResponse(BaseModel):
    id: str
    user_id: str
    balance_paise: int
    balance_rupees: float
    currency: str = "INR"
    wallet_type: str
    status: str
    daily_spent_paise: int
    daily_limit_paise: int

class TopUpRequest(BaseModel):
    amount_paise: int = Field(..., gt=0, description="Amount in integer paise (₹1 = 100 paise)")
    idempotency_key: Optional[str] = None

class TransferRequest(BaseModel):
    recipient_email: str
    amount_paise: int = Field(..., gt=0, description="Amount in integer paise (₹1 = 100 paise)")
    note: Optional[str] = "P2P Transfer"

class LedgerEntryResponse(BaseModel):
    id: str
    entry_type: str
    amount_paise: int
    amount_rupees: float
    balance_after_rupees: float
    created_at: str

class TransactionResponse(BaseModel):
    id: str
    transaction_type: str
    amount_paise: int
    amount_rupees: float
    description: str
    status: str
    created_at: str
    entries: List[LedgerEntryResponse] = []

class WalletHistoryResponse(BaseModel):
    balance_paise: int
    balance_rupees: float
    transactions: List[TransactionResponse]
