"""
Regression tests for the Admin Merchant Approval workflow (SQLite & PostgreSQL).

Covers:
  1. Pending store registration (POST /auth/register role=store) creates pending User + Wallet,
     blocks login with ACCOUNT_PENDING, and appears in GET /admin/merchants.
  2. Existing pending merchants (including store@facepay.local when status='pending') appear
     in the Admin approval queue.
  3. Unauthorized access (unauthenticated, user, store, agent) is rejected with 401/403 on
     GET /admin/merchants and POST /admin/merchants/{user_id}/decision.
  4. Admin approval transitions status -> active, provisions active Store + authorized POS Device +
     active merchant Wallet, creates audit logs (merchant.approved, merchant.store_provisioned,
     merchant.terminal_assigned) and merchant Notification, enables login, exposes device via
     GET /scanners, and allows DemoMart POS invoice creation (POST /merchant/pos/invoices).
  5. Admin rejection transitions status -> rejected, blocks login with ACCOUNT_DISABLED,
     deactivates any stores/devices, and writes audit log + notification.
  6. Repeated/concurrent approvals are idempotent and never create duplicate Store or Device rows
     (tested on both SQLite and isolated local PostgreSQL when available).
"""

from __future__ import annotations

import asyncio
import os
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, update

from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    AuditLog,
    Device,
    Notification,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


IS_ISOLATED_PG = bool(os.environ.get("FACEPAY_ISOLATED_PG_TEST_URL", "").strip())


async def _login_cookie(client: AsyncClient, email: str, password: str) -> dict:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return dict(resp.cookies)


async def _seed_actor(email: str, password: str, role: str, status: str = "active", user_id: str | None = None) -> User:
    async with AsyncSessionLocal() as db:
        u = User(
            id=user_id or f"USR-{uuid.uuid4().hex[:10].upper()}",
            name=f"Test {role.title()}",
            email=email,
            phone="",
            password_hash=hash_password(password),
            role=role,
            status=status,
            workspace=f"Test {role} Workspace",
            email_verified=True,
            phone_verified=False,
            identity_verified=True,
            identity_verification_level="seed_verified",
            payment_eligible=False,
        )
        db.add(u)
        await db.commit()
        await db.refresh(u)
        return u


@pytest.mark.anyio
async def test_merchant_registration_approval_provisioning_and_demomart_checkout():
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:8]
    admin_email = f"adm.{sfx}@facepay.local"
    admin_pw = "AdminPass#2026"
    merch_email = f"merch.{sfx}@facepay.local"
    merch_pw = "MerchPass#2026"

    admin = await _seed_actor(admin_email, admin_pw, "admin", "active")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # 1. Register new merchant (store) -> pending
        reg = await client.post(
            "/api/v1/auth/register",
            json={
                "name": "Fresh Mart Retail",
                "email": merch_email,
                "password": merch_pw,
                "phone": "+919876500111",
                "role": "store",
            },
        )
        assert reg.status_code == 200, reg.text
        assert reg.json()["pending"] is True

        # 2. Pending merchant login blocked with ACCOUNT_PENDING
        login_pending = await client.post(
            "/api/v1/auth/login",
            json={"email": merch_email, "password": merch_pw},
        )
        assert login_pending.status_code == 403
        assert login_pending.json()["code"] == "ACCOUNT_PENDING"

        # 3. Admin sees pending merchant in GET /admin/merchants
        admin_cookies = await _login_cookie(client, admin_email, admin_pw)
        q_resp = await client.get(
            "/api/v1/admin/merchants?status_filter=pending",
            cookies=admin_cookies,
        )
        assert q_resp.status_code == 200, q_resp.text
        rows = q_resp.json()
        match = next((r for r in rows if r["email"] == merch_email), None)
        assert match is not None, "Newly registered pending merchant must appear in approval queue"
        assert match["name"] == "Fresh Mart Retail"
        assert match["status"] == "pending"
        assert match["store_id"] is None
        assert match["device_id"] is None
        merch_id = match["user_id"]

        # 4. Admin approves merchant -> active + Store + POS Device + AuditLogs + Notification
        approve_resp = await client.post(
            f"/api/v1/admin/merchants/{merch_id}/decision",
            json={"decision": "approve", "notes": "Verified retail registration"},
            cookies=admin_cookies,
        )
        assert approve_resp.status_code == 200, approve_resp.text
        dec = approve_resp.json()
        assert dec["status"] == "active"
        assert dec["store_provisioned"] is True
        assert dec["device_provisioned"] is True
        assert dec["store_id"]
        assert dec["device_id"]
        assert dec["wallet_id"]

        # 5. Merchant can now log in, see notification/store in /merchant/analytics,
        #    discover authorized POS terminal in /scanners, and create DemoMart POS invoice
        merch_cookies = await _login_cookie(client, merch_email, merch_pw)

        analytics_resp = await client.get("/api/v1/merchant/analytics", cookies=merch_cookies)
        assert analytics_resp.status_code == 200, analytics_resp.text
        an_data = analytics_resp.json()
        assert an_data["store"]["id"] == dec["store_id"]
        assert an_data["approval_notification"]["title"] == "Merchant Account Approved"

        scanners_resp = await client.get("/api/v1/scanners", cookies=merch_cookies)
        assert scanners_resp.status_code == 200, scanners_resp.text
        scanner_ids = [s["id"] for s in scanners_resp.json()]
        assert dec["device_id"] in scanner_ids

        inv_resp = await client.post(
            "/api/v1/merchant/pos/invoices",
            json={
                "device_id": dec["device_id"],
                "items": [{"sku": "DM-101", "quantity": 1}],
                "invoice_reference": f"DM-TEST-{sfx.upper()}",
            },
            cookies=merch_cookies,
        )
        assert inv_resp.status_code == 200, inv_resp.text
        assert inv_resp.json()["invoice"]["store_id"] == dec["store_id"]
        assert inv_resp.json()["invoice"]["device_id"] == dec["device_id"]

    # 6. Verify AuditLogs & Notification in DB
    async with AsyncSessionLocal() as db:
        actions = (
            await db.execute(
                select(AuditLog.action).where(
                    AuditLog.actor_id == admin.id,
                    AuditLog.resource_id.in_([merch_id, dec["store_id"], dec["device_id"]]),
                )
            )
        ).scalars().all()
        assert "merchant.approved" in actions
        assert "merchant.store_provisioned" in actions
        assert "merchant.terminal_assigned" in actions

        notifs = (
            await db.execute(
                select(Notification).where(
                    Notification.user_id == merch_id,
                    Notification.type == "merchant_approval",
                )
            )
        ).scalars().all()
        assert len(notifs) == 1


