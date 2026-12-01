import pytest
from httpx import AsyncClient, ASGITransport
from backend.app.main import app
from backend.app.db.init_db import init_db

@pytest.fixture(autouse=True)
def anyio_backend():
    return "asyncio"

@pytest.mark.anyio
async def test_registration_and_agent_workflows():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Login as Vikram Patel (Agent)
        agent_login = await client.post("/auth/login", json={"email": "agent@palmpass.local", "password": "agent123"})
        assert agent_login.status_code == 200, f"Agent login failed: {agent_login.text}"
        agent_token = agent_login.cookies["facepay_session"]
        agent_headers = {"Cookie": f"facepay_session={agent_token}"}

        # 2. Get Agent Overview
        overview_res = await client.get("/agent/overview", headers=agent_headers)
        assert overview_res.status_code == 200
        overview = overview_res.json()
        assert "todays_visits" in overview
        assert overview["agent_code"] == "PP-AGT-4401"
        assert overview["name"] == "Vikram Patel"

        # 3. Get Agent Assignments
        assign_res = await client.get("/agent/assignments", headers=agent_headers)
        assert assign_res.status_code == 200
        assignments = assign_res.json()
        assert len(assignments) >= 2

        # 4. Get Registration Centers (Public / Customer)
        centers_res = await client.get("/registration/centers")
        assert centers_res.status_code == 200
        centers = centers_res.json()
        assert len(centers) >= 6
        center_names = [c["name"] for c in centers]
        assert "PalmPay Bandra West Lounge" in center_names
        assert "PalmPay HSR Layout Center" in center_names

@pytest.mark.anyio
async def test_merchant_analytics_and_admin_overview():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Store Manager login
        store_login = await client.post("/auth/login", json={"email": "store@palmpass.local", "password": "store123"})
        assert store_login.status_code == 200, f"Store login failed: {store_login.text}"
        store_token = store_login.cookies["facepay_session"]
        store_headers = {"Cookie": f"facepay_session={store_token}"}

        # Merchant Analytics
        analytics_res = await client.get("/merchant/analytics", headers=store_headers)
        assert analytics_res.status_code == 200
        analytics = analytics_res.json()
        assert "today_sales_rupees" in analytics
        assert analytics["terminal_node"]["health_pct"] == 98
        assert analytics["terminal_node"]["device_id"] == "PALMPAY-TERM-001"

        # Merchant Transactions
        tx_res = await client.get("/merchant/transactions", headers=store_headers)
        assert tx_res.status_code == 200

        # Admin Login
        admin_login = await client.post("/auth/login", json={"email": "admin@palmpass.local", "password": "admin123"})
        assert admin_login.status_code == 200, f"Admin login failed: {admin_login.text}"
        admin_token = admin_login.cookies["facepay_session"]
        admin_headers = {"Cookie": f"facepay_session={admin_token}"}

        # Admin Overview
        admin_overview_res = await client.get("/admin/overview", headers=admin_headers)
        assert admin_overview_res.status_code == 200
        adm = admin_overview_res.json()
        assert "total_registered_users" in adm
        assert "hourly_volume" in adm
        assert "geographic_density" in adm
        assert len(adm["geographic_density"]) >= 4

        # Admin Transactions Monitor
        admin_tx_res = await client.get("/admin/transactions", headers=admin_headers)
        assert admin_tx_res.status_code == 200

@pytest.mark.anyio
async def test_wallet_p2p_transfer():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Customer Login
        user_login = await client.post("/auth/login", json={"email": "user@palmpass.local", "password": "user123"})
        assert user_login.status_code == 200, f"User login failed: {user_login.text}"
        user_token = user_login.cookies["facepay_session"]
        user_headers = {"Cookie": f"facepay_session={user_token}"}

        # Top up wallet
        topup = await client.post("/wallet/topup", json={"amount_paise": 200000}, headers=user_headers)
        assert topup.status_code == 200

        # Transfer ₹500 (50000 paise) to agent@palmpass.local
        transfer = await client.post("/wallet/transfers", json={
            "recipient_email": "agent@palmpass.local",
            "amount_paise": 50000,
            "note": "Lunch payment"
        }, headers=user_headers)
        assert transfer.status_code == 200
        res_data = transfer.json()
        assert res_data["amount_rupees"] == 500.0
