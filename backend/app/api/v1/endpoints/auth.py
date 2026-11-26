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
    hash_password, verify_password,
    generate_session_token, hash_session_token, hash_otp_code,
)
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User, UserSession
from backend.app.db.models.wallet import Wallet
from backend.app.db.models.biometric import BiometricTemplate, BiometricConsentRecord
from backend.app.db.models.audit import AuditLog
from backend.app.schemas.auth import (
    RegisterRequest, RegisterResponse,
    LoginRequest, PersonResponse,
    ProfileUpdateRequest, ForgotPasswordRequest, ResetPasswordRequest,
    SendVerificationRequest, SendVerificationResponse, VerifyContactRequest,
    ConsentAcceptRequest, IdentityProofRequest,
)

logger = logging.getLogger("facepay.auth")

router = APIRouter(prefix="/auth", tags=["Authentication"])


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
    email_clean = req.email.strip().lower()
    result = await db.execute(select(User).where(func.lower(User.email) == email_clean))
    user = result.scalar_one_or_none()
    if not user and ("@palmpass.local" in email_clean or "@facepay.local" in email_clean):
        alt_email = email_clean.replace("@palmpass.local", "@facepay.local") if "@palmpass.local" in email_clean else email_clean.replace("@facepay.local", "@palmpass.local")
        result_alt = await db.execute(select(User).where(func.lower(User.email) == alt_email))
        user = result_alt.scalar_one_or_none()

    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )

    if user.status == "pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is pending administrative approval"
        )
    if user.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account is {user.status}"
        )

    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.SESSION_MAX_AGE_SECONDS)

    session_record = UserSession(
        user_id=user.id,
        session_token_hash=token_hash,
        expires_at=expires_at
    )
    db.add(session_record)
    await db.commit()

    response.set_cookie(
        key=settings.SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite="lax",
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
    """Issue a 6-digit short-lived verification code for email or phone."""
    rate_limiter.check("auth_otp_issue", client_identifier(request, current_user.id), 10, 300)

    destination = current_user.phone if req.channel == "phone" else current_user.email
    if req.channel == "phone" and not destination:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No phone number on file. Add a phone number in your profile or verify via email."
        )

    otp = f"{secrets.randbelow(900000) + 100000}"
    current_user.verification_code_hash = hash_otp_code(otp, current_user.id)
    current_user.verification_code_expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    current_user.verification_attempts = 0

    db.add(AuditLog(
        actor_id=current_user.id,
        action="verification.otp_issued",
        resource_type="user",
        resource_id=current_user.id,
        details={"channel": req.channel}
    ))
    await db.commit()

    return SendVerificationResponse(
        sent=True,
        channel=req.channel,
        destination_masked=_mask_destination(destination, req.channel),
        expires_in_seconds=600,
        dev_otp_preview=otp if settings.EXPOSE_DEV_OTP else None,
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


@router.post("/forgot")
async def forgot_password(req: ForgotPasswordRequest, request: Request, db: AsyncSession = Depends(get_db)):
    rate_limiter.check("auth_forgot", client_identifier(request), 10, 300)
    return {}


@router.post("/reset")
async def reset_password(req: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    return {}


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
