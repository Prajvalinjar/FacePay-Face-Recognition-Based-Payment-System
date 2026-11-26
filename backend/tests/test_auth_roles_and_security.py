from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select, delete

from backend.app.core.config import settings
from backend.app.core.security import (
    classify_password_hash,
    hash_password,
    hash_session_token,
    verify_password,
)
from backend.app.db.models import (
    AgentProfile,
    Device,
    PasswordResetToken,
    Store,
    User,
    UserSession,
    Wallet,
)
from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
from backend.app.db.migrate_local_to_postgres import inspect_target_database
from backend.app.db.provision_account import provision_individual_account, reset_account_password
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


@pytest.fixture
async def seeded_role_accounts():
    """Create isolated test accounts for all 4 interactive roles plus pending, suspended, system, and corrupt-hash states."""
    created_ids = []
    async with AsyncSessionLocal() as db:
        specs = [
            ("ROLE-ADMIN-01", "Role Admin", "role.admin@facepay.test", "admin", "active", hash_password("AdminPass#2026"), None),
            ("ROLE-STORE-01", "Role Merchant", "role.store@facepay.test", "store", "active", hash_password("StorePass#2026"), None),
            ("ROLE-USER-01", "Role Customer", "role.user@facepay.test", "user", "active", hash_password("CustomerPass#2026"), None),
            ("ROLE-AGENT-01", "Role Agent", "role.agent@facepay.test", "agent", "active", hash_password("AgentPass#2026"), None),
            ("ROLE-PEND-STORE", "Pending Merchant", "pending.store@facepay.test", "store", "pending", hash_password("PendingPass#2026"), None),
            ("ROLE-SUSP-USER", "Suspended Customer", "suspended.user@facepay.test", "user", "suspended", hash_password("SuspendedPass#2026"), None),
            ("ROLE-SYSTEM-01", "Treasury System", "system.treasury@facepay.internal", "system", "active", hash_password("SystemPass#2026"), None),
            ("ROLE-CORRUPT-01", "Corrupt Hash User", "corrupt.hash@facepay.test", "user", "active", "$2b$12$notanargon2hashvalue", None),
        ]
        for uid, name, email, role, status_val, pw_hash, _ in specs:
            existing = await db.get(User, uid)
            if not existing:
                db.add(User(
                    id=uid,
                    name=name,
                    email=email,
                    phone="+919876543210",
                    password_hash=pw_hash,
                    role=role,
                    status=status_val,
                    workspace=f"{name} Workspace",
                    email_verified=True,
                    identity_verified=True,
                    payment_eligible=True,
                ))
            created_ids.append(uid)

        await db.flush()

        if not await db.get(Store, "STR-ROLE-01"):
            db.add(Store(
                id="STR-ROLE-01",
                name="Role Test Store",
                owner_id="ROLE-STORE-01",
                address="MG Road, Bengaluru",
                status="Active",
            ))
        if not await db.get(Device, "DEV-ROLE-01"):
            db.add(Device(
                id="DEV-ROLE-01",
                store_id="STR-ROLE-01",
                name="Role POS Counter",
                device_type="browser-rgb",
                hardware_id="HW-ROLE-01",
                status="Active",
                ready=True,
                message="Ready",
            ))
        if not await db.get(Wallet, "WLT-ROLE-USER-01"):
            db.add(Wallet(
                id="WLT-ROLE-USER-01",
                user_id="ROLE-USER-01",
                balance_paise=45000,
                wallet_type="customer",
                status="active",
                daily_limit_paise=2500000,
            ))
        if not await db.get(AgentProfile, "AGT-PROF-ROLE-01"):
            db.add(AgentProfile(
                id="AGT-PROF-ROLE-01",
                user_id="ROLE-AGENT-01",
                agent_code="PP-AGT-4401",
                name="Role Agent",
                certification="L2 CERTIFIED",
                hub="Koramangala Hub",
                device_name="Portable USB Scanner",
                scanner_id="#AGT-99",
                battery_pct=96,
                status="Active",
            ))
        await db.commit()

    yield created_ids

    async with AsyncSessionLocal() as db:
        await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id.in_(created_ids)))
        await db.execute(delete(UserSession).where(UserSession.user_id.in_(created_ids)))
        await db.execute(delete(AgentProfile).where(AgentProfile.user_id.in_(created_ids)))
        await db.execute(delete(Device).where(Device.store_id == "STR-ROLE-01"))
        await db.execute(delete(Store).where(Store.id == "STR-ROLE-01"))
        await db.execute(delete(Wallet).where(Wallet.user_id.in_(created_ids)))
        await db.execute(delete(User).where(User.id.in_(created_ids)))
        await db.commit()


