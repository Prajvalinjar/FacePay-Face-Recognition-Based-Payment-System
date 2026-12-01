"""
Idempotent, operator-authorized one-time Super Admin bootstrap helper.

Only runs when BOTH FACEPAY_BOOTSTRAP_ADMIN_EMAIL and FACEPAY_BOOTSTRAP_ADMIN_PASSWORD
are explicitly configured in the server environment AND zero active admin users exist.
Never installs default/weak passwords and never logs credentials.
"""

from __future__ import annotations

import logging
import os
import uuid
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.security import hash_password
from backend.app.db.models import AuditLog, User
from backend.app.db.session import AsyncSessionLocal

logger = logging.getLogger("facepay.bootstrap")

_DISALLOWED_PASSWORDS = {
    "admin",
    "admin123",
    "password",
    "password123",
    "123456",
    "12345678",
    "changeme",
    "facepay123",
}


async def bootstrap_initial_admin_if_configured(db: Optional[AsyncSession] = None) -> dict:
    """
    Create a single initial active Super Admin when zero active admins exist
    and operator bootstrap env vars are explicitly provided.
    """
    email = os.getenv("FACEPAY_BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    password = os.getenv("FACEPAY_BOOTSTRAP_ADMIN_PASSWORD", "")
    name = os.getenv("FACEPAY_BOOTSTRAP_ADMIN_NAME", "FacePay Super Admin").strip() or "FacePay Super Admin"

    if not email and not password:
        return {"status": "disabled"}

    if not email or not password:
        logger.warning("Admin bootstrap skipped: both FACEPAY_BOOTSTRAP_ADMIN_EMAIL and FACEPAY_BOOTSTRAP_ADMIN_PASSWORD are required.")
        return {"status": "skipped", "reason": "incomplete_env"}

    if "@" not in email:
        logger.warning("Admin bootstrap skipped: FACEPAY_BOOTSTRAP_ADMIN_EMAIL is invalid.")
        return {"status": "skipped", "reason": "invalid_email"}

    if len(password) < 12 or password.strip().lower() in _DISALLOWED_PASSWORDS:
        logger.warning("Admin bootstrap rejected: password must be at least 12 characters and not a default/common password.")
        return {"status": "rejected", "reason": "weak_password"}

    async def _run(session: AsyncSession) -> dict:
        active_admin = (
            await session.execute(
                select(User.id).where(User.role == "admin", User.status == "active").limit(1)
            )
        ).scalar_one_or_none()
        if active_admin:
            logger.info("Admin bootstrap skipped cleanly: active administrator already exists. Remove bootstrap env vars.")
            return {"status": "skipped", "reason": "admin_already_exists"}

        existing_email = (
            await session.execute(select(User).where(func.lower(User.email) == email))
        ).scalar_one_or_none()
        if existing_email:
            logger.warning("Admin bootstrap skipped: user with target email already exists.")
            return {"status": "skipped", "reason": "email_already_exists"}

        uid = str(uuid.uuid4())
        try:
            user = User(
                id=uid,
                name=name,
                email=email,
                phone="",
                password_hash=hash_password(password),
                role="admin",
                status="active",
                workspace="FacePay Platform HQ",
                email_verified=True,
                phone_verified=False,
                identity_verified=True,
                identity_verification_level="operator_bootstrapped",
                payment_eligible=False,
            )
            session.add(user)
            # Flush the User INSERT first so the FK on audit_logs.actor_id is
            # satisfied when the AuditLog row is emitted — both rows remain
            # inside the same open transaction and are committed atomically.
            await session.flush()

            session.add(
                AuditLog(
                    actor_id=uid,
                    action="admin.bootstrap_created",
                    resource_type="user",
                    resource_id=uid,
                    details={"role": "admin", "source": "operator_env_bootstrap"},
                )
            )
            await session.commit()
        except Exception:
            await session.rollback()
            logger.exception("Admin bootstrap failed; transaction rolled back cleanly.")
            raise

        logger.info("Admin bootstrap completed for initial operator account user_id=%s. Remove FACEPAY_BOOTSTRAP_ADMIN_* env vars now.", uid)
        return {"status": "created", "user_id": uid}

    if db is not None:
        return await _run(db)

    async with AsyncSessionLocal() as session:
        return await _run(session)
