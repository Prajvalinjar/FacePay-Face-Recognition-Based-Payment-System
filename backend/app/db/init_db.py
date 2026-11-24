import asyncio
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.db.session import engine, AsyncSessionLocal
from backend.app.db.base import Base
from backend.app.db.models import (
    User, Store, Device, Wallet, BiometricTemplate, Enrollment,
    IdentificationLog, LedgerTransaction, LedgerEntry, PaymentSession, Receipt,
    PaymentAuditLog, AuditLog, RegistrationCenter, RegistrationAppointment,
    AgentProfile, Notification
)

async def init_db():
    print(f"Initializing database using {settings.DATABASE_URL}...")
    
    # Create all tables
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        
        # SQLite schema migration for PAD / Nonce columns in payment_sessions
        def _migrate_sqlite_columns(sync_conn):
            try:
                res = sync_conn.execute("PRAGMA table_info(payment_sessions)").fetchall()
                cols = {r[1] for r in res}
                new_cols = [
                    ("challenge_nonce", "TEXT"),
                    ("capture_hash", "TEXT"),
                    ("capture_auth_token", "TEXT"),
                    ("liveness_status", "TEXT"),
                    ("liveness_score", "REAL"),
                    ("attack_type", "TEXT")
                ]
                for col_name, col_type in new_cols:
                    if col_name not in cols:
                        sync_conn.execute(f"ALTER TABLE payment_sessions ADD COLUMN {col_name} {col_type}")
                        print(f"✓ Migrated payment_sessions: added column {col_name}")
            except Exception as e:
                print(f"[!] Migration notice: {e}")

        await conn.run_sync(_migrate_sqlite_columns)
    print("✓ All tables created successfully.")

    # Seed default data
    async with AsyncSessionLocal() as session:
        # Check if already seeded
        result = await session.execute(select(User).where(User.email.in_(["admin@palmpass.local", "admin@facepay.local"])))
        if result.scalar_one_or_none():
            # Check if centers and agent need to be seeded
            await seed_centers_and_agent(session)
            print("✓ Database already seeded.")
            return

        print("Seeding initial accounts, stores, wallets, centers, and agents...")
        
        # 1. Admin
        admin = User(
            id="USR-ADMIN-01",
            name="Priya Nair",
            email="admin@palmpass.local",
            phone="+91 98765 43210",
            password_hash=hash_password("admin123"),
            role="admin",
            status="active",
            workspace="PalmPay Platform HQ"
        )
        session.add(admin)

        # 2. Store Owner / Merchant
        store_owner = User(
            id="USR-STORE-01",
            name="Rajesh Verma",
            email="store@palmpass.local",
            phone="+91 98765 11111",
            password_hash=hash_password("store123"),
            role="store",
            status="active",
            workspace="D-Mart - Store 001"
        )
        session.add(store_owner)
        await session.flush()

        # Merchant Store (D-Mart - Store 001)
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
        device1 = Device(
            id="DEV-101",
            store_id=store.id,
            name="PALMPAY TERMINAL #001 (Counter 1 - Main)",
            device_type="browser-rgb",
            hardware_id="HW-POS-001",
            status="Active",
            ready=True,
            message="Online and ready for scan"
        )
        device2 = Device(
            id="DEV-102",
            store_id=store.id,
            name="Face Scanner Beta (Express Counter)",
            device_type="webcam-hd",
            hardware_id="HW-FACE-002",
            status="Active",
            ready=True,
            message="Face camera calibrated and ready"
        )
        session.add_all([device1, device2])

        # Merchant Wallet
        merchant_wallet = Wallet(
            id="WLT-MERCHANT-01",
            user_id=store_owner.id,
            balance_paise=150000,  # ₹1,500.00
            wallet_type="merchant",
            status="active",
            daily_limit_paise=10000000
        )
        session.add(merchant_wallet)

        # 3. Customer User
        user = User(
            id="USR-USER-01",
            name="Test Automator",
            email="user@palmpass.local",
            phone="+91 98765 22222",
            password_hash=hash_password("user123"),
            role="user",
            status="active",
            workspace="Personal"
        )
        session.add(user)
        await session.flush()

        # Customer Wallet (funded with demo ₹10,00,250.00 = 100025000 paise)
        user_wallet = Wallet(
            id="WLT-USER-01",
            user_id=user.id,
            balance_paise=100025000,
            wallet_type="customer",
            status="active",
            daily_limit_paise=2500000
        )
        session.add(user_wallet)

        # 4. Field Registration Agent
        agent_user = User(
            id="USR-AGENT-01",
            name="Vikram Patel",
            email="agent@palmpass.local",
            phone="+91 98765 33333",
            password_hash=hash_password("agent123"),
            role="agent",
            status="active",
            workspace="Field Registration Operations"
        )
        session.add(agent_user)
        await session.flush()

        agent_profile = AgentProfile(
            user_id=agent_user.id,
            agent_code="PP-AGT-4401",
            name="Vikram Patel",
            certification="L2 CERTIFIED",
            hub="Koramangala Hub",
            device_name="Portable USB Biometric Scanner",
            scanner_id="#AGT-04",
            battery_pct=94,
            status="Active"
        )
        session.add(agent_profile)

        await seed_centers_and_agent(session)
        await session.commit()
        print("✓ Initial accounts, stores, wallets, centers, and agents seeded successfully.")