def test_verify_password_handles_malformed_hashes_cleanly():
    h = hash_password("ValidStrongPass#123")
    assert verify_password("ValidStrongPass#123", h) is True
    assert verify_password("WrongPass", h) is False
    assert verify_password("Anything", "$2b$12$legacybcryptformatnotvalid") is False
    assert verify_password("Anything", "corrupt_plaintext_or_truncated") is False
    assert verify_password("Anything", "") is False
    assert verify_password("", h) is False
    assert classify_password_hash(h) == "argon2id"
    assert classify_password_hash("$2b$12$xyz") == "bcrypt"
    assert classify_password_hash("") == "missing"


@pytest.mark.anyio
async def test_all_four_roles_login_cookies_and_strict_rbac(seeded_role_accounts):
    transport = ASGITransport(app=app)
    role_credentials = [
        ("admin", "  ROLE.ADMIN@FacePay.Test  ", "AdminPass#2026", "/admin/overview"),
        ("store", "role.store@facepay.test", "StorePass#2026", "/merchant/analytics"),
        ("user", "role.user@facepay.test", "CustomerPass#2026", "/wallet"),
        ("agent", "role.agent@facepay.test", "AgentPass#2026", "/agent/overview"),
    ]

    async with AsyncClient(transport=transport, base_url="https://test.facepay.local") as client:
        for role, email, password, allowed_endpoint in role_credentials:
            client.cookies.clear()
            login_res = await client.post("/auth/login", json={"email": email, "password": password})
            assert login_res.status_code == 200, f"Login failed for {role}: {login_res.text}"
            person = login_res.json()
            assert person["role"] == role

            # Cookie attributes verification
            set_cookie = login_res.headers.get("set-cookie", "")
            assert f"{settings.SESSION_COOKIE_NAME}=" in set_cookie
            assert "HttpOnly" in set_cookie
            assert "Path=/" in set_cookie

            # Session verification on reload
            sess_res = await client.get("/auth/session")
            assert sess_res.status_code == 200
            assert sess_res.json()["role"] == role

            # Role's own protected endpoint works
            ok_res = await client.get(allowed_endpoint)
            assert ok_res.status_code == 200, f"{role} failed accessing {allowed_endpoint}: {ok_res.text}"

            # Enforce strict RBAC boundaries
            if role != "admin":
                assert (await client.get("/admin/overview")).status_code == 403
                assert (await client.get("/records/users")).status_code == 403
                assert (await client.get("/records/owners")).status_code == 403
                assert (await client.patch("/settings", json={"workspace": "Hijacked"})).status_code == 403
                assert (
                    await client.patch("/records/owners/ROLE-PEND-STORE", json={"status": "active"})
                ).status_code == 403
            if role not in {"store", "admin"}:
                assert (
                    await client.post("/merchant/payments", json={"device_id": "DEV-ROLE-01", "amount_paise": 100})
                ).status_code == 403
            if role not in {"agent", "admin"}:
                assert (await client.get("/agent/overview")).status_code == 403

            # Logout destroys server-side session token
            out_res = await client.post("/auth/logout")
            assert out_res.status_code == 200
            assert (await client.get("/auth/session")).status_code == 401


