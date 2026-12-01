"""
Tests for the OTP email verification flow.

Covers:
  1. Successful OTP delivery via Resend (mocked httpx)
  2. Email provider HTTP error (4xx/5xx) → sent=False + truthful error_message
  3. Email provider network timeout → sent=False + truthful error_message
  4. No RESEND_API_KEY + EXPOSE_DEV_OTP=true → dev convenience path, OTP in response
  5. No RESEND_API_KEY + EXPOSE_DEV_OTP=false → sent=False, error_message, no OTP leaked
  6. SMS / phone channel → HTTP 501 Not Implemented
  7. Failed delivery does not invalidate an existing usable verification code
  8. OTP is never exposed in production responses (EXPOSE_DEV_OTP=false)
  9. email_service.send_otp raises EmailDeliveryError with no api_key
 10. email_service.send_otp raises EmailDeliveryError on network timeout
"""

from __future__ import annotations

import os
import uuid
import hashlib
import secrets
import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy import text

from backend.app.db.base import Base
from backend.app.db.models import User, AuditLog
from backend.app.core.security import hash_otp_code
from backend.app.services.email_service import EmailDeliveryError, EmailResult, send_otp


# ---------------------------------------------------------------------------
# Shared in-memory SQLite helpers
# ---------------------------------------------------------------------------

def _make_session_factory():
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    return engine, async_sessionmaker(engine, expire_on_commit=False)


async def _init_schema(engine):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


def _new_user(email: str) -> User:
    return User(
        id=str(uuid.uuid4()),
        name="Test User",
        email=email,
        phone="",
        password_hash="x",
        role="customer",
        status="active",
    )


# ---------------------------------------------------------------------------
# Unit tests for email_service.send_otp
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_send_otp_raises_when_no_api_key():
    """send_otp() must raise EmailDeliveryError immediately when api_key is empty."""
    with pytest.raises(EmailDeliveryError, match="RESEND_API_KEY"):
        await send_otp(
            to="user@example.com",
            otp="123456",
            user_name="Test",
            api_key="",
            from_address="noreply@facepay.dev",
        )


@pytest.mark.anyio
async def test_send_otp_raises_on_network_timeout():
    """send_otp() must raise EmailDeliveryError on httpx.TimeoutException."""
    import httpx

    async def _timeout(*args, **kwargs):
        raise httpx.TimeoutException("timed out")

    with patch("backend.app.services.email_service.httpx.AsyncClient") as MockClient:
        instance = AsyncMock()
        MockClient.return_value.__aenter__ = AsyncMock(return_value=instance)
        MockClient.return_value.__aexit__ = AsyncMock(return_value=False)
        instance.post.side_effect = httpx.TimeoutException("timed out")

        with pytest.raises(EmailDeliveryError, match="timed out"):
            await send_otp(
                to="user@example.com",
                otp="123456",
                user_name="Test",
                api_key="re_test_key",
                from_address="noreply@facepay.dev",
            )


@pytest.mark.anyio
async def test_send_otp_raises_on_provider_error():
    """send_otp() must raise EmailDeliveryError when Resend returns HTTP 422."""
    import httpx

    mock_response = MagicMock()
    mock_response.status_code = 422
    mock_response.json.return_value = {"message": "Invalid from address"}

    with patch("backend.app.services.email_service.httpx.AsyncClient") as MockClient:
        instance = AsyncMock()
        MockClient.return_value.__aenter__ = AsyncMock(return_value=instance)
        MockClient.return_value.__aexit__ = AsyncMock(return_value=False)
        instance.post.return_value = mock_response

        with pytest.raises(EmailDeliveryError, match="422"):
            await send_otp(
                to="user@example.com",
                otp="123456",
                user_name="Test",
                api_key="re_test_key",
                from_address="noreply@facepay.dev",
            )


@pytest.mark.anyio
async def test_send_otp_success():
    """send_otp() returns EmailResult(ok=True) on HTTP 200 from Resend."""
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {"id": "msg_abc123"}

    with patch("backend.app.services.email_service.httpx.AsyncClient") as MockClient:
        instance = AsyncMock()
        MockClient.return_value.__aenter__ = AsyncMock(return_value=instance)
        MockClient.return_value.__aexit__ = AsyncMock(return_value=False)
        instance.post.return_value = mock_response

        result = await send_otp(
            to="user@example.com",
            otp="654321",
            user_name="Alice",
            api_key="re_test_key",
            from_address="noreply@facepay.dev",
        )

    assert result.ok is True
    assert result.message_id == "msg_abc123"
    assert result.error is None

    # Verify the OTP was included in the email body (sent to Resend)
    call_kwargs = instance.post.call_args
    body = call_kwargs[1]["json"] if call_kwargs[1] else call_kwargs.kwargs["json"]
    assert "654321" in body["html"]
    assert "654321" in body["text"]


