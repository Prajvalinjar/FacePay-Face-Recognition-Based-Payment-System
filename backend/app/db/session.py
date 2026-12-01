import os
import ssl
from typing import Any, Dict, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from backend.app.core.config import settings

LOCAL_DB_HOSTS = {"localhost", "127.0.0.1", "::1", "postgres", "db", ""}


def _normalize_postgres_scheme(raw_url: str, target_driver: str) -> str:
    url = raw_url.strip()
    if "://" not in url:
        return url
    scheme, rest = url.split("://", 1)
    base_scheme = scheme.split("+", 1)[0].strip().lower()
    if base_scheme in {"postgres", "postgresql"}:
        return f"postgresql+{target_driver}://{rest}"
    return url


def redact_database_url(raw_url: str) -> str:
    """Return a log-safe database URL with any password redacted."""
    cleaned = raw_url.strip()
    if "://" not in cleaned:
        return cleaned
    parts = urlsplit(cleaned)
    if parts.password is None:
        return cleaned
    host_port = parts.hostname or ""
    if parts.port:
        host_port = f"{host_port}:{parts.port}"
    user = parts.username or ""
    auth = f"{user}:***" if user else "***"
    return urlunsplit((
        parts.scheme,
        f"{auth}@{host_port}",
        parts.path,
        parts.query,
        parts.fragment,
    ))


def _is_remote_postgres_host(hostname: str | None) -> bool:
    host = (hostname or "").strip().lower()
    return host not in LOCAL_DB_HOSTS


def build_async_database_config(raw_url: str) -> Tuple[str, Dict[str, Any]]:
    """
    Normalize PostgreSQL or SQLite URLs for SQLAlchemy async engines.
    Converts any postgres/postgresql(+driver) scheme to postgresql+asyncpg://,
    strips query params unsupported by asyncpg (e.g. sslmode, pgbouncer, ssl),
    and configures TLS + statement_cache_size=0 for Supabase Session/Transaction Poolers.
    """
    cleaned = raw_url.strip()
    if cleaned.startswith("sqlite"):
        return cleaned, {"echo": False, "future": True}

    normalized = _normalize_postgres_scheme(cleaned, "asyncpg")
    parts = urlsplit(normalized)
    query_pairs = parse_qsl(parts.query, keep_blank_values=True)

    sslmode = ""
    ssl_param = ""
    filtered_query = []
    for key, value in query_pairs:
        lowered = key.lower()
        if lowered == "sslmode":
            sslmode = value.strip().lower()
            continue
        if lowered == "ssl":
            ssl_param = value.strip().lower()
            continue
        if lowered in {"pgbouncer", "supa", "channel_binding"}:
            continue
        filtered_query.append((key, value))

    if not sslmode and ssl_param:
        sslmode = "require" if ssl_param in {"true", "1", "yes"} else ssl_param

    async_url = urlunsplit((
        parts.scheme,
        parts.netloc,
        parts.path,
        urlencode(filtered_query),
        parts.fragment,
    ))

    connect_args: Dict[str, Any] = {
        # Compatible with both Supabase Session Pooler (:5432) and Transaction Pooler (:6543)
        "statement_cache_size": 0,
    }

    env_ssl_mode = os.getenv("DB_SSL_MODE", "").strip().lower()
    effective_ssl = env_ssl_mode or sslmode
    if _is_remote_postgres_host(parts.hostname):
        if not effective_ssl or effective_ssl == "disable":
            effective_ssl = "require"

    if effective_ssl in {"verify-ca", "verify-full"}:
        connect_args["ssl"] = effective_ssl
    elif effective_ssl and effective_ssl != "disable":
        connect_args["ssl"] = "require"

    if os.getenv("DB_USE_NULL_POOL", "").strip().lower() == "true":
        return async_url, {
            "echo": False,
            "future": True,
            "poolclass": NullPool,
            "connect_args": connect_args,
        }

    engine_kwargs: Dict[str, Any] = {
        "echo": False,
        "future": True,
        "pool_pre_ping": True,
        "pool_size": int(os.getenv("DB_POOL_SIZE", "5")),
        "max_overflow": int(os.getenv("DB_MAX_OVERFLOW", "10")),
        "pool_recycle": int(os.getenv("DB_POOL_RECYCLE_SECONDS", "300")),
        "connect_args": connect_args,
    }
    return async_url, engine_kwargs


def build_sync_database_url(raw_url: str) -> str:
    """
    Normalize a database URL into a synchronous psycopg2/sqlite URL for Alembic migrations.
    Converts any postgres/postgresql(+driver) scheme (including +asyncpg / +psycopg)
    to postgresql+psycopg2:// and ensures compatible sslmode TLS parameters.
    """
    cleaned = raw_url.strip()
    if cleaned.startswith("sqlite+aiosqlite://"):
        return cleaned.replace("sqlite+aiosqlite://", "sqlite://", 1)
    if cleaned.startswith("sqlite://"):
        return cleaned

    normalized = _normalize_postgres_scheme(cleaned, "psycopg2")
    parts = urlsplit(normalized)
    query_pairs = parse_qsl(parts.query, keep_blank_values=True)

    sslmode = ""
    ssl_param = ""
    filtered_query = []
    for key, value in query_pairs:
        lowered = key.lower()
        if lowered in {"pgbouncer", "supa"}:
            continue
        if lowered == "ssl":
            ssl_param = value.strip().lower()
            continue
        if lowered == "sslmode":
            sslmode = value.strip().lower()
            continue
        filtered_query.append((key, value))

    env_ssl_mode = os.getenv("DB_SSL_MODE", "").strip().lower()
    effective_ssl = env_ssl_mode or sslmode
    if not effective_ssl and ssl_param:
        effective_ssl = "require" if ssl_param in {"true", "1", "yes"} else ssl_param
    if _is_remote_postgres_host(parts.hostname):
        if not effective_ssl or effective_ssl == "disable":
            effective_ssl = "require"

    if effective_ssl:
        filtered_query.append(("sslmode", effective_ssl))

    return urlunsplit((
        parts.scheme,
        parts.netloc,
        parts.path,
        urlencode(filtered_query),
        parts.fragment,
    ))


ASYNC_DATABASE_URL, engine_kwargs = build_async_database_config(settings.DATABASE_URL)

# Create async engine (Supabase PostgreSQL in production, SQLite in local dev)
engine = create_async_engine(
    ASYNC_DATABASE_URL,
    **engine_kwargs,
)

# Async session factory
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


async def get_db():
    """Dependency that provides an async database session per request."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