@pytest.mark.anyio
async def test_non_enumerating_failures_account_states_and_malformed_hashes(seeded_role_accounts):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        missing = await client.post("/auth/login", json={"email": "nobody@facepay.test", "password": "AnyPassword123"})
        wrong = await client.post("/auth/login", json={"email": "role.user@facepay.test", "password": "WrongPassword"})
        corrupt = await client.post("/auth/login", json={"email": "corrupt.hash@facepay.test", "password": "AnyPassword123"})

        assert missing.status_code == 401
        assert wrong.status_code == 401
        assert corrupt.status_code == 401  # Never 500 on corrupted/legacy hashes
        assert missing.json()["message"] == wrong.json()["message"] == corrupt.json()["message"] == "Invalid email or password"
        assert missing.json()["code"] == wrong.json()["code"] == corrupt.json()["code"] == "INVALID_CREDENTIALS"

        pending = await client.post("/auth/login", json={"email": "pending.store@facepay.test", "password": "PendingPass#2026"})
        assert pending.status_code == 403
        assert pending.json()["code"] == "ACCOUNT_PENDING"

        suspended = await client.post("/auth/login", json={"email": "suspended.user@facepay.test", "password": "SuspendedPass#2026"})
        assert suspended.status_code == 403
        assert suspended.json()["code"] == "ACCOUNT_DISABLED"

        sys_acc = await client.post("/auth/login", json={"email": "system.treasury@facepay.internal", "password": "SystemPass#2026"})
        assert sys_acc.status_code == 403
        assert sys_acc.json()["code"] == "ROLE_NOT_ALLOWED"


@pytest.mark.anyio
async def test_admin_approves_pending_store_then_store_can_login(seeded_role_accounts):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as admin_client:
        assert (await admin_client.post("/auth/login", json={"email": "role.admin@facepay.test", "password": "AdminPass#2026"})).status_code == 200
        approve_res = await admin_client.patch("/records/owners/ROLE-PEND-STORE", json={"status": "active"})
        assert approve_res.status_code == 200
        assert approve_res.json()["status"] == "Active"

    async with AsyncClient(transport=transport, base_url="http://test") as store_client:
        login_res = await store_client.post("/auth/login", json={"email": "pending.store@facepay.test", "password": "PendingPass#2026"})
        assert login_res.status_code == 200
        assert login_res.json()["role"] == "store"


@pytest.mark.anyio
async def test_forgot_and_reset_password_lifecycle_preserves_wallet_and_revokes_sessions(
    seeded_role_accounts,
    monkeypatch,
):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Establish active session before reset
        old_login = await client.post("/auth/login", json={"email": "role.user@facepay.test", "password": "CustomerPass#2026"})
        assert old_login.status_code == 200
        old_cookies = dict(client.cookies)

        # 2. In production mode (EXPOSE_DEV_OTP=False), token is NOT returned in HTTP JSON
        monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
        prod_forgot = await client.post("/auth/forgot", json={"email": "role.user@facepay.test"})
        assert prod_forgot.status_code == 200
        assert prod_forgot.json().get("demoResetToken") is None

        # 3. In dev mode (EXPOSE_DEV_OTP=True), reset token is returned and single-use
        monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", True)
        forgot_res = await client.post("/auth/forgot", json={"email": "role.user@facepay.test"})
        assert forgot_res.status_code == 200
        reset_token = forgot_res.json()["demoResetToken"]
        assert reset_token

        # Perform password reset
        reset_res = await client.post("/auth/reset", json={"token": reset_token, "password": "BrandNewPassword#99"})
        assert reset_res.status_code == 200

        # Cannot reuse same reset token
        reuse_res = await client.post("/auth/reset", json={"token": reset_token, "password": "AnotherPassword#88"})
        assert reuse_res.status_code == 400
        assert reuse_res.json()["code"] == "INVALID_RESET_TOKEN"

        # Old session MUST be invalidated
        client.cookies.clear()
        client.cookies.update(old_cookies)
        assert (await client.get("/auth/session")).status_code == 401

        # Old password rejected, new password works, wallet balance preserved
        client.cookies.clear()
        assert (await client.post("/auth/login", json={"email": "role.user@facepay.test", "password": "CustomerPass#2026"})).status_code == 401
        client.cookies.clear()
        new_login = await client.post("/auth/login", json={"email": "role.user@facepay.test", "password": "BrandNewPassword#99"})
        assert new_login.status_code == 200

        wallet_res = await client.get("/wallet")
        assert wallet_res.status_code == 200
        assert wallet_res.json()["balance_paise"] == 45000


