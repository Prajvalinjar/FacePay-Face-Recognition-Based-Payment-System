import logging
import traceback
import hashlib
import secrets
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Response, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy import select, delete, func
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter, client_identifier
from backend.app.core.security import (
    hash_password, verify_password, password_needs_rehash, classify_password_hash,
    generate_session_token, hash_session_token, hash_otp_code,
)
from backend.app.core.deps import get_current_user, INTERACTIVE_ROLES
from backend.app.db.models.user import User, UserSession, PasswordResetToken
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.biometric import BiometricTemplate, BiometricConsentRecord
from backend.app.db.models.audit import AuditLog
from backend.app.schemas.auth import (
    RegisterRequest, RegisterResponse,
    LoginRequest, PersonResponse,
    ProfileUpdateRequest, ForgotPasswordRequest, ForgotPasswordResponse, ResetPasswordRequest,
    SendVerificationRequest, SendVerificationResponse, VerifyContactRequest,
    ConsentAcceptRequest, IdentityProofRequest,
)
from backend.app.services import email_service
from backend.app.services.email_service import EmailDeliveryError

logger = logging.getLogger("facepay.auth")

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _safe_email_domain(email: str) -> str:
    if "@" not in email:
        return "unknown"
    return email.rsplit("@", 1)[-1].lower()[:80]


def _mask_destination(value: str, channel: str) -> str:
    if channel == "phone":
        digits = value.strip()
        if len(digits) <= 4:
            return "****"
        return "*" * (len(digits) - 4) + digits[-4:]
    parts = value.split("@")
    if len(parts) != 2:
        return "***"
    local, domain = parts
    masked_local = (local[0] + "***" + local[-1]) if len(local) > 2 else (local[0] + "***")
    return f"{masked_local}@{domain}"


async def _build_person_response(user: User, db: AsyncSession) -> PersonResponse:
    from backend.app.api.v1.endpoints.enrollment import resolve_biometric_state
    bio_state = await resolve_biometric_state(user, db)
    tmpl = bio_state["tmpl"]
    return PersonResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        phone=user.phone,
        workspace=user.workspace,
        email_verified=bool(getattr(user, "email_verified", True)),
        phone_verified=bool(getattr(user, "phone_verified", False)),
        identity_verified=bool(getattr(user, "identity_verified", True)),
        identity_verification_level=getattr(user, "identity_verification_level", "seed_verified"),
        privacy_notice_accepted=bool(getattr(user, "privacy_notice_accepted_at", None) or getattr(user, "identity_verification_level", "") == "seed_verified"),
        payment_eligible=bool(getattr(user, "payment_eligible", True)) and bio_state["canonical_status"] == "ACTIVE",
        express_checkout_enabled=bool(getattr(user, "express_checkout_enabled", True)) and settings.is_express_checkout_enabled(),
        express_max_amount_paise=min(
            settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE,
            int(getattr(user, "express_max_amount_paise", settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE) or settings.FACEPAY_EXPRESS_MAX_AMOUNT_PAISE),
        ),
        has_active_biometric=bio_state["has_active"],
        biometric_status=tmpl.status if tmpl else bio_state["status"],
        biometric_canonical_status=bio_state["canonical_status"],
        biometric_label=bio_state["display_label"],
    )


@router.post("/register", response_model=RegisterResponse)
async def register(req: RegisterRequest, request: Request, db: AsyncSession = Depends(get_db)):
    rate_limiter.check("auth_register", client_identifier(request), settings.RATE_LIMIT_AUTH_PER_MIN, 60)
    email_norm = req.email.strip().lower()
    existing = await db.execute(select(User).where(func.lower(User.email) == email_norm))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists"
        )

    is_store = (req.role == "store")
    account_status = "pending" if is_store else "active"

    # Newly self-registered users are NOT payment-eligible by default.
    # They must verify contact, accept biometric consent, proof identity, and complete enrollment.
    new_user = User(
        name=req.name.strip(),
        email=email_norm,
        phone=req.phone.strip(),
        password_hash=hash_password(req.password),
        role=req.role,
        status=account_status,
        workspace=f"{req.name.strip()}'s Workspace",
        email_verified=False,
        phone_verified=False,
        identity_verified=False,
        identity_verification_level="none",
        payment_eligible=False,
        express_checkout_enabled=False,
    )
    db.add(new_user)
    await db.flush()

    wallet_type = "merchant" if is_store else "customer"
    wallet = Wallet(
        user_id=new_user.id,
        balance_paise=0,
        wallet_type=wallet_type,
        status="active"
    )
    db.add(wallet)

    db.add(AuditLog(
        actor_id=new_user.id,
        action="user.self_registered",
        resource_type="user",
        resource_id=new_user.id,
        details={"role": req.role, "payment_eligible": False}
    ))
    await db.commit()

    return RegisterResponse(
        pending=is_store,
        verification_required=not is_store,
        payment_eligible=False,
    )


