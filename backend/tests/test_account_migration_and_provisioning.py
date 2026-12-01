import hashlib
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import numpy as np
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.security import hash_password, verify_password
from backend.app.db.migrate_local_to_postgres import (
    _decrypt_with_cipher,
    _encrypt_with_cipher,
    backup_target_database,
    compare_local_databases,
    inspect_target_database,
    migrate_local_sqlite,
    rollback_migration,
)
from backend.app.db.models import (
    AgentProfile,
    BiometricSample,
    BiometricTemplate,
    Device,
    Enrollment,
    LedgerEntry,
    LedgerTransaction,
    PaymentSession,
    CashfreeTopupOrder,
    RegistrationCenter,
    Store,
    User,
    Wallet,
)
from backend.app.db.provision_account import provision_individual_account


def _init_alembic_sqlite_target(db_path: Path) -> str:
    url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    env = os.environ.copy()
    env["DATABASE_URL"] = url
    repo_root = Path(__file__).resolve().parents[2]
    res = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(repo_root),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "c9f4d8e21a02" in res.stdout or "c9f4d8e21a02" in res.stderr or res.returncode == 0
    return url


def _seed_deterministic_facepay_source_db(db_path: Path) -> Path:
    """Create a self-contained deterministic SQLite source DB free of live workspace mutations."""
    _init_alembic_sqlite_target(db_path)
    sync_url = f"sqlite:///{db_path.as_posix()}"
    eng = create_engine(sync_url)
    try:
        src_cipher = AESGCM(hashlib.sha256(settings.BIOMETRIC_ENCRYPTION_KEY.encode("utf-8")).digest())
        raw_vecs = np.full((5, 512), 1.0 / np.sqrt(512.0), dtype=np.float32).tobytes()
        encrypted_tpl = _encrypt_with_cipher(src_cipher, raw_vecs)
        user_pw_hash = hash_password("password123")

        with Session(eng) as db:
            db.add_all([
                User(
                    id="USR-ADMIN-01",
                    name="System Administrator",
                    email="admin@facepay.local",
                    phone="",
                    password_hash=user_pw_hash,
                    role="admin",
                    status="active",
                    workspace="Admin",
                    payment_eligible=True,
                ),
                User(
                    id="USR-STORE-01",
                    name="D-Mart Store Owner",
                    email="store@facepay.local",
                    phone="",
                    password_hash=user_pw_hash,
                    role="store",
                    status="active",
                    workspace="Merchant",
                    payment_eligible=True,
                ),
                User(
                    id="USR-USER-01",
                    name="Aarav Sharma",
                    email="user@facepay.local",
                    phone="",
                    password_hash=user_pw_hash,
                    role="user",
                    status="active",
                    workspace="Personal",
                    email_verified=True,
                    identity_verified=True,
                    payment_eligible=True,
                ),
                User(
                    id="USR-AGENT-01",
                    name="Vikram Patel",
                    email="agent@facepay.local",
                    phone="",
                    password_hash=user_pw_hash,
                    role="agent",
                    status="active",
                    workspace="Agent",
                    payment_eligible=True,
                ),
                User(
                    id="USR-DEMO-FUNDING-POOL",
                    name="FacePay Demo Treasury Pool",
                    email="demo-funding-pool@facepay.internal",
                    phone="",
                    password_hash=user_pw_hash,
                    role="system",
                    status="system",
                    workspace="Treasury",
                    payment_eligible=False,
                ),
                User(
                    id="USR-SHREY-LOCAL",
                    name="Shreyash Desai",
                    email="shreyashdesai@gmail.com",
                    phone="",
                    password_hash=user_pw_hash,
                    role="user",
                    status="active",
                    workspace="Personal",
                    payment_eligible=True,
                ),
            ])
            db.flush()

            db.add(Store(
                id="STR-101",
                name="D-Mart - Store 001",
                owner_id="USR-STORE-01",
                status="Active",
            ))
            db.flush()

            db.add_all([
                Device(id="DEV-101", store_id="STR-101", name="FACEPAY TERMINAL #001", status="Active"),
                Device(id="DEV-102", store_id="STR-101", name="FACEPAY TERMINAL #002", status="Active"),
            ])
            db.add(AgentProfile(
                id="AGT-01",
                user_id="USR-AGENT-01",
                agent_code="FP-AGT-4401",
                name="Vikram Patel",
            ))
            db.add_all([
                Wallet(
                    id="WLT-DEMO-FUNDING-POOL",
                    user_id="USR-DEMO-FUNDING-POOL",
                    wallet_type="demo_funding_source",
                    balance_paise=9_997_740_000,
                    status="active",
                    daily_limit_paise=10_000_000_000,
                ),
                Wallet(
                    id="WLT-USER-01",
                    user_id="USR-USER-01",
                    wallet_type="customer",
                    balance_paise=152300,
                    status="active",
                    daily_limit_paise=2_500_000,
                ),
                Wallet(
                    id="WLT-MERCHANT-01",
                    user_id="USR-STORE-01",
                    wallet_type="merchant",
                    balance_paise=2107700,
                    status="active",
                    daily_limit_paise=10_000_000,
                ),
            ])
            db.flush()

            db.add_all([
                LedgerTransaction(
                    id="TX-SEED-01",
                    transaction_type="topup",
                    idempotency_key="SEED-TOPUP-01",
                    description="Seed User Topup",
                    amount_paise=152300,
                    status="completed",
                ),
                LedgerTransaction(
                    id="TX-SEED-02",
                    transaction_type="payment",
                    idempotency_key="SEED-PAY-02",
                    description="Seed Merchant Settlement",
                    amount_paise=2107700,
                    status="completed",
                ),
            ])
            db.flush()

            db.add_all([
                LedgerEntry(
                    id="LE-SEED-1",
                    transaction_id="TX-SEED-01",
                    wallet_id="WLT-DEMO-FUNDING-POOL",
                    entry_type="debit",
                    amount_paise=152300,
                    balance_after_paise=9_999_847_700,
                ),
                LedgerEntry(
                    id="LE-SEED-2",
                    transaction_id="TX-SEED-01",
                    wallet_id="WLT-USER-01",
                    entry_type="credit",
                    amount_paise=152300,
                    balance_after_paise=152300,
                ),
                LedgerEntry(
                    id="LE-SEED-3",
                    transaction_id="TX-SEED-02",
                    wallet_id="WLT-DEMO-FUNDING-POOL",
                    entry_type="debit",
                    amount_paise=2107700,
                    balance_after_paise=9_997_740_000,
                ),
                LedgerEntry(
                    id="LE-SEED-4",
                    transaction_id="TX-SEED-02",
                    wallet_id="WLT-MERCHANT-01",
                    entry_type="credit",
                    amount_paise=2107700,
                    balance_after_paise=2107700,
                ),
            ])
            db.add(BiometricTemplate(
                id="BIO-USER-01",
                user_id="USR-USER-01",
                template_data=encrypted_tpl,
                status="Active",
                modality="face",
                model_version=settings.BIOMETRIC_MODEL_VERSION,
                preprocessing_version=settings.BIOMETRIC_PREPROCESSING_VERSION,
            ))
            db.commit()
    finally:
        eng.dispose()

    # Add an orphan store cleanly with FK enforcement off to verify orphan filtering
    with sqlite3.connect(str(db_path)) as con:
        con.execute("PRAGMA foreign_keys=OFF")
        con.execute(
            "INSERT INTO stores (id, name, address, owner_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))",
            ("STR-ORPHAN-99", "Orphan Test Store", "", "USR-NONEXISTENT-99", "Active"),
        )
        con.commit()
    return db_path


