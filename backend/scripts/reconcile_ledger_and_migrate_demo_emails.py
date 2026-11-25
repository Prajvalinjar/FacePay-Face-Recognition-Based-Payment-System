import asyncio
from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models import (
    User, Wallet, LedgerTransaction, LedgerEntry, AuditLog, BiometricTemplate
)
from backend.app.db.init_db import init_db, migrate_demo_accounts_to_facepay


async def run_reconciliation():
    # Ensure schema, demo email migrations, and agent seed are up to date
    await init_db()

    async with AsyncSessionLocal() as db:
        await migrate_demo_accounts_to_facepay(db)

        # Reconcile every wallet so sum(credits) - sum(debits) == wallet.balance_paise
        # WITHOUT altering or deleting any existing historical transaction rows.
        wallets = (await db.execute(select(Wallet))).scalars().all()
        reconciled_wallets = []

        for wallet in wallets:
            entries = (
                await db.execute(
                    select(LedgerEntry)
                    .where(LedgerEntry.wallet_id == wallet.id)
                    .order_by(LedgerEntry.created_at.asc())
                )
            ).scalars().all()

            ledger_net = sum(
                e.amount_paise if e.entry_type == "credit" else -e.amount_paise
                for e in entries
            )
            diff = wallet.balance_paise - ledger_net

            if diff == 0:
                continue

            idem_key = f"RECONCILE-OPENING-{wallet.id}"
            existing = (
                await db.execute(
                    select(LedgerTransaction).where(LedgerTransaction.idempotency_key == idem_key)
                )
            ).scalar_one_or_none()
            if existing:
                continue

            earliest_ts = entries[0].created_at if entries else datetime.now(timezone.utc)
            if earliest_ts.tzinfo is None:
                earliest_ts = earliest_ts.replace(tzinfo=timezone.utc)
            opening_ts = earliest_ts - timedelta(seconds=1)

            direction = "credit" if diff > 0 else "debit"
            abs_paise = abs(diff)
            tx = LedgerTransaction(
                transaction_type="opening_balance",
                idempotency_key=idem_key,
                description=f"Audited opening seed balance reconciliation (₹{diff / 100.0:.2f})",
                amount_paise=abs_paise,
                status="completed",
                created_at=opening_ts,
            )
            db.add(tx)
            await db.flush()

            entry = LedgerEntry(
                transaction_id=tx.id,
                wallet_id=wallet.id,
                entry_type=direction,
                amount_paise=abs_paise,
                balance_after_paise=diff,
                created_at=opening_ts,
            )
            db.add(entry)
            db.add(
                AuditLog(
                    actor_id="SYSTEM",
                    action="wallet.opening_balance_reconciled",
                    resource_type="wallet",
                    resource_id=wallet.id,
                    details={
                        "wallet_balance_paise": wallet.balance_paise,
                        "prior_ledger_net_paise": ledger_net,
                        "reconciled_opening_paise": diff,
                    },
                )
            )
            reconciled_wallets.append((wallet.id, wallet.user_id, wallet.balance_paise, diff))

        await db.commit()

        # Summary report
        users = (await db.execute(select(User))).scalars().all()
        print("=== RECONCILED USERS ===")
        for u in users:
            print(f"  {u.id} | {u.email} | role={u.role} | payment_eligible={u.payment_eligible}")
        print("=== RECONCILED WALLETS ===")
        for w in wallets:
            entries = (
                await db.execute(select(LedgerEntry).where(LedgerEntry.wallet_id == w.id))
            ).scalars().all()
            net = sum(e.amount_paise if e.entry_type == "credit" else -e.amount_paise for e in entries)
            print(f"  {w.id} | user={w.user_id} | balance_paise={w.balance_paise} | ledger_net={net} | balanced={w.balance_paise == net}")
        print(f"Reconciled opening entries created: {len(reconciled_wallets)}")


if __name__ == "__main__":
    asyncio.run(run_reconciliation())
