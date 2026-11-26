"""
Safe, reversible CLI utility to audit Supabase/PostgreSQL accounts and migrate
approved localhost FacePay accounts from local SQLite into PostgreSQL/Supabase.

Security & Integrity Guarantees:
- Dry-run by default (`--apply` is required to write).
- Never drops, resets, or overwrites existing users, wallets, or ledger history.
- Filters out orphaned SQLite test rows so PostgreSQL foreign keys remain intact.
- Preserves exact user IDs, Argon2id password hashes, roles, linked wallets,
  balances, and double-entry ledger transactions/entries without fabrication.
- Biometric templates/samples are opt-in (`--include-biometrics`), verified for
  model/preprocessing compatibility and AES-256-GCM decryptability, and
  re-encrypted to `--target-biometric-key` before writing.
- Never prints database passwords, password hashes, or encryption keys.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

import numpy as np
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import BigInteger, Boolean, DateTime, Float, Integer, JSON, create_engine, delete, select, text
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.security import classify_password_hash
from backend.app.db.models import (
    AgentProfile,
    AuditLog,
    BiometricConsentRecord,
    BiometricSample,
    BiometricTemplate,
    CashfreeTopupOrder,
    DemoPaymentAttempt,
    Device,
    Enrollment,
    IdentificationLog,
    LedgerEntry,
    LedgerTransaction,
    Notification,
    PasswordResetToken,
    PaymentAuditLog,
    PaymentSession,
    Receipt,
    RegistrationAppointment,
    RegistrationCenter,
    Store,
    User,
    UserSession,
    Wallet,
)
from backend.app.db.session import build_sync_database_url, redact_database_url

DEFAULT_APPROVED_EMAILS = (
    "admin@facepay.local",
    "store@facepay.local",
    "user@facepay.local",
    "agent@facepay.local",
    "demo-funding-pool@facepay.internal",
)

ROLLBACK_MODEL_ORDER = (
    ("demo_payment_attempts", DemoPaymentAttempt),
    ("cashfree_topup_orders", CashfreeTopupOrder),
    ("payment_audit_logs", PaymentAuditLog),
    ("receipts", Receipt),
    ("payment_sessions", PaymentSession),
    ("identification_logs", IdentificationLog),
    ("ledger_entries", LedgerEntry),
    ("ledger_transactions", LedgerTransaction),
    ("notifications", Notification),
    ("registration_appointments", RegistrationAppointment),
    ("registration_centers", RegistrationCenter),
    ("agent_profiles", AgentProfile),
    ("biometric_consent_records", BiometricConsentRecord),
    ("biometric_samples", BiometricSample),
    ("enrollments", Enrollment),
    ("biometric_templates", BiometricTemplate),
    ("devices", Device),
    ("stores", Store),
    ("wallets", Wallet),
    ("users", User),
)


def _make_aesgcm(raw_key: str) -> AESGCM:
    digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
    return AESGCM(digest)


def _decrypt_with_cipher(cipher: AESGCM, encrypted_b64: str) -> bytes:
    payload = base64.b64decode(encrypted_b64.encode("utf-8"))
    if len(payload) <= 12:
        raise ValueError("Encrypted biometric payload too short.")
    return cipher.decrypt(payload[:12], payload[12:], None)


def _encrypt_with_cipher(cipher: AESGCM, raw_bytes: bytes) -> str:
    nonce = secrets.token_bytes(12)
    ciphertext = cipher.encrypt(nonce, raw_bytes, None)
    return base64.b64encode(nonce + ciphertext).decode("utf-8")


def _parse_iso_dt(val: Any) -> Optional[datetime]:
    if val is None or isinstance(val, datetime):
        if isinstance(val, datetime) and val.tzinfo is None:
            return val.replace(tzinfo=timezone.utc)
        return val
    text_val = str(val).strip()
    if not text_val:
        return None
    if text_val.endswith("Z"):
        text_val = text_val[:-1] + "+00:00"
    dt = datetime.fromisoformat(text_val)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _coerce_row_for_model(model: Any, raw: Dict[str, Any]) -> Dict[str, Any]:
    coerced: Dict[str, Any] = {}
    for col in model.__table__.columns:
        name = col.name
        if name not in raw:
            continue
        val = raw[name]
        if val is None:
            coerced[name] = None
            continue
        col_type = col.type
        if isinstance(col_type, Boolean):
            if isinstance(val, str):
                coerced[name] = val.strip().lower() in {"1", "true", "yes", "t"}
            else:
                coerced[name] = bool(val)
        elif isinstance(col_type, (Integer, BigInteger)):
            coerced[name] = int(val)
        elif isinstance(col_type, Float):
            coerced[name] = float(val)
        elif isinstance(col_type, DateTime):
            coerced[name] = _parse_iso_dt(val)
        elif isinstance(col_type, JSON):
            coerced[name] = json.loads(val) if isinstance(val, str) else val
        else:
            coerced[name] = val
    return coerced


def _fetch_sqlite_rows(con: sqlite3.Connection, table: str) -> List[Dict[str, Any]]:
    exists = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table,),
    ).fetchone()
    if not exists:
        return []
    con.row_factory = sqlite3.Row
    return [dict(row) for row in con.execute(f'SELECT * FROM "{table}"').fetchall()]


def inspect_target_database(target_url: str) -> Dict[str, Any]:
    """Read-only inspection of target database state without leaking secrets."""
    sync_url = build_sync_database_url(target_url)
    engine = create_engine(sync_url)
    try:
        with Session(engine) as db:
            alembic_ver = None
            try:
                alembic_ver = db.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).scalar_one_or_none()
            except Exception:
                alembic_ver = None

            users = db.execute(
                select(
                    User.id,
                    User.email,
                    User.role,
                    User.status,
                    User.password_hash,
                    User.email_verified,
                    User.identity_verified,
                    User.payment_eligible,
                    User.created_at,
                ).order_by(User.created_at)
            ).all()
            wallets_count = db.execute(text("SELECT COUNT(*) FROM wallets")).scalar_one()
            templates_count = db.execute(text("SELECT COUNT(*) FROM biometric_templates")).scalar_one()
            stores_count = db.execute(text("SELECT COUNT(*) FROM stores")).scalar_one()
            agent_profiles_count = db.execute(text("SELECT COUNT(*) FROM agent_profiles")).scalar_one()
            ledger_count = db.execute(text("SELECT COUNT(*) FROM ledger_transactions")).scalar_one()

            wallet_user_ids = {r[0] for r in db.execute(select(Wallet.user_id)).all()}
            store_owner_ids = {r[0] for r in db.execute(select(Store.owner_id)).all()}
            agent_user_ids = {r[0] for r in db.execute(select(AgentProfile.user_id)).all()}

            return {
                "target": redact_database_url(sync_url),
                "alembic_version": alembic_ver,
                "user_count": len(users),
                "wallet_count": wallets_count,
                "store_count": stores_count,
                "agent_profile_count": agent_profiles_count,
                "biometric_template_count": templates_count,
                "ledger_transaction_count": ledger_count,
                "users": [
                    {
                        "id": u.id,
                        "email": u.email,
                        "role": u.role,
                        "status": u.status,
                        "password_hash_scheme": classify_password_hash(u.password_hash),
                        "email_verified": bool(u.email_verified),
                        "identity_verified": bool(u.identity_verified),
                        "payment_eligible": bool(u.payment_eligible),
                        "has_wallet": u.id in wallet_user_ids,
                        "has_store": u.id in store_owner_ids,
                        "has_agent_profile": u.id in agent_user_ids,
                        "created_at": u.created_at.isoformat() if u.created_at else None,
                    }
                    for u in users
                ],
            }
    finally:
        engine.dispose()


def _format_sql_literal(val: Any, col_type: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool) or isinstance(col_type, Boolean):
        return "TRUE" if bool(val) else "FALSE"
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return str(val)
    if isinstance(val, (dict, list)) or isinstance(col_type, JSON):
        raw_json = json.dumps(val, ensure_ascii=False)
        return "'" + raw_json.replace("'", "''") + "'"
    text_val = val.isoformat() if isinstance(val, datetime) else str(val)
    return "'" + text_val.replace("'", "''") + "'"


def backup_target_database(
    target_url: str,
    backup_out: Optional[str] = None,
    sql_backup_out: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Create a complete, restorable pre-migration backup of target PostgreSQL/Supabase tables:
    1) Full JSON snapshot (.backup.json)
    2) Transactional PostgreSQL INSERT script (.backup.sql) wrapped in BEGIN...COMMIT
    Never logs database passwords, password hashes, or keys to stdout.
    """
    sync_url = build_sync_database_url(target_url)
    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out_path = Path(backup_out) if backup_out else (Path("db_backups") / f"target_pre_migration_{ts}.backup.json")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if sql_backup_out:
        sql_path = Path(sql_backup_out)
    else:
        name_str = out_path.name
        if name_str.endswith(".backup.json"):
            sql_path = out_path.with_name(name_str[:-len(".backup.json")] + ".backup.sql")
        elif name_str.endswith(".json"):
            sql_path = out_path.with_suffix(".sql")
        else:
            sql_path = out_path.with_name(name_str + ".sql")
    sql_path.parent.mkdir(parents=True, exist_ok=True)

    backup_models: List[Tuple[str, Any]] = (
        list(reversed(ROLLBACK_MODEL_ORDER))
        + [
            ("user_sessions", UserSession),
            ("password_reset_tokens", PasswordResetToken),
            ("audit_logs", AuditLog),
        ]
    )
    snapshot_tables: Dict[str, List[Dict[str, Any]]] = {}
    table_counts: Dict[str, int] = {}
    sql_lines: List[str] = [
        "-- FacePay PostgreSQL Pre-Migration Backup",
        f"-- Created at: {datetime.now(timezone.utc).isoformat()}",
        f"-- Target: {redact_database_url(sync_url)}",
        "-- Restorable transactional INSERT script (preserves parent-to-child FK order)",
        "BEGIN;",
        "",
    ]

    alembic_ver: Optional[str] = None
    engine = create_engine(sync_url)
    try:
        with Session(engine) as db:
            try:
                alembic_ver = db.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).scalar_one_or_none()
            except Exception:
                alembic_ver = None

            if alembic_ver:
                sql_lines.append(f"-- alembic_version: {alembic_ver}")
                sql_lines.append(
                    f"INSERT INTO \"alembic_version\" (\"version_num\") VALUES ('{str(alembic_ver).replace(chr(39), chr(39)*2)}') ON CONFLICT DO NOTHING;"
                )
                sql_lines.append("")

            for table_name, model in backup_models:
                rows = db.scalars(select(model)).all()
                serialized: List[Dict[str, Any]] = []
                col_names = [col.name for col in model.__table__.columns]
                quoted_cols = ", ".join(f'"{c}"' for c in col_names)
                if rows:
                    sql_lines.append(f"-- Table: {table_name} ({len(rows)} rows)")
                for obj in rows:
                    item: Dict[str, Any] = {}
                    val_literals: List[str] = []
                    for col in model.__table__.columns:
                        val = getattr(obj, col.name)
                        if isinstance(val, datetime):
                            item[col.name] = val.isoformat()
                        else:
                            item[col.name] = val
                        val_literals.append(_format_sql_literal(val, col.type))
                    serialized.append(item)
                    sql_lines.append(
                        f'INSERT INTO "{table_name}" ({quoted_cols}) VALUES ({", ".join(val_literals)}) ON CONFLICT DO NOTHING;'
                    )
                if rows:
                    sql_lines.append("")
                snapshot_tables[table_name] = serialized
                table_counts[table_name] = len(serialized)
    finally:
        engine.dispose()

    sql_lines.append("COMMIT;")
    sql_lines.append("")

    payload = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "target": redact_database_url(sync_url),
        "alembic_version": alembic_ver,
        "table_counts": table_counts,
        "tables": snapshot_tables,
    }
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    sql_path.write_text("\n".join(sql_lines), encoding="utf-8")
    return {
        "target": redact_database_url(sync_url),
        "alembic_version": alembic_ver,
        "backup_file": str(out_path),
        "sql_backup_file": str(sql_path),
        "table_counts": table_counts,
    }


