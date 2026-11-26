from pydantic import BaseModel, Field
from typing import Optional, List, Literal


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
    entry_type: Literal["debit", "credit"]
    amount_paise: int
    amount_rupees: float
    balance_after_paise: int = 0
    balance_after_rupees: float
    created_at: str


class TransactionResponse(BaseModel):
    id: str
    transaction_type: str
    direction: Literal["debit", "credit"] = "debit"
    amount_paise: int
    amount_rupees: float
    signed_amount_paise: int = 0
    signed_amount_rupees: float = 0.0
    description: str
    display_description: str = ""
    reference: str = ""
    counterparty: str = ""
    payment_session_id: Optional[str] = None
    receipt_number: Optional[str] = None
    biometric_verified: bool = False
    status: str
    created_at: str
    entries: List[LedgerEntryResponse] = []


class WalletHistoryResponse(BaseModel):
    balance_paise: int
    balance_rupees: float
    transactions: List[TransactionResponse]


class CashfreeConfigResponse(BaseModel):
    enabled: bool
    configured: bool
    mode: Literal["sandbox"] = "sandbox"
    label: str = "CASHFREE SANDBOX — NO REAL MONEY"


class CashfreeOrderCreateRequest(BaseModel):
    amount_paise: int = Field(..., gt=0, description="Amount in integer paise (₹1 = 100 paise)")
    return_origin: Optional[str] = None


class CashfreeOrderResponse(BaseModel):
    id: str
    order_id: str
    cf_order_id: Optional[str] = None
    payment_session_id: str
    amount_paise: int
    amount_rupees: float
    currency: str = "INR"
    order_status: str
    mode: Literal["sandbox"] = "sandbox"
    label: str = "CASHFREE SANDBOX — NO REAL MONEY"
    created_at: str


class CashfreeOrderStatusItem(BaseModel):
    id: str
    order_id: str
    cf_order_id: Optional[str] = None
    cf_payment_id: Optional[str] = None
    amount_paise: int
    amount_rupees: float
    currency: str = "INR"
    provider_mode: str = "demo_simulator"
    order_status: str
    attempt_status: Optional[str] = None
    attempt_count: int = 0
    payment_method: Optional[str] = None
    upi_sub_method: Optional[str] = None
    dummy_instrument: Optional[str] = None
    bank_reference: Optional[str] = None
    gateway_message: Optional[str] = None
    failure_reason: Optional[str] = None
    receipt_number: Optional[str] = None
    credited: bool
    ledger_transaction_id: Optional[str] = None
    verified_via: Optional[str] = None
    expires_at: Optional[str] = None
    paid_at: Optional[str] = None
    completed_at: Optional[str] = None
    created_at: str
    updated_at: Optional[str] = None


class CashfreeVerifyResponse(BaseModel):
    order: CashfreeOrderStatusItem
    balance_paise: int
    balance_rupees: float
    credited_now: bool = False
    label: str = "CASHFREE SANDBOX — NO REAL MONEY"


DemoMethodId = Literal["demo_upi", "demo_card", "demo_netbanking", "demo_wallet"]
DemoSubMethodId = Literal["upi_app", "upi_id", "demo_qr", "card", "netbanking", "external_wallet"]


class DemoPaymentMethodOption(BaseModel):
    id: DemoMethodId
    label: str
    dummy_hint: str
    badge: Optional[str] = None


class GatewayConfigResponse(BaseModel):
    payment_mode: Literal["development", "sandbox", "production"] = "development"
    default_provider_mode: Literal["demo_simulator", "cashfree_sandbox"] = "demo_simulator"
    active_provider_mode: Literal["demo_simulator", "cashfree_sandbox"] = "demo_simulator"
    demo_mode_enabled: bool = True
    cashfree_configured: bool
    cashfree_env: Literal["sandbox"] = "sandbox"
    cashfree_sdk_mode: Literal["sandbox"] = "sandbox"
    cashfree_status_message: str
    demo_simulator_available: bool = True
    default_method: DemoMethodId = "demo_upi"
    label: str = "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED"
    payment_methods: List[DemoPaymentMethodOption]


class GatewayOrderCreateRequest(BaseModel):
    amount_paise: int = Field(..., gt=0, description="Amount in integer paise (₹1 = 100 paise)")
    payment_method: DemoMethodId = "demo_upi"
    provider_mode: Optional[Literal["demo_simulator", "cashfree_sandbox"]] = None
    idempotency_key: Optional[str] = Field(default=None, max_length=64)
    return_origin: Optional[str] = None


class DemoAttemptResponse(BaseModel):
    id: str
    order_id: str
    attempt_number: int
    provider: str = "facepay_demo"
    payment_method: str
    sub_method: str
    instrument_label: str
    fictional_reference: str
    attempt_status: str
    failure_reason: Optional[str] = None
    authorized_at: Optional[str] = None
    completed_at: Optional[str] = None
    created_at: str


class GatewayOrderResponse(BaseModel):
    order: CashfreeOrderStatusItem
    latest_attempt: Optional[DemoAttemptResponse] = None
    customer_name: Optional[str] = None
    payment_session_id: Optional[str] = None
    label: str = "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED"


class DemoAttemptCreateRequest(BaseModel):
    payment_method: DemoMethodId = "demo_upi"
    sub_method: DemoSubMethodId = "upi_app"
    instrument_label: Optional[str] = Field(default=None, max_length=120)
    demo_upi_id: Optional[str] = Field(default=None, max_length=80)
    idempotency_key: Optional[str] = Field(default=None, max_length=80)


class DemoAuthorizeRequest(BaseModel):
    attempt_id: Optional[str] = None
    idempotency_key: Optional[str] = Field(default=None, max_length=80)


class DemoConfirmRequest(BaseModel):
    attempt_id: Optional[str] = None
    action: Literal["success", "fail", "timeout", "cancel"] = "success"
    idempotency_key: Optional[str] = Field(default=None, max_length=80)


class DemoRetryRequest(BaseModel):
    payment_method: Optional[DemoMethodId] = None
    sub_method: Optional[DemoSubMethodId] = None
    instrument_label: Optional[str] = Field(default=None, max_length=120)
    demo_upi_id: Optional[str] = Field(default=None, max_length=80)


class GatewayOutcomeRequest(BaseModel):
    action: Literal["success", "fail", "cancel", "expire", "timeout"]
    attempt_id: Optional[str] = None
    idempotency_key: Optional[str] = None


class GatewayReceipt(BaseModel):
    receipt_number: str
    order_id: str
    transaction_reference: str
    fictional_upi_reference: Optional[str] = None
    ledger_transaction_id: str
    payment_method: str
    sub_method: Optional[str] = None
    dummy_instrument: str
    amount_paise: int
    amount_rupees: float
    currency: str = "INR"
    provider_mode: str
    customer_name: Optional[str] = None
    wallet_balance_rupees: float
    paid_at: str
    disclaimer: str = "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED"


class GatewayOutcomeResponse(BaseModel):
    order: CashfreeOrderStatusItem
    attempt: Optional[DemoAttemptResponse] = None
    balance_paise: int
    balance_rupees: float
    credited_now: bool = False
    duplicate_ignored: bool = False
    receipt: Optional[GatewayReceipt] = None
    label: str = "FACEPAY DEMO CHECKOUT — NO REAL MONEY WILL BE TRANSFERRED"