@router.post("/login", response_model=PersonResponse)
async def login(req: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    rate_limiter.check("auth_login", client_identifier(request), settings.RATE_LIMIT_AUTH_PER_MIN, 60)
    email_clean = (req.email or "").strip().lower()
    if not email_clean or not req.password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password"},
        )

    result = await db.execute(select(User).where(func.lower(User.email) == email_clean))
    user = result.scalar_one_or_none()
    if not user and ("@palmpass.local" in email_clean or "@facepay.local" in email_clean):
        alt_email = email_clean.replace("@palmpass.local", "@facepay.local") if "@palmpass.local" in email_clean else email_clean.replace("@facepay.local", "@palmpass.local")
        result_alt = await db.execute(select(User).where(func.lower(User.email) == alt_email))
        user = result_alt.scalar_one_or_none()

    if not user or not verify_password(req.password, user.password_hash):
        logger.warning(
            "auth.login rejected domain=%s reason=%s",
            _safe_email_domain(email_clean),
            "user_missing" if not user else "password_mismatch",
        )
        try:
            db.add(AuditLog(
                actor_id=user.id if user else None,
                action="auth.login_failed",
                resource_type="user",
                resource_id=user.id if user else "UNKNOWN",
                details={
                    "reason": "invalid_credentials",
                    "email_domain": _safe_email_domain(email_clean),
                    "hash_scheme": classify_password_hash(user.password_hash) if user else "none",
                },
            ))
            await db.commit()
        except SQLAlchemyError:
            await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password"},
        )

    if user.role not in INTERACTIVE_ROLES:
        logger.warning("auth.login blocked non-interactive role=%s user_id=%s", user.role, user.id)
        try:
            db.add(AuditLog(
                actor_id=user.id,
                action="auth.login_blocked",
                resource_type="user",
                resource_id=user.id,
                details={"reason": "role_not_allowed", "role": user.role},
            ))
            await db.commit()
        except SQLAlchemyError:
            await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ROLE_NOT_ALLOWED", "message": f"Account role '{user.role}' cannot sign in interactively"},
        )

    if user.status == "pending":
        logger.info("auth.login pending account user_id=%s role=%s", user.id, user.role)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_PENDING", "message": "Account is pending administrative approval"},
        )
    if user.status != "active":
        logger.warning("auth.login disabled account user_id=%s status=%s", user.id, user.status)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_DISABLED", "message": f"Account is {user.status}"},
        )

    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(req.password)

    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.SESSION_MAX_AGE_SECONDS)

    session_record = UserSession(
        user_id=user.id,
        session_token_hash=token_hash,
        expires_at=expires_at
    )
    db.add(session_record)
    db.add(AuditLog(
        actor_id=user.id,
        action="auth.login_succeeded",
        resource_type="user",
        resource_id=user.id,
        details={"role": user.role},
    ))
    try:
        await db.commit()
    except SQLAlchemyError:
        await db.rollback()
        logger.error("auth.login session persistence failed user_id=%s\n%s", user.id, traceback.format_exc())
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "LOGIN_SESSION_FAILED", "message": "Unable to establish session. Please retry."},
        )

    response.set_cookie(
        key=settings.SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        secure=settings.COOKIE_SECURE,
        max_age=settings.SESSION_MAX_AGE_SECONDS,
        path="/"
    )

    return await _build_person_response(user, db)


