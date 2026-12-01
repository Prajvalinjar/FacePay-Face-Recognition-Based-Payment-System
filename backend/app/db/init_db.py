import asyncio
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.db.session import engine, AsyncSessionLocal, redact_database_url
from backend.app.db.base import Base
from backend.app.db.models import (
    User, UserSession, PasswordResetToken, Store, Device, Wallet, BiometricTemplate, Enrollment,
    IdentificationLog, LedgerTransaction, LedgerEntry, PaymentSession, Receipt,
    PaymentAuditLog, AuditLog, RegistrationCenter, RegistrationAppointment,
    AgentProfile, Notification, CashfreeTopupOrder
)

DEMO_EMAIL_MIGRATIONS = {
    "admin@palmpass.local": "admin@facepay.local",
    "store@palmpass.local": "store@facepay.local",
    "user@palmpass.local": "user@facepay.local",
    "agent@palmpass.local": "agent@facepay.local",
}


async def migrate_demo_accounts_to_facepay(session: AsyncSession):
    """Safely migrate system demo account emails from @palmpass.local to @facepay.local without altering UUIDs, hashes, wallets, or records."""
    changed = False
    for old_email, new_email in DEMO_EMAIL_MIGRATIONS.items():
        old_res = await session.execute(select(User).where(func.lower(User.email) == old_email))
        old_user = old_res.scalar_one_or_none()
        if not old_user:
            continue
        new_res = await session.execute(select(User).where(func.lower(User.email) == new_email))
        if new_res.scalar_one_or_none():
            # Target already exists; do not violate unique email constraint
            continue
        old_user.email = new_email
        if old_user.workspace == "PalmPay Platform HQ":
            old_user.workspace = "FacePay Platform HQ"
        session.add(AuditLog(
            actor_id="SYSTEM",
            action="demo_account.email_migrated",
            resource_type="user",
            resource_id=old_user.id,
            details={"previous_email": old_email, "migrated_email": new_email},
        ))
        changed = True
    if changed:
        await session.flush()


