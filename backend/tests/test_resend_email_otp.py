import logging
import re
from datetime import datetime, timezone
import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.config import Settings, settings
from backend.app.core.security import hash_otp_code
from backend.app.db.models.audit import AuditLog
from backend.app.db.models.user import User
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


_ORIG_ASYNC_CLIENT_POST = httpx.AsyncClient.post


def _make_fake_post(status_code: int = 200, json_payload: dict | None = None, exc: Exception | None = None):
    captured: list[dict] = []

    async def _fake_post(self, url, *, json=None, headers=None, **kwargs):
        url_str = str(url)
        if "api.resend.com" not in url_str:
            return await _ORIG_ASYNC_CLIENT_POST(self, url, json=json, headers=headers, **kwargs)
        captured.append({"url": url_str, "json": json, "headers": headers})
        if exc is not None:
            raise exc
        return httpx.Response(
            status_code=status_code,
            json=json_payload if json_payload is not None else {},
            request=httpx.Request("POST", url_str),
        )

    return _fake_post, captured


async def _register_and_login(client: AsyncClient, email: str, password: str = "VerifyPass#2026") -> str:
    reg = await client.post(
        "/auth/register",
        json={
            "name": "Staging Verifier",
            "email": email,
            "password": password,
            "role": "user",
        },
    )
    assert reg.status_code in (200, 201), reg.text
    login = await client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200, login.text
    return login.json()["id"]


@pytest.mark.anyio
async def test_resend_sends_otp_email_and_verifies_without_leaking_otp_or_api_key(monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    api_key = "re_test_secret_api_key_999888"
    from_email = "FacePay Staging <noreply@staging.facepay.in>"

    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "resend")
    monkeypatch.setattr(settings, "RESEND_API_KEY", api_key)
    monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", from_email)
    monkeypatch.setattr(settings, "RESEND_API_BASE_URL", "https://api.resend.com")

    fake_post, captured = _make_fake_post(200, {"id": "re_msg_123456"})
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        user_id = await _register_and_login(client, "resend.happy@facepay.test")

        res = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["sent"] is True
        assert body["channel"] == "email"
        assert body["expires_in_seconds"] == 600
        assert body.get("dev_otp_preview") is None

        # Verify Resend payload and headers
        assert len(captured) == 1
        req_sent = captured[0]
        assert req_sent["url"] == "https://api.resend.com/emails"
        assert req_sent["headers"]["Authorization"] == f"Bearer {api_key}"
        assert req_sent["json"]["from"] == from_email
        assert req_sent["json"]["to"] == ["resend.happy@facepay.test"]
        assert "FacePay" in req_sent["json"]["subject"]

        m = re.search(r"\b(\d{6})\b", req_sent["json"]["text"])
        assert m is not None
        otp = m.group(1)
        assert otp in req_sent["json"]["html"]
        assert otp not in res.text
        assert api_key not in res.text

        # Logs and audit trail must never expose OTP or Resend API key
        assert otp not in caplog.text
        assert api_key not in caplog.text

        async with AsyncSessionLocal() as db:
            user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
            assert user.verification_code_hash == hash_otp_code(otp, user_id)
            assert user.verification_code_expires_at is not None
            exp = user.verification_code_expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            delta_s = (exp - datetime.now(timezone.utc)).total_seconds()
            assert 540 <= delta_s <= 605

            audit = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.actor_id == user_id,
                        AuditLog.action == "verification.otp_issued",
                    )
                )
            ).scalar_one()
            assert audit.details["provider"] == "resend"
            assert audit.details["message_id"] == "re_msg_123456"
            assert otp not in str(audit.details)

        # Verify contact rejects wrong code and accepts actual Resend OTP
        bad = await client.post("/auth/verify-contact", json={"channel": "email", "code": "000000" if otp != "000000" else "111111"})
        assert bad.status_code == 400

        ok = await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})
        assert ok.status_code == 200, ok.text
        assert ok.json()["email_verified"] is True


@pytest.mark.anyio
async def test_resend_rejection_returns_delivery_error_without_claiming_sent(monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    api_key = "re_test_secret_api_key_reject"

    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "resend")
    monkeypatch.setattr(settings, "RESEND_API_KEY", api_key)
    monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "noreply@staging.facepay.in")

    fake_post, _ = _make_fake_post(
        422,
        {"statusCode": 422, "message": f"Domain not verified for key {api_key}"},
    )
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        user_id = await _register_and_login(client, "resend.reject@facepay.test")

        res = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res.status_code == 502
        assert "sent" not in res.json()
        assert api_key not in res.text
        assert api_key not in caplog.text

        async with AsyncSessionLocal() as db:
            user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
            assert user.verification_code_hash is None
            assert user.verification_code_expires_at is None
            failed_audit = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.actor_id == user_id,
                        AuditLog.action == "verification.otp_delivery_failed",
                    )
                )
            ).scalar_one()
            assert failed_audit.details["channel"] == "email"


@pytest.mark.anyio
async def test_resend_timeout_and_missing_config_fail_closed(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "resend")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _register_and_login(client, "resend.config@facepay.test")

        # 1. Missing RESEND_API_KEY in staging fails closed
        monkeypatch.setattr(settings, "RESEND_API_KEY", "")
        monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "")
        res_no_key = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res_no_key.status_code == 503

        # 2. Missing RESEND_FROM_EMAIL fails closed before HTTP call
        monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test_key_only")
        monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "")
        res_no_sender = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res_no_sender.status_code == 503

        # 3. Network timeout returns 504 without claiming sent
        monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "noreply@staging.facepay.in")
        timeout_post, _ = _make_fake_post(exc=httpx.ReadTimeout("timed out"))
        monkeypatch.setattr(httpx.AsyncClient, "post", timeout_post)
        res_timeout = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res_timeout.status_code == 504


@pytest.mark.anyio
async def test_phone_verification_unchanged_when_resend_configured(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", True)
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_test_active_key")
    monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "noreply@staging.facepay.in")

    fake_post, captured = _make_fake_post(200, {"id": "should_not_be_called"})
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _register_and_login(client, "phone.unchanged@facepay.test")

        # Without phone on file -> 400
        no_phone = await client.post("/auth/send-verification", json={"channel": "phone"})
        assert no_phone.status_code == 400
        assert captured == []

        # Set phone number on profile and send phone OTP
        prof = await client.patch("/auth/profile", json={"phone": "+919876543210"})
        assert prof.status_code == 200

        send_phone = await client.post("/auth/send-verification", json={"channel": "phone"})
        assert send_phone.status_code == 200
        assert captured == []
        otp = send_phone.json()["dev_otp_preview"]
        assert otp and len(otp) == 6

        verify = await client.post("/auth/verify-contact", json={"channel": "phone", "code": otp})
        assert verify.status_code == 200
        assert verify.json()["phone_verified"] is True


def test_staging_defaults_do_not_expose_dev_otp(monkeypatch):
    monkeypatch.setenv("FACEPAY_ENV", "staging")
    monkeypatch.delenv("EXPOSE_DEV_OTP", raising=False)
    staging_settings = Settings()
    assert staging_settings.EXPOSE_DEV_OTP is False
