from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Response, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, func
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.security import (
    hash_password, verify_password,
    generate_session_token, hash_session_token
)
from backend.app.core.deps import get_current_user
from backend.app.db.models.user import User, UserSession
from backend.app.db.models.wallet import Wallet
from backend.app.schemas.auth import (
    RegisterRequest, RegisterResponse,
    LoginRequest, PersonResponse,
    ProfileUpdateRequest, ForgotPasswordRequest, ResetPasswordRequest
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

@router.post("/register", response_model=RegisterResponse)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_db)):
    # Check if email exists
    existing = await db.execute(select(User).where(User.email == req.email))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists"
        )
    
    is_store = (req.role == "store")
    account_status = "pending" if is_store else "active"
    
    new_user = User(
        name=req.name,
        email=req.email,
        phone=req.phone,
        password_hash=hash_password(req.password),
        role=req.role,
        status=account_status,
        workspace=f"{req.name}'s Workspace"
    )
    db.add(new_user)
    await db.flush()
    
    # Automatically provision a demo wallet for the user/merchant
    wallet_type = "merchant" if is_store else "customer"
    wallet = Wallet(
        user_id=new_user.id,
        balance_paise=0,
        wallet_type=wallet_type,
        status="active"
    )
    db.add(wallet)
    await db.commit()
    
    return RegisterResponse(pending=is_store)

@router.post("/login", response_model=PersonResponse)
async def login(req: LoginRequest, response: Response, db: AsyncSession = Depends(get_db)):
    email_clean = req.email.strip().lower()
    alt_email = email_clean.replace("@palmpass.local", "@facepay.local") if "@palmpass.local" in email_clean else email_clean.replace("@facepay.local", "@palmpass.local")
    result = await db.execute(select(User).where(func.lower(User.email).in_([email_clean, alt_email])))
    user = result.scalar_one_or_none()
    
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
        
    # Generate session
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
    
    # Set HttpOnly session cookie
    response.set_cookie(
        key=settings.SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite="lax",
        max_age=settings.SESSION_MAX_AGE_SECONDS,
        path="/"
    )
    
    return PersonResponse(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        phone=user.phone,
        workspace=user.workspace
    )

@router.get("/session", response_model=PersonResponse)
async def get_session(current_user: User = Depends(get_current_user)):
    return PersonResponse(
        id=current_user.id,
        name=current_user.name,
        email=current_user.email,
        role=current_user.role,
        phone=current_user.phone,
        workspace=current_user.workspace
    )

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
        path="/"
    )
    return {}

@router.post("/forgot")
async def forgot_password(req: ForgotPasswordRequest, db: AsyncSession = Depends(get_db)):
    # In prototype: accept request and simulate delivery
    return {}

@router.post("/reset")
async def reset_password(req: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    # In prototype: return success acknowledgement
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
        current_user.phone = req.phone
    
    await db.commit()
    await db.refresh(current_user)
    
    return PersonResponse(
        id=current_user.id,
        name=current_user.name,
        email=current_user.email,
        role=current_user.role,
        phone=current_user.phone,
        workspace=current_user.workspace
    )