def ensure_sqlite_columns(sync_conn) -> None:
    """Apply additive SQLite column migrations across existing tables (PostgreSQL uses Alembic)."""
    if sync_conn.dialect.name != "sqlite":
        return
    migrations = {
        "payment_sessions": [
            ("challenge_nonce", "TEXT"),
            ("capture_hash", "TEXT"),
            ("capture_auth_token", "TEXT"),
            ("pos_invoice_id", "TEXT"),
            ("auth_token_expires_at", "DATETIME"),
            ("authorized_at", "DATETIME"),
            ("authorized_by_user_id", "TEXT"),
            ("auth_idempotency_key", "TEXT"),
            ("express_challenge_type", "TEXT"),
            ("express_challenge_nonce", "TEXT"),
            ("express_challenge_expires_at", "DATETIME"),
            ("express_baseline_pose", "JSON"),
            ("liveness_status", "TEXT"),
            ("liveness_score", "REAL"),
            ("attack_type", "TEXT"),
        ],
        "users": [
            ("email_verified", "BOOLEAN DEFAULT 1 NOT NULL"),
            ("phone_verified", "BOOLEAN DEFAULT 0 NOT NULL"),
            ("identity_verified", "BOOLEAN DEFAULT 1 NOT NULL"),
            ("identity_verification_level", "TEXT DEFAULT 'seed_verified' NOT NULL"),
            ("identity_document_last4", "TEXT"),
            ("privacy_notice_version", "TEXT"),
            ("privacy_notice_accepted_at", "DATETIME"),
            ("payment_eligible", "BOOLEAN DEFAULT 1 NOT NULL"),
            ("express_checkout_enabled", "BOOLEAN DEFAULT 0 NOT NULL"),
            ("express_max_amount_paise", "INTEGER DEFAULT 200000 NOT NULL"),
            ("verification_code_hash", "TEXT"),
            ("verification_code_expires_at", "DATETIME"),
            ("verification_attempts", "INTEGER DEFAULT 0 NOT NULL"),
        ],
        "enrollments": [
            ("challenge_nonce", "TEXT"),
            ("expires_at", "DATETIME"),
            ("capture_channel", "TEXT DEFAULT 'web_browser' NOT NULL"),
            ("liveness_status", "TEXT"),
            ("min_liveness_score", "REAL"),
            ("reviewed_by", "TEXT"),
            ("review_notes", "TEXT"),
        ],
        "biometric_templates": [
            ("capture_channel", "TEXT DEFAULT 'web_browser' NOT NULL"),
            ("liveness_score", "REAL"),
            ("review_reason", "TEXT"),
            ("reviewed_by", "TEXT"),
            ("reviewed_at", "DATETIME"),
            ("retention_expires_at", "DATETIME"),
        ],
        "cashfree_topup_orders": [
            ("provider_mode", "TEXT DEFAULT 'cashfree_sandbox' NOT NULL"),
            ("idempotency_key", "TEXT"),
            ("dummy_instrument", "TEXT"),
            ("failure_reason", "TEXT"),
            ("receipt_number", "TEXT"),
            ("expires_at", "DATETIME"),
            ("upi_sub_method", "TEXT"),
            ("attempt_status", "TEXT"),
            ("attempt_count", "INTEGER DEFAULT 0 NOT NULL"),
            ("completed_at", "DATETIME"),
        ],
    }
    for table, columns in migrations.items():
        try:
            res = sync_conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()
            cols = {r[1] for r in res}
            for col_name, col_type in columns:
                if col_name not in cols:
                    sync_conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_type}")
                    print(f"✓ Migrated {table}: added column {col_name}")
        except Exception as e:
            print(f"[!] Migration notice ({table}): {e}")
    try:
        sync_conn.exec_driver_sql(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_cashfree_topup_orders_idempotency_key "
            "ON cashfree_topup_orders (idempotency_key)"
        )
        for idx_sql in (
            "CREATE INDEX IF NOT EXISTS ix_biometric_templates_status_user ON biometric_templates (status, user_id)",
            "CREATE INDEX IF NOT EXISTS ix_biometric_templates_user_status_ver ON biometric_templates (user_id, status, version)",
            "CREATE INDEX IF NOT EXISTS ix_payment_sessions_merchant_created ON payment_sessions (merchant_user_id, created_at)",
            "CREATE INDEX IF NOT EXISTS ix_payment_sessions_cust_status_live ON payment_sessions (customer_user_id, status, liveness_status)",
            "CREATE INDEX IF NOT EXISTS ix_ledger_entries_wallet_created ON ledger_entries (wallet_id, created_at)",
            "CREATE INDEX IF NOT EXISTS ix_enrollments_user_status_created ON enrollments (user_id, status, created_at)",
        ):
            sync_conn.exec_driver_sql(idx_sql)
    except Exception as e:
        print(f"[!] Index notice: {e}")
    try:
        sync_conn.exec_driver_sql(
            "UPDATE users SET express_max_amount_paise = 200000 "
            "WHERE express_max_amount_paise IS NULL OR express_max_amount_paise <= 0"
        )
    except Exception as e:
        print(f"[!] Express backfill notice: {e}")


