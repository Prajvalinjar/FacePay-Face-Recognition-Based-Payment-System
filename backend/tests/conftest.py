import pytest
import asyncio
from sqlalchemy import select, delete
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import (
    User, BiometricTemplate, Enrollment, PaymentSession, LedgerEntry,
    LedgerTransaction, IdentificationLog, Receipt, PaymentAuditLog, Wallet
)

async def _do_cleanup():
    async with AsyncSessionLocal() as db:
        await db.execute(delete(BiometricTemplate))
        await db.execute(delete(Enrollment))
        await db.execute(delete(PaymentAuditLog))
        await db.execute(delete(Receipt))
        await db.execute(delete(LedgerEntry))
        await db.execute(delete(LedgerTransaction))
        await db.execute(delete(PaymentSession))
        await db.execute(delete(IdentificationLog))

        test_users_res = await db.execute(
            select(User.id).where(
                ~User.email.in_([
                    "admin@palmpass.local",
                    "store@palmpass.local",
                    "user@palmpass.local"
                ])
            )
        )
        test_uids = test_users_res.scalars().all()
        if test_uids:
            await db.execute(delete(Wallet).where(Wallet.user_id.in_(test_uids)))
            await db.execute(delete(User).where(User.id.in_(test_uids)))
        await db.commit()

@pytest.fixture(scope="function", autouse=True)
def cleanup_test_db():
    asyncio.run(_do_cleanup())
    yield
    asyncio.run(_do_cleanup())