def compare_local_databases(
    facepay_db_path: str = "facepay.db",
    palmpass_db_path: str = "palmpass.db",
) -> Dict[str, Any]:
    """Audit both SQLite DBs side-by-side to identify authoritative users, ledger parity, ID conflicts, and biometric compatibility."""
    def _audit_one(db_file: str) -> Dict[str, Any]:
        p = Path(db_file)
        if not p.exists():
            return {"db": db_file, "exists": False}
        con = sqlite3.connect(str(p))
        try:
            users = _fetch_sqlite_rows(con, "users")
            wallets = _fetch_sqlite_rows(con, "wallets")
            entries = _fetch_sqlite_rows(con, "ledger_entries")
            txs = _fetch_sqlite_rows(con, "ledger_transactions")
            stores = _fetch_sqlite_rows(con, "stores")
            agents = _fetch_sqlite_rows(con, "agent_profiles")
            centers = _fetch_sqlite_rows(con, "registration_centers")
            templates = _fetch_sqlite_rows(con, "biometric_templates")
            samples = _fetch_sqlite_rows(con, "biometric_samples")

            user_ids = {u["id"] for u in users}
            orphan_stores = sum(1 for s in stores if s["owner_id"] not in user_ids)

            wallet_parity: List[Dict[str, Any]] = []
            for w in wallets:
                net = sum(
                    int(e["amount_paise"]) if e["entry_type"] == "credit" else -int(e["amount_paise"])
                    for e in entries if e["wallet_id"] == w["id"]
                )
                wallet_parity.append({
                    "id": w["id"],
                    "user_id": w["user_id"],
                    "wallet_type": w.get("wallet_type"),
                    "balance_paise": int(w["balance_paise"]),
                    "ledger_net_paise": net,
                    "matches_ledger": int(w["balance_paise"]) == net,
                })

            compat_tmpls = sum(
                1 for t in templates
                if t.get("model_version") == settings.BIOMETRIC_MODEL_VERSION
                and t.get("preprocessing_version") == settings.BIOMETRIC_PREPROCESSING_VERSION
            )
            legacy_tmpls = len(templates) - compat_tmpls
            compat_samples = sum(
                1 for s in samples
                if s.get("model_version") == settings.BIOMETRIC_MODEL_VERSION
                and s.get("processing_version") == settings.BIOMETRIC_PREPROCESSING_VERSION
            )
            legacy_samples = len(samples) - compat_samples

            return {
                "db": db_file,
                "exists": True,
                "users": [
                    {
                        "id": u["id"],
                        "email": u["email"],
                        "role": u["role"],
                        "status": u["status"],
                        "password_hash_scheme": classify_password_hash(u.get("password_hash")),
                        "created_at": u.get("created_at"),
                    }
                    for u in users
                ],
                "wallet_count": len(wallets),
                "wallet_parity": wallet_parity,
                "ledger_transaction_count": len(txs),
                "ledger_entry_count": len(entries),
                "owned_store_count": len(stores) - orphan_stores,
                "orphan_test_store_count": orphan_stores,
                "agent_profile_count": len(agents),
                "registration_center_count": len(centers),
                "compatible_face_templates": compat_tmpls,
                "incompatible_or_legacy_templates": legacy_tmpls,
                "compatible_face_samples": compat_samples,
                "incompatible_or_legacy_samples": legacy_samples,
            }
        finally:
            con.close()

    fp = _audit_one(facepay_db_path)
    pp = _audit_one(palmpass_db_path)
    conflicts: List[Dict[str, Any]] = []
    if fp.get("exists") and pp.get("exists"):
        fp_by_id = {u["id"]: u for u in fp["users"]}
        for pu in pp["users"]:
            if pu["id"] in fp_by_id:
                conflicts.append({
                    "id": pu["id"],
                    "palmpass_email": pu["email"],
                    "facepay_email": fp_by_id[pu["id"]]["email"],
                    "resolution": "Prefer facepay.db (newer schema, double-entry ledger, ArcFace biometrics)",
                })
    return {
        "recommended_authoritative_source": facepay_db_path,
        "facepay_db": fp,
        "palmpass_db": pp,
        "cross_db_id_conflicts": conflicts,
    }


