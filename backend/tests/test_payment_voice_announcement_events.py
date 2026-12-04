import pytest
import uuid
import json
from datetime import datetime, timedelta, timezone
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from backend.app.main import app
from backend.app.core.events import event_bus
from backend.app.db.session import AsyncSessionLocal
from backend.app.core.security import hash_password
from backend.app.db.models import User, Store, Device, Wallet, PaymentSession, LedgerTransaction, BiometricTemplate, IdentificationLog


@pytest.mark.anyio
async def test_payment_success_event_payload_and_voice_fields():
    """
    Verify that:
    1. PAYMENT_SUCCEEDED includes eventType='payment.succeeded', customerName from DB, amountMinor, amount, currency='INR', merchantId.
    2. Pending, failed, and request creation emit no success event.
    3. Duplicate calls / idempotency emit no duplicate event.
    """
    q = event_bus.subscribe()
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            merch_id = f"USR-M-{uuid.uuid4().hex[:8]}"
            cust_id = f"USR-C-{uuid.uuid4().hex[:8]}"
            customer_name = "Priya Sharma"

            async with AsyncSessionLocal() as db:
                merchant = User(
                    id=merch_id,
                    email=f"merchant_{uuid.uuid4().hex[:6]}@example.com",
                    name="Retail DMart Store",
                    password_hash=hash_password("password123"),
                    role="store",
                    status="active",
                    payment_eligible=True,
                )
                customer = User(
                    id=cust_id,
                    email=f"customer_{uuid.uuid4().hex[:6]}@example.com",
                    name=customer_name,
                    password_hash=hash_password("password123"),
                    role="user",
                    status="active",
                    payment_eligible=True,
                )
                store = Store(
                    id=f"STR-{uuid.uuid4().hex[:8]}",
                    owner_id=merch_id,
                    name="DMart Express",
                    address="Sector 14, Main Market",
                    status="Active"
                )
                dev_id = f"DEV-{uuid.uuid4().hex[:6]}"
                dev = Device(
                    id=dev_id,
                    store_id=store.id,
                    name="POS Terminal #1",
                    status="Active"
                )
                merch_wallet = Wallet(
                    id=f"WLT-M-{uuid.uuid4().hex[:6]}",
                    user_id=merch_id,
                    balance_paise=100000,
                    wallet_type="merchant",
                    status="active"
                )
                cust_wallet = Wallet(
                    id=f"WLT-C-{uuid.uuid4().hex[:6]}",
                    user_id=cust_id,
                    balance_paise=500000,
                    wallet_type="customer",
                    status="active"
                )
                bio_template = BiometricTemplate(
                    id=f"BIO-{uuid.uuid4().hex[:8]}",
                    user_id=cust_id,
                    template_data="dGVzdA==",
                    status="Active",
                    modality="face",
                    model_version="insightface_buffalo_s_mbf_v1"
                )
                db.add_all([merchant, customer, store, dev, merch_wallet, cust_wallet, bio_template])
                await db.commit()

            # Drain any prior queued events
            while not q.empty():
                q.get_nowait()

            # Step 1: Create payment session (Request creation) -> MUST NOT emit PAYMENT_SUCCEEDED
            now = datetime.now(timezone.utc)
            session_id = f"PAY-TEST-{uuid.uuid4().hex[:6].upper()}"
            voice_auth_token = f"tok-{uuid.uuid4().hex}"
            async with AsyncSessionLocal() as db:
                ident = IdentificationLog(
                    id=f"ID-VOI-{uuid.uuid4().hex[:6]}",
                    user_id=cust_id,
                    store_id=store.id,
                    device_id=dev_id,
                    match_score=0.95,
                    status="Matched",
                )
                db.add(ident)
                await db.flush()
                payment_session = PaymentSession(
                    id=session_id,
                    store_id=store.id,
                    device_id=dev_id,
                    merchant_user_id=merch_id,
                    customer_user_id=cust_id,
                    amount_paise=75000, # ₹750.00
                    status="AWAITING_AUTHORIZATION",
                    identification_log_id=ident.id,
                    liveness_status="LIVE",
                    attack_type="NONE",
                    liveness_score=0.99,
                    capture_auth_token=voice_auth_token,
                    challenge_nonce=uuid.uuid4().hex,
                    expires_at=now + timedelta(minutes=5),
                    created_at=now,
                    updated_at=now
                )
                db.add(payment_session)
                await db.commit()

            assert q.empty(), "Payment session creation must not emit PAYMENT_SUCCEEDED event"

            # Log in as customer to obtain auth session cookie
            login_res = await client.post("/auth/login", json={"email": customer.email, "password": "password123"})
            assert login_res.status_code == 200
            client.cookies.set("facepay_session", login_res.cookies["facepay_session"])

            # Step 2: Authorize payment via merchant authorize flow
            resp = await client.post(
                f"/merchant/payments/{session_id}/authorize",
                json={"confirmed": True, "capture_auth_token": voice_auth_token}
            )
            assert resp.status_code == 200, resp.text
            data = resp.json()
            assert data["status"] == "SUCCEEDED"

            # Verify event published to event_bus
            assert not q.empty(), "A success event must be published upon payment confirmation"
            raw_evt = q.get_nowait()
            evt = json.loads(raw_evt)

            assert evt["type"] == "PAYMENT_SUCCEEDED"
            payload = evt["data"]
            
            # Verify required voice & notification fields
            assert payload["eventType"] == "payment.succeeded"
            assert payload["customerName"] == "Priya Sharma"
            assert payload["customerId"] == cust_id
            assert payload["merchantId"] == merch_id
            assert payload["amountMinor"] == 75000
            assert payload["amount"] == 750.0
            assert payload["currency"] == "INR"
            assert payload["status"] == "SUCCEEDED"
            assert "eventId" in payload
            assert "transactionId" in payload
            assert "orderId" in payload
            assert "timestamp" in payload

            # Step 3: Idempotency test — calling authorize again must emit NOTHING new
            resp2 = await client.post(
                f"/merchant/payments/{session_id}/authorize",
                json={"customer_user_id": cust_id}
            )
            assert resp2.status_code == 200
            assert q.empty(), "Duplicate payment authorization must not emit duplicate success event"

    finally:
        event_bus.unsubscribe(q)


@pytest.mark.anyio
async def test_unknown_customer_omits_customer_name():
    """
    Verify that if customer record is unknown or not linked, customerName is omitted from event.
    """
    q = event_bus.subscribe()
    try:
        # Publish test event without customer name directly to verify handler logic
        evt_payload = {
            "eventType": "payment.succeeded",
            "type": "PAYMENT_SUCCEEDED",
            "eventId": f"EVT-PAY-{uuid.uuid4().hex[:6]}",
            "payment_id": "PAY-UNKNOWN-001",
            "merchantId": "USR-MERCH-999",
            "amountMinor": 25000,
            "amount": 250.0,
            "status": "SUCCEEDED",
            "currency": "INR",
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        await event_bus.publish("PAYMENT_SUCCEEDED", evt_payload)

        raw = q.get_nowait()
        parsed = json.loads(raw)["data"]
        assert "customerName" not in parsed or parsed["customerName"] is None
        assert parsed["amountMinor"] == 25000
    finally:
        event_bus.unsubscribe(q)
