import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import AuditLog, Device, PaymentSession, Store, User, Wallet
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


@pytest.mark.anyio
async def test_merchant_device_validation_ownership_registration_and_payment_session():
    rate_limiter.reset()
    suffix = uuid.uuid4().hex[:8]
    store_a_email = f"storea.dev.{suffix}@example.com"
    store_b_email = f"storeb.dev.{suffix}@example.com"
    cust_email = f"cust.dev.{suffix}@example.com"
    pw = "MerchantPass#2026"

    async with AsyncSessionLocal() as db:
        user_a = User(
            id=f"USR-STRA-{suffix}",
            name="Merchant Alpha",
            email=store_a_email,
            password_hash=hash_password(pw),
            role="store",
            status="active",
        )
        user_b = User(
            id=f"USR-STRB-{suffix}",
            name="Merchant Beta",
            email=store_b_email,
            password_hash=hash_password(pw),
            role="store",
            status="active",
        )
        cust = User(
            id=f"USR-CUSTD-{suffix}",
            name="Customer Dev",
            email=cust_email,
            password_hash=hash_password(pw),
            role="user",
            status="active",
        )
        db.add_all([user_a, user_b, cust])
        await db.flush()

        db.add_all(
            [
                Wallet(
                    id=f"WLT-A-{suffix}",
                    user_id=user_a.id,
                    balance_paise=0,
                    wallet_type="merchant",
                ),
                Wallet(
                    id=f"WLT-B-{suffix}",
                    user_id=user_b.id,
                    balance_paise=0,
                    wallet_type="merchant",
                ),
            ]
        )

        store_a = Store(
            id=f"STR-A-{suffix}",
            name=f"Alpha Mart {suffix}",
            owner_id=user_a.id,
            address="Lane 1",
            status="Active",
        )
        store_b = Store(
            id=f"STR-B-{suffix}",
            name=f"Beta Mart {suffix}",
            owner_id=user_b.id,
            address="Lane 2",
            status="Active",
        )
        db.add_all([store_a, store_b])
        await db.flush()

        dev_a_active = Device(
            id=f"DEV-A-OK-{suffix}",
            store_id=store_a.id,
            name="Alpha Main POS",
            device_type="browser-rgb",
            status="Active",
            ready=True,
        )
        dev_a_offline = Device(
            id=f"DEV-A-OFF-{suffix}",
            store_id=store_a.id,
            name="Alpha Offline POS",
            device_type="browser-rgb",
            status="Offline",
            ready=False,
        )
        db.add_all([dev_a_active, dev_a_offline])
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Customer cannot access merchant device endpoints
        c_login = await client.post("/auth/login", json={"email": cust_email, "password": pw})
        assert c_login.status_code == 200
        client.cookies.set("facepay_session", c_login.cookies["facepay_session"])
        assert (await client.get("/merchant/devices")).status_code == 403
        assert (await client.post("/merchant/devices", json={"name": "Bad Dev"})).status_code == 403

        # 2. Merchant B starts with 0 devices (cannot see Merchant A's devices!)
        b_login = await client.post("/auth/login", json={"email": store_b_email, "password": pw})
        assert b_login.status_code == 200
        client.cookies.set("facepay_session", b_login.cookies["facepay_session"])

        b_devices = await client.get("/merchant/devices")
        assert b_devices.status_code == 200
        assert b_devices.json()["devices"] == []
        assert [s["id"] for s in b_devices.json()["stores"]] == [f"STR-B-{suffix}"]

        # /records/devices is also strictly scoped for store owners
        b_rec_devices = await client.get("/records/devices")
        assert b_rec_devices.status_code == 200
        assert b_rec_devices.json()["items"] == []

        # 3. Missing device (e.g., DEV-MISSING or DEV-NONEXISTENT-101) -> clean 404, NOT 500 FK crash
        missing_res = await client.post(
            "/merchant/payments",
            json={"amount_paise": 15000, "device_id": f"DEV-NONEXIST-{suffix}"},
        )
        assert missing_res.status_code == 404
        assert missing_res.json()["code"] == "DEVICE_NOT_FOUND"

        missing_ident = await client.post(
            "/identification",
            json={
                "deviceId": f"DEV-NONEXIST-{suffix}",
                "capture": {"source": "browser-rgb", "sampleId": "S-MISS"},
            },
        )
        assert missing_ident.status_code == 404

        # 4. Device belonging to another store (Alpha's device) -> 403 DEVICE_OWNERSHIP_DENIED
        unauth_res = await client.post(
            "/merchant/payments",
            json={"amount_paise": 15000, "device_id": f"DEV-A-OK-{suffix}"},
        )
        assert unauth_res.status_code == 403
        assert unauth_res.json()["code"] == "DEVICE_OWNERSHIP_DENIED"

        # Merchant B cannot register a device onto Merchant A's store -> 403
        cross_reg = await client.post(
            "/merchant/devices",
            json={"name": "Rogue Terminal", "store_id": f"STR-A-{suffix}"},
        )
        assert cross_reg.status_code == 403

        # 5. Approved Merchant B registers a legitimate terminal for their own store
        reg_dev = await client.post(
            "/merchant/devices",
            json={"name": "Beta Counter 1"},
        )
        assert reg_dev.status_code == 200
        created_dev = reg_dev.json()
        assert created_dev["store_id"] == f"STR-B-{suffix}"
        assert created_dev["status"] == "Active"
        b_dev_id = created_dev["id"]

        # Merchant B creates a valid payment session with their legitimate device
        valid_pay = await client.post(
            "/merchant/payments",
            json={"amount_paise": 25000, "device_id": b_dev_id},
        )
        assert valid_pay.status_code == 200
        pay_data = valid_pay.json()
        assert pay_data["device_id"] == b_dev_id
        assert pay_data["store_id"] == f"STR-B-{suffix}"
        assert pay_data["status"] == "AWAITING_SCAN"

        # 6. Merchant A using their own inactive device -> 400 DEVICE_NOT_ACTIVE
        a_login = await client.post("/auth/login", json={"email": store_a_email, "password": pw})
        assert a_login.status_code == 200
        client.cookies.set("facepay_session", a_login.cookies["facepay_session"])

        inactive_res = await client.post(
            "/merchant/payments",
            json={"amount_paise": 12000, "device_id": f"DEV-A-OFF-{suffix}"},
        )
        assert inactive_res.status_code == 400
        assert inactive_res.json()["code"] == "DEVICE_NOT_ACTIVE"

        # 7. AuditLog & PaymentSession persisted cleanly
        async with AsyncSessionLocal() as db:
            ps = await db.get(PaymentSession, pay_data["id"])
            assert ps is not None
            assert ps.device_id == b_dev_id
            assert ps.store_id == f"STR-B-{suffix}"

            audit = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.action == "merchant.device_registered",
                        AuditLog.resource_id == b_dev_id,
                    )
                )
            ).scalar_one_or_none()
            assert audit is not None
