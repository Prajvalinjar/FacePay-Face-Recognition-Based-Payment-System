from pydantic import BaseModel, Field
from typing import Optional, Literal, List
from datetime import datetime
from backend.app.schemas.biometric import Capture

class PaymentCreateRequest(BaseModel):
    amount_paise: int = Field(..., gt=0, description="Payment amount in paise")
    device_id: str = Field(..., min_length=1, max_length=64)


class MerchantStoreSummary(BaseModel):
    id: str
    name: str
    status: str


class MerchantDeviceResponse(BaseModel):
    id: str
    store_id: str
    store_name: str
    name: str
    device_type: str
    status: str
    ready: bool
    message: str


class MerchantDevicesPayload(BaseModel):
    stores: List[MerchantStoreSummary]
    devices: List[MerchantDeviceResponse]


class MerchantDeviceCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    store_id: Optional[str] = None
    device_type: str = Field(default="browser-rgb", min_length=2, max_length=50)
    hardware_id: str = Field(default="", max_length=100)

class PaymentScanRequest(BaseModel):
    capture: Capture
    frames: Optional[List[str]] = None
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
    challenge_action: Optional[str] = None
    challenge_instruction: Optional[str] = None
    challenge_expires_at: Optional[str] = None
    liveness_status: Optional[str] = None
    liveness_score: Optional[float] = None
    attack_type: Optional[str] = None
    capture_auth_token: Optional[str] = None
    expires_at: str
    created_at: str