def _seed_deterministic_palmpass_source_db(db_path: Path) -> Path:
    """Create a deterministic legacy PalmPass SQLite DB with incompatible palm templates."""
    _init_alembic_sqlite_target(db_path)
    sync_url = f"sqlite:///{db_path.as_posix()}"
    eng = create_engine(sync_url)
    try:
        pw_hash = hash_password("password123")
        with Session(eng) as db:
            db.add_all([
                User(id="USR-ADMIN-01", name="Legacy Admin", email="admin@palmpass.local", password_hash=pw_hash, role="admin", status="active"),
                User(id="USR-STORE-01", name="Legacy Store", email="store@palmpass.local", password_hash=pw_hash, role="store", status="active"),
                User(id="USR-USER-01", name="Legacy User", email="user@palmpass.local", password_hash=pw_hash, role="user", status="active", payment_eligible=True),
            ])
            db.flush()
            db.add(Enrollment(id="ENR-LEGACY-01", user_id="USR-USER-01", status="completed"))
            db.flush()
            db.add_all([
                BiometricTemplate(
                    id="BIO-PALM-01",
                    user_id="USR-USER-01",
                    template_data="bGVnYWN5",
                    status="Active",
                    modality="palm",
                    model_version="mobilenet_v3_siamese_v1",
                ),
                BiometricTemplate(
                    id="BIO-PALM-02",
                    user_id="USR-STORE-01",
                    template_data="bGVnYWN5",
                    status="Superseded",
                    modality="palm",
                    model_version="mobilenet_v3_siamese_v1",
                ),
            ])
            db.add_all([
                BiometricSample(
                    id=f"SMP-PALM-{i:03d}",
                    enrollment_id="ENR-LEGACY-01",
                    user_id="USR-USER-01",
                    sample_index=i,
                    encrypted_embedding="bGVnYWN5",
                    model_version="mobilenet_v3_siamese_v1",
                )
                for i in range(100)
            ])
            db.commit()
    finally:
        eng.dispose()
    return db_path


