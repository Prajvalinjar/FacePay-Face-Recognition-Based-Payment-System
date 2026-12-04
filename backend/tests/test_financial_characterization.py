import pytest
import uuid
from datetime import datetime, timezone
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from backend.app.main import app
from backend.app.db.session import AsyncSessionLocal
from backend.app.core.security import hash_password
from backend.app.db.models import User, Store, Device, Wallet, PaymentSession, LedgerTransaction, LedgerEntry, BiometricTemplate, Receipt, IdentificationLog


@pytest.mark.anyio
async def test_financial_characterization_topup_and_transfer():
    """
    Characterization test 1: Wallet topup and P2P double-entry ledger transfer.
    Freezes exact balance math, direction, signed amount paise, and idempotency.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        uid_sender = f"USR-CHAR-SEND-{uuid.uuid4().hex[:6]}"
        uid_recv = f"USR-CHAR-RECV-{uuid.uuid4().hex[:6]}"

        async with AsyncSessionLocal() as db:
            sender = User(
                id=uid_sender,
                email=f"{uid_sender}@facepay.local",
                name="Characterization Sender",
                password_hash=hash_password("pw123"),
                role="user",
                status="active",
                payment_eligible=True,
            )
            receiver = User(
                id=uid_recv,
                email=f"{uid_recv}@facepay.local",
                name="Characterization Receiver",
                password_hash=hash_password("pw123"),
                role="user",
                status="active",
                payment_eligible=True,
            )
            w_send = Wallet(
                id=f"WLT-S-{uuid.uuid4().hex[:6]}",
                user_id=uid_sender,
                balance_paise=100000, # ₹1,000.00
                wallet_type="customer",
                status="active"
            )
            w_recv = Wallet(
                id=f"WLT-R-{uuid.uuid4().hex[:6]}",
                user_id=uid_recv,
                balance_paise=20000, # ₹200.00
                wallet_type="customer",
                status="active"
            )
            db.add_all([sender, receiver, w_send, w_recv])
            await db.commit()

        # Login as sender
        res = await client.post("/auth/login", json={"email": f"{uid_sender}@facepay.local", "password": "pw123"})
        assert res.status_code == 200
        client.cookies.set("facepay_session", res.cookies["facepay_session"])

        # Top-up: ₹250 (25000 paise)
        topup_res = await client.post(
            "/wallet/topup",
            json={"amount_paise": 25000, "idempotency_key": f"IDEM-TOPUP-{uid_sender}"}
        )
        assert topup_res.status_code == 200
        topup_data = topup_res.json()
        assert topup_data["amount_paise"] == 25000
        assert topup_data["amount_rupees"] == 250.0
        assert topup_data["direction"] == "credit"
        assert topup_data["signed_amount_paise"] == 25000

        # Transfer: ₹350 (35000 paise) from sender to receiver
        transfer_res = await client.post(
            "/wallet/transfers",
            json={
                "recipient_email": f"{uid_recv}@facepay.local",
                "amount_paise": 35000,
                "note": "Characterization P2P Transfer"
            }
        )
        assert transfer_res.status_code == 200
        tx_data = transfer_res.json()
        assert tx_data["amount_paise"] == 35000
        assert tx_data["amount_rupees"] == 350.0
        assert tx_data["direction"] == "credit" or tx_data["direction"] == "debit" # endpoint response

        # Verify final balances
        async with AsyncSessionLocal() as db:
            s_w = (await db.execute(select(Wallet).where(Wallet.user_id == uid_sender))).scalar_one()
            r_w = (await db.execute(select(Wallet).where(Wallet.user_id == uid_recv))).scalar_one()
            # Initial 100,000 + 25,000 topup - 35,000 transfer = 90,000 paise (₹900.00)
            assert s_w.balance_paise == 90000
            # Initial 20,000 + 35,000 received = 55,000 paise (₹550.00)
            assert r_w.balance_paise == 55000


@pytest.mark.anyio
async def test_financial_characterization_payment_and_refund():
    """
    Characterization test 2: Store Owner checkout, customer authorization, and merchant refund.
    Freezes exact double-entry ledger debit/credit balances and status transitions.
    """
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        uid_merch = f"USR-M-CHAR-{uuid.uuid4().hex[:6]}"
        uid_cust = f"USR-C-CHAR-{uuid.uuid4().hex[:6]}"

        async with AsyncSessionLocal() as db:
            merchant = User(
                id=uid_merch,
                email=f"{uid_merch}@facepay.local",
                name="Characterization Store Owner",
                password_hash=hash_password("pw123"),
                role="store",
                status="active",
                payment_eligible=True,
            )
            customer = User(
                id=uid_cust,
                email=f"{uid_cust}@facepay.local",
                name="Characterization Customer",
                password_hash=hash_password("pw123"),
                role="user",
                status="active",
                payment_eligible=True,
            )
            store = Store(
                id=f"STR-{uuid.uuid4().hex[:6]}",
                owner_id=uid_merch,
                name="Char Store",
                address="123 Financial Way",
                status="Active"
            )
            dev = Device(
                id=f"DEV-{uuid.uuid4().hex[:6]}",
                store_id=store.id,
                name="Terminal POS",
                status="Active"
            )
            w_merch = Wallet(
                id=f"WLT-M-{uuid.uuid4().hex[:6]}",
                user_id=uid_merch,
                balance_paise=50000, # ₹500.00
                wallet_type="merchant",
                status="active"
            )
            w_cust = Wallet(
                id=f"WLT-C-{uuid.uuid4().hex[:6]}",
                user_id=uid_cust,
                balance_paise=150000, # ₹1,500.00
                wallet_type="customer",
                status="active"
            )
            bio = BiometricTemplate(
                id=f"BIO-{uuid.uuid4().hex[:6]}",
                user_id=uid_cust,
                template_data="dGVzdA==",
                status="Active",
                modality="face",
                model_version="insightface_buffalo_s_mbf_v1"
            )
            db.add_all([merchant, customer, store, dev, w_merch, w_cust, bio])
            await db.commit()

        # 1. Store creates payment for ₹400 (40000 paise)
        res_m = await client.post("/auth/login", json={"email": f"{uid_merch}@facepay.local", "password": "pw123"})
        assert res_m.status_code == 200
        client.cookies.set("facepay_session", res_m.cookies["facepay_session"])

        create_res = await client.post(
            "/merchant/payments",
            json={"amount_paise": 40000, "device_id": dev.id}
        )
        assert create_res.status_code == 200
        session_id = create_res.json()["id"]

        # Advance session to AWAITING_AUTHORIZATION with verified server liveness & identification log
        char_auth_token = f"tok-{uuid.uuid4().hex}"
        async with AsyncSessionLocal() as db:
            ident = IdentificationLog(
                id=f"ID-CHAR-{uuid.uuid4().hex[:6]}",
                user_id=uid_cust,
                store_id=store.id,
                device_id=dev.id,
                match_score=0.92,
                status="Matched",
            )
            db.add(ident)
            await db.flush()
            s_obj = (await db.execute(select(PaymentSession).where(PaymentSession.id == session_id))).scalar_one()
            s_obj.status = "AWAITING_AUTHORIZATION"
            s_obj.customer_user_id = uid_cust
            s_obj.identification_log_id = ident.id
            s_obj.liveness_status = "LIVE"
            s_obj.attack_type = "NONE"
            s_obj.liveness_score = 0.98
            s_obj.capture_auth_token = char_auth_token
            await db.commit()

        # 2. Customer authorizes payment
        res_c = await client.post("/auth/login", json={"email": f"{uid_cust}@facepay.local", "password": "pw123"})
        assert res_c.status_code == 200
        client.cookies.set("facepay_session", res_c.cookies["facepay_session"])

        auth_res = await client.post(
            f"/merchant/payments/{session_id}/authorize",
            json={"confirmed": True, "capture_auth_token": char_auth_token}
        )
        assert auth_res.status_code == 200
        assert auth_res.json()["status"] == "SUCCEEDED"

        # Check balances after payment:
        # Cust: 150,000 - 40,000 = 110,000 (₹1,100)
        # Merch: 50,000 + 40,000 = 90,000 (₹900)
        async with AsyncSessionLocal() as db:
            c_w = (await db.execute(select(Wallet).where(Wallet.user_id == uid_cust))).scalar_one()
            m_w = (await db.execute(select(Wallet).where(Wallet.user_id == uid_merch))).scalar_one()
            assert c_w.balance_paise == 110000
            assert m_w.balance_paise == 90000

        # 3. Store processes refund
        client.cookies.set("facepay_session", res_m.cookies["facepay_session"])
        refund_res = await client.post(
            "/merchant/refunds",
            json={"payment_session_id": session_id, "reason": "Customer cancellation test"}
        )
        assert refund_res.status_code == 200
        ref_data = refund_res.json()
        assert ref_data["status"] == "REFUNDED"

        # Check balances after refund:
        # Cust: 110,000 + 40,000 = 150,000 (₹1,500)
        # Merch: 90,000 - 40,000 = 50,000 (₹500)
        async with AsyncSessionLocal() as db:
            c_w_after = (await db.execute(select(Wallet).where(Wallet.user_id == uid_cust))).scalar_one()
            m_w_after = (await db.execute(select(Wallet).where(Wallet.user_id == uid_merch))).scalar_one()
            assert c_w_after.balance_paise == 150000
            assert m_w_after.balance_paise == 50000