def test_cli_inspect_and_reset_password_preserves_financials(tmp_path: Path):
    from backend.tests.test_account_migration_and_provisioning import _init_alembic_sqlite_target

    db_path = tmp_path / "inspect_reset.db"
    target_url = _init_alembic_sqlite_target(db_path)

    acc = provision_individual_account(
        target_url=target_url,
        email="agent.ops@university.edu",
        name="Ops Agent",
        role="agent",
        initial_balance_paise=25000,
        fund_from_demo_treasury=True,
    )
    assert acc["agent_code"]

    report = inspect_target_database(target_url)
    assert "agent_profile_count" in report
    assert report["agent_profile_count"] == 1
    agent_row = next(u for u in report["users"] if u["email"] == "agent.ops@university.edu")
    assert agent_row["password_hash_scheme"] == "argon2id"
    assert agent_row["has_wallet"] is True
    assert agent_row["has_agent_profile"] is True
    assert "password_hash" not in agent_row
    assert "generated_password" not in report

    reset_info = reset_account_password(
        target_url=target_url,
        email="agent.ops@university.edu",
        password="RotatedAgent#Pass2026",
        activate=True,
    )
    assert reset_info["user_id"] == acc["user_id"]
    assert reset_info["sessions_revoked"] is True

    sync_path = str(db_path)
    with sqlite3.connect(sync_path) as con:
        bal = con.execute("SELECT balance_paise FROM wallets WHERE id=?", (acc["wallet_id"],)).fetchone()[0]
        pw_hash = con.execute("SELECT password_hash FROM users WHERE id=?", (acc["user_id"],)).fetchone()[0]
        assert bal == 25000
        assert verify_password("RotatedAgent#Pass2026", pw_hash) is True


@pytest.mark.anyio
async def test_one_time_admin_bootstrap_rejects_weak_and_is_idempotent(monkeypatch, tmp_path: Path):
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
    from backend.tests.test_account_migration_and_provisioning import _init_alembic_sqlite_target

    db_path = tmp_path / "bootstrap_isolated.db"
    async_url = _init_alembic_sqlite_target(db_path)
    boot_engine = create_async_engine(async_url)
    BootSession = async_sessionmaker(boot_engine, expire_on_commit=False)

    try:
        monkeypatch.setenv("FACEPAY_BOOTSTRAP_ADMIN_EMAIL", "boot.admin@university.edu")
        monkeypatch.setenv("FACEPAY_BOOTSTRAP_ADMIN_PASSWORD", "admin123")
        async with BootSession() as db:
            rejected = await bootstrap_initial_admin_if_configured(db=db)
        assert rejected["status"] == "rejected"

        monkeypatch.setenv("FACEPAY_BOOTSTRAP_ADMIN_PASSWORD", "OperatorBoot#2026Strong")
        async with BootSession() as db:
            created = await bootstrap_initial_admin_if_configured(db=db)
        assert created["status"] == "created"

        # Second run MUST be a no-op once an active admin exists
        async with BootSession() as db:
            skipped = await bootstrap_initial_admin_if_configured(db=db)
        assert skipped["status"] == "skipped"
        assert skipped["reason"] == "admin_already_exists"

        async with BootSession() as db:
            u = await db.get(User, created["user_id"])
            assert u is not None
            assert u.role == "admin"
            assert u.status == "active"
            assert verify_password("OperatorBoot#2026Strong", u.password_hash) is True
    finally:
        await boot_engine.dispose()