def test_dry_run_apply_rollback_and_biometric_reencryption(tmp_path: Path):
    source_db = _seed_deterministic_facepay_source_db(tmp_path / "fixture_facepay.db")

    target_db = tmp_path / "target_supabase_sim.db"
    target_url = _init_alembic_sqlite_target(target_db)
    manifest_path = tmp_path / "manifest.json"

    # Pre-seed an existing account on target to verify non-destructive preservation + safe rollback
    preexisting = provision_individual_account(
        target_url=target_url,
        email="preexisting@example.org",
        name="Pre Existing Admin",
        role="admin",
        password="UniqueStrongPassword#2026",
    )

    # 1. Dry-run must write zero new users
    dry = migrate_local_sqlite(
        source_db_path=str(source_db),
        target_url=target_url,
        include_biometrics=False,
        apply=False,
    )
    assert dry["mode"] == "DRY_RUN"
    assert len(dry["planned_or_inserted"]["users"]) == 5
    # Only the 1 real store (STR-101) should be planned; 66 orphan test stores excluded
    assert dry["planned_or_inserted"]["stores"] == ["STR-101"]
    assert inspect_target_database(target_url)["user_count"] == 1

    # 2. Including biometrics MUST fail closed when target key is missing
    with pytest.raises(ValueError, match="target-biometric-key"):
        migrate_local_sqlite(
            source_db_path=str(source_db),
            target_url=target_url,
            include_biometrics=True,
            apply=False,
        )

    # 3. Apply migration with explicit target Railway BIOMETRIC_ENCRYPTION_KEY re-encryption
    new_railway_bio_key = "railway-prod-unique-biometric-key-32bytes-2026"
    applied = migrate_local_sqlite(
        source_db_path=str(source_db),
        target_url=target_url,
        include_biometrics=True,
        target_biometric_key=new_railway_bio_key,
        apply=True,
        manifest_out=str(manifest_path),
    )
    assert applied["mode"] == "APPLY"
    assert applied["biometrics_verified"] is True
    assert manifest_path.exists()

    # Verify DB contents, wallets, ledger parity, store/agent links, and re-encrypted biometric key
    sync_url = f"sqlite:///{target_db.as_posix()}"
    eng = create_engine(sync_url)
    try:
        with Session(eng) as db:
            users = {u.email: u for u in db.scalars(select(User)).all()}
            assert "preexisting@example.org" in users
            assert "user@facepay.local" in users
            assert "store@facepay.local" in users
            assert "admin@facepay.local" in users
            assert "agent@facepay.local" in users
            assert "demo-funding-pool@facepay.internal" in users

            # Preserved Argon2id password hash matches source localhost DB byte-for-byte
            import sqlite3
            with sqlite3.connect(str(source_db)) as src_con:
                src_hash = src_con.execute(
                    "SELECT password_hash FROM users WHERE email='user@facepay.local'"
                ).fetchone()[0]
            assert users["user@facepay.local"].password_hash == src_hash
            assert users["user@facepay.local"].password_hash.startswith("$argon2")
            assert verify_password("UniqueStrongPassword#2026", users["preexisting@example.org"].password_hash)

            # Preserved wallets and balances without reset
            user_wallet = db.scalar(select(Wallet).where(Wallet.id == "WLT-USER-01"))
            merch_wallet = db.scalar(select(Wallet).where(Wallet.id == "WLT-MERCHANT-01"))
            assert user_wallet is not None and user_wallet.balance_paise == 152300
            assert merch_wallet is not None and merch_wallet.balance_paise == 2107700

            # Ledger net matches wallet balances
            net_user = db.execute(
                text(
                    "SELECT COALESCE(SUM(CASE WHEN entry_type='credit' THEN amount_paise ELSE -amount_paise END),0) "
                    "FROM ledger_entries WHERE wallet_id='WLT-USER-01'"
                )
            ).scalar_one()
            assert net_user == user_wallet.balance_paise

            # Only STR-101 + its 2 devices migrated (no orphan stores)
            stores = db.scalars(select(Store)).all()
            assert [s.id for s in stores] == ["STR-101"]
            devices = db.scalars(select(Device)).all()
            assert {d.id for d in devices} == {"DEV-101", "DEV-102"}
            assert db.scalar(select(AgentProfile).where(AgentProfile.user_id == "USR-AGENT-01")) is not None

            # Biometric templates were re-encrypted for the Railway production key
            active_tmpl = db.scalar(
                select(BiometricTemplate).where(
                    BiometricTemplate.user_id == "USR-USER-01",
                    BiometricTemplate.status == "Active",
                )
            )
            assert active_tmpl is not None
            assert active_tmpl.model_version == "insightface_buffalo_s_mbf_v1"

            new_cipher = AESGCM(hashlib.sha256(new_railway_bio_key.encode("utf-8")).digest())
            old_cipher = AESGCM(hashlib.sha256(settings.BIOMETRIC_ENCRYPTION_KEY.encode("utf-8")).digest())
            raw_vec = _decrypt_with_cipher(new_cipher, active_tmpl.template_data)
            assert len(raw_vec) == 10240
            with pytest.raises(Exception):
                _decrypt_with_cipher(old_cipher, active_tmpl.template_data)
    finally:
        eng.dispose()

    # 4. Second run must be idempotent (skips everything, overwrites nothing)
    second = migrate_local_sqlite(
        source_db_path=str(source_db),
        target_url=target_url,
        include_biometrics=True,
        target_biometric_key=new_railway_bio_key,
        apply=True,
    )
    assert second["planned_or_inserted"] == {}
    assert len(second["skipped_existing"]["users"]) == 5

    # 5. Rollback deletes ONLY manifest records while preserving pre-existing account
    rolled_back = rollback_migration(target_url, str(manifest_path))
    assert rolled_back["users"] == 5
    after_rb = inspect_target_database(target_url)
    assert after_rb["user_count"] == 1
    assert after_rb["users"][0]["id"] == preexisting["user_id"]
    assert after_rb["wallet_count"] == 0
    assert after_rb["ledger_transaction_count"] == 0


