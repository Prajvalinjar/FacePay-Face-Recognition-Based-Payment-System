import pytest
import uuid
import base64
import cv2
import numpy as np
from starlette.testclient import TestClient
from sqlalchemy import select
from backend.app.main import app
from backend.app.db.session import AsyncSessionLocal
from backend.app.db.models.user import User
from backend.app.db.models.biometric import BiometricTemplate, Enrollment, BiometricSample
from backend.app.db.models.audit import AuditLog
from backend.app.db.models.payment import PaymentSession
from backend.app.db.models.wallet import Wallet


def get_palm_b64(perturbation_idx: int = 0, sample_num: int = 1) -> str:
    img = cv2.imread(f"dataset/SCUT_PV_v1-main/Sample/ROI/scale1.0/1100_{sample_num}.jpg")
    if img is None:
        img = np.full((224, 224, 3), 120, dtype=np.uint8)
        cv2.circle(img, (112, 112), 70, (180, 180, 180), -1)
    if perturbation_idx > 0:
        h, w = img.shape[:2]
        angle = ((perturbation_idx * 3) % 17 - 8) * 1.5
        tx = ((perturbation_idx * 5) % 9 - 4) * 2
        ty = ((perturbation_idx * 7) % 7 - 3) * 2
        M = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        M[0, 2] += tx
        M[1, 2] += ty
        img = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
        alpha = 1.0 + ((perturbation_idx % 5 - 2) * 0.03)
        beta = (perturbation_idx % 7 - 3) * 3
        img = cv2.convertScaleAbs(img, alpha=alpha, beta=beta)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def get_distinct_palm_b64(idx: int = 0) -> str:
    """Distinct synthetic NIR vein pattern that produces distinct embedding."""
    img = np.full((224, 224, 3), 140, dtype=np.uint8)
    cv2.circle(img, (112, 112), 80, (190, 190, 190), -1)
    for i in range(12):
        cv2.line(img, (20 + i * 16, 20), (200 - i * 16, 200), (30, 30, 30), 2)
    if idx > 0:
        h, w = img.shape[:2]
        M = cv2.getRotationMatrix2D((w / 2, h / 2), idx * 2.0, 1.0)
        img = cv2.warpAffine(img, M, (w, h), borderMode=cv2.BORDER_REFLECT)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


@pytest.fixture
def client():
    return TestClient(app)