async def init_db():
    print(f"Initializing database using {redact_database_url(settings.DATABASE_URL)}...")

    # Create all tables
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(ensure_sqlite_columns)
    print("✓ Schema initialization check completed.")

    async with AsyncSessionLocal() as session:
        await migrate_demo_accounts_to_facepay(session)

        if not settings.SEED_DEMO_ACCOUNTS:
            await session.commit()
            print("✓ Demo account seeding skipped (SEED_DEMO_ACCOUNTS=false).")
            return

        result = await session.execute(select(User).where(User.email.in_(["admin@facepay.local", "admin@palmpass.local"])))
        if result.scalar_one_or_none():
            await seed_centers_and_agent(session)
            await session.commit()
            print("✓ Database already seeded.")
            return

        print("Seeding missing initial demo accounts, stores, wallets (₹0.00 default), centers, and agents...")

        # 1. Admin (idempotent per-record insertion; never overwrites existing production rows)
        admin_res = await session.execute(
            select(User).where((User.id == "USR-ADMIN-01") | (func.lower(User.email).in_(["admin@facepay.local", "admin@palmpass.local"])))
        )
        if not admin_res.scalar_one_or_none():
            admin = User(
                id="USR-ADMIN-01",
                name="Priya Nair",
                email="admin@facepay.local",
                phone="+91 98765 43210",
                password_hash=hash_password("admin123"),
                role="admin",
                status="active",
                workspace="FacePay Platform HQ"
            )
            session.add(admin)

        # 2. Store Owner / Merchant
        store_owner_res = await session.execute(
            select(User).where((User.id == "USR-STORE-01") | (func.lower(User.email).in_(["store@facepay.local", "store@palmpass.local"])))
        )
        store_owner = store_owner_res.scalar_one_or_none()
        if not store_owner:
            store_owner = User(
                id="USR-STORE-01",
                name="Rajesh Verma",
                email="store@facepay.local",
                phone="+91 98765 11111",
                password_hash=hash_password("store123"),
                role="store",
                status="active",
                workspace="D-Mart - Store 001"
            )
            session.add(store_owner)
            await session.flush()

        # Merchant Store
        store = await session.get(Store, "STR-101")
        if not store:
            store = Store(
                id="STR-101",
                name="D-Mart - Store 001",
                owner_id=store_owner.id,
                address="Outer Ring Road, Bellandur, Bengaluru",
                status="Active"
            )
            session.add(store)
            await session.flush()

        # Merchant Devices
        if not await session.get(Device, "DEV-101"):
            session.add(Device(
                id="DEV-101",
                store_id=store.id,
                name="FACEPAY TERMINAL #001 (Counter 1 - Main)",
                device_type="browser-rgb",
                hardware_id="HW-POS-001",
                status="Active",
                ready=True,
                message="Online and ready for face scan"
            ))
        if not await session.get(Device, "DEV-102"):
            session.add(Device(
                id="DEV-102",
                store_id=store.id,
                name="Face Scanner Beta (Express Counter)",
                device_type="webcam-hd",
                hardware_id="HW-FACE-002",
                status="Active",
                ready=True,
                message="Face camera calibrated and ready"
            ))

        # Merchant Wallet (₹0.00 default — no automatic pre-credit)
        if not await session.get(Wallet, "WLT-MERCHANT-01"):
            mw_res = await session.execute(select(Wallet).where(Wallet.user_id == store_owner.id))
            if not mw_res.scalar_one_or_none():
                session.add(Wallet(
                    id="WLT-MERCHANT-01",
                    user_id=store_owner.id,
                    balance_paise=0,
                    wallet_type="merchant",
                    status="active",
                    daily_limit_paise=10000000
                ))

        # 3. Demo Customer User (starts at ₹0.00; requires explicit demo top-up)
        user_res = await session.execute(
            select(User).where((User.id == "USR-USER-01") | (func.lower(User.email).in_(["user@facepay.local", "user@palmpass.local"])))
        )
        user = user_res.scalar_one_or_none()
        if not user:
            user = User(
                id="USR-USER-01",
                name="Demo Customer",
                email="user@facepay.local",
                phone="+91 98765 22222",
                password_hash=hash_password("user123"),
                role="user",
                status="active",
                workspace="Personal"
            )
            session.add(user)
            await session.flush()

        if not await session.get(Wallet, "WLT-USER-01"):
            uw_res = await session.execute(select(Wallet).where(Wallet.user_id == user.id))
            if not uw_res.scalar_one_or_none():
                session.add(Wallet(
                    id="WLT-USER-01",
                    user_id=user.id,
                    balance_paise=0,
                    wallet_type="customer",
                    status="active",
                    daily_limit_paise=2500000
                ))

        await seed_centers_and_agent(session)
        await session.commit()
        print("✓ Initial accounts, stores, wallets (₹0.00), centers, and agents verified.")


