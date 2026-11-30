from pydantic import BaseModel, ConfigDict, Field
from typing import Optional, List, Dict, Any
from backend.app.schemas.biometric import Capture


class PaymentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount_paise: int = Field(..., gt=0, description="Payment amount in paise")
    device_id: str = Field(..., min_length=1, max_length=64)
    pos_invoice_id: Optional[str] = Field(default=None, max_length=36)


class PaymentScanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    capture: Capture
    auxiliary_captures: Optional[List[Capture]] = Field(default=None, max_length=4)
    challenge_nonce: Optional[str] = None


class LivenessVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    liveness_challenge_nonce: str = Field(..., min_length=16, max_length=256)
    captures: List[Capture] = Field(..., min_length=2, max_length=5)


class PaymentAuthorizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmed: bool = True
    pin: Optional[str] = None
    capture_auth_token: Optional[str] = None
    expected_amount_paise: Optional[int] = Field(default=None, gt=0)
    expected_merchant_id: Optional[str] = None
    expected_store_id: Optional[str] = None
    idempotency_key: Optional[str] = Field(default=None, max_length=64)


class ExpressAuthorizeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    express_challenge_nonce: str = Field(..., min_length=16, max_length=256)
    captures: List[Capture] = Field(..., min_length=2, max_length=5)
    expected_amount_paise: Optional[int] = Field(default=None, gt=0)
    expected_merchant_id: Optional[str] = None
    expected_store_id: Optional[str] = None
    idempotency_key: Optional[str] = Field(default=None, max_length=64)


class ExpressConsentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consent_given: bool
    capture: Capture
    privacy_notice_version: str = Field(default="facepay_privacy_v1.0", max_length=50)
    consent_version: str = Field(default="facepay_biometric_v1.0", max_length=50)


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
    store_name: Optional[str] = None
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
    liveness_challenge_type: Optional[str] = None
    liveness_challenge_prompt: Optional[str] = None
    liveness_challenge_nonce: Optional[str] = None
    liveness_challenge_expires_at: Optional[str] = None
    capture_auth_token: Optional[str] = None
    pos_invoice_id: Optional[str] = None
    authorized_at: Optional[str] = None
    express_eligible: bool = False
    express_consent_required: bool = False
    express_ineligible_reason: Optional[str] = None
    express_challenge_type: Optional[str] = None
    express_challenge_prompt: Optional[str] = None
    express_challenge_nonce: Optional[str] = None
    express_challenge_expires_at: Optional[str] = None
    express_max_amount_paise: Optional[int] = None
    updated_customer_balance_paise: Optional[int] = None
    updated_customer_balance_rupees: Optional[float] = None
    updated_merchant_balance_paise: Optional[int] = None
    updated_merchant_balance_rupees: Optional[float] = None
    expires_at: str
    created_at: str


class PendingApprovalItem(BaseModel):
    session_id: str
    store_id: str
    store_name: str
    merchant_user_id: str
    device_id: str
    amount_paise: int
    amount_rupees: float
    status: str
    pos_invoice_id: Optional[str] = None
    capture_auth_token: str
    liveness_status: Optional[str] = None
    liveness_score: Optional[float] = None
    token_expires_at: Optional[str] = None
    expires_at: str
    created_at: str


class POSCatalogItemResponse(BaseModel):
    sku: str
    name: str
    subtitle: str
    category: str
    price_paise: int
    symbol: str


class POSInvoiceItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str = Field(..., min_length=1, max_length=32)
    quantity: int = Field(..., ge=1, le=99)


class POSInvoiceCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id: str = Field(..., min_length=1, max_length=64)
    items: List[POSInvoiceItemInput] = Field(..., min_length=1, max_length=50)
    invoice_reference: Optional[str] = Field(default=None, max_length=40)


class POSInvoiceLineResponse(BaseModel):
    sku: str
    name: str
    subtitle: Optional[str] = None
    unit_price_paise: int
    quantity: int
    line_total_paise: int


class POSInvoiceResponse(BaseModel):
    id: str
    invoice_reference: str
    store_id: str
    store_name: Optional[str] = None
    device_id: str
    merchant_user_id: str
    payment_session_id: Optional[str] = None
    status: str
    currency: str = "INR"
    subtotal_paise: int
    total_paise: int
    total_rupees: float
    line_items: List[POSInvoiceLineResponse]
    receipt_number: Optional[str] = None
    paid_at: Optional[str] = None
    created_at: str


class POSCheckoutCreateResponse(BaseModel):
    invoice: POSInvoiceResponse
    payment_session: PaymentSessionResponse
