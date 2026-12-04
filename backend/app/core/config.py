from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List, Optional
import os


def _parse_origins(raw: Optional[str], frontend_url: str = "") -> List[str]:
    default = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ]
    if raw:
        parts = [p.strip().rstrip("/") for p in raw.split(",") if p.strip()]
        origins = parts or default
    else:
        origins = default
    if frontend_url and frontend_url not in origins:
        origins = [*origins, frontend_url]
    return origins


DEFAULT_DEV_SECRET_KEY = "facepay-dev-secret-key-replace-in-production"
DEFAULT_DEV_BIOMETRIC_KEY = "palmpass-aes256-master-key-2026-v2"


class Settings(BaseSettings):
    PROJECT_NAME: str = "FacePay API"
    VERSION: str = "3.1.0"
    API_V1_PREFIX: str = "/api/v1"
    ENV: str = Field(default_factory=lambda: os.getenv("FACEPAY_ENV", "development").strip().lower())

    # Security & Secrets
    SECRET_KEY: str = Field(default_factory=lambda: os.getenv("SECRET_KEY", DEFAULT_DEV_SECRET_KEY))
    BIOMETRIC_ENCRYPTION_KEY: str = Field(default_factory=lambda: os.getenv("BIOMETRIC_ENCRYPTION_KEY", DEFAULT_DEV_BIOMETRIC_KEY))
    ALGORITHM: str = "HS256"
    SESSION_COOKIE_NAME: str = "facepay_session"
    SESSION_MAX_AGE_SECONDS: int = int(os.getenv("SESSION_MAX_AGE_SECONDS", "86400"))  # 24 hours
    COOKIE_SECURE: bool = Field(
        default_factory=lambda: (
            os.getenv(
                "COOKIE_SECURE",
                "true" if os.getenv("FACEPAY_ENV", "development").strip().lower() == "production" else "false",
            ).strip().lower()
            == "true"
        )
    )
    SESSION_COOKIE_SAMESITE: str = Field(
        default_factory=lambda: os.getenv("SESSION_COOKIE_SAMESITE", "lax").strip().lower()
    )
    SEED_DEMO_ACCOUNTS: bool = Field(
        default_factory=lambda: (
            os.getenv(
                "SEED_DEMO_ACCOUNTS",
                "false" if os.getenv("FACEPAY_ENV", "development").strip().lower() == "production" else "true",
            ).strip().lower()
            == "true"
        )
    )

    # Database (Supports postgresql+asyncpg://... and sqlite+aiosqlite://...)
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./facepay.db")

    # Biometric & ML (InsightFace buffalo_s MobileFaceNet 512-d ArcFace, SCRFD, MiniFASNet)
    BIOMETRIC_MATCH_THRESHOLD: float = float(os.getenv("BIOMETRIC_MATCH_THRESHOLD", "0.38"))
    BIOMETRIC_CANDIDATE_MARGIN: float = float(os.getenv("BIOMETRIC_CANDIDATE_MARGIN", "0.04"))
    BIOMETRIC_DUPLICATE_THRESHOLD: float = float(os.getenv("BIOMETRIC_DUPLICATE_THRESHOLD", "0.75"))
    BIOMETRIC_PAD_THRESHOLD: float = float(os.getenv("BIOMETRIC_PAD_THRESHOLD", "0.65"))
    BIOMETRIC_MODEL_VERSION: str = "insightface_buffalo_s_mbf_v1"
    BIOMETRIC_PREPROCESSING_VERSION: str = "insightface_5pt_align_112_v1"
    ENROLLMENT_REQUIRED_FRAMES: int = int(os.getenv("ENROLLMENT_REQUIRED_FRAMES", "12"))
    ENROLLMENT_TIMEOUT_SECONDS: int = int(os.getenv("ENROLLMENT_TIMEOUT_SECONDS", "300"))
    BIOMETRIC_RETENTION_DAYS: int = int(os.getenv("BIOMETRIC_RETENTION_DAYS", "365"))
    BIOMETRIC_PAYMENT_ENABLED: bool = os.getenv("BIOMETRIC_PAYMENT_ENABLED", "false").lower() == "true"
    AUTOMATIC_WALLET_SETTLEMENT_ENABLED: bool = os.getenv("AUTOMATIC_WALLET_SETTLEMENT_ENABLED", "false").lower() == "true"
    REMOTE_AUTO_ACTIVATE_ELIGIBILITY: bool = os.getenv("REMOTE_AUTO_ACTIVATE_ELIGIBILITY", "false").lower() == "true"
    # Scoped academic demo convenience: activates valid biometric templates automatically
    # when consent, identity, quality, liveness/PAD, and duplicate checks pass, while keeping
    # payment_eligible separately protected (disabled until explicit authorization).
    # Automatically stays OFF when REAL_MONEY_PAYMENTS_ENABLED=True or PAYMENT_MODE=production.
    DEMO_AUTO_ACTIVATE_TEMPLATE: bool = Field(
        default_factory=lambda: (
            os.getenv(
                "DEMO_AUTO_ACTIVATE_TEMPLATE",
                "true" if os.getenv("FACEPAY_DEMO_MODE", "true").strip().lower() == "true" else "false",
            ).strip().lower()
            == "true"
        )
    )
    EXPOSE_DEV_OTP: bool = Field(
        default_factory=lambda: os.getenv(
            "EXPOSE_DEV_OTP",
            "true"
            if os.getenv("FACEPAY_ENV", "development").strip().lower() not in {"production", "staging"}
            else "false",
        ).strip().lower() == "true"
    )
    LIVENESS_CHALLENGE_TIMEOUT_SECONDS: int = 60
    MIN_LIVENESS_CONFIDENCE: float = 0.65

    # Rate Limiting
    RATE_LIMIT_AUTH_PER_MIN: int = int(os.getenv("RATE_LIMIT_AUTH_PER_MIN", "30"))
    RATE_LIMIT_ENROLL_PER_MIN: int = int(os.getenv("RATE_LIMIT_ENROLL_PER_MIN", "180"))
    RATE_LIMIT_SCAN_PER_MIN: int = int(os.getenv("RATE_LIMIT_SCAN_PER_MIN", "120"))

    # Financial & Limits (in integer paise: 1 INR = 100 paise)
    MIN_TOPUP_PAISE: int = 100          # ₹1.00
    MAX_TOPUP_PAISE: int = 1000000      # ₹10,000.00
    MAX_PAYMENT_PAISE: int = 500000     # ₹5,000.00 per transaction
    CUSTOMER_DAILY_LIMIT_PAISE: int = 2500000  # ₹25,000.00 per day
    PAYMENT_AUTH_TIMEOUT_SECONDS: int = 120

    # Frontend & CORS
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:3000").strip().rstrip("/")
    ALLOWED_ORIGINS: List[str] = _parse_origins(
        os.getenv("ALLOWED_ORIGINS"),
        os.getenv("FRONTEND_URL", "").strip().rstrip("/"),
    )
    ALLOWED_ORIGIN_REGEX: Optional[str] = os.getenv("ALLOWED_ORIGIN_REGEX") or None

    # Payment Provider Abstraction (demo_simulator | cashfree_sandbox)
    # Separated PAYMENT_MODE (development | sandbox | production) avoids conflating
    # HTTP/deployment runtime (FACEPAY_ENV) with payment gateway configuration.
    # Real-money processing remains strictly disabled in this academic prototype.
    REAL_MONEY_PAYMENTS_ENABLED: bool = False
    PAYMENT_MODE: str = Field(
        default_factory=lambda: (
            os.getenv(
                "PAYMENT_MODE",
                "sandbox"
                if os.getenv("FACEPAY_ENV", "development").strip().lower() == "production"
                else "development",
            ).strip().lower()
        )
    )
    PAYMENT_PROVIDER_MODE: str = os.getenv(
        "FACEPAY_PAYMENT_PROVIDER",
        os.getenv("PAYMENT_PROVIDER_MODE", "demo_simulator"),
    )
    FACEPAY_PAYMENT_PROVIDER: str = PAYMENT_PROVIDER_MODE
    FACEPAY_DEMO_MODE: bool = (
        os.getenv("FACEPAY_DEMO_MODE", "true").strip().lower() == "true"
    )
    GATEWAY_ORDER_EXPIRY_MINUTES: int = int(os.getenv("GATEWAY_ORDER_EXPIRY_MINUTES", "15"))

    # Cashfree Payment Gateway (SANDBOX / TEST MODE ONLY — Real-money production disabled)
    CASHFREE_ENV: str = "sandbox" if os.getenv("CASHFREE_ENV", "sandbox").strip().lower() != "sandbox" else os.getenv("CASHFREE_ENV", "sandbox").strip().lower()
    CASHFREE_BASE_URL: str = os.getenv("CASHFREE_BASE_URL", "https://sandbox.cashfree.com/pg")
    CASHFREE_APP_ID: str = os.getenv("CASHFREE_APP_ID", "")
    CASHFREE_SECRET_KEY: str = os.getenv("CASHFREE_SECRET_KEY", "")
    CASHFREE_WEBHOOK_SECRET: str = os.getenv("CASHFREE_WEBHOOK_SECRET", "")
    CASHFREE_API_VERSION: str = os.getenv("CASHFREE_API_VERSION", "2025-01-01")
    CASHFREE_RETURN_URL: str = os.getenv(
        "CASHFREE_RETURN_URL",
        f"{os.getenv('FRONTEND_URL', 'http://localhost:3000').strip().rstrip('/')}/user/wallet?cashfree_order_id={{order_id}}",
    )
    CASHFREE_WEBHOOK_URL: str = os.getenv("CASHFREE_WEBHOOK_URL", "")

    # Email Delivery Provider ("gmail_smtp" | "resend" | "")
    EMAIL_PROVIDER: str = Field(
        default_factory=lambda: os.getenv("EMAIL_PROVIDER", "").strip().lower()
    )

    # Gmail SMTP Transactional Email (TLS port 587 with Google App Password)
    GMAIL_SMTP_HOST: str = Field(
        default_factory=lambda: os.getenv("GMAIL_SMTP_HOST", "smtp.gmail.com").strip()
    )
    GMAIL_SMTP_PORT: int = Field(
        default_factory=lambda: int(os.getenv("GMAIL_SMTP_PORT", "587").strip() or "587")
    )
    GMAIL_SMTP_USER: str = Field(
        default_factory=lambda: (
            os.getenv("GMAIL_SMTP_USER") or os.getenv("SMTP_USER") or ""
        ).strip()
    )
    GMAIL_SMTP_APP_PASSWORD: str = Field(
        default_factory=lambda: (
            os.getenv("GMAIL_SMTP_APP_PASSWORD")
            or os.getenv("SMTP_APP_PASSWORD")
            or os.getenv("SMTP_PASSWORD")
            or ""
        ).strip()
    )
    GMAIL_SMTP_FROM_EMAIL: str = Field(
        default_factory=lambda: (
            os.getenv("GMAIL_SMTP_FROM_EMAIL") or os.getenv("SMTP_FROM_EMAIL") or ""
        ).strip()
    )
    GMAIL_SMTP_FROM_NAME: str = Field(
        default_factory=lambda: os.getenv("GMAIL_SMTP_FROM_NAME", "FacePay").strip()
    )
    GMAIL_SMTP_TIMEOUT_SECONDS: float = Field(
        default_factory=lambda: float(os.getenv("GMAIL_SMTP_TIMEOUT_SECONDS", "10").strip() or "10")
    )

    # Resend Transactional Email (explicitly selected via EMAIL_PROVIDER=resend)
    RESEND_API_KEY: str = Field(
        default_factory=lambda: os.getenv("RESEND_API_KEY", "").strip()
    )
    RESEND_FROM_EMAIL: str = Field(
        default_factory=lambda: os.getenv("RESEND_FROM_EMAIL", "").strip()
    )
    RESEND_API_BASE_URL: str = Field(
        default_factory=lambda: os.getenv("RESEND_API_BASE_URL", "https://api.resend.com").strip().rstrip("/")
    )

    model_config = SettingsConfigDict(env_file=(".env", ".env.local"), extra="ignore")

    def is_demo_template_auto_activation_enabled(self) -> bool:
        """True only when explicitly running academic demo/sandbox mode (never real-money production)."""
        return (
            bool(self.DEMO_AUTO_ACTIVATE_TEMPLATE)
            and bool(self.FACEPAY_DEMO_MODE)
            and not bool(self.REAL_MONEY_PAYMENTS_ENABLED)
            and self.PAYMENT_MODE != "production"
        )


settings = Settings()
