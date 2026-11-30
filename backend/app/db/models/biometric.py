import uuid
from datetime import datetime
from sqlalchemy import String, Integer, Float, Boolean, Text, ForeignKey, JSON, DateTime, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from backend.app.db.base import Base, TimestampMixin, utc_now

def generate_uuid() -> str:
    return str(uuid.uuid4())

class BiometricTemplate(Base, TimestampMixin):
    __tablename__ = "biometric_templates"
    __table_args__ = (
        Index("ix_biometric_templates_status_user", "status", "user_id"),
        Index("ix_biometric_templates_user_status_ver", "user_id", "status", "version"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    template_data: Mapped[str] = mapped_column(Text, nullable=False)  # Encrypted base64 ciphertext
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="Active", nullable=False)  # Active, ReviewRequired, Superseded, Revoked
    enrollment_id: Mapped[str] = mapped_column(String(36), nullable=True)
    hand_designation: Mapped[str] = mapped_column(String(20), default="Frontal", nullable=False)
    modality: Mapped[str] = mapped_column(String(20), default="face", nullable=False)
    model_version: Mapped[str] = mapped_column(String(50), default="insightface_buffalo_s_mbf_v1", nullable=False)
    preprocessing_version: Mapped[str] = mapped_column(String(50), default="insightface_5pt_align_112_v1", nullable=False)
    capture_channel: Mapped[str] = mapped_column(String(40), default="web_browser", nullable=False)
    liveness_score: Mapped[float] = mapped_column(Float, nullable=True)
    review_reason: Mapped[str] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str] = mapped_column(String(36), nullable=True)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    retention_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="biometric_templates")

class Enrollment(Base, TimestampMixin):
    __tablename__ = "enrollments"
    __table_args__ = (
        Index("ix_enrollments_user_status_created", "user_id", "status", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    required_samples: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    accepted_samples: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="capturing", nullable=False)  # capturing, processing, completed, failed, cancelled, expired
    hand_designation: Mapped[str] = mapped_column(String(20), default="Frontal", nullable=False)
    modality: Mapped[str] = mapped_column(String(20), default="face", nullable=False)
    consent_given: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    consent_version: Mapped[str] = mapped_column(String(50), default="facepay_biometric_v1.0", nullable=False)
    quality_scores: Mapped[dict] = mapped_column(JSON, default=list, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=True)

    # Anti-replay, Expiry, Channel & PAD Tracking
    challenge_nonce: Mapped[str] = mapped_column(String(64), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    capture_channel: Mapped[str] = mapped_column(String(40), default="web_browser", nullable=False)
    liveness_status: Mapped[str] = mapped_column(String(30), nullable=True)
    min_liveness_score: Mapped[float] = mapped_column(Float, nullable=True)
    reviewed_by: Mapped[str] = mapped_column(String(36), nullable=True)
    review_notes: Mapped[str] = mapped_column(Text, nullable=True)

    samples = relationship("BiometricSample", back_populates="enrollment", cascade="all, delete-orphan")

class BiometricSample(Base, TimestampMixin):
    __tablename__ = "biometric_samples"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    enrollment_id: Mapped[str] = mapped_column(String(36), ForeignKey("enrollments.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    sample_index: Mapped[int] = mapped_column(Integer, nullable=False)
    quality_status: Mapped[str] = mapped_column(String(30), default="VALID", nullable=False)
    pose_variation_metadata: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    model_version: Mapped[str] = mapped_column(String(50), default="insightface_buffalo_s_mbf_v1", nullable=False)
    processing_version: Mapped[str] = mapped_column(String(50), default="insightface_5pt_align_112_v1", nullable=False)
    encrypted_embedding: Mapped[str] = mapped_column(Text, nullable=False)

    enrollment = relationship("Enrollment", back_populates="samples")

class BiometricConsentRecord(Base):
    __tablename__ = "biometric_consent_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    consent_given: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    consent_version: Mapped[str] = mapped_column(String(50), default="facepay_biometric_v1.0", nullable=False)
    privacy_notice_version: Mapped[str] = mapped_column(String(50), default="facepay_privacy_v1.0", nullable=False)
    purpose: Mapped[str] = mapped_column(String(80), default="mobile_self_enrollment", nullable=False)
    client_channel: Mapped[str] = mapped_column(String(40), default="mobile_browser", nullable=False)
    ip_hash: Mapped[str] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str] = mapped_column(String(255), nullable=True)
    accepted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    revoked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="consent_records")
