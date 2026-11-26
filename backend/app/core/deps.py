from datetime import datetime, timezone
from typing import Optional, List
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.app.db.session import get_db
from backend.app.core.config import settings
from backend.app.core.security import hash_session_token
from backend.app.db.models.user import User, UserSession

INTERACTIVE_ROLES = {"user", "store", "agent", "admin"}


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db)
) -> User:
    """Extract and validate the authenticated User from the HttpOnly session cookie."""
    token = request.cookies.get(settings.SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHENTICATED", "message": "Authentication required"},
        )
    
    token_hash = hash_session_token(token)
    now = datetime.now(timezone.utc)
    
    stmt = (
        select(UserSession, User)
        .join(User, UserSession.user_id == User.id)
        .where(
            UserSession.session_token_hash == token_hash,
            UserSession.expires_at > now
        )
    )
    result = await db.execute(stmt)
    row = result.first()
    
    if not row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHENTICATED", "message": "Session expired or invalid"},
        )
    
    _, user = row
    if user.role not in INTERACTIVE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ROLE_NOT_ALLOWED", "message": f"Account role '{user.role}' cannot sign in interactively"},
        )
    if user.status == "pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_PENDING", "message": "Account is pending administrative approval"},
        )
    if user.status != "active":
        code = "ENROLLMENT_NOT_ALLOWED" if "/enrollment" in request.url.path else "ACCOUNT_DISABLED"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": code, "message": f"Account is {user.status}"},
        )
    
    return user

def require_role(allowed_roles: List[str]):
    """Role-based access guard dependency."""
    async def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": f"Access denied for role '{current_user.role}'"},
            )
        return current_user
    return role_checker
