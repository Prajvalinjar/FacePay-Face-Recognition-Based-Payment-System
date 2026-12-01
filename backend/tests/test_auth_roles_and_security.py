from datetime import datetime, timedelta, timezone
from pathlib import Path
import base64
import sqlite3
import cv2
import numpy as np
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
    BiometricTemplate,
    Device,
    IdentificationLog,
    PasswordResetToken,
    PaymentAuditLog,
    PaymentSession,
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


@pytest.mark.anyio
async def test_scanners_fallback_and_fail_closed_biometric_payment(seeded_role_accounts, monkeypatch):
    """Verify scanner readiness never falsely reports connected hardware and payment endpoints fail closed without eligibility and an active template."""
    from backend.app.ml.adapter import ml_adapter

    ok_enc, buf = cv2.imencode(".png", np.full((16, 16, 3), 180, dtype=np.uint8))
    assert ok_enc
    tiny_png_data_url = "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")

    extra_user_ids = ["ROLE-INELIG-01", "ROLE-REVIEW-ONLY-01"]
    session_ids = ["PAY-AUTH-INELIG-01", "PAY-AUTH-NOTMPL-01"]

    async with AsyncSessionLocal() as db:
        # Remove seeded active device first to test empty-table fallback cleanly
        await db.execute(delete(Device))
        for uid, email, eligible in [
            ("ROLE-INELIG-01", "ineligible.user@facepay.test", False),
            ("ROLE-REVIEW-ONLY-01", "reviewonly.user@facepay.test", True),
        ]:
            if not await db.get(User, uid):
                db.add(User(
                    id=uid,
                    name=uid,
                    email=email,
                    phone="+919876543219",
                    password_hash=hash_password("CustTest#2026"),
                    role="user",
                    status="active",
                    workspace="Customer Workspace",
                    email_verified=True,
                    identity_verified=True,
                    payment_eligible=eligible,
                ))
        await db.flush()
        if not await db.get(Wallet, "WLT-ROLE-INELIG-01"):
            db.add(Wallet(id="WLT-ROLE-INELIG-01", user_id="ROLE-INELIG-01", balance_paise=50_000, wallet_type="customer", status="active"))
        if not await db.get(Wallet, "WLT-ROLE-REVIEW-ONLY-01"):
            db.add(Wallet(id="WLT-ROLE-REVIEW-ONLY-01", user_id="ROLE-REVIEW-ONLY-01", balance_paise=50_000, wallet_type="customer", status="active"))
        if not await db.get(BiometricTemplate, "TMPL-REVIEW-ONLY-01"):
            db.add(BiometricTemplate(
                id="TMPL-REVIEW-ONLY-01",
                user_id="ROLE-REVIEW-ONLY-01",
                template_data="enc-dummy-review-only",
                status="ReviewRequired",
            ))
        await db.commit()

    transport = ASGITransport(app=app)
    try:
        async with AsyncClient(transport=transport, base_url="https://test.facepay.local") as client:
            login_res = await client.post("/auth/login", json={"email": "role.store@facepay.test", "password": "StorePass#2026"})
            assert login_res.status_code == 200

            # 1. Empty Device table -> fallback scanner must report ready=False
            fallback_res = await client.get("/scanners")
            assert fallback_res.status_code == 200
            scanners_empty = fallback_res.json()
            assert scanners_empty == [{
                "id": "DEV-VIRTUAL-01",
                "name": "Integrated Camera (Browser WebRTC)",
                "ready": False,
                "message": "No dedicated hardware scanner connected; use Webcam RGB camera",
            }]

            # Insert Stage-1-shaped inactive hardware device -> still ready=False
            async with AsyncSessionLocal() as db:
                db.add(Device(
                    id="DEV-ROLE-01",
                    store_id="STR-ROLE-01",
                    name="Counter 01 — Front Desk",
                    device_type="browser-rgb",
                    hardware_id="HW-STAGE1-01",
                    status="Active",
                    ready=False,
                    message="Registered POS terminal (use Webcam RGB camera; external scanner not connected)",
                ))
                await db.commit()

            stage1_dev_res = await client.get("/scanners")
            assert stage1_dev_res.status_code == 200
            scanners_populated = stage1_dev_res.json()
            assert all(item["ready"] is False for item in scanners_populated)
            assert any(item["id"] == "DEV-ROLE-01" and "not connected" in item["message"].lower() for item in scanners_populated)

            # 2. Scan matching payment_eligible=False customer -> must FAIL closed with zero debit
            create_res = await client.post("/merchant/payments", json={"device_id": "DEV-ROLE-01", "amount_paise": 15_000})
            assert create_res.status_code == 200
            scan_session = create_res.json()
            session_ids.append(scan_session["id"])

            monkeypatch.setattr(
                ml_adapter,
                "identify",
                lambda **_kwargs: {
                    "status": "MATCH",
                    "matched_user_id": "ROLE-INELIG-01",
                    "matched_username": "Ineligible Customer",
                    "similarity_score": 0.94,
                    "liveness_status": "LIVE",
                    "liveness_score": 0.96,
                    "attack_type": "NONE",
                },
            )
            scan_res = await client.post(
                f"/merchant/payments/{scan_session['id']}/scan",
                json={
                    "capture": {"source": "browser-rgb", "image": tiny_png_data_url, "sampleId": "SMP-INELIG-01"},
                    "challenge_nonce": scan_session["challenge_nonce"],
                },
            )
            assert scan_res.status_code == 200
            assert scan_res.json()["status"] == "FAILED"
            assert "UNVALIDATED_BIOMETRIC" in (scan_res.json().get("failure_reason") or "")

            # 3. Direct /authorize checks:
            #    (a) Merchant cookie alone MUST fail with CUSTOMER_AUTHORIZATION_REQUIRED
            #    (b) Ineligible or unapproved customer session fails with BIOMETRIC_PAYMENT_NOT_ELIGIBLE
            now = datetime.now(timezone.utc)
            async with AsyncSessionLocal() as db:
                db.add_all([
                    PaymentSession(
                        id="PAY-AUTH-INELIG-01",
                        store_id="STR-ROLE-01",
                        device_id="DEV-ROLE-01",
                        merchant_user_id="ROLE-STORE-01",
                        customer_user_id="ROLE-INELIG-01",
                        amount_paise=12_000,
                        status="AWAITING_AUTHORIZATION",
                        liveness_status="LIVE",
                        liveness_score=0.98,
                        expires_at=now + timedelta(minutes=5),
                    ),
                    PaymentSession(
                        id="PAY-AUTH-NOTMPL-01",
                        store_id="STR-ROLE-01",
                        device_id="DEV-ROLE-01",
                        merchant_user_id="ROLE-STORE-01",
                        customer_user_id="ROLE-REVIEW-ONLY-01",
                        amount_paise=12_000,
                        status="AWAITING_AUTHORIZATION",
                        liveness_status="LIVE",
                        liveness_score=0.98,
                        expires_at=now + timedelta(minutes=5),
                    ),
                ])
                await db.commit()

            merch_auth = await client.post("/merchant/payments/PAY-AUTH-INELIG-01/authorize", json={"confirmed": True})
            assert merch_auth.status_code == 403
            assert merch_auth.json()["code"] == "CUSTOMER_AUTHORIZATION_REQUIRED"

            for sid, cust_email in [
                ("PAY-AUTH-INELIG-01", "ineligible.user@facepay.test"),
                ("PAY-AUTH-NOTMPL-01", "reviewonly.user@facepay.test"),
            ]:
                cust_login = await client.post("/auth/login", json={"email": cust_email, "password": "CustTest#2026"})
                assert cust_login.status_code == 200
                client.cookies.set("facepay_session", cust_login.cookies["facepay_session"])
                chal = (await client.get(f"/merchant/payments/{sid}/approval-challenge")).json()
                auth_res = await client.post(
                    f"/merchant/payments/{sid}/authorize",
                    json={"confirmed": True, "capture_auth_token": chal["capture_auth_token"]},
                )
                assert auth_res.status_code == 403
                assert auth_res.json()["code"] == "BIOMETRIC_PAYMENT_NOT_ELIGIBLE"

        async with AsyncSessionLocal() as db:
            for sid in ("PAY-AUTH-INELIG-01", "PAY-AUTH-NOTMPL-01"):
                ps = await db.get(PaymentSession, sid)
                assert ps is not None and ps.status == "FAILED"
            w_inelig = await db.get(Wallet, "WLT-ROLE-INELIG-01")
            w_review = await db.get(Wallet, "WLT-ROLE-REVIEW-ONLY-01")
            assert w_inelig is not None and w_inelig.balance_paise == 50_000
            assert w_review is not None and w_review.balance_paise == 50_000
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(IdentificationLog).where(IdentificationLog.user_id.in_(extra_user_ids)))
            await db.execute(delete(PaymentAuditLog).where(PaymentAuditLog.payment_session_id.in_(session_ids)))
            await db.execute(delete(PaymentSession).where(PaymentSession.id.in_(session_ids)))
            await db.execute(delete(BiometricTemplate).where(BiometricTemplate.user_id.in_(extra_user_ids)))
            await db.execute(delete(Wallet).where(Wallet.user_id.in_(extra_user_ids)))
            await db.execute(delete(User).where(User.id.in_(extra_user_ids)))
            await db.commit()