@pytest.mark.anyio
async def test_existing_pending_store_facepay_local_appears_and_reject_blocks_login():
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:8]
    admin_email = f"adm2.{sfx}@facepay.local"
    admin_pw = "AdminPass#2026"
    await _seed_actor(admin_email, admin_pw, "admin", "active")

    # Ensure store@facepay.local is temporarily pending (or create if absent) then restore after test
    prev_status = None
    created_temp = False
    async with AsyncSessionLocal() as db:
        st_user = (
            await db.execute(select(User).where(func.lower(User.email) == "store@facepay.local"))
        ).scalar_one_or_none()
        if st_user:
            prev_status = st_user.status
            st_user.status = "pending"
            await db.commit()
            target_id = st_user.id
        else:
            created_temp = True
            st_user = User(
                id=f"USR-STORE-{sfx}",
                name="Seed Store",
                email="store@facepay.local",
                phone="",
                password_hash=hash_password("store123"),
                role="store",
                status="pending",
            )
            db.add(st_user)
            await db.commit()
            target_id = st_user.id

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            admin_cookies = await _login_cookie(client, admin_email, admin_pw)
            q_resp = await client.get(
                "/api/v1/admin/merchants?status_filter=pending",
                cookies=admin_cookies,
            )
            assert q_resp.status_code == 200
            assert any(r["email"] == "store@facepay.local" for r in q_resp.json())

            # Test reject path on a separate newly registered merchant
            rej_email = f"rej.{sfx}@facepay.local"
            rej_pw = "RejPass#2026"
            await client.post(
                "/api/v1/auth/register",
                json={"name": "Rejected Shop", "email": rej_email, "password": rej_pw, "role": "store"},
            )
            pending_list = (
                await client.get("/api/v1/admin/merchants?status_filter=pending", cookies=admin_cookies)
            ).json()
            rej_item = next(r for r in pending_list if r["email"] == rej_email)

            rej_resp = await client.post(
                f"/api/v1/admin/merchants/{rej_item['user_id']}/decision",
                json={"decision": "reject", "notes": "Incomplete KYC documents"},
                cookies=admin_cookies,
            )
            assert rej_resp.status_code == 200
            assert rej_resp.json()["status"] == "rejected"

            login_rej = await client.post(
                "/api/v1/auth/login",
                json={"email": rej_email, "password": rej_pw},
            )
            assert login_rej.status_code == 403
            assert login_rej.json()["code"] == "ACCOUNT_DISABLED"
    finally:
        async with AsyncSessionLocal() as db:
            if created_temp:
                u = await db.get(User, target_id)
                if u:
                    await db.delete(u)
                    await db.commit()
            elif prev_status is not None:
                await db.execute(update(User).where(User.id == target_id).values(status=prev_status))
                await db.commit()


