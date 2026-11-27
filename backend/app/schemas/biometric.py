from pydantic import BaseModel, Field
from typing import Optional, Literal, List


class Capture(BaseModel):
    source: Literal["fixture", "browser-rgb", "nir-device", "preextracted", "dataset"] = "browser-rgb"
    image: Optional[str] = None  # Base64 data URL
    sampleId: str
    captureId: Optional[str] = None
    input_mode: Optional[str] = None
    client_channel: Optional[str] = None  # mobile_browser, desktop_browser, agent_workstation


class Job(BaseModel):
    id: str
    status: Literal["capturing", "processing", "completed", "failed", "cancelled", "expired"]
    required: int
    count: int
    message: Optional[str] = None
    challenge_nonce: Optional[str] = None
    expires_at: Optional[str] = None
    template_status: Optional[str] = None
    payment_eligible: Optional[bool] = None
    liveness_status: Optional[str] = None
    accepted_in_batch: Optional[int] = None
    rejected_in_batch: Optional[int] = None
    last_rejection: Optional[str] = None


class EnrollmentStartRequest(BaseModel):
    consent: bool
    hand_designation: Optional[str] = "Frontal"
    required_samples: Optional[int] = None
    capture_channel: Optional[str] = "mobile_browser"


class EnrollmentCaptureRequest(BaseModel):
    id: str  # job ID
    capture: Capture
    challenge_nonce: Optional[str] = None


class ScannerItem(BaseModel):
    id: str
    name: str
    ready: bool
    message: str


class IdentificationRequest(BaseModel):
    deviceId: str
    capture: Capture
    paymentSessionId: Optional[str] = None


class IdentificationResponse(BaseModel):
    id: str
    name: str
    detail: str
    status: Literal["Matched", "Unknown", "Rejected"]
    created: str
    deviceId: str
    storeId: str
    userId: Optional[str] = None
    score: Optional[float] = None
