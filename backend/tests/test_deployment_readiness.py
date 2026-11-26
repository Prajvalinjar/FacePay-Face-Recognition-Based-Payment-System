from pathlib import Path
import pytest
from httpx import AsyncClient, ASGITransport

from backend.app.core.config import settings
from backend.app.db.session import (
    build_async_database_config,
    build_sync_database_url,
    redact_database_url,
)
from backend.app.main import app


def test_greenlet_and_sqlalchemy_asyncio_smoke():
    import greenlet
    import sqlalchemy.ext.asyncio as sa_asyncio
    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

    assert hasattr(greenlet, "greenlet")
    assert hasattr(sa_asyncio, "create_async_engine")
    assert AsyncSession is not None
    assert async_sessionmaker is not None

    # Verify async engine creation succeeds with greenlet present
    async_engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    assert async_engine is not None

    req_text = (Path(__file__).resolve().parents[1] / "requirements.txt").read_text(encoding="utf-8")
    assert "SQLAlchemy[asyncio]>=2.0.36" in req_text


def test_supabase_url_normalization_async_and_sync():
    supa_pooler = "postgresql://postgres.abcxyz:secret%40pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require&pgbouncer=true"
    async_url, kwargs = build_async_database_config(supa_pooler)
    assert async_url.startswith("postgresql+asyncpg://")
    assert ":5432/postgres" in async_url
    assert "sslmode=" not in async_url
    assert "pgbouncer=" not in async_url
    assert kwargs["connect_args"]["statement_cache_size"] == 0
    assert kwargs["connect_args"]["ssl"] == "require"
    assert kwargs["pool_pre_ping"] is True

    psycopg_driver_url = "postgresql+psycopg://postgres.abcxyz:secret%40pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?ssl=true"
    sync_from_psycopg = build_sync_database_url(psycopg_driver_url)
    assert sync_from_psycopg.startswith("postgresql+psycopg2://")
    assert "sslmode=require" in sync_from_psycopg
    assert "ssl=" not in sync_from_psycopg

    async_from_psycopg, async_psycopg_kwargs = build_async_database_config(psycopg_driver_url)
    assert async_from_psycopg.startswith("postgresql+asyncpg://")
    assert async_psycopg_kwargs["connect_args"]["ssl"] == "require"

    legacy_scheme = "postgres://postgres:pw@db.abcxyz.supabase.co:5432/postgres"
    sync_url = build_sync_database_url(legacy_scheme)
    assert sync_url.startswith("postgresql+psycopg2://")
    assert "sslmode=require" in sync_url

    redacted = redact_database_url(supa_pooler)
    assert "secret%40pw" not in redacted
    assert "postgres.abcxyz:***@aws-0-ap-south-1.pooler.supabase.com:5432" in redacted

    sqlite_url, sqlite_kwargs = build_async_database_config("sqlite+aiosqlite:///./facepay.db")
    assert sqlite_url == "sqlite+aiosqlite:///./facepay.db"
    assert "connect_args" not in sqlite_kwargs
    assert build_sync_database_url("sqlite+aiosqlite:///./facepay.db") == "sqlite:///./facepay.db"


def test_production_safety_and_demo_wallet_defaults(monkeypatch):
    from backend.app.core.config import Settings

    assert settings.REAL_MONEY_PAYMENTS_ENABLED is False
    assert settings.BIOMETRIC_PAYMENT_ENABLED is False
    assert settings.AUTOMATIC_WALLET_SETTLEMENT_ENABLED is False
    assert settings.REMOTE_AUTO_ACTIVATE_ELIGIBILITY is False
    assert settings.CASHFREE_ENV == "sandbox"
    assert settings.FACEPAY_DEMO_MODE is True

    monkeypatch.setenv("FACEPAY_ENV", "production")
    monkeypatch.delenv("SEED_DEMO_ACCOUNTS", raising=False)
    prod_settings = Settings()
    assert prod_settings.SEED_DEMO_ACCOUNTS is False
    assert prod_settings.COOKIE_SECURE is True


@pytest.mark.anyio
async def test_safe_health_endpoints_expose_no_secrets():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for path in ("/health", "/health/ready", "/api/v1/health", "/api/health"):
            res = await client.get(path)
            assert res.status_code == 200, f"{path} failed: {res.text}"
            body = res.text
            assert "DATABASE_URL" not in body
            assert "SECRET_KEY" not in body
            assert "BIOMETRIC_ENCRYPTION_KEY" not in body
            assert "CASHFREE_SECRET_KEY" not in body
            payload = res.json()
            if path in ("/api/v1/health", "/api/health"):
                assert payload["database"] == "connected"
                assert payload["real_money_payments_enabled"] is False
                assert payload["automatic_wallet_settlement_enabled"] is False
                assert payload["models"]["scrfd"] is True
                assert payload["models"]["arcface"] is True
                assert payload["models"]["minifasnet_pad"] is True