async def seed_centers_and_agent(session: AsyncSession):
    # Check & seed agent user
    agent = await session.get(User, "USR-AGENT-01")
    if not agent:
        agent_user = User(
            id="USR-AGENT-01",
            name="Vikram Patel",
            email="agent@palmpass.local",
            phone="+91 98765 33333",
            password_hash=hash_password("agent123"),
            role="agent",
            status="active",
            workspace="Field Registration Operations"
        )
        session.add(agent_user)
        await session.flush()

    prof_res = await session.execute(select(AgentProfile).where(AgentProfile.agent_code == "PP-AGT-4401"))
    if not prof_res.scalar_one_or_none():
        agent_profile = AgentProfile(
            user_id="USR-AGENT-01",
            agent_code="PP-AGT-4401",
            name="Vikram Patel",
            certification="L2 CERTIFIED",
            hub="Koramangala Hub",
            device_name="Portable USB Biometric Scanner",
            scanner_id="#AGT-04",
            battery_pct=94,
            status="Active"
        )
        session.add(agent_profile)

    # Check & seed centers
    c_res = await session.execute(select(RegistrationCenter))
    if not c_res.scalars().first():
        centers = [
            RegistrationCenter(
                id="CTR-01",
                name="PalmPay Bandra West Lounge",
                address="Linking Road, Bandra West, Mumbai",
                city="Mumbai",
                hub_group="Mumbai Metro Hubs",
                distance_km=2.4,
                available_slots=8,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-02",
                name="PalmPay Bellandur Tech Park Kiosk",
                address="Ecospace Business Park, Bellandur, Bengaluru",
                city="Bengaluru",
                hub_group="Bengaluru Metro Hubs",
                distance_km=3.1,
                available_slots=12,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-03",
                name="PalmPay Connaught Place Lounge",
                address="Barakhamba Road, Connaught Place, New Delhi",
                city="Delhi NCR",
                hub_group="Delhi NCR Hubs",
                distance_km=4.5,
                available_slots=5,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-04",
                name="PalmPay Cyber City Center",
                address="DLF Cyber City, Phase 2, Gurugram",
                city="Delhi NCR",
                hub_group="Delhi NCR Hubs",
                distance_km=5.8,
                available_slots=14,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-05",
                name="PalmPay HITEC City Hub",
                address="Madhapur, HITEC City, Hyderabad",
                city="Hyderabad",
                hub_group="Hyderabad Hubs",
                distance_km=6.2,
                available_slots=9,
                status="Active"
            ),
            RegistrationCenter(
                id="CTR-06",
                name="PalmPay HSR Layout Center",
                address="Sector 1, HSR Layout, Bengaluru",
                city="Bengaluru",
                hub_group="Bengaluru Metro Hubs",
                distance_km=1.8,
                available_slots=15,
                status="Active"
            ),
        ]
        session.add_all(centers)

    # Check & seed appointments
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
