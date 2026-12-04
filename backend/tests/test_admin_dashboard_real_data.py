import uuid
from datetime import datetime, timedelta, timezone
import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    Device,
    IdentificationLog,
    PaymentSession,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


@pytest.mark.anyio
async def test_admin_dashboard_real_data_diagnostics_system_info_and_settings():
    rate_limiter.reset()
    suffix = uuid.uuid4().hex[:8]
    admin_email = f"admin.telemetry.{suffix}@facepay.local"
    cust_email = f"cust.telemetry.{suffix}@facepay.local"
    store_email = f"store.telemetry.{suffix}@facepay.local"

    async with AsyncSessionLocal() as db:
        admin = User(
            id=f"USR-ADM-TEL-{suffix}",
            name="Telemetry Admin",
            email=admin_email,
            password_hash=hash_password("AdminPass#2026"),
            role="admin",
            status="active",
        )
        cust = User(
            id=f"USR-CUS-TEL-{suffix}",
            name="Telemetry Customer",
            email=cust_email,
            password_hash=hash_password("CustPass#2026"),
            role="user",
            status="active",
        )
        merchant = User(
            id=f"USR-STR-TEL-{suffix}",
            name="Telemetry Merchant",
            email=store_email,
            password_hash=hash_password("StorePass#2026"),
            role="store",
            status="active",
        )
        cust_wallet = Wallet(
            id=f"WLT-CTEL-{suffix}",
            user_id=cust.id,
            balance_paise=100000,
            wallet_type="customer",
        )
        db.add_all([admin, cust, merchant, cust_wallet])
        await db.flush()

        store = Store(
            id=f"STR-TEL-{suffix}",
            name=f"Real Telemetry Store {suffix}",
            owner_id=merchant.id,
            address="Campus Block B",
            status="Active",
        )
        db.add(store)
        await db.flush()

        device = Device(
            id=f"DEV-TEL-{suffix}",
            store_id=store.id,
            name="POS Terminal Alpha",
            device_type="browser-rgb",
            hardware_id=f"HW-{suffix}",
            status="Active",
            ready=True,
            message="Device online and ready",
        )
        db.add(device)
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Unauthenticated caller must receive 401
        assert (await client.get("/admin/overview")).status_code == 401
        assert (await client.get("/admin/biometrics/diagnostics")).status_code == 401
        assert (await client.get("/admin/system-info")).status_code == 401

        # 2. Non-admin caller must receive 403
        cust_login = await client.post(
            "/auth/login", json={"email": cust_email, "password": "CustPass#2026"}
        )
        assert cust_login.status_code == 200
        client.cookies.set("facepay_session", cust_login.cookies["facepay_session"])
        assert (await client.get("/admin/overview")).status_code == 403
        assert (await client.get("/admin/biometrics/diagnostics")).status_code == 403
        assert (await client.get("/admin/system-info")).status_code == 403

        # 3. Admin login
        admin_login = await client.post(
            "/auth/login", json={"email": admin_email, "password": "AdminPass#2026"}
        )
        assert admin_login.status_code == 200
        client.cookies.set("facepay_session", admin_login.cookies["facepay_session"])

        # 4. Baseline real overview with zero scans/transactions
        baseline_resp = await client.get("/admin/overview")
        assert baseline_resp.status_code == 200
        baseline_text = baseline_resp.text
        assert "D-Mart, Starbucks" not in baseline_text
        assert "99.98%" not in baseline_text
        assert "Bengaluru" not in baseline_text
        assert "geographic_density" not in baseline_text
        assert "938220" not in baseline_text

        base_data = baseline_resp.json()
        assert base_data["biometric_match_rate_pct"] is None
        assert base_data["total_identification_attempts"] == 0
        assert base_data["has_hourly_transactions"] is False
        assert base_data["hourly_volume"] == []
        assert base_data["peak_hour_label"] is None
        assert base_data["active_merchants"] >= 1
        assert len(base_data["active_merchant_names"]) >= 1
        assert base_data["system_health"]["database_status"].lower() == "connected"
        assert base_data["system_health"]["api_status"].lower() == "healthy"

        # 5. Seed real payment + 2 identification attempts -> overview reflects exact values
        now_utc = datetime.now(timezone.utc)
        async with AsyncSessionLocal() as db:
            ps = PaymentSession(
                id=f"PS-TEL-{suffix}",
                store_id=f"STR-TEL-{suffix}",
                device_id=f"DEV-TEL-{suffix}",
                merchant_user_id=f"USR-STR-TEL-{suffix}",
                customer_user_id=f"USR-CUS-TEL-{suffix}",
                amount_paise=45000,
                status="SUCCEEDED",
                expires_at=now_utc + timedelta(minutes=10),
                created_at=now_utc,
            )
            ident_ok = IdentificationLog(
                id=f"IDN-OK-{suffix}",
                user_id=f"USR-CUS-TEL-{suffix}",
                store_id=f"STR-TEL-{suffix}",
                device_id=f"DEV-TEL-{suffix}",
                match_score=0.91,
                status="Matched",
            )
            ident_miss = IdentificationLog(
                id=f"IDN-NO-{suffix}",
                user_id=None,
                store_id=f"STR-TEL-{suffix}",
                device_id=f"DEV-TEL-{suffix}",
                match_score=0.22,
                status="Unknown",
            )
            db.add_all([ps, ident_ok, ident_miss])
            await db.commit()

        live_resp = await client.get("/admin/overview")
        assert live_resp.status_code == 200
        live = live_resp.json()
        assert live["transactions_today"] == 1
        assert live["transactions_cleared"] == 1
        assert live["transactions_volume_paise"] == 45000
        assert live["transactions_volume_rupees"] == 450.0
        assert live["biometric_match_rate_pct"] == 50.0
        assert live["total_identification_attempts"] == 2
        assert live["matched_identifications"] == 1
        assert live["has_hourly_transactions"] is True
        assert len(live["hourly_volume"]) > 0
        assert live["peak_hour_label"] is not None
        assert any(pt["amount_rupees"] == 450.0 for pt in live["hourly_volume"])

        # 6. Biometric diagnostics must exclude raw embeddings and lock thresholds
        diag_resp = await client.get("/admin/biometrics/diagnostics")
        assert diag_resp.status_code == 200
        diag = diag_resp.json()
        assert diag["model_info"]["thresholds_editable"] is False
        assert diag["recognition_diagnostics"]["total_attempts"] == 2
        assert diag["recognition_diagnostics"]["matched"] == 1
        assert diag["recognition_diagnostics"]["match_rate_pct"] == 50.0
        assert "encrypted_embedding" not in diag_resp.text.lower()
        assert "template_bytes" not in diag_resp.text.lower()
        assert all("embedding" not in item for item in diag["recent_outcomes"])

        # 7. System info must remain safe & read-only
        sys_resp = await client.get("/admin/system-info")
        assert sys_resp.status_code == 200
        sys_data = sys_resp.json()
        assert sys_data["real_money_payments_enabled"] is False
        assert sys_data["admin_account"]["email"] == admin_email
        assert "password_hash" not in sys_resp.text.lower()
        assert "secret" not in sys_resp.text.lower()
        assert "database_url" not in sys_resp.text.lower()

        # 8. Settings persistence in DB + validation
        bad_settings = await client.patch(
            "/settings", json={"workspace": "X", "pageSize": 999}
        )
        assert bad_settings.status_code == 422

        save_settings = await client.patch(
            "/settings", json={"workspace": "FacePay Ops QA", "pageSize": 25}
        )
        assert save_settings.status_code == 200
        assert save_settings.json()["workspace"] == "FacePay Ops QA"
        assert save_settings.json()["pageSize"] == 25

        read_settings = await client.get("/settings")
        assert read_settings.status_code == 200
        assert read_settings.json() == {"workspace": "FacePay Ops QA", "pageSize": 25}
