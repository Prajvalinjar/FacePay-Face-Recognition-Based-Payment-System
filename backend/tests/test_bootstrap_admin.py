"""
Regression tests for bootstrap_initial_admin_if_configured().

Each test injects its own fresh in-memory SQLite database via the
db= parameter so it is completely isolated from the shared test DB and
its pre-seeded admin@facepay.local row.

Tests cover:
  1. Successful bootstrap creates User + AuditLog in the correct FK order
     (User flush before AuditLog INSERT — prevents ForeignKeyViolationError
     on PostgreSQL's audit_logs_actor_id_fkey).
  2. Bootstrap is skipped when an active admin already exists.
  3. Bootstrap is skipped when the email already exists.
  4. Bootstrap is rejected for weak / short passwords.
  5. Bootstrap is disabled when env vars are absent.
  6. An exception during commit rolls back the transaction cleanly
     (rollback() must be called; no partial User row).
"""

from __future__ import annotations

import os
import uuid
import pytest
from unittest.mock import MagicMock, patch

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.pool import StaticPool

from backend.app.db.base import Base
from backend.app.db.models import User, AuditLog


# ---------------------------------------------------------------------------
# Isolated per-test in-memory SQLite engine
# ---------------------------------------------------------------------------

def _make_engine():
    """Return a fresh in-memory async SQLite engine with FK support."""
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    return engine


async def _create_isolated_session() -> tuple[AsyncSession, any]:
    """Create all tables in a fresh engine and return (session, engine)."""
    engine = _make_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Enable FK enforcement on SQLite (mirrors PostgreSQL FK behaviour)
        await conn.execute(text("PRAGMA foreign_keys = ON"))
    Session = async_sessionmaker(engine, expire_on_commit=False)
    return Session(), engine


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _unique_email() -> str:
    return f"bootstrap-test-{uuid.uuid4().hex[:8]}@facepay.test"


def _bootstrap_env(email: str, password: str = "StrongAdminP@ssw0rd!") -> dict:
    return {
        "FACEPAY_BOOTSTRAP_ADMIN_EMAIL": email,
        "FACEPAY_BOOTSTRAP_ADMIN_PASSWORD": password,
        "FACEPAY_BOOTSTRAP_ADMIN_NAME": "Test Bootstrap Admin",
    }


# ---------------------------------------------------------------------------
# Test 1: success — User flushed before AuditLog INSERT (FK order)
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_creates_user_and_audit_log_in_correct_order():
    """
    The User must be flushed (visible in DB within the transaction) before the
    AuditLog INSERT runs, so the FK audit_logs.actor_id → users.id is satisfied.

    SQLite PRAGMA foreign_keys = ON enforces FK constraints and would raise
    an IntegrityError if the AuditLog INSERT precedes the User INSERT.
    On PostgreSQL this would have raised ForeignKeyViolationError before the fix.
    """
    email = _unique_email()
    db, engine = await _create_isolated_session()
    try:
        with patch.dict(os.environ, _bootstrap_env(email)):
            from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
            result = await bootstrap_initial_admin_if_configured(db=db)

        assert result["status"] == "created", f"Expected 'created', got: {result}"
        uid = result["user_id"]

        # Verify within the same session (data committed)
        async with engine.connect() as conn:
            user_row = (
                await conn.execute(text("SELECT role, status, payment_eligible, email_verified FROM users WHERE id = :id"), {"id": uid})
            ).fetchone()
            assert user_row is not None, "User row must exist after bootstrap"
            assert user_row[0] == "admin"
            assert user_row[1] == "active"
            assert user_row[2] == 0  # payment_eligible=False → 0 in SQLite
            assert user_row[3] == 1  # email_verified=True → 1 in SQLite

            audit_row = (
                await conn.execute(text("SELECT action, resource_type, resource_id FROM audit_logs WHERE actor_id = :id"), {"id": uid})
            ).fetchone()
            assert audit_row is not None, "AuditLog row must exist and FK must have resolved"
            assert audit_row[0] == "admin.bootstrap_created"
            assert audit_row[1] == "user"
            assert audit_row[2] == uid
    finally:
        await db.close()
        await engine.dispose()


