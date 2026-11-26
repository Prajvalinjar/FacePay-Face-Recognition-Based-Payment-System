import hashlib
import os
import subprocess
import sys
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

from backend.app.core.security import verify_password
from backend.app.db.migrate_local_to_postgres import (
    _decrypt_with_cipher,
    backup_target_database,
    compare_local_databases,
    inspect_target_database,
    migrate_local_sqlite,
    rollback_migration,
)
from backend.app.db.models import (
    AgentProfile,
    BiometricTemplate,
    Device,
    LedgerEntry,
    LedgerTransaction,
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


def test_dry_run_apply_rollback_and_biometric_reencryption(tmp_path: Path):
    source_db = Path(__file__).resolve().parents[2] / "facepay.db"
    if not source_db.exists():
        pytest.skip("Local facepay.db not present in workspace")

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
            old_cipher = AESGCM(hashlib.sha256(b"palmpass-aes256-master-key-2026-v2").digest())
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
    repo_root = Path(__file__).resolve().parents[2]
    facepay_db = repo_root / "facepay.db"
    palmpass_db = repo_root / "palmpass.db"
    if not facepay_db.exists() or not palmpass_db.exists():
        pytest.skip("Local facepay.db / palmpass.db not present")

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
