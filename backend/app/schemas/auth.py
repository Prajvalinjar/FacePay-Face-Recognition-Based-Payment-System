from pydantic import BaseModel, Field
from typing import Optional, Literal


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6)
    phone: str = Field(default="")
    role: Literal["user", "store"] = "user"


class RegisterResponse(BaseModel):
    pending: bool = False
    verification_required: bool = True
    payment_eligible: bool = False


class LoginRequest(BaseModel):
    email: str
    password: str


class PersonResponse(BaseModel):
    id: str
    name: str
    email: str
    role: str
    phone: str
    workspace: Optional[str] = None
    email_verified: bool = True
    phone_verified: bool = False
    identity_verified: bool = True
    identity_verification_level: str = "seed_verified"
    privacy_notice_accepted: bool = True
    payment_eligible: bool = True
    express_checkout_enabled: bool = True
    express_max_amount_paise: int = 200000
    has_active_biometric: bool = False
    biometric_status: Optional[str] = None
    biometric_canonical_status: Optional[str] = "NOT_ENROLLED"
    biometric_label: Optional[str] = "Enroll Your Face"


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None


class ForgotPasswordRequest(BaseModel):
    email: str


class ForgotPasswordResponse(BaseModel):
    ok: bool = True
    demoResetToken: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=8)
    password: str = Field(..., min_length=6, max_length=128)


class SendVerificationRequest(BaseModel):
    channel: Literal["email", "phone"] = "email"


class SendVerificationResponse(BaseModel):
    sent: bool
    channel: Literal["email", "phone"]
    destination_masked: str
    expires_in_seconds: int = 600
    dev_otp_preview: Optional[str] = None
    # Human-readable delivery failure message (populated when sent=False).
    # Never contains the OTP value.
    error_message: Optional[str] = None


class VerifyContactRequest(BaseModel):
    channel: Literal["email", "phone"] = "email"
    code: str = Field(..., min_length=6, max_length=6)


class ConsentAcceptRequest(BaseModel):
    consent_given: bool
    privacy_notice_version: str = "facepay_privacy_v1.0"
    consent_version: str = "facepay_biometric_v1.0"
    purpose: str = "mobile_self_enrollment"
    client_channel: str = "mobile_browser"


class IdentityProofRequest(BaseModel):
    document_type: Literal["aadhaar_ref", "pan_ref", "passport_ref", "driving_license"]
    document_last4: str = Field(..., min_length=4, max_length=4, pattern=r"^[A-Za-z0-9]{4}$")
    full_name_confirmed: str = Field(..., min_length=2, max_length=100)
    attestation_accepted: bool