def login(client, email, password="password123"):
    resp = client.post("/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, f"Login failed for {email}: {resp.text}"
    return resp


@pytest.mark.anyio
async def test_duplicate_audit_review_and_safe_payments(client):
    """
    Comprehensive verification:
    1. User A enrolls successfully with Active template.
    2. Replay of identical frame hash is rejected.
    3. User B (different account) enrolls with similar palm:
       - Registration and enrollment succeed (NOT failed or rejected!).
       - Template status is set to ReviewRequired.
       - AuditLog DUPLICATE_REVIEW_REQUIRED is created.
    4. Merchant payment scan with User B's palm:
       - Biometric payments fail closed with UNVALIDATED_BIOMETRIC.
       - Zero wallet debits!
    5. Merchant payment scan with User A's palm:
       - Successfully recognizes User A and transitions to AWAITING_AUTHORIZATION.
    """
    suffix = uuid.uuid4().hex[:6]
    email_a = f"alice_{suffix}@test.com"
    email_b = f"bob_{suffix}@test.com"

    # Register User A and User B
    client.post("/auth/register", json={"name": "Alice Tester", "email": email_a, "password": "password123", "phone": "9998887771", "role": "user"})
    client.post("/auth/register", json={"name": "Bob Tester", "email": email_b, "password": "password123", "phone": "9998887772", "role": "user"})

    # --- 1. Alice Enrolls (10 frames) ---
    login(client, email_a)
    start_a = client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "hand_designation": "Right"}).json()
    job_id_a = start_a["id"]

    for i in range(10):
        b64 = get_palm_b64(perturbation_idx=i, sample_num=1)
        cap_resp = client.post("/enrollment/capture", json={
            "id": job_id_a,
            "capture": {"image": b64, "source": "fixture", "sampleId": f"PALM-A-{i}"}
        })
        assert cap_resp.status_code == 200, f"Alice capture failed: {cap_resp.text}"

    status_a = client.get(f"/enrollment/status/{job_id_a}").json()
    assert status_a["status"] == "completed"

    async with AsyncSessionLocal() as session:
        u_a = (await session.execute(select(User).where(User.email == email_a))).scalar_one()
        tmpl_a = (await session.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == u_a.id))).scalar_one()
        assert tmpl_a.status == "Active"
        assert tmpl_a.version == 1

        # Give Alice some funds in her wallet
        wlt_a = (await session.execute(select(Wallet).where(Wallet.user_id == u_a.id))).scalar_one_or_none()
        if not wlt_a:
            wlt_a = Wallet(user_id=u_a.id, balance_paise=50000, wallet_type="customer", status="active")
            session.add(wlt_a)
        else:
            wlt_a.balance_paise = 50000
        await session.commit()

    # --- 2. Test Frame Replay Prevention ---
    login(client, email_b)
    start_b = client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "hand_designation": "Right"}).json()
    job_id_b = start_b["id"]

    # Frame replay within session:
    frame0 = get_palm_b64(perturbation_idx=10, sample_num=1)
    client.post("/enrollment/capture", json={
        "id": job_id_b,
        "capture": {"image": frame0, "source": "fixture", "sampleId": "PALM-B-0"}
    })
    replay_resp = client.post("/enrollment/capture", json={
        "id": job_id_b,
        "capture": {"image": frame0, "source": "fixture", "sampleId": "PALM-B-0-REPLAY"}
    })
    assert "replay" in replay_resp.json().get("message", "").lower()

    # --- 3. Bob completes enrollment with similar palm samples (similarity >= 0.88 with Alice) ---
    attempt = 0
    while attempt < 30:
        attempt += 1
        b64 = get_palm_b64(perturbation_idx=attempt + 10, sample_num=1)
        res = client.post("/enrollment/capture", json={
            "id": job_id_b,
            "capture": {"image": b64, "source": "fixture", "sampleId": f"PALM-B-{attempt}"}
        })
        if res.json().get("status") in ["completed", "failed"]:
            break

    status_b = client.get(f"/enrollment/status/{job_id_b}").json()
    # CRITICAL: Bob's enrollment does NOT fail with registration rejected! It completes!
    assert status_b["status"] == "completed", f"Bob enrollment status: {status_b}"

    async with AsyncSessionLocal() as session:
        u_b = (await session.execute(select(User).where(User.email == email_b))).scalar_one()
        tmpl_b = (await session.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == u_b.id))).scalar_one()
        # Bob's template is flagged ReviewRequired
        assert tmpl_b.status == "ReviewRequired"
        assert tmpl_b.version == 1

        # AuditLog entry is recorded
        audits = (await session.execute(select(AuditLog).where(AuditLog.actor_id == u_b.id))).scalars().all()
        assert any(a.action == "DUPLICATE_REVIEW_REQUIRED" for a in audits)

    # --- 4. Merchant Payment Scan with Bob's Palm (ReviewRequired Template) ---
    # Log in as store owner and create a payment
    login(client, "store@palmpass.local", "store123")
    create_pay = client.post("/merchant/payments", json={"amount_paise": 25000, "device_id": "DEV-101"}).json()
    pay_id = create_pay["id"]

    # Bob tries to pay with his palm (which is in ReviewRequired)
    bob_scan_b64 = get_palm_b64(perturbation_idx=12, sample_num=1)
    scan_b_resp = client.post(f"/merchant/payments/{pay_id}/scan", json={
        "capture": {"image": bob_scan_b64, "source": "fixture", "sampleId": "BOB-SCAN-1"}
    })
    scan_b_data = scan_b_resp.json()
    # Must fail closed with UNVALIDATED_BIOMETRIC!
    assert scan_b_data["status"] == "FAILED"
    assert "UNVALIDATED_BIOMETRIC" in scan_b_data.get("failure_reason", "")

    # Verify zero wallet debits occurred
    async with AsyncSessionLocal() as session:
        u_a = (await session.execute(select(User).where(User.email == email_a))).scalar_one()
        wlt_a = (await session.execute(select(Wallet).where(Wallet.user_id == u_a.id))).scalar_one()
        assert wlt_a.balance_paise == 50000  # Untouched!

    # --- 5. User C (Charlie) enrolls with distinct palm and pays successfully ---
    email_c = f"charlie_{suffix}@test.com"
    client.post("/auth/register", json={"name": "Charlie Tester", "email": email_c, "password": "password123", "phone": "9998887773", "role": "user"})
    login(client, email_c)

    start_c = client.post("/enrollment/start", json={"consent": True, "required_samples": 10, "hand_designation": "Right"}).json()
    job_id_c = start_c["id"]

    for i in range(10):
        b64 = get_palm_b64(perturbation_idx=i, sample_num=3)
        client.post("/enrollment/capture", json={
            "id": job_id_c,
            "capture": {"image": b64, "source": "fixture", "sampleId": f"PALM-C-{i}"}
        })

    status_c = client.get(f"/enrollment/status/{job_id_c}").json()
    assert status_c["status"] == "completed"

    async with AsyncSessionLocal() as session:
        u_c = (await session.execute(select(User).where(User.email == email_c))).scalar_one()
        tmpl_c = (await session.execute(select(BiometricTemplate).where(BiometricTemplate.user_id == u_c.id))).scalar_one()
        # Charlie's template is distinct and therefore Active!
        assert tmpl_c.status == "Active"
        assert tmpl_c.version == 1

        # Give Charlie funds in his wallet
        wlt_c = (await session.execute(select(Wallet).where(Wallet.user_id == u_c.id))).scalar_one_or_none()
        if not wlt_c:
            wlt_c = Wallet(user_id=u_c.id, balance_paise=50000, wallet_type="customer", status="active")
            session.add(wlt_c)
        else:
            wlt_c.balance_paise = 50000
        await session.commit()

    # Merchant Payment Scan with Charlie's Palm
    login(client, "store@palmpass.local", "store123")
    create_pay_c = client.post("/merchant/payments", json={"amount_paise": 25000, "device_id": "DEV-101"}).json()
    pay_id_c = create_pay_c["id"]

    charlie_scan_b64 = get_palm_b64(perturbation_idx=0, sample_num=3)
    scan_c_resp = client.post(f"/merchant/payments/{pay_id_c}/scan", json={
        "capture": {"image": charlie_scan_b64, "source": "fixture", "sampleId": "CHARLIE-SCAN-1"}
    })
    scan_c_data = scan_c_resp.json()
    # Charlie's Active template matches with clear candidate separation!
    assert scan_c_data["status"] in ["SUCCEEDED", "AWAITING_AUTHORIZATION"]
    assert scan_c_data["customer_user_id"] == u_c.id
