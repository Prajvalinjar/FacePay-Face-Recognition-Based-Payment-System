import logging
import re
import smtplib
import socket
import ssl
import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from backend.app.core.config import Settings, settings
from backend.app.core.rate_limit import rate_limiter
from backend.app.core.security import hash_otp_code
from backend.app.db.models.audit import AuditLog
from backend.app.db.models.user import User
from backend.app.db.session import AsyncSessionLocal
from backend.app.main import app


class _FakeSMTPServer:
    def __init__(self, *, host: str, port: int, timeout: float, behavior: str = "ok", app_password_leak: str = ""):
        self.host = host
        self.port = port
        self.timeout = timeout
        self.behavior = behavior
        self.app_password_leak = app_password_leak
        self.events: list[tuple] = []
        self.sent_messages: list = []

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.events.append(("quit",))
        return False

    def ehlo(self):
        self.events.append(("ehlo",))

    def starttls(self, context=None):
        self.events.append(("starttls", isinstance(context, ssl.SSLContext)))

    def login(self, user: str, password: str):
        self.events.append(("login", user, password))
        if self.behavior == "auth_error":
            raise smtplib.SMTPAuthenticationError(535, b"5.7.8 Username and Password not accepted")
        if self.behavior == "os_error_with_secret":
            raise OSError(f"Connection reset using password {self.app_password_leak}")

    def send_message(self, msg):
        self.events.append(("send_message", msg["From"], list(msg.get_all("To", []))))
        if self.behavior == "recipient_refused":
            raise smtplib.SMTPRecipientsRefused({msg["To"]: (550, b"5.1.1 User Unknown")})
        if self.behavior == "refused_dict":
            return {msg["To"]: (550, b"5.1.1 Mailbox unavailable")}
        if self.behavior == "timeout":
            raise socket.timeout("SMTP timed out")
        self.sent_messages.append(msg)
        return {}