async def seed_centers_and_agent(session: AsyncSession):
    agent = await session.get(User, "USR-AGENT-01")
    if not agent:
        agent_user = User(
            id="USR-AGENT-01",
            name="Vikram Patel",
            email="agent@facepay.local",
            phone="+91 98765 33333",
            password_hash=hash_password("agent123"),
            role="agent",
            status="active",
            workspace="Field Registration Operations"
        )
        session.add(agent_user)
        await session.flush()

    prof_res = await session.execute(select(AgentProfile).where(AgentProfile.user_id == "USR-AGENT-01"))
    if not prof_res.scalar_one_or_none():
        agent_profile = AgentProfile(
            user_id="USR-AGENT-01",
            agent_code="FP-AGT-4401",
            name="Vikram Patel",
            certification="L2 CERTIFIED",
            hub="Koramangala Hub",
            device_name="Portable USB Biometric Scanner",
            scanner_id="#AGT-04",
            battery_pct=94,
            status="Active"
        )
        session.add(agent_profile)

    c_res = await session.execute(select(RegistrationCenter))
    if not c_res.scalars().first():
        centers = [
            RegistrationCenter(
                id="CTR-01",
                name="FacePay Bandra West Lounge",
                address="Linking Road, Bandra West, Mumbai",
                city="Mumbai",
                hub_group="Mumbai Metro Hubs",
                distance_km=2.4,
                available_slots=8,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-02",
                name="FacePay Bellandur Tech Park Kiosk",
                address="Ecospace Business Park, Bellandur, Bengaluru",
                city="Bengaluru",
                hub_group="Bengaluru Metro Hubs",
                distance_km=3.1,
                available_slots=12,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-03",
                name="FacePay Connaught Place Lounge",
                address="Barakhamba Road, Connaught Place, New Delhi",
                city="Delhi NCR",
                hub_group="Delhi NCR Hubs",
                distance_km=4.5,
                available_slots=5,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-04",
                name="FacePay Cyber City Center",
                address="DLF Cyber City, Phase 2, Gurugram",
                city="Delhi NCR",
                hub_group="Delhi NCR Hubs",
                distance_km=5.8,
                available_slots=14,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-05",
                name="FacePay HITEC City Hub",
                address="Madhapur, HITEC City, Hyderabad",
                city="Hyderabad",
                hub_group="Hyderabad Hubs",
                distance_km=6.2,
                available_slots=9,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-06",
                name="FacePay HSR Layout Center",
                address="Sector 1, HSR Layout, Bengaluru",
                city="Bengaluru",
                hub_group="Bengaluru Metro Hubs",
                distance_km=1.8,
                available_slots=15,
                status="Active"
            ),
        ]
        session.add_all(centers)

    apt_res = await session.execute(select(RegistrationAppointment))
    if not apt_res.scalars().first():
        appts = [
            RegistrationAppointment(
                id="APT-001",
                customer_id="USR-USER-01",
                customer_name="shreyash desai",
                customer_phone="+91 9890319154",
                complete_address="402, Lotus Towers, Indiranagar, Bengaluru",
                preferred_date="2026-10-14",
                preferred_time="02:30 PM",
                appointment_type="home_visit",
                agent_id="USR-AGENT-01",
                agent_name="Vikram Patel",
                status="ASSIGNED",
                notes="Customer requested afternoon doorstep biometric visit."
            ),
            RegistrationAppointment(
                id="APT-002",
                customer_id="USR-USER-01",
                customer_name="Rajesh Verma",
                customer_phone="+91 9820112345",
                complete_address="402, Lotus Towers, Indiranagar, Bengaluru",
                preferred_date="2026-10-14",
                preferred_time="02:30 PM",
                appointment_type="home_visit",
                agent_id="USR-AGENT-01",
                agent_name="Vikram Patel",
                status="ASSIGNED",
                notes="Second customer at the same premises."
            ),
        ]
        session.add_all(appts)

    await session.commit()


if __name__ == "__main__":
    asyncio.run(init_db())
