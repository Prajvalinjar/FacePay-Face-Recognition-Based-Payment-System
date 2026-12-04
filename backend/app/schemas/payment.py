from pydantic import BaseModel, Field
from typing import Optional, Literal, List
from datetime import datetime
from backend.app.schemas.biometric import Capture

class PaymentCreateRequest(BaseModel):
    amount_paise: int = Field(..., gt=0, description="Payment amount in paise")
    device_id: str

class PaymentScanRequest(BaseModel):
    capture: Capture
    challenge_nonce: Optional[str] = None

class PaymentAuthorizeRequest(BaseModel):
    confirmed: bool = True
    pin: Optional[str] = None
    capture_auth_token: Optional[str] = None

class ReceiptResponse(BaseModel):
    id: str
    receipt_number: str
    merchant_name: str
    customer_name: str
    amount_paise: int
    amount_rupees: float
    timestamp: str

class PaymentSessionResponse(BaseModel):
    id: str
    store_id: str
    device_id: str
    merchant_user_id: str
    customer_user_id: Optional[str] = None
    customer_name: Optional[str] = None
    amount_paise: int
    amount_rupees: float
    status: str
    failure_reason: Optional[str] = None
    receipt: Optional[ReceiptResponse] = None
    challenge_nonce: Optional[str] = None
    liveness_status: Optional[str] = None
    liveness_score: Optional[float] = None
    attack_type: Optional[str] = None
    capture_auth_token: Optional[str] = None
    expires_at: str
    created_at: str