def test_provision_individual_account_without_hardcoded_demo_passwords(tmp_path: Path):
    target_db = tmp_path / "provision_sim.db"
    target_url = _init_alembic_sqlite_target(target_db)

    cust = provision_individual_account(
        target_url=target_url,
        email="academic.tester@university.edu",
        name="Academic Customer",
        role="user",
        initial_balance_paise=50000,
        fund_from_demo_treasury=True,
    )
    assert cust["generated_password"] and len(cust["generated_password"]) >= 20
    assert cust["balance_paise"] == 50000
    assert cust["wallet_id"]

    merch = provision_individual_account(
        target_url=target_url,
        email="merchant.tester@university.edu",
        name="Campus Store Owner",
        role="store",
        store_name="Campus Bookshop",
        password="MerchantStrong#Pass2026",
    )
    assert merch["generated_password"] is None
    assert merch["store_id"] and merch["device_id"]

    # Duplicate email must fail cleanly without overwriting
    with pytest.raises(ValueError, match="already exists"):
        provision_individual_account(
            target_url=target_url,
            email="academic.tester@university.edu",
            name="Overwrite Attempt",
            role="user",
        )


def test_backup_compare_legacy_palmpass_filter_and_conflict_preservation(tmp_path: Path):
    facepay_db = _seed_deterministic_facepay_source_db(tmp_path / "compare_facepay.db")
    palmpass_db = _seed_deterministic_palmpass_source_db(tmp_path / "compare_palmpass.db")

    cmp_report = compare_local_databases(str(facepay_db), str(palmpass_db))
    assert cmp_report["recommended_authoritative_source"] == str(facepay_db)
    assert cmp_report["facepay_db"]["compatible_face_templates"] >= 1
    assert cmp_report["palmpass_db"]["compatible_face_templates"] == 0
    assert cmp_report["palmpass_db"]["incompatible_or_legacy_templates"] == 2
    assert len(cmp_report["cross_db_id_conflicts"]) >= 3

    target_db = tmp_path / "target_conflict_sim.db"
    target_url = _init_alembic_sqlite_target(target_db)

    # Simulate newer existing production account for shreyashdesai@gmail.com with a newer Supabase UUID
    newer = provision_individual_account(
        target_url=target_url,
        email="shreyashdesai@gmail.com",
        name="Newer Mobile Customer",
        role="user",
        password="NewerProdPassword#2026",
    )

    backup_file = tmp_path / "pre_migration.backup.json"
    summary = migrate_local_sqlite(
        source_db_path=str(facepay_db),
        target_url=target_url,
        include_all_users=True,
        include_biometrics=True,
        target_biometric_key="prod-bio-key-32-bytes-unique-2026",
        apply=True,
        manifest_out=str(tmp_path / "manifest_all.json"),
        backup_out=str(backup_file),
    )
    assert backup_file.exists()
    assert summary["backup"]["table_counts"]["users"] == 1
    # Newer production shreyashdesai@gmail.com must be preserved via conflict detection
    assert any(c["email"] == "shreyashdesai@gmail.com" for c in summary["conflicts"])
    assert len(summary["planned_or_inserted"]["users"]) == 5

    # Verify newer production account remained completely untouched (UUID and password preserved)
    inspected = inspect_target_database(target_url)
    shrey_rows = [u for u in inspected["users"] if u["email"] == "shreyashdesai@gmail.com"]
    assert len(shrey_rows) == 1
    assert shrey_rows[0]["id"] == newer["user_id"]

    # Now test migrating legacy palmpass.db: incompatible palm-vein templates MUST be skipped and payment_eligible=False
    pp_target_db = tmp_path / "target_legacy_palmpass.db"
    pp_target_url = _init_alembic_sqlite_target(pp_target_db)
    pp_summary = migrate_local_sqlite(
        source_db_path=str(palmpass_db),
        target_url=pp_target_url,
        include_all_users=True,
        include_biometrics=True,
        target_biometric_key="prod-bio-key-32-bytes-unique-2026",
        apply=True,
        create_backup=False,
    )
    assert pp_summary["skipped_incompatible_biometrics_counts"]["biometric_templates"] == 2
    assert pp_summary["skipped_incompatible_biometrics_counts"]["biometric_samples"] == 100
    assert "biometric_templates" not in pp_summary["planned_or_inserted"]
    pp_inspect = inspect_target_database(pp_target_url)
    assert pp_inspect["biometric_template_count"] == 0
    for u in pp_inspect["users"]:
        if u["role"] == "user":
            assert u["payment_eligible"] is False


