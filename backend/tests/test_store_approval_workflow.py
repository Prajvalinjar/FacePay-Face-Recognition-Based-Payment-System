import asyncio
import base64
import os
import uuid
import cv2
import numpy as np
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from backend.app.core.config import settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    AuditLog,
    BiometricTemplate,
    Device,
    Notification,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


TEST_DATA_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "ml_engine", "test_data", "anti_spoof")
)


def _encode_b64(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _load_real_live_variations(count: int = 14):
    path = os.path.join(TEST_DATA_DIR, "image_T1.jpg")
    base = cv2.imread(path)
    assert base is not None, f"Missing live fixture {path}"
    frames = []
    for idx in range(count):
        alpha = 0.92 + (idx % 5) * 0.04
        beta = (idx - count / 2.0) * 1.8
        varied = np.clip(base.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8)
        frames.append(varied)
    return frames


@pytest.mark.anyio
async def test_store_registration_pending_login_approval_rejection_and_audit():
    """
    Covers requirements 1-10:
    1. Store registration creates a pending account + merchant wallet.
    2. Pending store cannot log in (403 ACCOUNT_PENDING).
    3. Admin lists pending stores with safe fields only.
    4. Admin approves pending store -> status active, Store & Device provisioned/activated.
    5. Approved store can log in cleanly.
    6. Admin rejects pending store with mandatory reason -> status rejected, login blocked, record retained.
    7. Unauthenticated (401) and non-admin callers (403) cannot list/approve/reject.
    8. Non-store accounts (customer/admin) cannot be approved/rejected via store endpoint (400).
    9. Duplicate/conflicting decisions (double-approve, reject after approve, approve after reject) return 409 without duplicates.
    10. AuditLog entries recorded atomically for both approval and rejection.
    """
    rate_limiter.reset()
    suffix = uuid.uuid4().hex[:8]
    admin_email = f"admin.storeflow.{suffix}@facepay.local"
    cust_email = f"cust.storeflow.{suffix}@facepay.local"
    store1_email = f"store1.storeflow.{suffix}@example.com"
    store2_email = f"store2.storeflow.{suffix}@example.com"
    store_pw = "StorePass#2026"

    async with AsyncSessionLocal() as db:
        admin = User(
            id=f"USR-ADM-{suffix}",
            name="Staging Super Admin",
            email=admin_email,
            password_hash=hash_password("AdminPass#2026"),
            role="admin",
            status="active",
        )
        cust = User(
            id=f"USR-CUST-{suffix}",
            name="Regular Customer",
            email=cust_email,
            password_hash=hash_password("CustPass#2026"),
            role="user",
            status="active",
        )
        cust_wallet = Wallet(
            id=f"WLT-C-{suffix}",
            user_id=cust.id,
            balance_paise=0,
            wallet_type="customer",
        )
        db.add_all([admin, cust, cust_wallet])
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Register two stores -> pending
        reg1 = await client.post(
            "/auth/register",
            json={
                "name": "Fresh Mart Staging",
                "email": store1_email,
                "password": store_pw,
                "phone": "+919800011111",
                "role": "store",
            },
        )
        assert reg1.status_code == 200
        assert reg1.json()["pending"] is True

        reg2 = await client.post(
            "/auth/register",
            json={
                "name": "Corner Bakery Staging",
                "email": store2_email,
                "password": store_pw,
                "phone": "+919800022222",
                "role": "store",
            },
        )
        assert reg2.status_code == 200
        assert reg2.json()["pending"] is True

        async with AsyncSessionLocal() as db:
            u1 = (await db.execute(select(User).where(User.email == store1_email))).scalar_one()
            u2 = (await db.execute(select(User).where(User.email == store2_email))).scalar_one()
            w1 = (await db.execute(select(Wallet).where(Wallet.user_id == u1.id))).scalar_one()
            assert u1.status == "pending"
            assert u1.role == "store"
            assert w1.wallet_type == "merchant"
            u1_id, u2_id = u1.id, u2.id

        # 2. Pending stores cannot log in
        login_pending = await client.post(
            "/auth/login", json={"email": store1_email, "password": store_pw}
        )
        assert login_pending.status_code == 403
        assert login_pending.json()["code"] == "ACCOUNT_PENDING"

        # 7a. Unauthenticated caller cannot access admin store approval routes
        unauth_list = await client.get("/admin/stores/pending")
        assert unauth_list.status_code == 401
        unauth_app = await client.post(f"/admin/stores/{u1_id}/approve")
        assert unauth_app.status_code == 401

        # 7b. Customer (non-admin) caller receives 403
        c_login = await client.post("/auth/login", json={"email": cust_email, "password": "CustPass#2026"})
        assert c_login.status_code == 200
        client.cookies.set("facepay_session", c_login.cookies["facepay_session"])
        assert (await client.get("/admin/stores/pending")).status_code == 403
        assert (await client.post(f"/admin/stores/{u1_id}/approve")).status_code == 403
        assert (await client.post(f"/admin/stores/{u1_id}/reject", json={"reason": "Not allowed"})).status_code == 403

        # 3. Admin can list pending stores (safe fields only, never passwords/tokens)
        a_login = await client.post("/auth/login", json={"email": admin_email, "password": "AdminPass#2026"})
        assert a_login.status_code == 200
        admin_cookie = a_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", admin_cookie)

        pending_res = await client.get("/admin/stores/pending")
        assert pending_res.status_code == 200
        pending_items = pending_res.json()
        by_id = {item["user_id"]: item for item in pending_items}
        assert u1_id in by_id and u2_id in by_id
        assert by_id[u1_id]["email"] == store1_email
        assert by_id[u1_id]["name"] == "Fresh Mart Staging"
        assert by_id[u1_id]["status"] == "pending"
        assert "password_hash" not in by_id[u1_id]
        assert "verification_code_hash" not in by_id[u1_id]

        # 8. Customer account cannot be approved or rejected via store endpoints (and missing ID -> 404)
        bad_cust_app = await client.post(f"/admin/stores/{cust.id}/approve")
        assert bad_cust_app.status_code == 400
        assert bad_cust_app.json()["code"] == "NOT_A_STORE_ACCOUNT"
        bad_cust_rej = await client.post(f"/admin/stores/{cust.id}/reject", json={"reason": "Invalid role"})
        assert bad_cust_rej.status_code == 400
        missing_res = await client.post("/admin/stores/NONEXISTENT-ID/approve")
        assert missing_res.status_code == 404

        # 4. Admin approves store 1
        app_res = await client.post(f"/admin/stores/{u1_id}/approve")
        assert app_res.status_code == 200
        app_data = app_res.json()
        assert app_data["user_id"] == u1_id
        assert app_data["status"] == "active"
        assert app_data["decision"] == "approve"
        assert app_data["store_id"]
        assert app_data["device_id"]
        assert app_data["audit_log_id"]

        # Store 1 disappears from pending list
        after_app_pending = (await client.get("/admin/stores/pending")).json()
        assert u1_id not in {x["user_id"] for x in after_app_pending}

        # 9. Duplicate approve & conflicting reject after approve return 409 safely with zero duplicate stores/devices
        dup_app = await client.post(f"/admin/stores/{u1_id}/approve")
        assert dup_app.status_code == 409
        assert dup_app.json()["code"] == "STORE_ALREADY_DECIDED"
        conflict_rej = await client.post(f"/admin/stores/{u1_id}/reject", json={"reason": "Too late"})
        assert conflict_rej.status_code == 409

        # 5. Approved store can log in cleanly (and non-admin store still blocked from /admin routes!)
        client.cookies.clear()
        s1_login = await client.post("/auth/login", json={"email": store1_email, "password": store_pw})
        assert s1_login.status_code == 200
        assert s1_login.json()["role"] == "store"
        client.cookies.set("facepay_session", s1_login.cookies["facepay_session"])
        assert (await client.get("/admin/stores/pending")).status_code == 403
        assert (await client.post(f"/admin/stores/{u2_id}/approve")).status_code == 403

        # 6. Admin rejects store 2; blank/short reason must fail validation
        client.cookies.set("facepay_session", admin_cookie)
        blank_rej = await client.post(f"/admin/stores/{u2_id}/reject", json={"reason": "   "})
        assert blank_rej.status_code == 422

        rej_res = await client.post(
            f"/admin/stores/{u2_id}/reject",
            json={"reason": "Missing valid merchant registration details"},
        )
        assert rej_res.status_code == 200
        rej_data = rej_res.json()
        assert rej_data["status"] == "rejected"
        assert rej_data["decision"] == "reject"
        assert rej_data["reason"] == "Missing valid merchant registration details"

        # Rejected store cannot be approved after rejection (409) and cannot log in, while record remains preserved
        assert (await client.post(f"/admin/stores/{u2_id}/approve")).status_code == 409
        client.cookies.clear()
        s2_login = await client.post("/auth/login", json={"email": store2_email, "password": store_pw})
        assert s2_login.status_code == 403
        assert s2_login.json()["code"] == "ACCOUNT_DISABLED"

        # 10. Verify AuditLog & database integrity (1 Store, 1 Device for u1; u2 preserved as rejected)
        async with AsyncSessionLocal() as db:
            stores_u1 = (await db.execute(select(Store).where(Store.owner_id == u1_id))).scalars().all()
            assert len(stores_u1) == 1 and stores_u1[0].status == "Active"
            devs_u1 = (await db.execute(select(Device).where(Device.store_id == stores_u1[0].id))).scalars().all()
            assert len(devs_u1) == 1 and devs_u1[0].status == "Active"

            u2_db = (await db.execute(select(User).where(User.id == u2_id))).scalar_one()
            assert u2_db.status == "rejected"

            app_audits = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.resource_id == u1_id,
                        AuditLog.action == "admin.store_approved",
                    )
                )
            ).scalars().all()
            rej_audits = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.resource_id == u2_id,
                        AuditLog.action == "admin.store_rejected",
                    )
                )
            ).scalars().all()
            assert len(app_audits) == 1
            assert app_audits[0].actor_id == admin.id
            assert app_audits[0].details["store_id"] == stores_u1[0].id
            assert len(rej_audits) == 1
            assert rej_audits[0].actor_id == admin.id
            assert rej_audits[0].details["reason"] == "Missing valid merchant registration details"

            notifs = (await db.execute(select(Notification).where(Notification.user_id.in_([u1_id, u2_id])))).scalars().all()
            assert len(notifs) == 2