def _validate_and_reencrypt_biometric_b64(
    encrypted_b64: str,
    model_version: str,
    preprocessing_version: str,
    source_cipher: AESGCM,
    target_cipher: AESGCM,
    same_key: bool,
) -> str:
    if model_version != settings.BIOMETRIC_MODEL_VERSION:
        raise ValueError(
            f"Incompatible model_version={model_version!r} (expected {settings.BIOMETRIC_MODEL_VERSION!r})."
        )
    if preprocessing_version != settings.BIOMETRIC_PREPROCESSING_VERSION:
        raise ValueError(
            f"Incompatible preprocessing_version={preprocessing_version!r} "
            f"(expected {settings.BIOMETRIC_PREPROCESSING_VERSION!r})."
        )
    raw_bytes = _decrypt_with_cipher(source_cipher, encrypted_b64)
    if not raw_bytes or len(raw_bytes) % (512 * 4) != 0:
        raise ValueError(
            f"Invalid decrypted embedding byte length ({len(raw_bytes)}); expected multiple of 2048 bytes (512-d float32)."
        )
    vec = np.frombuffer(raw_bytes, dtype=np.float32)
    if not np.all(np.isfinite(vec)):
        raise ValueError("Decrypted biometric embedding contains non-finite values.")
    if same_key:
        return encrypted_b64
    return _encrypt_with_cipher(target_cipher, raw_bytes)


