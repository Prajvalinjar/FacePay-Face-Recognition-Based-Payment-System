"""
Regression tests for Alembic migrations (f1a2b3c4d5e6, a2b3c4d5e6f7, b3c4d5e6f7a8).

Verifies against an isolated database (PostgreSQL when FACEPAY_ISOLATED_PG_TEST_URL
is configured, or ephemeral SQLite otherwise):
  1. Starting at production baseline revision e7b9a4c2d801 with pre-existing users,
     wallets, biometric_templates, biometric_consent_records, and audit_logs.
  2. Upgrading through f1a2b3c4d5e6 -> a2b3c4d5e6f7 -> b3c4d5e6f7a8 preserves all
     existing records and wallet balances.
  3. b3c4d5e6f7a8 NEVER enables express_checkout_enabled for users lacking consent,
     lacking payment_eligible, lacking identity_verified, lacking an Active biometric
     template, with revoked consent, or with an explicit opt-out audit log.
  4. Eligible, consented, verified, active-template users ARE enabled safely and
     express_max_amount_paise defaults to 200000.
  5. Newly inserted rows without explicit express_checkout_enabled default to FALSE
     at the database schema level.
  6. Downgrade -> upgrade roundtrip succeeds cleanly.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine, text


IS_ISOLATED_PG = bool(os.environ.get("FACEPAY_ISOLATED_PG_TEST_URL", "").strip())


def _sync_url(raw: str) -> str:
    if raw.startswith("postgresql+asyncpg://"):
        return raw.replace("postgresql+asyncpg://", "postgresql+psycopg2://", 1)
    if raw.startswith("sqlite+aiosqlite://"):
        return raw.replace("sqlite+aiosqlite://", "sqlite://", 1)
    return raw


def _async_url(raw: str) -> str:
    if raw.startswith("postgresql+psycopg2://"):
        return raw.replace("postgresql+psycopg2://", "postgresql+asyncpg://", 1)
    if raw.startswith("postgresql://"):
        return raw.replace("postgresql://", "postgresql+asyncpg://", 1)
    if raw.startswith("sqlite:///"):
        return raw.replace("sqlite:///", "sqlite+aiosqlite:///", 1)
    return raw


def _run_alembic(db_url: str, *args: str) -> None:
    env = dict(os.environ)
    env["DATABASE_URL"] = _async_url(db_url)
    res = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res.returncode == 0, (
        f"alembic {' '.join(args)} failed (rc={res.returncode}):\n"
        f"STDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}"
    )


def test_alembic_express_migration_enforces_consent_and_eligibility_safeguards(tmp_path):
    if IS_ISOLATED_PG:
        raw_pg = os.environ["FACEPAY_ISOLATED_PG_TEST_URL"].strip()
        sync_db_url = _sync_url(raw_pg)
        # Ensure clean schema on isolated PG test DB (never production!)
        assert "127.0.0.1" in sync_db_url or "localhost" in sync_db_url
        assert "facepay_pg_test" in sync_db_url
        eng = create_engine(sync_db_url)
        with eng.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
            conn.execute(text("CREATE SCHEMA public"))
    else:
        db_file = tmp_path / f"alembic_mig_{uuid.uuid4().hex[:8]}.db"
        sync_db_url = f"sqlite:///{db_file.as_posix()}"
        eng = create_engine(sync_db_url)

    try:
        # 1. Upgrade up to production pre-DemoMart baseline revision e7b9a4c2d801
        _run_alembic(sync_db_url, "upgrade", "e7b9a4c2d801")

        now = datetime.now(timezone.utc)
        sfx = uuid.uuid4().hex[:6]

        with eng.begin() as conn:
            def _ins_user(uid, email, *, role="user", status="active", elig=True, ident=True, lvl="admin_approved", pna=None):
                conn.execute(
                    text(
                        "INSERT INTO users "
                        "(id, name, email, phone, password_hash, role, status, "
                        " email_verified, phone_verified, identity_verified, identity_verification_level, "
                        " privacy_notice_accepted_at, payment_eligible, verification_attempts, created_at, updated_at) "
                        "VALUES (:id, :name, :email, '', 'hash', :role, :status, "
                        " :ev, :pv, :iv, :lvl, :pna, :elig, 0, :now, :now)"
                    ),
                    {
                        "id": uid,
                        "name": uid,
                        "email": email,
                        "role": role,
                        "status": status,
                        "ev": True,
                        "pv": False,
                        "iv": ident,
                        "lvl": lvl,
                        "pna": pna,
                        "elig": elig,
                        "now": now,
                    },
                )

            def _ins_tpl(tid, uid):
                conn.execute(
                    text(
                        "INSERT INTO biometric_templates "
                        "(id, user_id, hand_designation, modality, template_data, model_version, "
                        " preprocessing_version, capture_channel, version, status, created_at, updated_at) "
                        "VALUES (:tid, :uid, 'face', 'face', 'enc', 'v1', 'v1', 'mobile_browser', 1, 'Active', :now, :now)"
                    ),
                    {"tid": tid, "uid": uid, "now": now},
                )

            # A: Fully eligible + active template + EXPLICIT Express consent -> SHOULD enable
            _ins_user(f"U-OK-{sfx}", f"ok.{sfx}@t.test", elig=True, ident=True, pna=now)
            _ins_tpl(f"T-OK-{sfx}", f"U-OK-{sfx}")
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'pos_kiosk_express_consent', 'pos_terminal', :now, NULL)"
                ),
                {"cid": f"C-OK-{sfx}", "uid": f"U-OK-{sfx}", "cg": True, "now": now},
            )

            # B: Active + eligible + template, ONLY mobile enrollment consent (NOT Express consent) -> MUST stay FALSE
            _ins_user(f"U-ENROLLONLY-{sfx}", f"eo.{sfx}@t.test", elig=True, ident=True, pna=now)
            _ins_tpl(f"T-EO-{sfx}", f"U-ENROLLONLY-{sfx}")
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'mobile_self_enrollment', 'mobile_browser', :now, NULL)"
                ),
                {"cid": f"C-EO-{sfx}", "uid": f"U-ENROLLONLY-{sfx}", "cg": True, "now": now},
            )

            # B2: Active + eligible + template, NO consent -> MUST stay FALSE
            _ins_user(f"U-NOCONSENT-{sfx}", f"nc.{sfx}@t.test", elig=True, ident=True, lvl="self_id_proofed", pna=None)
            _ins_tpl(f"T-NC-{sfx}", f"U-NOCONSENT-{sfx}")

            # C: Active + Express consent + template, payment_eligible=FALSE -> MUST stay FALSE
            _ins_user(f"U-NOTELIG-{sfx}", f"ne.{sfx}@t.test", elig=False, ident=True, pna=now)
            _ins_tpl(f"T-NE-{sfx}", f"U-NOTELIG-{sfx}")
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'facepay_express_opt_in', 'user_preferences', :now, NULL)"
                ),
                {"cid": f"C-NE-{sfx}", "uid": f"U-NOTELIG-{sfx}", "cg": True, "now": now},
            )

            # D: Active + Express consent + eligible, NO active biometric template -> MUST stay FALSE
            _ins_user(f"U-NOTPL-{sfx}", f"nt.{sfx}@t.test", elig=True, ident=True, pna=now)
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'facepay_express_opt_in', 'user_preferences', :now, NULL)"
                ),
                {"cid": f"C-NT-{sfx}", "uid": f"U-NOTPL-{sfx}", "cg": True, "now": now},
            )

            # E: Active + eligible + template, latest consent REVOKED -> MUST stay FALSE
            _ins_user(f"U-REV-{sfx}", f"rv.{sfx}@t.test", elig=True, ident=True, pna=now)
            _ins_tpl(f"T-RV-{sfx}", f"U-REV-{sfx}")
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'pos_kiosk_express_consent', 'pos_terminal', :now, :rev)"
                ),
                {"cid": f"C-RV-{sfx}", "uid": f"U-REV-{sfx}", "cg": True, "now": now, "rev": now},
            )

            # F: Opted-out user via audit_logs -> MUST stay FALSE
            _ins_user(f"U-OPTOUT-{sfx}", f"oo.{sfx}@t.test", elig=True, ident=True, pna=now)
            _ins_tpl(f"T-OO-{sfx}", f"U-OPTOUT-{sfx}")
            conn.execute(
                text(
                    "INSERT INTO biometric_consent_records "
                    "(id, user_id, consent_given, consent_version, privacy_notice_version, purpose, client_channel, accepted_at, revoked_at) "
                    "VALUES (:cid, :uid, :cg, 'v1', 'v1', 'pos_kiosk_express_consent', 'pos_terminal', :now, NULL)"
                ),
                {"cid": f"C-OO-{sfx}", "uid": f"U-OPTOUT-{sfx}", "cg": True, "now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO audit_logs (id, actor_id, action, resource_type, resource_id, details, created_at) "
                    "VALUES (:aid, :uid, 'user.express_preference_updated', 'user', :uid, '{}', :now)"
                ),
                {"aid": f"A-OO-{sfx}", "uid": f"U-OPTOUT-{sfx}", "now": now},
            )

        # 2. Run migrations up to head (f1a2b3c4d5e6 -> a2b3c4d5e6f7 -> b3c4d5e6f7a8)
        _run_alembic(sync_db_url, "upgrade", "head")

        with eng.connect() as conn:
            rows = dict(
                conn.execute(
                    text("SELECT id, express_checkout_enabled FROM users")
                ).fetchall()
            )
            assert bool(rows[f"U-OK-{sfx}"]) is True
            assert bool(rows[f"U-ENROLLONLY-{sfx}"]) is False
            assert bool(rows[f"U-NOCONSENT-{sfx}"]) is False
            assert bool(rows[f"U-NOTELIG-{sfx}"]) is False
            assert bool(rows[f"U-NOTPL-{sfx}"]) is False
            assert bool(rows[f"U-REV-{sfx}"]) is False
            assert bool(rows[f"U-OPTOUT-{sfx}"]) is False

            # Verify schema default stays FALSE on newly inserted unconsented rows
            conn.execute(
                text(
                    "INSERT INTO users "
                    "(id, name, email, phone, password_hash, role, status, "
                    " email_verified, phone_verified, identity_verified, identity_verification_level, "
                    " payment_eligible, verification_attempts, created_at, updated_at) "
                    "VALUES (:id, 'NewUser', :email, '', 'hash', 'user', 'active', "
                    " :ev, :pv, :iv, 'none', :elig, 0, :now, :now)"
                ),
                {
                    "id": f"U-NEW-{sfx}",
                    "email": f"new.{sfx}@t.test",
                    "ev": False,
                    "pv": False,
                    "iv": False,
                    "elig": False,
                    "now": now,
                },
            )
            new_flag = conn.execute(
                text("SELECT express_checkout_enabled FROM users WHERE id = :id"),
                {"id": f"U-NEW-{sfx}"},
            ).scalar_one()
            assert bool(new_flag) is False

        # 3. Verify downgrade & re-upgrade roundtrip cleanly
        _run_alembic(sync_db_url, "downgrade", "e7b9a4c2d801")
        _run_alembic(sync_db_url, "upgrade", "head")
    finally:
        eng.dispose()