@router.get("/session", response_model=PersonResponse)
async def get_session(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _build_person_response(current_user, db)


@router.post("/send-verification", response_model=SendVerificationResponse)
async def send_verification_code(
    req: SendVerificationRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Issue a 6-digit short-lived OTP and deliver it via transactional email (or SMS when available)."""
    # Capture plain Python values before any flush/rollback so post-rollback
    # attribute expiration on the async session never triggers MissingGreenlet.
    user_id = str(current_user.id)
    user_name = current_user.name or "FacePay User"
    destination = current_user.email or ""

    rate_limiter.check("auth_otp_issue", client_identifier(request, user_id), 10, 300)

    # ------------------------------------------------------------------ #
    # Channel guard                                                        #
    # ------------------------------------------------------------------ #
    if req.channel == "phone":
        # SMS delivery is not yet implemented — return a truthful error.
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=(
                "SMS delivery is not yet available. "
                "Please verify your contact using the Email channel."
            ),
        )

    if not destination:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No email address on file.",
        )

    masked_destination = _mask_destination(destination, req.channel)

    # ------------------------------------------------------------------ #
    # Generate and persist OTP (hash only — plaintext never stored)       #
    # ------------------------------------------------------------------ #
    otp = f"{secrets.randbelow(900000) + 100000}"
    current_user.verification_code_hash = hash_otp_code(otp, user_id)
    current_user.verification_code_expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    current_user.verification_attempts = 0

    db.add(AuditLog(
        actor_id=user_id,
        action="verification.otp_issued",
        resource_type="user",
        resource_id=user_id,
        details={"channel": req.channel}
    ))
    # Flush so the OTP hash is durable before we attempt delivery.
    # If delivery fails we return an error; the stored code remains valid so
    # the user can retry without re-generating a new code (which would waste
    # the existing 10-minute window).
    await db.flush()

    # ------------------------------------------------------------------ #
    # Email delivery                                                       #
    # ------------------------------------------------------------------ #
    dev_otp_preview: str | None = otp if settings.EXPOSE_DEV_OTP else None

    if settings.RESEND_API_KEY:
        try:
            await email_service.send_otp(
                to=destination,
                otp=otp,
                user_name=user_name,
                api_key=settings.RESEND_API_KEY,
                from_address=settings.EMAIL_FROM,
            )
            await db.commit()
            return SendVerificationResponse(
                sent=True,
                channel=req.channel,
                destination_masked=masked_destination,
                expires_in_seconds=600,
                dev_otp_preview=dev_otp_preview,
            )
        except EmailDeliveryError as exc:
            # Delivery failed — roll back OTP so stale state is not persisted.
            # Existing valid codes are unaffected because we used flush(), not commit().
            await db.rollback()
            logger.warning(
                "OTP email delivery failed for user %s: %s", user_id, exc
            )
            return SendVerificationResponse(
                sent=False,
                channel=req.channel,
                destination_masked=masked_destination,
                expires_in_seconds=0,
                dev_otp_preview=None,  # never expose OTP on failure path
                error_message=str(exc),
            )
    else:
        # No email provider configured.
        if settings.EXPOSE_DEV_OTP:
            # Development-only convenience: commit the OTP and return it in the
            # response so engineers can test the verification flow locally without
            # a real email provider.
            await db.commit()
            logger.debug(
                "EXPOSE_DEV_OTP is enabled and RESEND_API_KEY is absent — "
                "returning OTP in response (development mode only)."
            )
            return SendVerificationResponse(
                sent=True,
                channel=req.channel,
                destination_masked=masked_destination,
                expires_in_seconds=600,
                dev_otp_preview=dev_otp_preview,
            )
        else:
            # Production with no email provider — refuse and rollback.
            await db.rollback()
            logger.error(
                "OTP requested but RESEND_API_KEY is not configured and EXPOSE_DEV_OTP=false. "
                "Set RESEND_API_KEY and EMAIL_FROM to enable email delivery."
            )
            return SendVerificationResponse(
                sent=False,
                channel=req.channel,
                destination_masked=masked_destination,
                expires_in_seconds=0,
                dev_otp_preview=None,
                error_message=(
                    "Email delivery is not configured on this server. "
                    "Please contact the administrator."
                ),
            )


@router.post("/verify-contact", response_model=PersonResponse)
async def verify_contact_code(
    req: VerifyContactRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify the 6-digit OTP code for email or phone."""
    rate_limiter.check("auth_otp_verify", client_identifier(request, current_user.id), 15, 300)

    if not current_user.verification_code_hash or not current_user.verification_code_expires_at:
        raise HTTPException(status_code=400, detail="No active verification code. Request a new code.")

    now = datetime.now(timezone.utc)
    exp = current_user.verification_code_expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        current_user.verification_code_hash = None
        await db.commit()
        raise HTTPException(status_code=400, detail="Verification code expired. Request a new code.")

    if current_user.verification_attempts >= 5:
        raise HTTPException(status_code=429, detail="Too many failed verification attempts. Request a new code.")

    if hash_otp_code(req.code, current_user.id) != current_user.verification_code_hash:
        current_user.verification_attempts += 1
        await db.commit()
        raise HTTPException(status_code=400, detail="Invalid verification code.")

    if req.channel == "phone":
        current_user.phone_verified = True
    else:
        current_user.email_verified = True

    current_user.verification_code_hash = None
    current_user.verification_code_expires_at = None
    current_user.verification_attempts = 0

    db.add(AuditLog(
        actor_id=current_user.id,
        action="verification.contact_verified",
        resource_type="user",
        resource_id=current_user.id,
        details={"channel": req.channel}
    ))
    await db.commit()
    return await _build_person_response(current_user, db)


@router.post("/consent", response_model=PersonResponse)
async def accept_biometric_consent(
    req: ConsentAcceptRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Record explicit, versioned biometric privacy notice & consent acceptance."""
    if not req.consent_given:
        raise HTTPException(status_code=400, detail="Explicit biometric consent is required.")

    now = datetime.now(timezone.utc)
    privacy_notice_version = req.privacy_notice_version.strip()[:50] or "facepay_privacy_v1.0"
    consent_version = req.consent_version.strip()[:50] or "facepay_biometric_v1.0"
    purpose = req.purpose.strip()[:80] or "mobile_self_enrollment"
    client_channel = req.client_channel.strip()[:40] or "mobile_browser"

    current_user.privacy_notice_version = privacy_notice_version
    current_user.privacy_notice_accepted_at = now
    if current_user.role == "user":
        current_user.express_checkout_enabled = True

    client_ip = request.client.host if request.client else "unknown"
    ip_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{client_ip}".encode("utf-8")).hexdigest()
    ua = (request.headers.get("user-agent") or "")[:255]

    consent_rec = BiometricConsentRecord(
        user_id=current_user.id,
        consent_given=True,
        consent_version=consent_version,
        privacy_notice_version=privacy_notice_version,
        purpose=purpose,
        client_channel=client_channel,
        ip_hash=ip_hash,
        user_agent=ua,
        accepted_at=now,
    )
    db.add(consent_rec)
    db.add(AuditLog(
        actor_id=current_user.id,
        action="biometric.consent_accepted",
        resource_type="biometric_consent_record",
        resource_id=current_user.id,
        details={"consent_version": consent_version, "privacy_notice_version": privacy_notice_version, "channel": client_channel}
    ))
    user_id = current_user.id
    try:
        await db.commit()
    except SQLAlchemyError:
        await db.rollback()
        logger.error("auth.consent DB failure user_id=%s\n%s", user_id, traceback.format_exc())
        raise HTTPException(
            status_code=500,
            detail={"code": "CONSENT_SAVE_FAILED", "message": "Could not save biometric consent record."},
        )
    return await _build_person_response(current_user, db)


@router.post("/identity-verify", response_model=PersonResponse)
async def submit_identity_proofing(
    req: IdentityProofRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Record identity proofing verification (masked reference only, never raw Gov ID)."""
    if not (current_user.email_verified or current_user.phone_verified):
        raise HTTPException(status_code=403, detail="Verify your email or phone before identity proofing.")
    if not current_user.privacy_notice_accepted_at:
        raise HTTPException(status_code=403, detail="Review and accept the biometric privacy notice first.")
    if not req.attestation_accepted:
        raise HTTPException(status_code=400, detail="Identity attestation confirmation is required.")

    current_user.identity_verified = True
    current_user.identity_verification_level = "self_id_proofed"
    current_user.identity_document_last4 = f"{req.document_type}:{req.document_last4}"[:40]
    if req.full_name_confirmed.strip():
        current_user.name = req.full_name_confirmed.strip()

    db.add(AuditLog(
        actor_id=current_user.id,
        action="identity.self_proofed",
        resource_type="user",
        resource_id=current_user.id,
        details={"document_type": req.document_type, "payment_eligible": bool(current_user.payment_eligible)}
    ))
    user_id = current_user.id
    try:
        await db.commit()
    except SQLAlchemyError:
        await db.rollback()
        logger.error("auth.identity-verify DB failure user_id=%s\n%s", user_id, traceback.format_exc())
        raise HTTPException(
            status_code=500,
            detail={"code": "IDENTITY_VERIFICATION_SAVE_FAILED", "message": "Could not save identity proofing status."},
        )
    return await _build_person_response(current_user, db)


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db)
):
    token = request.cookies.get(settings.SESSION_COOKIE_NAME)
    if token:
        token_hash = hash_session_token(token)
        await db.execute(delete(UserSession).where(UserSession.session_token_hash == token_hash))
        await db.commit()

    response.delete_cookie(
        key=settings.SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        secure=settings.COOKIE_SECURE,
    )
    return {}


@router.post("/forgot", response_model=ForgotPasswordResponse)
async def forgot_password(req: ForgotPasswordRequest, request: Request, db: AsyncSession = Depends(get_db)):
    rate_limiter.check("auth_forgot", client_identifier(request), 10, 300)
    email_clean = (req.email or "").strip().lower()
    if not email_clean:
        return ForgotPasswordResponse(ok=True)

    result = await db.execute(select(User).where(func.lower(User.email) == email_clean))
    user = result.scalar_one_or_none()
    if not user and ("@palmpass.local" in email_clean or "@facepay.local" in email_clean):
        alt_email = email_clean.replace("@palmpass.local", "@facepay.local") if "@palmpass.local" in email_clean else email_clean.replace("@facepay.local", "@palmpass.local")
        user = (await db.execute(select(User).where(func.lower(User.email) == alt_email))).scalar_one_or_none()

    if not user or user.role not in INTERACTIVE_ROLES or user.status != "active":
        # Non-enumerating response: identical regardless of whether account exists or is eligible
        return ForgotPasswordResponse(ok=True)

    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    now = datetime.now(timezone.utc)

    # Invalidate previously unused reset tokens for this user
    await db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    )
    db.add(PasswordResetToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=now + timedelta(minutes=15),
    ))
    db.add(AuditLog(
        actor_id=user.id,
        action="auth.password_reset_requested",
        resource_type="user",
        resource_id=user.id,
        details={"role": user.role},
    ))
    await db.commit()

    return ForgotPasswordResponse(
        ok=True,
        demoResetToken=raw_token if settings.EXPOSE_DEV_OTP else None,
    )


