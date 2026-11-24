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

class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None

class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    token: str
    password: str = Field(..., min_length=6)