@pytest.mark.anyio
async def test_concurrent_store_approvals_allow_single_winner_and_no_duplicates():
    """Concurrent approvals on the same pending store only succeed once cleanly."""
    rate_limiter.reset()
    suffix = uuid.uuid4().hex[:8]
    admin_email = f"adm.conc.{suffix}@facepay.local"
    store_email = f"str.conc.{suffix}@example.com"

    async with AsyncSessionLocal() as db:
        admin = User(
            id=f"USR-ADMC-{suffix}",
            name="Concurrent Admin",
            email=admin_email,
            password_hash=hash_password("AdminPass#2026"),
            role="admin",
            status="active",
        )
        store_user = User(
            id=f"USR-STRC-{suffix}",
            name="Concurrent Store",
            email=store_email,
            password_hash=hash_password("StorePass#2026"),
            role="store",
            status="pending",
        )
        db.add_all([admin, store_user])
        await db.commit()
        target_id = store_user.id

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client_a, AsyncClient(
        transport=transport, base_url="http://test"
    ) as client_b:
        la = await client_a.post("/auth/login", json={"email": admin_email, "password": "AdminPass#2026"})
        lb = await client_b.post("/auth/login", json={"email": admin_email, "password": "AdminPass#2026"})
        client_a.cookies.set("facepay_session", la.cookies["facepay_session"])
        client_b.cookies.set("facepay_session", lb.cookies["facepay_session"])

        res_a, res_b = await asyncio.gather(
            client_a.post(f"/admin/stores/{target_id}/approve"),
            client_b.post(f"/admin/stores/{target_id}/approve"),
        )
        codes = sorted([res_a.status_code, res_b.status_code])
        assert codes == [200, 409]

    async with AsyncSessionLocal() as db:
        stores = (await db.execute(select(Store).where(Store.owner_id == target_id))).scalars().all()
        assert len(stores) == 1
        devs = (await db.execute(select(Device).where(Device.store_id == stores[0].id))).scalars().all()
        assert len(devs) == 1