def migrate_local_sqlite(
    *,
    source_db_path: str,
    target_url: str,
    approved_emails: Sequence[str] = DEFAULT_APPROVED_EMAILS,
    include_all_users: bool = False,
    include_biometrics: bool = False,
    source_biometric_key: Optional[str] = None,
    target_biometric_key: Optional[str] = None,
    stage: str = "full",
    include_demo_centers: bool = False,
    apply: bool = False,
    manifest_out: Optional[str] = None,
    backup_out: Optional[str] = None,
    sql_backup_out: Optional[str] = None,
    create_backup: bool = True,
) -> Dict[str, Any]:
    """
    Prepare or execute an idempotent, non-destructive migration of approved users and
    their linked wallets/stores/agent profiles/ledger history from local SQLite into PostgreSQL/Supabase.

    Stages:
    - "accounts" (Recommended Stage-1 production backfill): migrates users, clean ₹0.00 wallets
      (preserving double-entry ledger parity without touching production WLT-DEMO-FUNDING-POOL),
      owned stores, store POS devices, agent profiles, and registration centers, while cleanly
      excluding unbalanced historical ledger entries, test POS payment sessions, Cashfree test
      orders, and old biometric templates.
    - "full": migrates full validated scope (optionally re-encrypting compatible biometrics).
    """
    if stage not in {"accounts", "full"}:
        raise ValueError(f"Unsupported migration stage {stage!r}; expected 'accounts' or 'full'.")
    if stage == "accounts" and include_biometrics:
        raise ValueError("Stage-1 ('accounts') excludes biometric templates cleanly; omit --include-biometrics.")

    src_path = Path(source_db_path)
    if not src_path.exists():
        raise FileNotFoundError(f"Source SQLite database not found: {src_path}")

    sync_url = build_sync_database_url(target_url)
    approved_lower = {e.strip().lower() for e in approved_emails if e.strip()}

    backup_info: Optional[Dict[str, Any]] = None
    if apply and create_backup:
        backup_info = backup_target_database(
            target_url,
            backup_out=backup_out,
            sql_backup_out=sql_backup_out,
        )

    src_cipher: Optional[AESGCM] = None
    dst_cipher: Optional[AESGCM] = None
    same_biometric_key = False
    if include_biometrics:
        src_key = source_biometric_key or os.getenv("SOURCE_BIOMETRIC_ENCRYPTION_KEY") or settings.BIOMETRIC_ENCRYPTION_KEY
        dst_key = target_biometric_key or os.getenv("TARGET_BIOMETRIC_ENCRYPTION_KEY") or os.getenv("BIOMETRIC_ENCRYPTION_KEY")
        if not dst_key:
            raise ValueError(
                "Refusing biometric migration without explicit --target-biometric-key "
                "(or TARGET_BIOMETRIC_ENCRYPTION_KEY) to protect template compatibility."
            )
        src_cipher = _make_aesgcm(src_key)
        dst_cipher = _make_aesgcm(dst_key)
        same_biometric_key = src_key == dst_key

    skipped_incompatible_biometrics: Dict[str, List[Dict[str, Any]]] = {
        "biometric_templates": [],
        "biometric_samples": [],
    }
    tx_entries_by_tx_id: Dict[str, List[Dict[str, Any]]] = {}

    con = sqlite3.connect(str(src_path))
    try:
        all_users = _fetch_sqlite_rows(con, "users")
        selected_users = [
            dict(u) for u in all_users
            if include_all_users or str(u.get("email", "")).strip().lower() in approved_lower
        ]
        selected_user_ids: Set[str] = {u["id"] for u in selected_users}

        all_wallets = _fetch_sqlite_rows(con, "wallets")
        selected_wallets = [dict(w) for w in all_wallets if w["user_id"] in selected_user_ids]
        if stage == "accounts":
            for w in selected_wallets:
                # Stage 1 initializes clean ₹0.00 wallets so balance_paise == SUM(ledger_entries) == 0
                # and avoids desynchronizing production WLT-DEMO-FUNDING-POOL.
                w["balance_paise"] = 0
                if "daily_spent_paise" in w:
                    w["daily_spent_paise"] = 0
        selected_wallet_ids: Set[str] = {w["id"] for w in selected_wallets}

        all_stores = _fetch_sqlite_rows(con, "stores")
        selected_stores = [s for s in all_stores if s["owner_id"] in selected_user_ids]
        selected_store_ids: Set[str] = {s["id"] for s in selected_stores}

        all_devices = _fetch_sqlite_rows(con, "devices")
        selected_devices = [dict(d) for d in all_devices if d["store_id"] in selected_store_ids]
        if stage == "accounts":
            for d in selected_devices:
                # Never represent offline/browser POS terminals as physically connected scanners
                d["ready"] = False
                d["message"] = "Registered POS terminal (use Webcam RGB camera; external scanner not connected)"
        selected_device_ids: Set[str] = {d["id"] for d in selected_devices}

        selected_agents = [
            a for a in _fetch_sqlite_rows(con, "agent_profiles")
            if a["user_id"] in selected_user_ids
        ]
        raw_all_centers = _fetch_sqlite_rows(con, "registration_centers")
        if stage == "accounts" and not include_demo_centers:
            selected_centers = []
        else:
            selected_centers = [dict(c) for c in raw_all_centers]
            if include_demo_centers:
                for c in selected_centers:
                    cname = str(c.get("name") or "")
                    if "PalmPay" in cname:
                        cname = cname.replace("PalmPay", "FacePay")
                    if "(Demo)" not in cname:
                        cname = f"{cname} (Demo)"
                    c["name"] = cname
        selected_center_ids: Set[str] = {c["id"] for c in selected_centers}

        raw_appointments = _fetch_sqlite_rows(con, "registration_appointments")
        raw_all_entries = _fetch_sqlite_rows(con, "ledger_entries")
        raw_all_txs = _fetch_sqlite_rows(con, "ledger_transactions")
        raw_all_topups = _fetch_sqlite_rows(con, "cashfree_topup_orders")
        raw_all_attempts = _fetch_sqlite_rows(con, "demo_payment_attempts")
        raw_all_payments = _fetch_sqlite_rows(con, "payment_sessions")
        raw_all_receipts = _fetch_sqlite_rows(con, "receipts")
        raw_all_pay_audits = _fetch_sqlite_rows(con, "payment_audit_logs")
        raw_all_templates = _fetch_sqlite_rows(con, "biometric_templates")
        raw_all_enrollments = _fetch_sqlite_rows(con, "enrollments")
        raw_all_samples = _fetch_sqlite_rows(con, "biometric_samples")
        raw_all_consents = _fetch_sqlite_rows(con, "biometric_consent_records")

        excluded_by_stage: Dict[str, Dict[str, Any]] = {}
        if stage == "accounts":
            selected_appointments = []
            selected_txs = []
            selected_entries = []
            selected_topups = []
            selected_attempts = []
            selected_payments = []
            selected_receipts = []
            selected_payment_audits = []
            excluded_by_stage = {
                "ledger_transactions": {"count": len(raw_all_txs), "reason": "excluded in Stage-1 (contains unbalanced/shared pool entries)"},
                "ledger_entries": {"count": len(raw_all_entries), "reason": "excluded in Stage-1"},
                "payment_sessions": {"count": len(raw_all_payments), "reason": "excluded in Stage-1 (historical localhost POS scans/pending sessions)"},
                "receipts": {"count": len(raw_all_receipts), "reason": "excluded in Stage-1"},
                "payment_audit_logs": {"count": len(raw_all_pay_audits), "reason": "excluded in Stage-1"},
                "cashfree_topup_orders": {"count": len(raw_all_topups), "reason": "excluded in Stage-1 (localhost simulator/expired gateway orders)"},
                "demo_payment_attempts": {"count": len(raw_all_attempts), "reason": "excluded in Stage-1"},
                "registration_appointments": {"count": len(raw_appointments), "reason": "excluded in Stage-1 (localhost sample appointments)"},
                "registration_centers": (
                    {"count": 0, "reason": "included via --include-demo-centers with FacePay Demo label"}
                    if include_demo_centers
                    else {"count": len(raw_all_centers), "reason": "excluded in Stage-1 (fictional PalmPay-branded demo centers)"}
                ),
                "biometric_templates": {"count": len(raw_all_templates), "reason": "excluded in Stage-1 (require live enrollment)"},
                "enrollments": {"count": len(raw_all_enrollments), "reason": "excluded in Stage-1"},
                "biometric_samples": {"count": len(raw_all_samples), "reason": "excluded in Stage-1"},
                "biometric_consent_records": {"count": len(raw_all_consents), "reason": "excluded in Stage-1"},
                "orphan_test_stores": {"count": len(all_stores) - len(selected_stores), "reason": "orphaned test stores excluded"},
            }
        else:
            selected_appointments = [
                a for a in raw_appointments
                if a["customer_id"] in selected_user_ids
                and (a.get("center_id") is None or a.get("center_id") in selected_center_ids)
            ]

            # Financial history: preserve exact parent transactions + entries for selected wallets atomically
            candidate_tx_ids: Set[str] = {
                e["transaction_id"] for e in raw_all_entries if e["wallet_id"] in selected_wallet_ids
            }
            # Only include transactions whose every ledger_entry references a migrated wallet
            bad_tx_ids: Set[str] = {
                e["transaction_id"] for e in raw_all_entries
                if e["transaction_id"] in candidate_tx_ids and e["wallet_id"] not in selected_wallet_ids
            }
            selected_txs = [
                t for t in raw_all_txs
                if t["id"] in candidate_tx_ids and t["id"] not in bad_tx_ids
            ]
            selected_tx_ids: Set[str] = {t["id"] for t in selected_txs}
            selected_entries = [
                e for e in raw_all_entries
                if e["transaction_id"] in selected_tx_ids and e["wallet_id"] in selected_wallet_ids
            ]
            for entry in selected_entries:
                tx_entries_by_tx_id.setdefault(entry["transaction_id"], []).append(entry)

            selected_topups = [
                o for o in raw_all_topups
                if o["user_id"] in selected_user_ids and o["wallet_id"] in selected_wallet_ids
            ]
            selected_topup_order_ids: Set[str] = {o["order_id"] for o in selected_topups}
            selected_attempts = [
                a for a in raw_all_attempts
                if a["order_id"] in selected_topup_order_ids and a["user_id"] in selected_user_ids
            ]

            selected_payments = [
                p for p in raw_all_payments
                if p["store_id"] in selected_store_ids
                and p["device_id"] in selected_device_ids
                and p["merchant_user_id"] in selected_user_ids
                and (p.get("customer_user_id") is None or p.get("customer_user_id") in selected_user_ids)
            ]
            selected_payment_ids: Set[str] = {p["id"] for p in selected_payments}
            selected_receipts = [
                r for r in raw_all_receipts
                if r["payment_session_id"] in selected_payment_ids
            ]
            selected_payment_audits = [
                pa for pa in raw_all_pay_audits
                if pa["payment_session_id"] in selected_payment_ids and pa["actor_id"] in selected_user_ids
            ]

        # Biometrics (strictly verified & re-encrypted only if --include-biometrics; never migrate legacy palm-vein/old models)
        selected_templates: List[Dict[str, Any]] = []
        selected_enrollments: List[Dict[str, Any]] = []
        selected_samples: List[Dict[str, Any]] = []
        selected_consents: List[Dict[str, Any]] = []
        biometrics_verified = False

        if include_biometrics:
            assert src_cipher is not None and dst_cipher is not None
            raw_templates = [
                t for t in _fetch_sqlite_rows(con, "biometric_templates")
                if t["user_id"] in selected_user_ids
            ]
            for tmpl in raw_templates:
                try:
                    re_enc = _validate_and_reencrypt_biometric_b64(
                        encrypted_b64=tmpl["template_data"],
                        model_version=tmpl.get("model_version", ""),
                        preprocessing_version=tmpl.get("preprocessing_version", ""),
                        source_cipher=src_cipher,
                        target_cipher=dst_cipher,
                        same_key=same_biometric_key,
                    )
                    copy_t = dict(tmpl)
                    copy_t["template_data"] = re_enc
                    selected_templates.append(copy_t)
                except ValueError as exc:
                    skipped_incompatible_biometrics["biometric_templates"].append({
                        "id": tmpl["id"],
                        "user_id": tmpl["user_id"],
                        "model_version": tmpl.get("model_version"),
                        "preprocessing_version": tmpl.get("preprocessing_version"),
                        "reason": str(exc),
                    })

            active_compat_users = {
                t["user_id"] for t in selected_templates if t.get("status") == "Active"
            }
            for u in selected_users:
                if u.get("role") == "user" and u["id"] not in active_compat_users:
                    # Do not keep payment eligibility enabled if no active compatible FacePay face template exists
                    u["payment_eligible"] = False
                    if "identity_verification_level" not in u:
                        u["identity_verification_level"] = "legacy_migrated"

            selected_enrollments = [
                e for e in _fetch_sqlite_rows(con, "enrollments")
                if e["user_id"] in selected_user_ids
            ]
            selected_enrollment_ids: Set[str] = {e["id"] for e in selected_enrollments}
            raw_samples = [
                s for s in _fetch_sqlite_rows(con, "biometric_samples")
                if s["user_id"] in selected_user_ids and s["enrollment_id"] in selected_enrollment_ids
            ]
            for smp in raw_samples:
                try:
                    re_enc_s = _validate_and_reencrypt_biometric_b64(
                        encrypted_b64=smp["encrypted_embedding"],
                        model_version=smp.get("model_version", ""),
                        preprocessing_version=smp.get("processing_version", ""),
                        source_cipher=src_cipher,
                        target_cipher=dst_cipher,
                        same_key=same_biometric_key,
                    )
                    copy_s = dict(smp)
                    copy_s["encrypted_embedding"] = re_enc_s
                    selected_samples.append(copy_s)
                except ValueError as exc:
                    skipped_incompatible_biometrics["biometric_samples"].append({
                        "id": smp["id"],
                        "user_id": smp["user_id"],
                        "model_version": smp.get("model_version"),
                        "processing_version": smp.get("processing_version"),
                        "reason": str(exc),
                    })

            selected_consents = [
                c for c in _fetch_sqlite_rows(con, "biometric_consent_records")
                if c["user_id"] in selected_user_ids
            ]
            biometrics_verified = True
        else:
            for u in selected_users:
                if stage == "accounts" or u.get("role") == "user":
                    u["payment_eligible"] = False
    finally:
        con.close()

    plan: List[Tuple[str, Any, List[Dict[str, Any]]]] = [
        ("users", User, selected_users),
        ("wallets", Wallet, selected_wallets),
        ("stores", Store, selected_stores),
        ("devices", Device, selected_devices),
        ("agent_profiles", AgentProfile, selected_agents),
        ("registration_centers", RegistrationCenter, selected_centers),
        ("registration_appointments", RegistrationAppointment, selected_appointments),
        ("biometric_templates", BiometricTemplate, selected_templates),
        ("enrollments", Enrollment, selected_enrollments),
        ("biometric_samples", BiometricSample, selected_samples),
        ("biometric_consent_records", BiometricConsentRecord, selected_consents),
        ("ledger_transactions", LedgerTransaction, selected_txs),
        ("ledger_entries", LedgerEntry, selected_entries),
        ("payment_sessions", PaymentSession, selected_payments),
        ("receipts", Receipt, selected_receipts),
        ("payment_audit_logs", PaymentAuditLog, selected_payment_audits),
        ("cashfree_topup_orders", CashfreeTopupOrder, selected_topups),
        ("demo_payment_attempts", DemoPaymentAttempt, selected_attempts),
    ]

    inserted_manifest: Dict[str, List[str]] = {}
    planned_or_inserted_details: Dict[str, List[Dict[str, Any]]] = {}
    skipped_existing: Dict[str, List[str]] = {}
    conflicts: List[Dict[str, Any]] = []
    skipped_tx_ids: Set[str] = set()
    preserved_existing_target: Dict[str, Any] = {}

    engine = create_engine(sync_url)
    try:
        with Session(engine) as db:
            existing_user_full = db.execute(
                select(User.id, User.email, User.role, User.status)
            ).all()
            existing_user_ids: Set[str] = {r.id for r in existing_user_full}
            existing_email_to_id: Dict[str, str] = {
                str(r.email).strip().lower(): r.id for r in existing_user_full
            }
            existing_user_emails: Set[str] = set(existing_email_to_id.keys())
            existing_wallets_full = db.execute(
                select(Wallet.id, Wallet.user_id, Wallet.wallet_type, Wallet.balance_paise)
            ).all()
            existing_wallet_ids: Set[str] = {w.id for w in existing_wallets_full}
            existing_wallet_users: Set[str] = {w.user_id for w in existing_wallets_full}
            preserved_existing_target = {
                "user_count": len(existing_user_full),
                "wallet_count": len(existing_wallets_full),
                "users": [
                    {"id": r.id, "email": r.email, "role": r.role, "status": r.status}
                    for r in existing_user_full
                ],
                "wallets": [
                    {"id": w.id, "user_id": w.user_id, "wallet_type": w.wallet_type, "balance_paise": int(w.balance_paise)}
                    for w in existing_wallets_full
                ],
            }

            # Track IDs that already exist or will be inserted so child FKs stay safe
            known_user_ids = set(existing_user_ids)
            known_wallet_ids = set(existing_wallet_ids)
            known_store_ids = set(db.scalars(select(Store.id)).all())
            known_device_ids = set(db.scalars(select(Device.id)).all())
            known_center_ids = set(db.scalars(select(RegistrationCenter.id)).all())
            known_enrollment_ids = set(db.scalars(select(Enrollment.id)).all())
            known_payment_ids = set(db.scalars(select(PaymentSession.id)).all())
            known_topup_order_ids = set(db.scalars(select(CashfreeTopupOrder.order_id)).all())

            for table_name, model, rows in plan:
                existing_pks: Set[str] = set(db.scalars(select(model.id)).all())
                to_insert_ids: List[str] = []
                skipped_ids: List[str] = []

                extra_unique_keys: Set[str] = set()
                if table_name == "ledger_transactions":
                    extra_unique_keys = set(db.scalars(select(LedgerTransaction.idempotency_key)).all())
                elif table_name == "receipts":
                    extra_unique_keys = set(db.scalars(select(Receipt.receipt_number)).all())
                elif table_name == "cashfree_topup_orders":
                    extra_unique_keys = set(db.scalars(select(CashfreeTopupOrder.order_id)).all())
                elif table_name == "demo_payment_attempts":
                    extra_unique_keys = set(db.scalars(select(DemoPaymentAttempt.fictional_reference)).all())
                elif table_name == "agent_profiles":
                    extra_unique_keys = set(db.scalars(select(AgentProfile.agent_code)).all())

                for row in rows:
                    pk = row["id"]
                    if pk in existing_pks:
                        skipped_ids.append(pk)
                        if table_name in {"users", "wallets"}:
                            conflicts.append({
                                "table": table_name,
                                "id": pk,
                                "email": row.get("email") if table_name == "users" else None,
                                "user_id": row.get("user_id") if table_name == "wallets" else None,
                                "reason": "primary_key_already_exists_in_target",
                            })
                        continue
                    if table_name == "users":
                        email_l = str(row.get("email", "")).strip().lower()
                        if email_l in existing_user_emails:
                            skipped_ids.append(pk)
                            conflicts.append({
                                "table": "users",
                                "id": pk,
                                "email": row.get("email"),
                                "target_id": existing_email_to_id.get(email_l),
                                "reason": "email_already_exists_in_target_preserving_newer_production_row",
                            })
                            continue
                        existing_user_emails.add(email_l)
                        known_user_ids.add(pk)
                    elif table_name == "wallets":
                        if row["user_id"] in existing_wallet_users or row["user_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            conflicts.append({
                                "table": "wallets",
                                "id": pk,
                                "user_id": row["user_id"],
                                "reason": "user_skipped_or_wallet_already_exists",
                            })
                            continue
                        existing_wallet_users.add(row["user_id"])
                        known_wallet_ids.add(pk)
                    elif table_name == "stores":
                        if row["owner_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                        known_store_ids.add(pk)
                    elif table_name == "devices":
                        if row["store_id"] not in known_store_ids:
                            skipped_ids.append(pk)
                            continue
                        known_device_ids.add(pk)
                    elif table_name == "registration_centers":
                        known_center_ids.add(pk)
                    elif table_name == "registration_appointments":
                        if row["customer_id"] not in known_user_ids or (
                            row.get("center_id") is not None and row["center_id"] not in known_center_ids
                        ):
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "ledger_transactions":
                        if row.get("idempotency_key") in extra_unique_keys:
                            skipped_ids.append(pk)
                            skipped_tx_ids.add(pk)
                            continue
                        tx_entries = tx_entries_by_tx_id.get(pk, [])
                        if any(e["wallet_id"] not in known_wallet_ids for e in tx_entries):
                            skipped_ids.append(pk)
                            skipped_tx_ids.add(pk)
                            conflicts.append({
                                "table": "ledger_transactions",
                                "id": pk,
                                "reason": "participating_wallet_not_migrated_skipped_atomically",
                            })
                            continue
                        if any(e["wallet_id"] in existing_wallet_ids for e in tx_entries):
                            skipped_ids.append(pk)
                            skipped_tx_ids.add(pk)
                            conflicts.append({
                                "table": "ledger_transactions",
                                "id": pk,
                                "reason": "participating_wallet_already_exists_in_target_avoiding_balance_drift",
                            })
                            continue
                        extra_unique_keys.add(row["idempotency_key"])
                    elif table_name == "ledger_entries":
                        if row["wallet_id"] not in known_wallet_ids or row["transaction_id"] in skipped_tx_ids:
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "biometric_templates":
                        if row["user_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "enrollments":
                        if row["user_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                        known_enrollment_ids.add(pk)
                    elif table_name == "biometric_samples":
                        if row["user_id"] not in known_user_ids or row["enrollment_id"] not in known_enrollment_ids:
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "biometric_consent_records":
                        if row["user_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "payment_sessions":
                        if (
                            row["store_id"] not in known_store_ids
                            or row["device_id"] not in known_device_ids
                            or row["merchant_user_id"] not in known_user_ids
                            or (row.get("customer_user_id") is not None and row["customer_user_id"] not in known_user_ids)
                        ):
                            skipped_ids.append(pk)
                            continue
                        known_payment_ids.add(pk)
                    elif table_name == "receipts":
                        if row.get("receipt_number") in extra_unique_keys or row["payment_session_id"] not in known_payment_ids:
                            skipped_ids.append(pk)
                            continue
                        extra_unique_keys.add(row["receipt_number"])
                    elif table_name == "payment_audit_logs":
                        if row["payment_session_id"] not in known_payment_ids or row["actor_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                    elif table_name == "cashfree_topup_orders":
                        if (
                            row.get("order_id") in extra_unique_keys
                            or row["wallet_id"] not in known_wallet_ids
                            or row["user_id"] not in known_user_ids
                        ):
                            skipped_ids.append(pk)
                            continue
                        extra_unique_keys.add(row["order_id"])
                        known_topup_order_ids.add(row["order_id"])
                    elif table_name == "demo_payment_attempts":
                        if (
                            row.get("fictional_reference") in extra_unique_keys
                            or row["order_id"] not in known_topup_order_ids
                            or row["user_id"] not in known_user_ids
                        ):
                            skipped_ids.append(pk)
                            continue
                        extra_unique_keys.add(row["fictional_reference"])
                    elif table_name == "agent_profiles":
                        if row.get("agent_code") in extra_unique_keys or row["user_id"] not in known_user_ids:
                            skipped_ids.append(pk)
                            continue
                        extra_unique_keys.add(row["agent_code"])

                    existing_pks.add(pk)
                    to_insert_ids.append(pk)
                    if table_name == "users":
                        planned_or_inserted_details.setdefault("users", []).append({
                            "id": pk,
                            "email": row.get("email"),
                            "role": row.get("role"),
                            "status": row.get("status"),
                            "hash_scheme": classify_password_hash(row.get("password_hash")),
                            "payment_eligible": bool(row.get("payment_eligible", False)),
                        })
                    elif table_name == "wallets":
                        planned_or_inserted_details.setdefault("wallets", []).append({
                            "id": pk,
                            "user_id": row.get("user_id"),
                            "wallet_type": row.get("wallet_type"),
                            "balance_paise": int(row.get("balance_paise", 0)),
                        })
                    elif table_name == "stores":
                        planned_or_inserted_details.setdefault("stores", []).append({
                            "id": pk,
                            "owner_id": row.get("owner_id"),
                            "name": row.get("name"),
                            "status": row.get("status"),
                        })
                    elif table_name == "devices":
                        planned_or_inserted_details.setdefault("devices", []).append({
                            "id": pk,
                            "store_id": row.get("store_id"),
                            "name": row.get("name"),
                            "ready": bool(row.get("ready", False)),
                            "message": row.get("message"),
                        })
                    elif table_name == "agent_profiles":
                        planned_or_inserted_details.setdefault("agent_profiles", []).append({
                            "id": pk,
                            "user_id": row.get("user_id"),
                            "agent_code": row.get("agent_code"),
                            "hub": row.get("hub"),
                        })
                    elif table_name == "registration_centers":
                        planned_or_inserted_details.setdefault("registration_centers", []).append({
                            "id": pk,
                            "name": row.get("name"),
                            "city": row.get("city"),
                        })

                    if apply:
                        coerced = _coerce_row_for_model(model, row)
                        db.add(model(**coerced))

                if to_insert_ids:
                    inserted_manifest[table_name] = to_insert_ids
                if skipped_ids:
                    skipped_existing[table_name] = skipped_ids

            if apply:
                db.commit()
            else:
                db.rollback()
    finally:
        engine.dispose()

    summary = {
        "mode": "APPLY" if apply else "DRY_RUN",
        "stage": stage,
        "source_db": str(src_path),
        "target": redact_database_url(sync_url),
        "include_biometrics": include_biometrics,
        "biometrics_verified": biometrics_verified,
        "selected_accounts": [
            {"id": u["id"], "email": u["email"], "role": u["role"]} for u in selected_users
        ],
        "preserved_existing_target": preserved_existing_target,
        "planned_or_inserted": inserted_manifest,
        "planned_or_inserted_counts": {k: len(v) for k, v in inserted_manifest.items()},
        "planned_or_inserted_details": planned_or_inserted_details,
        "skipped_existing": skipped_existing,
        "conflicts": conflicts,
        "excluded_by_stage": excluded_by_stage,
        "skipped_incompatible_biometrics_counts": {
            k: len(v) for k, v in skipped_incompatible_biometrics.items()
        },
        "skipped_incompatible_biometrics": skipped_incompatible_biometrics,
    }
    if backup_info:
        summary["backup"] = backup_info

    if apply and manifest_out:
        manifest_payload = {
            "created_at": datetime.now(timezone.utc).isoformat(),
            "source_db": str(src_path),
            "target": redact_database_url(sync_url),
            "inserted": inserted_manifest,
        }
        Path(manifest_out).write_text(json.dumps(manifest_payload, indent=2), encoding="utf-8")
        summary["manifest_file"] = manifest_out

    return summary


def rollback_migration(target_url: str, manifest_path: str) -> Dict[str, int]:
    """
    Reverse an applied migration cleanly by deleting ONLY primary keys recorded in manifest.
    Never touches pre-existing rows or resets tables.
    """
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    inserted: Dict[str, List[str]] = manifest.get("inserted", {})
    sync_url = build_sync_database_url(target_url)
    deleted_counts: Dict[str, int] = {}

    engine = create_engine(sync_url)
    try:
        with Session(engine) as db:
            for table_name, model in ROLLBACK_MODEL_ORDER:
                ids = inserted.get(table_name) or []
                if not ids:
                    continue
                res = db.execute(delete(model).where(model.id.in_(ids)))
                deleted_counts[table_name] = int(res.rowcount or 0)
            db.commit()
    finally:
        engine.dispose()

    return deleted_counts


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Audit and safely migrate FacePay local accounts to PostgreSQL/Supabase.")
    parser.add_argument("--source-db", default="facepay.db", help="Path to local SQLite database (default: facepay.db)")
    parser.add_argument("--target-url", default="", help="Target PostgreSQL URL (prefer TARGET_DATABASE_URL env var)")
    parser.add_argument("--emails", default=",".join(DEFAULT_APPROVED_EMAILS), help="Comma-separated approved emails to migrate")
    parser.add_argument("--include-all-users", action="store_true", help="Include every user row present in source SQLite users table")
    parser.add_argument("--include-biometrics", action="store_true", help="Verify and re-encrypt compatible FacePay biometric templates/samples")
    parser.add_argument("--source-biometric-key", default="", help="Source BIOMETRIC_ENCRYPTION_KEY (prefer env SOURCE_BIOMETRIC_ENCRYPTION_KEY)")
    parser.add_argument("--target-biometric-key", default="", help="Target BIOMETRIC_ENCRYPTION_KEY (prefer env TARGET_BIOMETRIC_ENCRYPTION_KEY)")
    parser.add_argument("--inspect-target", action="store_true", help="Inspect target database users and migration state cleanly")
    parser.add_argument("--compare-local", action="store_true", help="Compare facepay.db vs palmpass.db locally without touching remote DB")
    parser.add_argument("--stage", choices=["accounts", "full"], default="full", help="Migration stage: 'accounts' (clean Stage-1 accounts/wallets/stores/agents at ₹0.00) or 'full'")
    parser.add_argument("--include-demo-centers", action="store_true", help="Include registration_centers rebranded as FacePay Demo Centers (excluded by default in Stage-1)")
    parser.add_argument("--backup", action="store_true", help="Backup target PostgreSQL/Supabase tables cleanly to JSON + SQL")
    parser.add_argument("--backup-out", default="", help="Optional JSON backup output path (defaults to db_backups/...)")
    parser.add_argument("--sql-backup-out", default="", help="Optional PostgreSQL .sql backup output path")
    parser.add_argument("--no-backup", action="store_true", help="Skip automatic pre-apply backup (not recommended)")
    parser.add_argument("--apply", action="store_true", help="Apply writes to target DB (default is safe dry-run)")
    parser.add_argument("--manifest-out", default="migration_manifest.json", help="Rollback manifest output path when --apply is set")
    parser.add_argument("--rollback", action="store_true", help="Rollback inserted IDs listed in --manifest")
    parser.add_argument("--manifest", default="", help="Manifest JSON file to roll back")
    args = parser.parse_args(argv)

    if args.compare_local:
        print(json.dumps(compare_local_databases(), indent=2))
        return 0

    target_url = args.target_url.strip() or os.getenv("TARGET_DATABASE_URL", "").strip() or os.getenv("DATABASE_URL", "").strip()
    if not target_url:
        print("Error: Provide target PostgreSQL URL via TARGET_DATABASE_URL or DATABASE_URL environment variable.")
        return 2

    if args.backup:
        report = backup_target_database(
            target_url,
            backup_out=args.backup_out or None,
            sql_backup_out=args.sql_backup_out or None,
        )
        print(json.dumps(report, indent=2))
        return 0

    if args.inspect_target:
        report = inspect_target_database(target_url)
        print(json.dumps(report, indent=2))
        return 0

    if args.rollback:
        if not args.manifest:
            print("Error: --rollback requires --manifest <path>")
            return 2
        counts = rollback_migration(target_url, args.manifest)
        print(json.dumps({"rolled_back": counts}, indent=2))
        return 0

    emails = [e.strip() for e in args.emails.split(",") if e.strip()]
    src_bio_key = args.source_biometric_key or os.getenv("SOURCE_BIOMETRIC_ENCRYPTION_KEY", "")
    dst_bio_key = args.target_biometric_key or os.getenv("TARGET_BIOMETRIC_ENCRYPTION_KEY", "")

    if args.include_biometrics and not (dst_bio_key or os.getenv("BIOMETRIC_ENCRYPTION_KEY")):
        if os.isatty(0):
            dst_bio_key = getpass.getpass("Target Railway BIOMETRIC_ENCRYPTION_KEY: ")

    summary = migrate_local_sqlite(
        source_db_path=args.source_db,
        target_url=target_url,
        approved_emails=emails,
        include_all_users=args.include_all_users,
        include_biometrics=args.include_biometrics,
        source_biometric_key=src_bio_key or None,
        target_biometric_key=dst_bio_key or None,
        stage=args.stage,
        include_demo_centers=args.include_demo_centers,
        apply=args.apply,
        manifest_out=args.manifest_out if args.apply else None,
        backup_out=args.backup_out or None,
        sql_backup_out=args.sql_backup_out or None,
        create_backup=not args.no_backup,
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