@router.post("/reset")
async def reset_password(req: ResetPasswordRequest, request: Request, db: AsyncSession = Depends(get_db)):
    rate_limiter.check("auth_reset", client_identifier(request), 15, 300)
    token_clean = (req.token or "").strip()
    if not token_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_RESET_TOKEN", "message": "This reset link has expired or was already used."},
        )

    token_hash = hash_session_token(token_clean)
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(PasswordResetToken, User)
        .join(User, PasswordResetToken.user_id == User.id)
        .where(PasswordResetToken.token_hash == token_hash)
    )
    row = res.first()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_RESET_TOKEN", "message": "This reset link has expired or was already used."},
        )

    reset_rec, user = row
    exp = reset_rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if reset_rec.used_at is not None or exp <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_RESET_TOKEN", "message": "This reset link has expired or was already used."},
        )

    user.password_hash = hash_password(req.password)
    reset_rec.used_at = now

    # Revoke all existing sessions and any remaining unused reset tokens for this user
    await db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    await db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != reset_rec.id,
        )
    )
    db.add(AuditLog(
        actor_id=user.id,
        action="auth.password_reset",
        resource_type="user",
        resource_id=user.id,
        details={"role": user.role},
    ))
    await db.commit()
    return {"ok": True}


@router.patch("/profile", response_model=PersonResponse)
async def update_profile(
    req: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    if req.name is not None:
        current_user.name = req.name
    if req.phone is not None:
        if req.phone.strip() != current_user.phone:
            current_user.phone_verified = False
        current_user.phone = req.phone.strip()

    await db.commit()
    await db.refresh(current_user)
    return await _build_person_response(current_user, db)
