from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional
import os

class Settings(BaseSettings):
    PROJECT_NAME: str = "FacePay API"
    VERSION: str = "3.0.0"
    API_V1_PREFIX: str = "/api/v1"
    
    # Security
    SECRET_KEY: str = "facepay-prototype-super-secret-key-change-in-prod-2026"
    ALGORITHM: str = "HS256"
    SESSION_COOKIE_NAME: str = "facepay_session"
    SESSION_MAX_AGE_SECONDS: int = 86400  # 24 hours
    
    # Database
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./facepay.db")
    
    # Biometric & ML (InsightFace buffalo_s MobileFaceNet 512-d ArcFace & SCRFD)
    BIOMETRIC_MATCH_THRESHOLD: float = 0.38
    BIOMETRIC_CANDIDATE_MARGIN: float = 0.04
    BIOMETRIC_DUPLICATE_THRESHOLD: float = 0.75
    BIOMETRIC_PAD_THRESHOLD: float = 0.50
    BIOMETRIC_MODEL_VERSION: str = "insightface_buffalo_s_mbf_v1"
    BIOMETRIC_PREPROCESSING_VERSION: str = "insightface_5pt_align_112_v1"
    ENROLLMENT_REQUIRED_FRAMES: int = int(os.getenv("ENROLLMENT_REQUIRED_FRAMES", "25"))
    ENROLLMENT_TIMEOUT_SECONDS: int = 180
    BIOMETRIC_PAYMENT_ENABLED: bool = os.getenv("BIOMETRIC_PAYMENT_ENABLED", "false").lower() == "true"
    AUTOMATIC_WALLET_SETTLEMENT_ENABLED: bool = os.getenv("AUTOMATIC_WALLET_SETTLEMENT_ENABLED", "false").lower() == "true"
    LIVENESS_CHALLENGE_TIMEOUT_SECONDS: int = 60
    MIN_LIVENESS_CONFIDENCE: float = 0.65
    
    # Financial & Limits (in integer paise: 1 INR = 100 paise)
    MIN_TOPUP_PAISE: int = 100          # ₹1.00
    MAX_TOPUP_PAISE: int = 1000000      # ₹10,000.00
    MAX_PAYMENT_PAISE: int = 500000     # ₹5,000.00 per transaction
    CUSTOMER_DAILY_LIMIT_PAISE: int = 2500000  # ₹25,000.00 per day
    PAYMENT_AUTH_TIMEOUT_SECONDS: int = 120
    
    # CORS
    ALLOWED_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000"
    ]

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()