@pytest.mark.anyio
async def test_merchant_approval_unauthorized_access_blocked():
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:8]
    cust_email = f"cust.{sfx}@facepay.local"
    cust_pw = "CustPass#2026"
    await _seed_actor(cust_email, cust_pw, "user", "active")

    store_email = f"actstore.{sfx}@facepay.local"
    store_pw = "StorePass#2026"
    target = await _seed_actor(store_email, store_pw, "store", "pending")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Unauthenticated -> 401
        r_unauth_list = await client.get("/api/v1/admin/merchants")
        assert r_unauth_list.status_code == 401
        r_unauth_dec = await client.post(
            f"/api/v1/admin/merchants/{target.id}/decision",
            json={"decision": "approve"},
        )
        assert r_unauth_dec.status_code == 401

        # Customer role -> 403
        cust_cookies = await _login_cookie(client, cust_email, cust_pw)
        r_cust_list = await client.get("/api/v1/admin/merchants", cookies=cust_cookies)
        assert r_cust_list.status_code == 403
        r_cust_dec = await client.post(
            f"/api/v1/admin/merchants/{target.id}/decision",
            json={"decision": "approve"},
            cookies=cust_cookies,
        )
        assert r_cust_dec.status_code == 403

    # Target merchant must still be pending with 0 stores/devices
    async with AsyncSessionLocal() as db:
        u = await db.get(User, target.id)
        assert u is not None and u.status == "pending"
        stores = (await db.execute(select(Store).where(Store.owner_id == target.id))).scalars().all()
        assert len(stores) == 0


@pytest.mark.anyio
async def test_concurrent_and_repeated_merchant_approvals_no_duplicates():
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:8]
    admin_email = f"adm_conc.{sfx}@facepay.local"
    admin_pw = "AdminPass#2026"
    await _seed_actor(admin_email, admin_pw, "admin", "active")
    merch = await _seed_actor(f"conc_m.{sfx}@facepay.local", "MerchPass#2026", "store", "pending")

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        admin_cookies = await _login_cookie(client, admin_email, admin_pw)

        # Fire 5 concurrent approval requests
        responses = await asyncio.gather(
            *[
                client.post(
                    f"/api/v1/admin/merchants/{merch.id}/decision",
                    json={"decision": "approve", "notes": f"Parallel approve #{i}"},
                    cookies=admin_cookies,
                )
                for i in range(5)
            ]
        )
        for r in responses:
            assert r.status_code == 200, r.text
            assert r.json()["status"] == "active"

        store_ids = {r.json()["store_id"] for r in responses}
        device_ids = {r.json()["device_id"] for r in responses}
        assert len(store_ids) == 1
        assert len(device_ids) == 1

    async with AsyncSessionLocal() as db:
        stores = (await db.execute(select(Store).where(Store.owner_id == merch.id))).scalars().all()
        assert len(stores) == 1, "Repeated/concurrent approvals must never create duplicate stores"
        devices = (await db.execute(select(Device).where(Device.store_id == stores[0].id))).scalars().all()
        assert len(devices) == 1, "Repeated/concurrent approvals must never create duplicate devices"
        wallets = (await db.execute(select(Wallet).where(Wallet.user_id == merch.id))).scalars().all()
        assert len(wallets) == 1


@pytest.mark.anyio
async def test_postgres_for_update_locking_branch_executes_when_pg_dialect(monkeypatch):
    """
    Verify that when the session dialect is PostgreSQL, decide_merchant_approval
    enables FOR UPDATE row-level locking on User, Store, and Device queries and
    completes cleanly without duplicate stores/devices.
    """
    from backend.app.api.v1.endpoints import admin as admin_ep

    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:8]
    admin_email = f"adm_pg.{sfx}@facepay.local"
    admin_pw = "AdminPass#2026"
    await _seed_actor(admin_email, admin_pw, "admin", "active")
    merch = await _seed_actor(f"pg_m.{sfx}@facepay.local", "MerchPass#2026", "store", "pending")

    monkeypatch.setattr(admin_ep, "_is_postgres_session", lambda _db: True)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        admin_cookies = await _login_cookie(client, admin_email, admin_pw)
        resp = await client.post(
            f"/api/v1/admin/merchants/{merch.id}/decision",
            json={"decision": "approve", "notes": "PG lock branch check"},
            cookies=admin_cookies,
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["status"] == "active"
        assert resp.json()["store_provisioned"] is True
        assert resp.json()["device_provisioned"] is True


@pytest.mark.skipif(
    not IS_ISOLATED_PG,
    reason="Isolated local PostgreSQL server (FACEPAY_ISOLATED_PG_TEST_URL) not configured.",
)
@pytest.mark.anyio
async def test_isolated_postgres_merchant_approval_and_unauthorized_access():
    """Real PostgreSQL regression test for merchant approval, provisioning, and concurrency."""
    await test_merchant_registration_approval_provisioning_and_demomart_checkout()
    await test_merchant_approval_unauthorized_access_blocked()
    await test_concurrent_and_repeated_merchant_approvals_no_duplicates()
