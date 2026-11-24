import pytest
from starlette.testclient import TestClient
from backend.app.main import app

client = TestClient(app)

def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"

def test_auth_login_and_session():
    # Login as user
    login_res = client.post("/auth/login", json={
        "email": "user@palmpass.local",
        "password": "user123"
    })
    assert login_res.status_code == 200, login_res.text
    data = login_res.json()
    assert data["email"] == "user@palmpass.local"
    assert data["role"] == "user"
    assert "palmpass_session" in client.cookies

    # Check session
    sess_res = client.get("/auth/session")
    assert sess_res.status_code == 200
    assert sess_res.json()["name"] == "Prajval Injar"

def test_wallet_balance_and_topup():
    # Login
    client.post("/auth/login", json={
        "email": "user@palmpass.local",
        "password": "user123"
    })

    # Get balance
    bal_res = client.get("/wallet")
    assert bal_res.status_code == 200
    initial_balance = bal_res.json()["balance_paise"]
    assert initial_balance >= 0

    # Top-up ₹500 (50,000 paise)
    topup_res = client.post("/wallet/topups", json={
        "amount_paise": 50000
    })
    assert topup_res.status_code == 200, topup_res.text
    assert topup_res.json()["amount_paise"] == 50000

    # Verify updated balance
    updated_bal = client.get("/wallet").json()["balance_paise"]
    assert updated_bal == initial_balance + 50000

def test_merchant_payment_flow():
    # 1. Login as Store Owner
    store_login = client.post("/auth/login", json={
        "email": "store@palmpass.local",
        "password": "store123"
    })
    assert store_login.status_code == 200

    # 2. Create Payment Request for ₹250 (25,000 paise)
    pay_res = client.post("/merchant/payments", json={
        "amount_paise": 25000,
        "device_id": "DEV-101"
    })
    assert pay_res.status_code == 200, pay_res.text
    session_id = pay_res.json()["id"]
    assert pay_res.json()["status"] == "AWAITING_SCAN"

    # 3. Simulate Palm Scan Identification
    # Provide a sample base64 payload
    import numpy as np, cv2, base64
    dummy = np.ones((224, 224, 3), dtype=np.uint8) * 180
    _, buf = cv2.imencode(".jpg", dummy)
    b64_img = "data:image/jpeg;base64," + base64.b64encode(buf).decode()

    scan_res = client.post(f"/merchant/payments/{session_id}/scan", json={
        "capture": {
            "source": "browser-rgb",
            "image": b64_img,
            "sampleId": "SAMPLE-TEST-001"
        }
    })
    assert scan_res.status_code == 200
    # In test DB with dummy palm, it may be Unknown or Matched
    scan_data = scan_res.json()
    assert "status" in scan_data

def test_admin_directory_records():
    # Login as Admin
    client.post("/auth/login", json={
        "email": "admin@palmpass.local",
        "password": "admin123"
    })

    # Query users
    users_res = client.get("/records/users?page=1&size=10")
    assert users_res.status_code == 200
    assert users_res.json()["total"] >= 1

    # Query stores
    stores_res = client.get("/records/stores")
    assert stores_res.status_code == 200
    assert stores_res.json()["total"] >= 1

    # Query dashboard
    dash_res = client.get("/dashboard?days=7")
    assert dash_res.status_code == 200
    assert "checks" in dash_res.json()