async def _register_and_login(client: AsyncClient, email: str, password: str = "GmailPass#2026") -> str:
    reg = await client.post(
        "/auth/register",
        json={
            "name": "Gmail Staging User",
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
async def test_gmail_smtp_tls_port_587_delivery_and_end_to_end_verification(monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    app_password = "abcd efgh ijkl mnop"
    resend_key = "re_should_never_be_called_key"
    smtp_user = "facepay.staging@gmail.com"

    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "gmail_smtp")
    monkeypatch.setattr(settings, "GMAIL_SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setattr(settings, "GMAIL_SMTP_PORT", 587)
    monkeypatch.setattr(settings, "GMAIL_SMTP_USER", smtp_user)
    monkeypatch.setattr(settings, "GMAIL_SMTP_APP_PASSWORD", app_password)
    monkeypatch.setattr(settings, "GMAIL_SMTP_FROM_EMAIL", smtp_user)
    monkeypatch.setattr(settings, "GMAIL_SMTP_FROM_NAME", "FacePay")
    monkeypatch.setattr(settings, "RESEND_API_KEY", resend_key)
    monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "noreply@staging.facepay.in")

    created_servers: list[_FakeSMTPServer] = []

    def _fake_smtp(host="", port=0, timeout=None):
        srv = _FakeSMTPServer(host=host, port=port, timeout=timeout, behavior="ok")
        created_servers.append(srv)
        return srv

    monkeypatch.setattr(smtplib, "SMTP", _fake_smtp)

    # Ensure Resend is NOT invoked when EMAIL_PROVIDER=gmail_smtp
    orig_post = httpx.AsyncClient.post

    async def _guard_resend(self, url, *args, **kwargs):
        if "api.resend.com" in str(url):
            raise AssertionError("Resend API must NOT be called when EMAIL_PROVIDER=gmail_smtp")
        return await orig_post(self, url, *args, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "post", _guard_resend)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        user_id = await _register_and_login(client, "gmail.happy@facepay.test")

        res = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["sent"] is True
        assert body["channel"] == "email"
        assert body["expires_in_seconds"] == 600
        assert body.get("dev_otp_preview") is None

        # Verify Gmail SMTP used TLS on port 587 with Google App Password
        assert len(created_servers) == 1
        srv = created_servers[0]
        assert srv.host == "smtp.gmail.com"
        assert srv.port == 587
        assert ("starttls", True) in srv.events
        assert ("login", smtp_user, app_password) in srv.events
        assert len(srv.sent_messages) == 1

        msg = srv.sent_messages[0]
        assert msg["From"] == f"FacePay <{smtp_user}>"
        assert msg["To"] == "gmail.happy@facepay.test"
        assert "FacePay" in msg["Subject"]

        text_part = msg.get_body(preferencelist=("plain",)).get_content()
        html_part = msg.get_body(preferencelist=("html",)).get_content()
        m = re.search(r"\b(\d{6})\b", text_part)
        assert m is not None
        otp = m.group(1)
        assert otp in html_part

        # Never leak OTP, App Password, or Resend key in HTTP response or logs
        assert otp not in res.text
        assert app_password not in res.text
        assert otp not in caplog.text
        assert app_password not in caplog.text
        assert app_password.replace(" ", "") not in caplog.text
        assert resend_key not in caplog.text

        async with AsyncSessionLocal() as db:
            user = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
            assert user.verification_code_hash == hash_otp_code(otp, user_id)
            audit = (
                await db.execute(
                    select(AuditLog).where(
                        AuditLog.actor_id == user_id,
                        AuditLog.action == "verification.otp_issued",
                    )
                )
            ).scalar_one()
            assert audit.details["provider"] == "gmail_smtp"
            assert otp not in str(audit.details)

        # Verify existing 6-digit OTP verification flow succeeds
        bad = await client.post(
            "/auth/verify-contact",
            json={"channel": "email", "code": "000000" if otp != "000000" else "111111"},
        )
        assert bad.status_code == 400

        ok = await client.post("/auth/verify-contact", json={"channel": "email", "code": otp})
        assert ok.status_code == 200, ok.text
        assert ok.json()["email_verified"] is True


@pytest.mark.anyio
@pytest.mark.parametrize(
    "behavior,expected_status",
    [
        ("auth_error", 502),
        ("recipient_refused", 502),
        ("refused_dict", 502),
        ("os_error_with_secret", 502),
        ("timeout", 504),
    ],
)
async def test_gmail_smtp_failures_never_claim_sent_or_leak_credentials(
    monkeypatch,
    caplog,
    behavior: str,
    expected_status: int,
):
    caplog.set_level(logging.INFO)
    app_password = "super-secret-gmail-app-pw"

    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "gmail_smtp")
    monkeypatch.setattr(settings, "GMAIL_SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setattr(settings, "GMAIL_SMTP_PORT", 587)
    monkeypatch.setattr(settings, "GMAIL_SMTP_USER", "facepay.staging@gmail.com")
    monkeypatch.setattr(settings, "GMAIL_SMTP_APP_PASSWORD", app_password)
    monkeypatch.setattr(settings, "GMAIL_SMTP_FROM_EMAIL", "facepay.staging@gmail.com")

    def _fake_smtp(host="", port=0, timeout=None):
        return _FakeSMTPServer(
            host=host,
            port=port,
            timeout=timeout,
            behavior=behavior,
            app_password_leak=app_password,
        )

    monkeypatch.setattr(smtplib, "SMTP", _fake_smtp)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        user_id = await _register_and_login(client, f"gmail.fail.{behavior}@facepay.test")

        res = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res.status_code == expected_status
        assert "sent" not in res.json()
        assert app_password not in res.text
        assert app_password not in caplog.text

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
            assert failed_audit.details["provider"] == "gmail_smtp"


@pytest.mark.anyio
async def test_gmail_missing_credentials_and_unset_provider_in_staging_fail_closed(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _register_and_login(client, "gmail.misconfig@facepay.test")

        # Even if RESEND_API_KEY is present in staging, Resend is NOT used unless EMAIL_PROVIDER=resend
        monkeypatch.setattr(settings, "RESEND_API_KEY", "re_present_but_not_selected")
        monkeypatch.setattr(settings, "RESEND_FROM_EMAIL", "noreply@staging.facepay.in")
        monkeypatch.setattr(settings, "EMAIL_PROVIDER", "")
        res_unset = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res_unset.status_code == 503

        # Missing Gmail credentials fails closed cleanly
        monkeypatch.setattr(settings, "EMAIL_PROVIDER", "gmail_smtp")
        monkeypatch.setattr(settings, "GMAIL_SMTP_USER", "facepay.staging@gmail.com")
        monkeypatch.setattr(settings, "GMAIL_SMTP_APP_PASSWORD", "")
        res_missing_pw = await client.post("/auth/send-verification", json={"channel": "email"})
        assert res_missing_pw.status_code == 503


@pytest.mark.anyio
async def test_gmail_otp_preserves_rate_limiting(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "staging")
    monkeypatch.setattr(settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "gmail_smtp")
    monkeypatch.setattr(settings, "GMAIL_SMTP_USER", "facepay.staging@gmail.com")
    monkeypatch.setattr(settings, "GMAIL_SMTP_APP_PASSWORD", "app-pw-rate")
    monkeypatch.setattr(settings, "GMAIL_SMTP_FROM_EMAIL", "facepay.staging@gmail.com")
    monkeypatch.setattr(
        smtplib,
        "SMTP",
        lambda host="", port=0, timeout=None: _FakeSMTPServer(host=host, port=port, timeout=timeout),
    )

    rate_limiter.reset()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _register_and_login(client, "gmail.ratelimit@facepay.test")
        for _ in range(10):
            r = await client.post("/auth/send-verification", json={"channel": "email"})
            assert r.status_code == 200
        blocked = await client.post("/auth/send-verification", json={"channel": "email"})
        assert blocked.status_code == 429
    rate_limiter.reset()


def test_gmail_settings_loading_from_env(monkeypatch):
    monkeypatch.setenv("FACEPAY_ENV", "staging")
    monkeypatch.delenv("EXPOSE_DEV_OTP", raising=False)
    monkeypatch.setenv("EMAIL_PROVIDER", "gmail_smtp")
    monkeypatch.setenv("GMAIL_SMTP_USER", "alerts@gmail.com")
    monkeypatch.setenv("GMAIL_SMTP_APP_PASSWORD", "abcd efgh ijkl mnop")
    monkeypatch.setenv("GMAIL_SMTP_PORT", "587")

    s = Settings()
    assert s.EXPOSE_DEV_OTP is False
    assert s.EMAIL_PROVIDER == "gmail_smtp"
    assert s.GMAIL_SMTP_HOST == "smtp.gmail.com"
    assert s.GMAIL_SMTP_PORT == 587
    assert s.GMAIL_SMTP_USER == "alerts@gmail.com"
    assert s.GMAIL_SMTP_APP_PASSWORD == "abcd efgh ijkl mnop"