def test_stage1_accounts_migration_preserves_production_pool_and_writes_restorable_sql(tmp_path: Path):
    facepay_db = _seed_deterministic_facepay_source_db(tmp_path / "stage1_facepay.db")

    target_db = tmp_path / "prod_clone_stage1.db"
    target_url = _init_alembic_sqlite_target(target_db)

    # Seed simulated existing production rows including shared WLT-DEMO-FUNDING-POOL & 1 active topup
    sync_url = f"sqlite:///{target_db.as_posix()}"
    eng = create_engine(sync_url)
    try:
        with Session(eng) as db:
            db.add(User(
                id="USR-DEMO-FUNDING-POOL",
                name="FacePay Demo Treasury Pool",
                email="demo-funding-pool@facepay.internal",
                phone="",
                password_hash="$argon2id$v=19$m=19456,t=2,p=1$placeholder$hash",
                role="system",
                status="system",
                workspace="Treasury",
            ))
            db.add(User(
                id="PROD-USER-EXISTING",
                name="Existing Production User",
                email="existing.prod@example.org",
                phone="",
                password_hash="$argon2id$v=19$m=19456,t=2,p=1$placeholder$hash",
                role="user",
                status="active",
                workspace="Personal",
                payment_eligible=False,
            ))
            db.flush()
            db.add(Wallet(
                id="WLT-DEMO-FUNDING-POOL",
                user_id="USR-DEMO-FUNDING-POOL",
                wallet_type="demo_funding_source",
                balance_paise=9_999_900_000,
                status="active",
                daily_limit_paise=10_000_000_000,
            ))
            db.add(Wallet(
                id="WLT-PROD-EXISTING",
                user_id="PROD-USER-EXISTING",
                wallet_type="customer",
                balance_paise=100_000,
                status="active",
                daily_limit_paise=2_500_000,
            ))
            db.add(LedgerTransaction(
                id="TX-PROD-01",
                transaction_type="topup",
                idempotency_key="PROD-TOPUP-01",
                description="Live Topup",
                amount_paise=100_000,
                status="completed",
            ))
            db.flush()
            db.add_all([
                LedgerEntry(
                    id="LE-PROD-1",
                    transaction_id="TX-PROD-01",
                    wallet_id="WLT-DEMO-FUNDING-POOL",
                    entry_type="debit",
                    amount_paise=100_000,
                    balance_after_paise=9_999_900_000,
                ),
                LedgerEntry(
                    id="LE-PROD-2",
                    transaction_id="TX-PROD-01",
                    wallet_id="WLT-PROD-EXISTING",
                    entry_type="credit",
                    amount_paise=100_000,
                    balance_after_paise=100_000,
                ),
            ])
            db.commit()
    finally:
        eng.dispose()

    json_bk = tmp_path / "stage1_pre.backup.json"
    sql_bk = tmp_path / "stage1_pre.backup.sql"
    manifest_path = tmp_path / "stage1_manifest.json"

    # Guard: Stage-1 refuses --include-biometrics
    with pytest.raises(ValueError, match="excludes biometric templates"):
        migrate_local_sqlite(
            source_db_path=str(facepay_db),
            target_url=target_url,
            stage="accounts",
            include_biometrics=True,
            target_biometric_key="unused-key",
        )

    # Dry-run first
    dry = migrate_local_sqlite(
        source_db_path=str(facepay_db),
        target_url=target_url,
        stage="accounts",
        apply=False,
    )
    assert dry["mode"] == "DRY_RUN"
    assert dry["stage"] == "accounts"
    assert dry["planned_or_inserted_counts"] == {
        "users": 4,
        "wallets": 2,
        "stores": 1,
        "devices": 2,
        "agent_profiles": 1,
    }
    assert len(dry["conflicts"]) == 2  # USR-DEMO-FUNDING-POOL and WLT-DEMO-FUNDING-POOL skipped
    assert all(d["ready"] is False for d in dry["planned_or_inserted_details"]["devices"])
    assert all(u["payment_eligible"] is False for u in dry["planned_or_inserted_details"]["users"])

    # Apply Stage-1 with complete JSON + SQL backup
    applied = migrate_local_sqlite(
        source_db_path=str(facepay_db),
        target_url=target_url,
        stage="accounts",
        apply=True,
        manifest_out=str(manifest_path),
        backup_out=str(json_bk),
        sql_backup_out=str(sql_bk),
    )
    assert json_bk.exists() and sql_bk.exists()
    sql_text = sql_bk.read_text(encoding="utf-8")
    assert sql_text.startswith("-- FacePay PostgreSQL Pre-Migration Backup")
    assert "BEGIN;" in sql_text and "COMMIT;" in sql_text
    assert 'INSERT INTO "alembic_version"' in sql_text
    assert 'INSERT INTO "users"' in sql_text
    assert "WLT-DEMO-FUNDING-POOL" in sql_text

    # Test restoring the generated PostgreSQL SQL backup inside an independent isolated database
    sql_restore_db = tmp_path / "sql_restore_verify.db"
    _init_alembic_sqlite_target(sql_restore_db)
    import sqlite3
    with sqlite3.connect(str(sql_restore_db)) as rcon:
        rcon.executescript(sql_text)
        assert rcon.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 2
        assert rcon.execute("SELECT balance_paise FROM wallets WHERE id='WLT-DEMO-FUNDING-POOL'").fetchone()[0] == 9_999_900_000
        assert rcon.execute("SELECT COUNT(*) FROM ledger_transactions").fetchone()[0] == 1

    # Verify target DB post-Stage-1: zero historical ledger/payment/biometric pollution, untouched pool, parity preserved
    eng2 = create_engine(sync_url)
    try:
        with Session(eng2) as db:
            users_by_email = {u.email: u for u in db.scalars(select(User)).all()}
            assert {"admin@facepay.local", "store@facepay.local", "agent@facepay.local", "user@facepay.local"}.issubset(users_by_email)
            for email_key in ("admin@facepay.local", "store@facepay.local", "agent@facepay.local", "user@facepay.local"):
                assert users_by_email[email_key].payment_eligible is False

            for dev in db.scalars(select(Device)).all():
                assert dev.ready is False
                assert "not connected" in dev.message.lower()

            pool_w = db.get(Wallet, "WLT-DEMO-FUNDING-POOL")
            assert pool_w is not None and pool_w.balance_paise == 9_999_900_000
            prod_w = db.get(Wallet, "WLT-PROD-EXISTING")
            assert prod_w is not None and prod_w.balance_paise == 100_000
            user_w = db.get(Wallet, "WLT-USER-01")
            merch_w = db.get(Wallet, "WLT-MERCHANT-01")
            assert user_w is not None and user_w.balance_paise == 0
            assert merch_w is not None and merch_w.balance_paise == 0

            # No localhost payment sessions, Cashfree orders, biometrics, PalmPay demo centers, or extra ledger txns imported
            assert len(db.scalars(select(LedgerTransaction)).all()) == 1
            assert len(db.scalars(select(LedgerEntry)).all()) == 2
            assert len(db.scalars(select(PaymentSession)).all()) == 0
            assert len(db.scalars(select(CashfreeTopupOrder)).all()) == 0
            assert len(db.scalars(select(BiometricTemplate)).all()) == 0
            assert len(db.scalars(select(RegistrationCenter)).all()) == 0
    finally:
        eng2.dispose()

    # Verify rollback cleanly restores original pre-Stage-1 user/wallet state
    rb = rollback_migration(target_url, str(manifest_path))
    assert rb["users"] == 4
    after_rb = inspect_target_database(target_url)
    assert after_rb["user_count"] == 2
    assert after_rb["wallet_count"] == 2
