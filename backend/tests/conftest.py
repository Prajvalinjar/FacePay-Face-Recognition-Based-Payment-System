import os

# Isolate automated pytest runs onto an independent SQLite test database
# so running tests NEVER overwrites or deletes live dev/customer records in facepay.db.
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./facepay_test.db"

import asyncio
import pytest
from sqlalchemy import select, delete
from backend.app.db.session import AsyncSessionLocal, engine
from backend.app.db.base import Base
from backend.app.db.init_db import ensure_sqlite_columns
from backend.app.db.models import (
    User, UserSession, PasswordResetToken, BiometricTemplate, BiometricSample, BiometricConsentRecord,
    Enrollment, PaymentSession, LedgerEntry, LedgerTransaction,
    IdentificationLog, Receipt, PaymentAuditLog, Wallet, Notification,
    CashfreeTopupOrder, DemoPaymentAttempt,
)

_PRESERVED_SEED_EMAILS = [
    "admin@facepay.local",
    "store@facepay.local",
    "user@facepay.local",
    "agent@facepay.local",
    "demo-funding-pool@facepay.internal",
    "admin@palmpass.local",
    "store@palmpass.local",
    "user@palmpass.local",
    "agent@palmpass.local",
]

_schema_ready = False


async def _ensure_test_schema():
    if "facepay_test" not in str(engine.url):
        raise RuntimeError(f"Refusing to run test cleanup against non-test DB: {engine.url}")
    global _schema_ready
    if _schema_ready:
        return
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(ensure_sqlite_columns)
    _schema_ready = True


async def _do_cleanup():
    await _ensure_test_schema()
    async with AsyncSessionLocal() as db:
        await db.execute(delete(BiometricSample))
        await db.execute(delete(BiometricConsentRecord))
        await db.execute(delete(BiometricTemplate))
        await db.execute(delete(Enrollment))
        await db.execute(delete(PaymentAuditLog))
        await db.execute(delete(Receipt))
        await db.execute(delete(LedgerEntry))
        await db.execute(delete(LedgerTransaction))
        await db.execute(delete(PaymentSession))
        await db.execute(delete(IdentificationLog))
        await db.execute(delete(DemoPaymentAttempt))
        await db.execute(delete(CashfreeTopupOrder))
        await db.execute(delete(Notification))

        test_users_res = await db.execute(
            select(User.id).where(~User.email.in_(_PRESERVED_SEED_EMAILS))
        )
        test_uids = test_users_res.scalars().all()
        if test_uids:
            await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id.in_(test_uids)))
            await db.execute(delete(UserSession).where(UserSession.user_id.in_(test_uids)))
            await db.execute(delete(Wallet).where(Wallet.user_id.in_(test_uids)))
            await db.execute(delete(User).where(User.id.in_(test_uids)))
        await db.commit()


@pytest.fixture(scope="function", autouse=True)
def cleanup_test_db():
    from backend.app.ml.adapter import ml_adapter
    ml_adapter.invalidate_template_cache()
    asyncio.run(_do_cleanup())
    yield
    ml_adapter.invalidate_template_cache()
    asyncio.run(_do_cleanup())
