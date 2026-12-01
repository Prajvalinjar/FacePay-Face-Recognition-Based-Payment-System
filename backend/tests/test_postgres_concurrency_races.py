import asyncio
import base64
import os
import uuid
from datetime import datetime, timedelta, timezone

import cv2
import numpy as np
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.app.api.v1.endpoints.merchant import _is_postgres
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_password
from backend.app.db.models import (
    BiometricConsentRecord,
    BiometricTemplate,
    Device,
    LedgerEntry,
    LedgerTransaction,
    POSInvoice,
    PaymentSession,
    Receipt,
    Store,
    User,
    Wallet,
)
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app
from backend.app.ml.adapter import ml_adapter

IS_ISOLATED_PG = bool(os.environ.get("FACEPAY_ISOLATED_PG_TEST_URL", "").strip())


def _dummy_b64(seed: int = 202) -> str:
    rng = np.random.default_rng(seed)
    img = rng.integers(45, 220, (128, 128, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode("ascii")


async def _seed_pg_env(sfx: str, *, customer_balance_paise: int = 50_000):
    async with AsyncSessionLocal() as db:
        m = User(
            id=f"PG-M-{sfx}",
            name="PG DemoMart Merchant",
            email=f"pgm.{sfx}@facepay.local",
            password_hash=hash_password("MerchantPg#2026"),
            role="store",
            status="active",
        )
        c = User(
            id=f"PG-C-{sfx}",
            name="PG Customer",
            email=f"pgc.{sfx}@facepay.local",
            password_hash=hash_password("CustomerPg#2026"),
            role="user",
            status="active",
            email_verified=True,
            phone_verified=True,
            payment_eligible=True,
            express_checkout_enabled=True,
        )
        store = Store(id=f"PG-S-{sfx}", name="DemoMart PG Store", owner_id=m.id, status="active")
        dev = Device(id=f"PG-D-{sfx}", store_id=store.id, name="PG Counter 1", status="active")
        mw = Wallet(id=f"PG-WM-{sfx}", user_id=m.id, balance_paise=0, wallet_type="merchant", status="active")
        cw = Wallet(
            id=f"PG-WC-{sfx}",
            user_id=c.id,
            balance_paise=customer_balance_paise,
            wallet_type="customer",
            status="active",
        )
        tpl = BiometricTemplate(
            id=f"PG-T-{sfx}",
            user_id=c.id,
            modality="face",
            template_data="pg-test-enc",
            version=1,
            status="Active",
            model_version="insightface_buffalo_s_mbf_v1",
            preprocessing_version="insightface_5pt_align_112_v1",
        )
        consent = BiometricConsentRecord(
            user_id=c.id,
            consent_given=True,
            consent_version="facepay_express_v1.0",
            privacy_notice_version="facepay_privacy_v1.0",
            purpose="facepay_express_opt_in",
            client_channel="user_preferences",
        )
        db.add_all([m, c, store, dev, mw, cw, tpl, consent])
        await db.commit()
    return {
        "m_id": m.id,
        "m_email": m.email,
        "c_id": c.id,
        "c_email": c.email,
        "store_id": store.id,
        "dev_id": dev.id,
        "mw_id": mw.id,
        "cw_id": cw.id,
    }


@pytest.mark.skipif(not IS_ISOLATED_PG, reason="Isolated local PostgreSQL server (FACEPAY_ISOLATED_PG_TEST_URL) not active")
@pytest.mark.anyio
async def test_postgres_concurrency_races_and_constraints(monkeypatch):
    """
    Executes true asyncpg PostgreSQL concurrency races using SELECT ... FOR UPDATE on
    payment_sessions and deterministic sorted wallets.id ASC row locking:
    1. Simultaneous double confirmation (4 concurrent /authorize calls on same session).
    2. Concurrent overspending across 3 competing AWAITING_AUTHORIZATION sessions against ₹500 wallet.
    3. Repeated simultaneous confirmation-vs-cancellation races.
    4. Concurrent double-refund race + PostgreSQL CheckConstraint enforcement (balance >= 0).
    """
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_pg_env(sfx, customer_balance_paise=50_000)

    async with AsyncSessionLocal() as db:
        assert _is_postgres(db) is True

        # Verify PostgreSQL CheckConstraint (check_positive_balance) blocks negative wallet balance at DB layer
        neg_user = User(
            id=f"PG-NEGU-{sfx}",
            name="Neg Balance Guard",
            email=f"neg.{sfx}@facepay.local",
            password_hash=hash_password("GuardPg#2026"),
            role="user",
            status="active",
        )
        db.add(neg_user)
        await db.commit()
        try:
            db.add(
                Wallet(
                    id=f"PG-NEG-{sfx}",
                    user_id=neg_user.id,
                    balance_paise=-10,
                    wallet_type="customer",
                    status="active",
                )
            )
            await db.commit()
            raise AssertionError("Expected PostgreSQL CheckConstraint failure for negative wallet")
        except IntegrityError as exc:
            assert "check_positive_balance" in str(exc).lower()
            await db.rollback()

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c_id"],
            "matched_username": "PG Customer",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
        },
    )
    monkeypatch.setattr(
        ml_adapter,
        "verify_express_consent_sequence",
        lambda **_kw: {
            "verified": True,
            "status": "CONSENT_VERIFIED",
            "similarity_min": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "metrics": {},
        },
    )

    transport = ASGITransport(app=app)
    async with (
        AsyncClient(transport=transport, base_url="http://test") as m_client,
        AsyncClient(transport=transport, base_url="http://test") as c1,
        AsyncClient(transport=transport, base_url="http://test") as c2,
        AsyncClient(transport=transport, base_url="http://test") as c3,
        AsyncClient(transport=transport, base_url="http://test") as c4,
    ):
        assert (await m_client.post("/auth/login", json={"email": env["m_email"], "password": "MerchantPg#2026"})).status_code == 200
        for cli in (c1, c2, c3, c4):
            assert (await cli.post("/auth/login", json={"email": env["c_email"], "password": "CustomerPg#2026"})).status_code == 200

        async def _verify_pg_liveness(scan_body: dict, tag: str) -> None:
            v_res = await m_client.post(
                f"/merchant/payments/{scan_body['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": scan_body["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _dummy_b64(101 + abs(hash(tag)) % 900), "source": "browser-rgb", "sampleId": f"{tag}-L1"},
                        {"image": _dummy_b64(102 + abs(hash(tag)) % 900), "source": "browser-rgb", "sampleId": f"{tag}-L2"},
                    ],
                },
            )
            assert v_res.status_code == 200 and v_res.json()["liveness_status"] == "LIVE"

        # ------------------------------------------------------------------
        # 1. Simultaneous Double Confirmation (4 parallel confirms -> 1 winner)
        # ------------------------------------------------------------------
        co = (
            await m_client.post(
                "/merchant/pos/invoices",
                json={"device_id": env["dev_id"], "items": [{"sku": "DM-103", "quantity": 1}]},  # ₹30 = 3,000 paise
            )
        ).json()
        s_dbl = co["payment_session"]["id"]
        inv_dbl = co["invoice"]["id"]
        scan = await m_client.post(
            f"/merchant/payments/{s_dbl}/scan",
            json={"capture": {"image": _dummy_b64(1), "source": "browser-rgb", "sampleId": "PG-D1"}, "challenge_nonce": co["payment_session"]["challenge_nonce"]},
        )
        assert scan.status_code == 200 and scan.json()["status"] == "AWAITING_AUTHORIZATION"
        await _verify_pg_liveness(scan.json(), "DBL")

        tok = (await c1.get(f"/merchant/payments/{s_dbl}/approval-challenge")).json()["capture_auth_token"]
        confirm_results = await asyncio.gather(
            c1.post(f"/merchant/payments/{s_dbl}/authorize", json={"confirmed": True, "capture_auth_token": tok, "expected_amount_paise": 3000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"], "idempotency_key": f"K1-{sfx}"}),
            c2.post(f"/merchant/payments/{s_dbl}/authorize", json={"confirmed": True, "capture_auth_token": tok, "expected_amount_paise": 3000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"], "idempotency_key": f"K2-{sfx}"}),
            c3.post(f"/merchant/payments/{s_dbl}/authorize", json={"confirmed": True, "capture_auth_token": tok, "expected_amount_paise": 3000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"], "idempotency_key": f"K3-{sfx}"}),
            c4.post(f"/merchant/payments/{s_dbl}/authorize", json={"confirmed": True, "capture_auth_token": tok, "expected_amount_paise": 3000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"], "idempotency_key": f"K4-{sfx}"}),
        )
        assert sorted(r.status_code for r in confirm_results) == [200, 409, 409, 409]

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, env["cw_id"])
            mw = await db.get(Wallet, env["mw_id"])
            assert cw.balance_paise == 47_000
            assert mw.balance_paise == 3_000
            assert (await db.get(POSInvoice, inv_dbl)).status == "PAID"
            tx_cnt = (await db.execute(select(func.count(LedgerTransaction.id)).where(LedgerTransaction.payment_session_id == s_dbl))).scalar_one()
            rcp_cnt = (await db.execute(select(func.count(Receipt.id)).where(Receipt.payment_session_id == s_dbl))).scalar_one()
            assert tx_cnt == 1 and rcp_cnt == 1

        # ------------------------------------------------------------------
        # 2. Simultaneous Confirm vs Cancel across 3 iterations
        # ------------------------------------------------------------------
        cust_expected = 47_000
        merch_expected = 3_000
        for idx in range(3):
            ps = (await m_client.post("/merchant/payments", json={"amount_paise": 2_000, "device_id": env["dev_id"]})).json()
            sc_cc = (
                await m_client.post(
                    f"/merchant/payments/{ps['id']}/scan",
                    json={"capture": {"image": _dummy_b64(10 + idx), "source": "browser-rgb", "sampleId": f"PG-CC-{idx}"}, "challenge_nonce": ps["challenge_nonce"]},
                )
            ).json()
            await _verify_pg_liveness(sc_cc, f"CC{idx}")
            tk = (await c1.get(f"/merchant/payments/{ps['id']}/approval-challenge")).json()["capture_auth_token"]
            rc, rx = await asyncio.gather(
                c1.post(f"/merchant/payments/{ps['id']}/authorize", json={"confirmed": True, "capture_auth_token": tk, "expected_amount_paise": 2000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"]}),
                m_client.post(f"/merchant/payments/{ps['id']}/cancel"),
            )
            assert sorted([rc.status_code, rx.status_code]) == [200, 409]
            async with AsyncSessionLocal() as db:
                row = await db.get(PaymentSession, ps["id"])
                if row.status == "SUCCEEDED":
                    cust_expected -= 2_000
                    merch_expected += 2_000
                else:
                    assert row.status == "CANCELLED"
                assert (await db.get(Wallet, env["cw_id"])).balance_paise == cust_expected
                assert (await db.get(Wallet, env["mw_id"])).balance_paise == merch_expected

        # ------------------------------------------------------------------
        # 3. Concurrent Overspending across 3 simultaneous ₹300 sessions
        #    Remaining wallet is between ₹410 and ₹470, so ONLY 1 * ₹300 can succeed!
        # ------------------------------------------------------------------
        competing = []
        for idx in range(3):
            ps = (await m_client.post("/merchant/payments", json={"amount_paise": 30_000, "device_id": env["dev_id"]})).json()
            sc_ov = (
                await m_client.post(
                    f"/merchant/payments/{ps['id']}/scan",
                    json={"capture": {"image": _dummy_b64(30 + idx), "source": "browser-rgb", "sampleId": f"PG-OV-{idx}"}, "challenge_nonce": ps["challenge_nonce"]},
                )
            ).json()
            await _verify_pg_liveness(sc_ov, f"OV{idx}")
            tk = (await c1.get(f"/merchant/payments/{ps['id']}/approval-challenge")).json()["capture_auth_token"]
            competing.append((ps["id"], tk))

        ov_responses = await asyncio.gather(
            c1.post(f"/merchant/payments/{competing[0][0]}/authorize", json={"confirmed": True, "capture_auth_token": competing[0][1], "expected_amount_paise": 30_000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"]}),
            c2.post(f"/merchant/payments/{competing[1][0]}/authorize", json={"confirmed": True, "capture_auth_token": competing[1][1], "expected_amount_paise": 30_000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"]}),
            c3.post(f"/merchant/payments/{competing[2][0]}/authorize", json={"confirmed": True, "capture_auth_token": competing[2][1], "expected_amount_paise": 30_000, "expected_merchant_id": env["m_id"], "expected_store_id": env["store_id"]}),
        )
        assert all(r.status_code == 200 for r in ov_responses)
        ov_statuses = sorted(r.json()["status"] for r in ov_responses)
        assert ov_statuses == ["FAILED", "FAILED", "SUCCEEDED"]
        for r in ov_responses:
            if r.json()["status"] == "FAILED":
                assert "INSUFFICIENT_FUNDS" in (r.json().get("failure_reason") or "")

        async with AsyncSessionLocal() as db:
            cw = await db.get(Wallet, env["cw_id"])
            mw = await db.get(Wallet, env["mw_id"])
            assert cw.balance_paise == cust_expected - 30_000
            assert cw.balance_paise >= 0
            assert mw.balance_paise == merch_expected + 30_000

        # ------------------------------------------------------------------
        # 4. Concurrent Double-Refund race on settled invoice s_dbl (₹30)
        # ------------------------------------------------------------------
        async with AsyncClient(transport=transport, base_url="http://test") as m_dup:
            assert (await m_dup.post("/auth/login", json={"email": env["m_email"], "password": "MerchantPg#2026"})).status_code == 200
            rf1, rf2 = await asyncio.gather(
                m_client.post("/merchant/refunds", json={"payment_session_id": s_dbl, "reason": "PG Race 1"}),
                m_dup.post("/merchant/refunds", json={"payment_session_id": s_dbl, "reason": "PG Race 2"}),
            )
            assert sorted([rf1.status_code, rf2.status_code]) == [200, 409]
            async with AsyncSessionLocal() as db:
                assert (await db.get(Wallet, env["cw_id"])).balance_paise == cust_expected - 27_000
                assert (await db.get(Wallet, env["mw_id"])).balance_paise == merch_expected + 27_000
                # Double-entry invariant across all test transactions in this DB
                all_entries = (await db.execute(select(LedgerEntry))).scalars().all()
                debits = sum(e.amount_paise for e in all_entries if e.entry_type == "debit")
                credits = sum(e.amount_paise for e in all_entries if e.entry_type == "credit")
                assert debits == credits


@pytest.mark.skipif(not IS_ISOLATED_PG, reason="Isolated local PostgreSQL server (FACEPAY_ISOLATED_PG_TEST_URL) not active")
@pytest.mark.anyio
async def test_postgres_express_concurrency_races(monkeypatch):
    """
    Executes true PostgreSQL 18 concurrency races for FacePay Express contactless consent:
    1. Simultaneous double Express `/express-authorize` on same session -> [200, 409], single debit.
    2. Simultaneous Express `/express-authorize` vs Mobile `/authorize` on same session -> [200, 409], single debit.
    3. Concurrent Express overspending race across 2 sessions against ₹400 balance (₹250 each) -> 1 SUCCEEDED, 1 FAILED, zero negative balance.
    """
    rate_limiter.reset()
    sfx = uuid.uuid4().hex[:6]
    env = await _seed_pg_env(sfx, customer_balance_paise=40_000)  # ₹400.00 — Express enabled by default without toggle!

    monkeypatch.setattr(
        ml_adapter,
        "identify",
        lambda **_kw: {
            "status": "MATCH",
            "matched_user_id": env["c_id"],
            "matched_username": "PG Customer",
            "similarity_score": 0.96,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
        },
    )
    monkeypatch.setattr(
        ml_adapter,
        "verify_express_consent_sequence",
        lambda **_kw: {
            "verified": True,
            "status": "CONSENT_VERIFIED",
            "similarity_min": 0.95,
            "liveness_status": "LIVE",
            "liveness_score": 0.99,
            "attack_type": "NONE",
            "metrics": {},
        },
    )

    f0, f1, f2 = _dummy_b64(71), _dummy_b64(72), _dummy_b64(73)
    transport = ASGITransport(app=app)
    async with (
        AsyncClient(transport=transport, base_url="http://test") as m1,
        AsyncClient(transport=transport, base_url="http://test") as m2,
        AsyncClient(transport=transport, base_url="http://test") as c1,
    ):
        assert (await m1.post("/auth/login", json={"email": env["m_email"], "password": "MerchantPg#2026"})).status_code == 200
        assert (await m2.post("/auth/login", json={"email": env["m_email"], "password": "MerchantPg#2026"})).status_code == 200
        assert (await c1.post("/auth/login", json={"email": env["c_email"], "password": "CustomerPg#2026"})).status_code == 200

        # 1. Double concurrent Express confirmation on ₹80 session
        p1 = (await m1.post("/merchant/payments", json={"amount_paise": 8_000, "device_id": env["dev_id"]})).json()
        s1 = (
            await m1.post(
                f"/merchant/payments/{p1['id']}/scan",
                json={"capture": {"image": f0, "source": "browser-rgb", "sampleId": "PGE1"}, "challenge_nonce": p1["challenge_nonce"]},
            )
        ).json()
        exp_payload = {
            "express_challenge_nonce": s1["express_challenge_nonce"],
            "expected_amount_paise": 8_000,
            "expected_merchant_id": env["m_id"],
            "expected_store_id": env["store_id"],
            "captures": [
                {"image": f1, "source": "browser-rgb", "sampleId": "PGE-A"},
                {"image": f2, "source": "browser-rgb", "sampleId": "PGE-B"},
            ],
        }
        er1, er2 = await asyncio.gather(
            m1.post(f"/merchant/payments/{p1['id']}/express-authorize", json=exp_payload),
            m2.post(f"/merchant/payments/{p1['id']}/express-authorize", json=exp_payload),
        )
        assert sorted([er1.status_code, er2.status_code]) == [200, 409]
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, env["cw_id"])).balance_paise == 32_000
            assert (await db.get(Wallet, env["mw_id"])).balance_paise == 8_000

        # 2. Simultaneous Express vs Mobile Approval race on ₹70 session
        p2 = (await m1.post("/merchant/payments", json={"amount_paise": 7_000, "device_id": env["dev_id"]})).json()
        s2 = (
            await m1.post(
                f"/merchant/payments/{p2['id']}/scan",
                json={"capture": {"image": f0, "source": "browser-rgb", "sampleId": "PGE2"}, "challenge_nonce": p2["challenge_nonce"]},
            )
        ).json()
        # Complete active liveness first so mobile challenge unlocks cleanly before racing Express vs Mobile
        v2 = (
            await m1.post(
                f"/merchant/payments/{p2['id']}/verify-liveness",
                json={
                    "liveness_challenge_nonce": s2["liveness_challenge_nonce"],
                    "captures": [
                        {"image": _dummy_b64(174), "source": "browser-rgb", "sampleId": "PM-LV1"},
                        {"image": _dummy_b64(175), "source": "browser-rgb", "sampleId": "PM-LV2"},
                    ],
                },
            )
        ).json()
        assert v2["liveness_status"] == "LIVE" and v2["express_challenge_nonce"]
        mob_tok = (await c1.get(f"/merchant/payments/{p2['id']}/approval-challenge")).json()["capture_auth_token"]
        rex, rmob = await asyncio.gather(
            m1.post(
                f"/merchant/payments/{p2['id']}/express-authorize",
                json={
                    "express_challenge_nonce": v2["express_challenge_nonce"],
                    "captures": [
                        {"image": f1, "source": "browser-rgb", "sampleId": "PM-A"},
                        {"image": f2, "source": "browser-rgb", "sampleId": "PM-B"},
                    ],
                },
            ),
            c1.post(
                f"/merchant/payments/{p2['id']}/authorize",
                json={"confirmed": True, "capture_auth_token": mob_tok},
            ),
        )
        assert sorted([rex.status_code, rmob.status_code]) == [200, 409]
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, env["cw_id"])).balance_paise == 25_000
            assert (await db.get(Wallet, env["mw_id"])).balance_paise == 15_000

        # 3. Concurrent Express overspending race: two ₹200 sessions vs ₹250 balance -> 1 SUCCEEDED, 1 FAILED
        pa = (await m1.post("/merchant/payments", json={"amount_paise": 20_000, "device_id": env["dev_id"]})).json()
        pb = (await m1.post("/merchant/payments", json={"amount_paise": 20_000, "device_id": env["dev_id"]})).json()
        sa = (
            await m1.post(
                f"/merchant/payments/{pa['id']}/scan",
                json={"capture": {"image": f0, "source": "browser-rgb", "sampleId": "POVA"}, "challenge_nonce": pa["challenge_nonce"]},
            )
        ).json()
        sb = (
            await m1.post(
                f"/merchant/payments/{pb['id']}/scan",
                json={"capture": {"image": f0, "source": "browser-rgb", "sampleId": "POVB"}, "challenge_nonce": pb["challenge_nonce"]},
            )
        ).json()
        roa, rob = await asyncio.gather(
            m1.post(
                f"/merchant/payments/{pa['id']}/express-authorize",
                json={"express_challenge_nonce": sa["express_challenge_nonce"], "captures": [{"image": f1, "source": "browser-rgb", "sampleId": "O1"}, {"image": f2, "source": "browser-rgb", "sampleId": "O2"}]},
            ),
            m2.post(
                f"/merchant/payments/{pb['id']}/express-authorize",
                json={"express_challenge_nonce": sb["express_challenge_nonce"], "captures": [{"image": f1, "source": "browser-rgb", "sampleId": "O3"}, {"image": f2, "source": "browser-rgb", "sampleId": "O4"}]},
            ),
        )
        assert sorted([roa.json()["status"], rob.json()["status"]]) == ["FAILED", "SUCCEEDED"]
        async with AsyncSessionLocal() as db:
            assert (await db.get(Wallet, env["cw_id"])).balance_paise == 5_000
            assert (await db.get(Wallet, env["mw_id"])).balance_paise == 35_000
            all_entries = (await db.execute(select(LedgerEntry))).scalars().all()
            assert sum(e.amount_paise for e in all_entries if e.entry_type == "debit") == sum(
                e.amount_paise for e in all_entries if e.entry_type == "credit"
            )