# ---------------------------------------------------------------------------
# Test 2: idempotency — existing active admin skips
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_skipped_when_active_admin_exists():
    email = _unique_email()
    env = _bootstrap_env(email)
    db, engine = await _create_isolated_session()
    try:
        with patch.dict(os.environ, env):
            from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured

            # First call — creates
            r1 = await bootstrap_initial_admin_if_configured(db=db)
            assert r1["status"] == "created", f"Expected created, got: {r1}"

            # Second call with same session (admin now exists)
            r2 = await bootstrap_initial_admin_if_configured(db=db)
            assert r2["status"] == "skipped"
            assert r2["reason"] == "admin_already_exists"

        # Only one admin user for this email must exist in the isolated DB
        async with engine.connect() as conn:
            count = (
                await conn.execute(
                    text("SELECT COUNT(*) FROM users WHERE email = :e"), {"e": email}
                )
            ).scalar()
            assert count == 1
    finally:
        await db.close()
        await engine.dispose()


# ---------------------------------------------------------------------------
# Test 3: existing email skips
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_skipped_when_email_exists():
    email = _unique_email()
    env = _bootstrap_env(email)
    db, engine = await _create_isolated_session()
    try:
        # Pre-create a non-admin user with the target email (use ORM so defaults apply)
        async with async_sessionmaker(engine, expire_on_commit=False)() as pre_db:
            pre_db.add(
                User(
                    id=str(uuid.uuid4()),
                    name="Pre-existing Customer",
                    email=email,
                    phone="",
                    password_hash="x",
                    role="customer",
                    status="active",
                )
            )
            await pre_db.commit()

        with patch.dict(os.environ, env):
            from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
            result = await bootstrap_initial_admin_if_configured(db=db)

        assert result["status"] == "skipped"
        assert result["reason"] == "email_already_exists"
    finally:
        await db.close()
        await engine.dispose()


# ---------------------------------------------------------------------------
# Test 4: weak password rejected — no DB work
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_rejects_weak_password():
    email = _unique_email()
    env = {
        "FACEPAY_BOOTSTRAP_ADMIN_EMAIL": email,
        "FACEPAY_BOOTSTRAP_ADMIN_PASSWORD": "admin123",
    }
    db, engine = await _create_isolated_session()
    try:
        with patch.dict(os.environ, env):
            from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
            result = await bootstrap_initial_admin_if_configured(db=db)

        assert result["status"] == "rejected"
        assert result["reason"] == "weak_password"

        async with engine.connect() as conn:
            count = (
                await conn.execute(text("SELECT COUNT(*) FROM users WHERE email = :e"), {"e": email})
            ).scalar()
            assert count == 0, "No user must be created when password is rejected"
    finally:
        await db.close()
        await engine.dispose()


# ---------------------------------------------------------------------------
# Test 5: disabled when env vars absent
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_disabled_when_env_absent():
    env = {
        "FACEPAY_BOOTSTRAP_ADMIN_EMAIL": "",
        "FACEPAY_BOOTSTRAP_ADMIN_PASSWORD": "",
    }
    with patch.dict(os.environ, env):
        from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
        result = await bootstrap_initial_admin_if_configured()

    assert result["status"] == "disabled"


# ---------------------------------------------------------------------------
# Test 6: exception rolls back cleanly — no partial row
# ---------------------------------------------------------------------------

@pytest.mark.anyio
async def test_bootstrap_rolls_back_on_exception():
    """
    If session.commit() raises, the except branch must call session.rollback()
    so the transaction is cleaned up. No partial User row must remain.
    """
    email = _unique_email()
    env = _bootstrap_env(email)

    flush_called = False
    commit_called = False
    rollback_called = False

    class _FailingSession:
        """Minimal async session stub whose commit() always fails."""

        def __init__(self):
            self._adds = []

        def add(self, obj):
            self._adds.append(obj)

        async def execute(self, stmt):
            # Both guard queries must return "not found"
            m = MagicMock()
            m.scalar_one_or_none.return_value = None
            return m

        async def flush(self):
            nonlocal flush_called
            flush_called = True

        async def commit(self):
            nonlocal commit_called
            commit_called = True
            raise RuntimeError("Simulated DB commit failure")

        async def rollback(self):
            nonlocal rollback_called
            rollback_called = True

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

    with patch.dict(os.environ, env):
        from backend.app.db.bootstrap_admin import bootstrap_initial_admin_if_configured
        with pytest.raises(RuntimeError, match="Simulated DB commit failure"):
            await bootstrap_initial_admin_if_configured(db=_FailingSession())

    assert flush_called, "flush() must have been called (User written to transaction before AuditLog)"
    assert commit_called, "commit() should have been attempted"
    assert rollback_called, "rollback() must be called after exception to clean up transaction"