@pytest.mark.anyio
async def test_approved_store_biometric_identification_and_payment_auth_guard(monkeypatch):
    """
    End-to-end staging workflow:
    Register store -> admin approves -> store logs in -> customer registers/enrolls/approved ->
    approved store matches enrolled customer cleanly & unauthorized self-payment remains blocked.
    """
    rate_limiter.reset()
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", True)
    monkeypatch.setattr(settings, "DEMO_AUTO_ACTIVATE_TEMPLATE", True)
    monkeypatch.setattr(settings, "FACEPAY_DEMO_MODE", True)

    suffix = uuid.uuid4().hex[:8]
    admin_email = f"adm.e2e.{suffix}@facepay.local"
    store_email = f"str.e2e.{suffix}@example.com"
    cust_email = f"cust.e2e.{suffix}@example.com"
    pw = "StrongPass#2026"

    async with AsyncSessionLocal() as db:
        admin = User(
            id=f"USR-ADME2E-{suffix}",
            name="E2E Admin",
            email=admin_email,
            password_hash=hash_password(pw),
            role="admin",
            status="active",
        )
        db.add(admin)
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Store registers (pending) & Admin approves
        assert (
            await client.post(
                "/auth/register",
                json={"name": "E2E Store", "email": store_email, "password": pw, "phone": "+919800033333", "role": "store"},
            )
        ).status_code == 200
        a_login = await client.post("/auth/login", json={"email": admin_email, "password": pw})
        admin_cookie = a_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", admin_cookie)
        pending = (await client.get("/admin/stores/pending")).json()
        store_entry = next(x for x in pending if x["email"] == store_email)
        approved = (await client.post(f"/admin/stores/{store_entry['user_id']}/approve")).json()
        device_id = approved["device_id"]

        # Customer registers, verifies email OTP, consents, proofs ID, and enrolls face
        client.cookies.clear()
        assert (
            await client.post(
                "/auth/register",
                json={"name": "E2E Customer", "email": cust_email, "password": pw, "phone": "+919800044444", "role": "user"},
            )
        ).status_code == 200
        c_login = await client.post("/auth/login", json={"email": cust_email, "password": pw})
        cust_id = c_login.json()["id"]
        cust_cookie = c_login.cookies["facepay_session"]
        client.cookies.set("facepay_session", cust_cookie)

        otp = (await client.post("/auth/send-verification", json={"channel": "email"})).json()["dev_otp_preview"]
        assert (await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})).status_code == 200
        assert (await client.post("/auth/consent", json={"consent_given": True, "client_channel": "mobile_browser"})).status_code == 200
        assert (
            await client.post(
                "/auth/identity-verify",
                json={"document_type": "aadhaar_ref", "document_last4": "4321", "full_name_confirmed": "E2E Customer", "attestation_accepted": True},
            )
        ).status_code == 200

        start_enr = (await client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "capture_channel": "mobile_browser"})).json()
        frames = _load_real_live_variations(count=14)
        for frame in frames:
            cap = (
                await client.post(
                    "/enrollment/capture",
                    json={"id": start_enr["id"], "challenge_nonce": start_enr["challenge_nonce"], "capture": {"image": _encode_b64(frame), "sampleId": str(uuid.uuid4()), "source": "browser-rgb"}},
                )
            ).json()
            if cap["status"] == "completed":
                break

        tpl_id = (await client.get("/biometrics/status")).json()["template_id"]
        client.cookies.set("facepay_session", admin_cookie)
        assert (await client.post(f"/admin/reviews/{tpl_id}/decision", json={"decision": "approve"})).status_code == 200

        # Fund customer wallet and run identification + payment scan as approved store
        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == cust_id))).scalar_one()
            w.balance_paise = 100000
            await db.commit()

        s_login = await client.post("/auth/login", json={"email": store_email, "password": pw})
        assert s_login.status_code == 200
        client.cookies.set("facepay_session", s_login.cookies["facepay_session"])

        ident = await client.post(
            "/identification",
            json={"deviceId": device_id, "capture": {"image": _encode_b64(frames[0]), "source": "browser-rgb", "sampleId": str(uuid.uuid4())}},
        )
        assert ident.status_code == 200
        assert ident.json()["status"] == "Matched"
        assert ident.json()["userId"] == cust_id

        from backend.tests.active_liveness_test_helper import generate_live_scan_payload
        pay = (await client.post("/merchant/payments", json={"amount_paise": 25000, "device_id": device_id})).json()
        assert pay["challenge_action"] in {"BLINK_TWICE", "TURN_LEFT", "TURN_RIGHT"}
        assert pay["challenge_instruction"]
        scan = await client.post(
            f"/merchant/payments/{pay['id']}/scan",
            json=generate_live_scan_payload(frames[0], pay, sample_id=str(uuid.uuid4())),
        )
        assert scan.status_code == 200
        assert scan.json()["status"] == "AWAITING_AUTHORIZATION"
        assert scan.json()["customer_user_id"] == cust_id

        # Unscanned session cannot be authorized directly
        pay_unscanned = (await client.post("/merchant/payments", json={"amount_paise": 15000, "device_id": device_id})).json()
        unscanned_auth = await client.post(
            f"/merchant/payments/{pay_unscanned['id']}/authorize",
            json={"confirmed": True},
        )
        assert unscanned_auth.status_code == 400

        # Mismatched capture_auth_token cannot authorize a scanned session
        bad_token_auth = await client.post(
            f"/merchant/payments/{pay['id']}/authorize",
            json={"confirmed": True, "capture_auth_token": "wrong-capture-token"},
        )
        assert bad_token_auth.status_code == 403

        # Unauthenticated caller cannot authorize
        client.cookies.clear()
        unauth_pay = await client.post(f"/merchant/payments/{pay['id']}/authorize", json={"confirmed": True})
        assert unauth_pay.status_code == 401

        async with AsyncSessionLocal() as db:
            w = (await db.execute(select(Wallet).where(Wallet.user_id == cust_id))).scalar_one()
            assert w.balance_paise == 100000