# ---------------------------------------------------------------------------
# Integration-style tests via the FastAPI endpoint
# ---------------------------------------------------------------------------

async def _make_app_with_user(email: str):
    """Return (app, user_id, session_factory) with the user seeded."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db

    engine, Session = _make_session_factory()
    await _init_schema(engine)

    user = _new_user(email)
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    return app, user, Session, engine


@pytest.mark.anyio
async def test_send_verification_success_with_resend(monkeypatch):
    """
    When RESEND_API_KEY is set and Resend returns 200, the endpoint responds
    with sent=True and no error_message.
    """
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"otp-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    # Mock email_service.send_otp to succeed
    async def _fake_send(**_kw):
        return EmailResult(ok=True, message_id="msg_ok")

    import backend.app.core.config as _cfg
    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "re_test_key")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr("backend.app.api.v1.endpoints.auth.email_service.send_otp", _fake_send)

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=True) as client:
        resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["sent"] is True
    assert data["error_message"] is None
    assert data["dev_otp_preview"] is None  # EXPOSE_DEV_OTP=false
    # Verify the email local-part is masked (contains asterisks) but domain is kept
    assert "***" in data["destination_masked"]


@pytest.mark.anyio
async def test_send_verification_delivery_failure_returns_sent_false(monkeypatch):
    """
    When email_service.send_otp raises EmailDeliveryError, the endpoint returns
    sent=False with a user-readable error_message, and OTP is never exposed.
    """
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"fail-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    async def _fake_fail(**_kw):
        raise EmailDeliveryError("Resend rejected: invalid domain", status_code=422)

    import backend.app.core.config as _cfg
    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "re_test_key")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr("backend.app.api.v1.endpoints.auth.email_service.send_otp", _fake_fail)

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=True) as client:
        resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["sent"] is False
    assert data["error_message"] is not None
    assert len(data["error_message"]) > 5
    # OTP must NOT be in the response
    assert data.get("dev_otp_preview") is None


@pytest.mark.anyio
async def test_failed_delivery_does_not_invalidate_existing_code(monkeypatch):
    """
    If a user already has a valid unexpired OTP and the re-send attempt fails,
    the old code remains valid (the new OTP hash is not committed).
    """
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"existing-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)

    # Pre-set a valid OTP that expires in 9 minutes
    existing_otp = "111222"
    user.verification_code_hash = hash_otp_code(existing_otp, user.id)
    user.verification_code_expires_at = datetime.now(timezone.utc) + timedelta(minutes=9)
    user.verification_attempts = 0

    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    original_hash = user.verification_code_hash

    async def _fake_fail(**_kw):
        raise EmailDeliveryError("Provider down")

    import backend.app.core.config as _cfg
    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "re_test_key")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", False)
    monkeypatch.setattr("backend.app.api.v1.endpoints.auth.email_service.send_otp", _fake_fail)

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=True) as client:
        resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["sent"] is False

    # The old OTP hash must still be in the DB
    async with Session() as db:
        from sqlalchemy import select as sa_select
        refreshed = (await db.execute(sa_select(User).where(User.id == user.id))).scalar_one()
        assert refreshed.verification_code_hash == original_hash, (
            "Failed delivery must NOT replace the existing valid verification code hash"
        )


@pytest.mark.anyio
async def test_phone_channel_returns_501(monkeypatch):
    """POST /auth/send-verification with channel=phone must return HTTP 501."""
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"phone-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)
    user.phone = "+919876543210"
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=False) as client:
        resp = client.post("/auth/send-verification", json={"channel": "phone"})

    assert resp.status_code == 501, resp.text


@pytest.mark.anyio
async def test_dev_mode_no_api_key_exposes_otp(monkeypatch):
    """
    When RESEND_API_KEY is absent and EXPOSE_DEV_OTP=true (dev mode),
    the OTP is returned in dev_otp_preview and sent=True.
    """
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"dev-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    monkeypatch.setenv("RESEND_API_KEY", "")
    monkeypatch.setenv("EXPOSE_DEV_OTP", "true")

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user
    import backend.app.core.config as _cfg

    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", True)

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=True) as client:
        resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["sent"] is True
    assert data["dev_otp_preview"] is not None
    assert len(data["dev_otp_preview"]) == 6
    assert data["dev_otp_preview"].isdigit()


@pytest.mark.anyio
async def test_production_no_api_key_returns_sent_false(monkeypatch):
    """
    When RESEND_API_KEY is absent and EXPOSE_DEV_OTP=false (production),
    the endpoint must return sent=False with an error_message and no OTP.
    """
    engine, Session = _make_session_factory()
    await _init_schema(engine)
    email = f"prod-{uuid.uuid4().hex[:8]}@test.facepay"
    user = _new_user(email)
    async with Session() as db:
        db.add(user)
        await db.commit()
        await db.refresh(user)

    import backend.app.core.config as _cfg
    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", False)

    from fastapi import FastAPI
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.db.session import get_db
    from backend.app.core.deps import get_current_user

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = lambda: user

    from starlette.testclient import TestClient
    with TestClient(app, raise_server_exceptions=True) as client:
        resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["sent"] is False
    assert data["dev_otp_preview"] is None
    assert data["error_message"] is not None


@pytest.mark.anyio
async def test_send_otp_raises_on_provider_403_domain_restriction():
    """
    When Resend returns HTTP 403 (e.g., test sender restricted to account owner's email),
    send_otp() must raise EmailDeliveryError with status_code=403 and a clear message
    without exposing any API key or OTP.
    """
    mock_response = MagicMock()
    mock_response.status_code = 403
    mock_response.json.return_value = {
        "statusCode": 403,
        "name": "validation_error",
        "message": "You can only send testing emails to your own email address.",
    }

    with patch("backend.app.services.email_service.httpx.AsyncClient") as MockClient:
        instance = AsyncMock()
        MockClient.return_value.__aenter__ = AsyncMock(return_value=instance)
        MockClient.return_value.__aexit__ = AsyncMock(return_value=False)
        instance.post.return_value = mock_response

        with pytest.raises(EmailDeliveryError) as exc_info:
            await send_otp(
                to="customer@gmail.com",
                otp="998877",
                user_name="Customer",
                api_key="re_secret_test_key",
                from_address="FacePay <onboarding@resend.dev>",
            )

    err = exc_info.value
    assert err.status_code == 403
    assert "403" in str(err)
    assert "998877" not in str(err)
    assert "re_secret_test_key" not in str(err)


@pytest.mark.anyio
async def test_send_verification_403_attached_async_session_rollback_no_missing_greenlet(monkeypatch):
    """
    Regression test for HTTP 500 MissingGreenlet on async session rollback:
    - current_user is loaded from the SAME AsyncSession used by the endpoint, so
      await db.rollback() expires all ORM attributes on current_user.
    - Resend returns HTTP 403.
    - Endpoint must NOT access expired ORM attributes after rollback (no MissingGreenlet),
      must return a controlled sent=False response with error_message, must preserve any
      existing valid OTP hash, and must never expose secrets or OTPs.
    """
    from fastapi import Depends, FastAPI
    from sqlalchemy import select as sa_select
    from starlette.testclient import TestClient

    import backend.app.core.config as _cfg
    from backend.app.api.v1.endpoints.auth import router as auth_router
    from backend.app.core.deps import get_current_user
    from backend.app.db.session import get_db

    engine, Session = _make_session_factory()
    await _init_schema(engine)

    email = f"gmail-user-{uuid.uuid4().hex[:8]}@gmail.com"
    user = _new_user(email)
    existing_otp = "445566"
    user.verification_code_hash = hash_otp_code(existing_otp, user.id)
    user.verification_code_expires_at = datetime.now(timezone.utc) + timedelta(minutes=8)
    user.verification_attempts = 0
    original_hash = user.verification_code_hash
    user_id = user.id

    async with Session() as db:
        db.add(user)
        await db.commit()

    monkeypatch.setattr(_cfg.settings, "RESEND_API_KEY", "re_secret_key")
    monkeypatch.setattr(_cfg.settings, "EMAIL_FROM", "FacePay <onboarding@resend.dev>")
    monkeypatch.setattr(_cfg.settings, "EXPOSE_DEV_OTP", False)

    mock_response = MagicMock()
    mock_response.status_code = 403
    mock_response.json.return_value = {
        "statusCode": 403,
        "name": "validation_error",
        "message": "You can only send testing emails to your own email address.",
    }

    app = FastAPI()
    app.include_router(auth_router)

    async def _override_db():
        async with Session() as s:
            yield s

    async def _override_current_user(db: AsyncSession = Depends(get_db)):
        # Load User on the exact same session so await db.rollback() expires it!
        return (await db.execute(sa_select(User).where(User.id == user_id))).scalar_one()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_current_user

    with patch("backend.app.services.email_service.httpx.AsyncClient") as MockClient:
        instance = AsyncMock()
        MockClient.return_value.__aenter__ = AsyncMock(return_value=instance)
        MockClient.return_value.__aexit__ = AsyncMock(return_value=False)
        instance.post.return_value = mock_response

        with TestClient(app, raise_server_exceptions=True) as client:
            resp = client.post("/auth/send-verification", json={"channel": "email"})

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["sent"] is False
    assert data["expires_in_seconds"] == 0
    assert data["dev_otp_preview"] is None
    assert data["error_message"] is not None
    assert "403" in data["error_message"]
    assert "re_secret_key" not in data["error_message"]

    # Existing valid OTP hash must remain intact after rollback
    async with Session() as db:
        refreshed = (await db.execute(sa_select(User).where(User.id == user_id))).scalar_one()
        assert refreshed.verification_code_hash == original_hash

    await engine.dispose()
