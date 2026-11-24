from pydantic import BaseModel, Field
from typing import Optional, Literal, List

class Capture(BaseModel):
    source: Literal["fixture", "browser-rgb", "nir-device", "preextracted", "dataset"] = "browser-rgb"
    image: Optional[str] = None  # Base64 data URL
    sampleId: str
    captureId: Optional[str] = None
    input_mode: Optional[str] = None

class Job(BaseModel):
    id: str
    status: Literal["capturing", "processing", "completed", "failed", "cancelled"]
    required: int
    count: int
    message: Optional[str] = None

class EnrollmentStartRequest(BaseModel):
    consent: bool
    hand_designation: Optional[str] = "Right"
    required_samples: Optional[int] = None

class EnrollmentCaptureRequest(BaseModel):
    id: str  # job ID
    capture: Capture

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
