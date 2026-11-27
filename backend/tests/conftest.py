import os
from urllib.parse import urlsplit

# Isolate automated pytest runs onto an independent SQLite test database by default,
# or an explicitly whitelisted local ephemeral PostgreSQL test database (never production Supabase).
_isolated_pg_url = os.environ.get("FACEPAY_ISOLATED_PG_TEST_URL", "").strip()
if _isolated_pg_url:
    _parsed_pg = urlsplit(_isolated_pg_url)
    _host = (_parsed_pg.hostname or "").lower()
    if _host not in {"127.0.0.1", "localhost", "::1"} or "facepay_pg_test" not in (_parsed_pg.path or ""):
        raise RuntimeError(
            f"Refusing non-local or non-isolated PostgreSQL test URL: {_isolated_pg_url}"
        )
    os.environ["DATABASE_URL"] = _isolated_pg_url
    os.environ["DB_USE_NULL_POOL"] = "true"
else:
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
    IdentificationLog, Receipt, POSInvoice, PaymentAuditLog, AuditLog, Wallet, Notification,
    CashfreeTopupOrder, DemoPaymentAttempt, Store, Device, AgentProfile, RegistrationAppointment,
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
    url_str = str(engine.url)
    if "facepay_test" not in url_str and "facepay_pg_test" not in url_str:
        raise RuntimeError(f"Refusing to run test cleanup against non-test DB: {engine.url}")
    global _schema_ready
    if _schema_ready:
        return
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if url_str.startswith("sqlite"):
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
        await db.execute(delete(POSInvoice))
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
            store_ids = (
                await db.execute(select(Store.id).where(Store.owner_id.in_(test_uids)))
            ).scalars().all()
            if store_ids:
                await db.execute(delete(Device).where(Device.store_id.in_(store_ids)))
                await db.execute(delete(Store).where(Store.id.in_(store_ids)))
            await db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(test_uids)))
            await db.execute(delete(AgentProfile).where(AgentProfile.user_id.in_(test_uids)))
            await db.execute(delete(RegistrationAppointment).where(RegistrationAppointment.customer_id.in_(test_uids)))
            await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id.in_(test_uids)))
            await db.execute(delete(UserSession).where(UserSession.user_id.in_(test_uids)))
            await db.execute(delete(Wallet).where(Wallet.user_id.in_(test_uids)))
            await db.execute(delete(User).where(User.id.in_(test_uids)))
        await db.commit()
    await engine.dispose()


@pytest.fixture(scope="function", autouse=True)
def cleanup_test_db():
    asyncio.run(_do_cleanup())
    yield
    asyncio.run(_do_cleanup())
