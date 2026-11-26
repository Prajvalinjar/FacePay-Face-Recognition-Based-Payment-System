"""
Safe CLI to provision individually secured FacePay accounts in PostgreSQL/Supabase
without hardcoding or publishing default demo passwords.
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import secrets
import string
import uuid
from typing import Optional, Sequence

from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session

from backend.app.core.security import hash_password
from backend.app.db.models import (
    AgentProfile,
    AuditLog,
    Device,
    LedgerEntry,
    LedgerTransaction,
    PasswordResetToken,
    Store,
    User,
    UserSession,
    Wallet,
)
from backend.app.db.session import build_sync_database_url, redact_database_url


def _generate_strong_password(length: int = 20) -> str:
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*-_"
    required = [
        secrets.choice(string.ascii_uppercase),
        secrets.choice(string.ascii_lowercase),
        secrets.choice(string.digits),
        secrets.choice("!@#$%^&*-_"),
    ]
    rest = [secrets.choice(alphabet) for _ in range(max(12, length) - len(required))]
    chars = required + rest
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def provision_individual_account(
    *,
    target_url: str,
    email: str,
    name: str,
    role: str,
    password: Optional[str] = None,
    phone: str = "",
    workspace: Optional[str] = None,
    store_name: Optional[str] = None,
    email_verified: bool = True,
    identity_verified: bool = True,
    payment_eligible: bool = False,
    initial_balance_paise: int = 0,
    fund_from_demo_treasury: bool = False,
) -> dict:
    if role not in {"user", "store", "agent", "admin"}:
        raise ValueError(f"Invalid role {role!r}; expected user, store, agent, or admin.")
    if initial_balance_paise < 0:
        raise ValueError("initial_balance_paise cannot be negative.")
    if initial_balance_paise > 0 and not fund_from_demo_treasury:
        raise ValueError("Non-zero initial balance requires fund_from_demo_treasury=True for balanced double-entry accounting.")

    generated_password: Optional[str] = None
    raw_password = password
    if not raw_password:
        raw_password = _generate_strong_password()
        generated_password = raw_password
    if len(raw_password) < 10:
        raise ValueError("Password must be at least 10 characters long.")

    normalized_email = email.strip().lower()
    sync_url = build_sync_database_url(target_url)
    engine = create_engine(sync_url)

    try:
        with Session(engine) as db:
            existing = db.execute(
                select(User).where(func.lower(User.email) == normalized_email)
            ).scalar_one_or_none()
            if existing:
                raise ValueError(f"Account already exists for {normalized_email}; refusing to overwrite existing user.")

            uid = str(uuid.uuid4())
            user = User(
                id=uid,
                name=name.strip(),
                email=normalized_email,
                phone=phone.strip(),
                password_hash=hash_password(raw_password),
                role=role,
                status="active",
                workspace=workspace or (store_name or ("FacePay Operations" if role in {"admin", "agent"} else "Personal")),
                email_verified=email_verified,
                phone_verified=False,
                identity_verified=identity_verified,
                identity_verification_level="provisioned_admin" if identity_verified else "unverified",
                payment_eligible=payment_eligible,
            )
            db.add(user)
            db.flush()

            created_wallet_id: Optional[str] = None
            if role in {"user", "store"} or initial_balance_paise > 0:
                wallet_id = str(uuid.uuid4())
                wallet = Wallet(
                    id=wallet_id,
                    user_id=uid,
                    balance_paise=0,
                    wallet_type="merchant" if role == "store" else "customer",
                    status="active",
                    daily_limit_paise=10000000 if role == "store" else 2500000,
                )
                db.add(wallet)
                db.flush()
                created_wallet_id = wallet_id

                if initial_balance_paise > 0 and fund_from_demo_treasury:
                    treasury = db.execute(
                        select(Wallet).where(Wallet.id == "WLT-DEMO-FUNDING-POOL")
                    ).scalar_one_or_none()
                    if not treasury:
                        treasury_user = db.execute(
                            select(User).where(User.id == "USR-DEMO-FUNDING-POOL")
                        ).scalar_one_or_none()
                        if not treasury_user:
                            treasury_user = User(
                                id="USR-DEMO-FUNDING-POOL",
                                name="FacePay Demo Treasury Pool",
                                email="demo-funding-pool@facepay.internal",
                                phone="",
                                password_hash=hash_password(_generate_strong_password(32)),
                                role="system",
                                status="system",
                                workspace="FacePay Simulated Treasury",
                                email_verified=True,
                                identity_verified=True,
                                payment_eligible=False,
                            )
                            db.add(treasury_user)
                            db.flush()
                        treasury = Wallet(
                            id="WLT-DEMO-FUNDING-POOL",
                            user_id="USR-DEMO-FUNDING-POOL",
                            balance_paise=10_000_000_000,
                            wallet_type="demo_funding_source",
                            status="active",
                            daily_limit_paise=10_000_000_000,
                        )
                        db.add(treasury)
                        db.flush()

                    if treasury.balance_paise < initial_balance_paise:
                        raise ValueError("Simulated treasury wallet balance insufficient.")
                    treasury.balance_paise -= initial_balance_paise
                    wallet.balance_paise += initial_balance_paise

                    tx_id = str(uuid.uuid4())
                    db.add(LedgerTransaction(
                        id=tx_id,
                        transaction_type="topup",
                        idempotency_key=f"PROV-TOPUP-{tx_id}",
                        description="Simulated Demo Opening Allocation",
                        amount_paise=initial_balance_paise,
                        status="completed",
                    ))
                    db.add_all([
                        LedgerEntry(
                            id=str(uuid.uuid4()),
                            transaction_id=tx_id,
                            wallet_id=treasury.id,
                            entry_type="debit",
                            amount_paise=initial_balance_paise,
                            balance_after_paise=treasury.balance_paise,
                        ),
                        LedgerEntry(
                            id=str(uuid.uuid4()),
                            transaction_id=tx_id,
                            wallet_id=wallet.id,
                            entry_type="credit",
                            amount_paise=initial_balance_paise,
                            balance_after_paise=wallet.balance_paise,
                        ),
                    ])

            created_store_id: Optional[str] = None
            created_device_id: Optional[str] = None
            if role == "store":
                created_store_id = f"STR-{uuid.uuid4().hex[:8].upper()}"
                db.add(Store(
                    id=created_store_id,
                    name=store_name or f"{name.strip()} Store",
                    owner_id=uid,
                    address="FacePay Production Storefront",
                    status="Active",
                ))
                db.flush()
                created_device_id = f"DEV-{uuid.uuid4().hex[:8].upper()}"
                db.add(Device(
                    id=created_device_id,
                    store_id=created_store_id,
                    name="POS Terminal #1",
                    device_type="browser-rgb",
                    hardware_id=f"HW-{uuid.uuid4().hex[:6].upper()}",
                    status="Active",
                    ready=True,
                    message="Online and ready for face scan",
                ))

            created_agent_code: Optional[str] = None
            if role == "agent":
                created_agent_code = f"FP-AGT-{uuid.uuid4().hex[:6].upper()}"
                db.add(AgentProfile(
                    id=str(uuid.uuid4()),
                    user_id=uid,
                    agent_code=created_agent_code,
                    name=name.strip(),
                    certification="L2 CERTIFIED",
                    hub="Field Operations Hub",
                    device_name="Portable Biometric Terminal",
                    scanner_id=f"#AGT-{uuid.uuid4().hex[:4].upper()}",
                    battery_pct=100,
                    status="Active",
                ))

            db.commit()

            return {
                "target": redact_database_url(sync_url),
                "user_id": uid,
                "email": normalized_email,
                "role": role,
                "wallet_id": created_wallet_id,
                "balance_paise": initial_balance_paise,
                "store_id": created_store_id,
                "device_id": created_device_id,
                "agent_code": created_agent_code,
                "generated_password": generated_password,
            }
    finally:
        engine.dispose()


def reset_account_password(
    *,
    target_url: str,
    email: str,
    password: Optional[str] = None,
    activate: bool = False,
) -> dict:
    """Safely update an existing user's Argon2id password without modifying wallets, ledger, or templates."""
    generated_password: Optional[str] = None
    raw_password = password
    if not raw_password:
        raw_password = _generate_strong_password()
        generated_password = raw_password
    if len(raw_password) < 10:
        raise ValueError("Password must be at least 10 characters long.")

    normalized_email = email.strip().lower()
    sync_url = build_sync_database_url(target_url)
    engine = create_engine(sync_url)

    try:
        with Session(engine) as db:
            user = db.execute(
                select(User).where(func.lower(User.email) == normalized_email)
            ).scalar_one_or_none()
            if not user:
                raise ValueError(f"No account found for {normalized_email}.")

            prev_status = user.status
            user.password_hash = hash_password(raw_password)
            if activate and user.status != "system":
                user.status = "active"

            db.execute(delete(UserSession).where(UserSession.user_id == user.id))
            db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
            db.add(AuditLog(
                actor_id=user.id,
                action="admin.cli_password_reset",
                resource_type="user",
                resource_id=user.id,
                details={
                    "role": user.role,
                    "previous_status": prev_status,
                    "new_status": user.status,
                },
            ))
            db.commit()

            return {
                "target": redact_database_url(sync_url),
                "user_id": user.id,
                "email": user.email,
                "role": user.role,
                "previous_status": prev_status,
                "status": user.status,
                "sessions_revoked": True,
                "generated_password": generated_password,
            }
    finally:
        engine.dispose()


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Provision or recover individual FacePay accounts cleanly without hardcoded passwords.")
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", default="")
    parser.add_argument("--role", choices=["user", "store", "agent", "admin"], default="user")
    parser.add_argument("--phone", default="")
    parser.add_argument("--workspace", default="")
    parser.add_argument("--store-name", default="")
    parser.add_argument("--target-url", default="", help="Prefer TARGET_DATABASE_URL or DATABASE_URL env var")
    parser.add_argument("--password-env", default="", help="Environment variable holding password cleanly")
    parser.add_argument("--prompt-password", action="store_true", help="Prompt interactively for password via getpass")
    parser.add_argument("--reset-password", action="store_true", help="Reset password on an existing account instead of creating a new one")
    parser.add_argument("--activate", action="store_true", help="When used with --reset-password, set status='active'")
    parser.add_argument("--payment-eligible", action="store_true")
    parser.add_argument("--initial-balance-paise", type=int, default=0)
    parser.add_argument("--fund-from-demo-treasury", action="store_true")
    args = parser.parse_args(argv)

    target_url = args.target_url.strip() or os.getenv("TARGET_DATABASE_URL", "").strip() or os.getenv("DATABASE_URL", "").strip()
    if not target_url:
        print("Error: Provide TARGET_DATABASE_URL or DATABASE_URL environment variable.")
        return 2

    pw: Optional[str] = None
    if args.password_env:
        pw = os.getenv(args.password_env, "")
        if not pw:
            print(f"Error: Environment variable {args.password_env} is empty.")
            return 2
    elif args.prompt_password:
        pw = getpass.getpass("New account password (>=10 chars): ")

    if args.reset_password:
        result = reset_account_password(
            target_url=target_url,
            email=args.email,
            password=pw,
            activate=args.activate,
        )
        print(json.dumps(result, indent=2))
        return 0

    if not args.name.strip():
        print("Error: --name is required when provisioning a new account.")
        return 2

    result = provision_individual_account(
        target_url=target_url,
        email=args.email,
        name=args.name,
        role=args.role,
        password=pw,
        phone=args.phone,
        workspace=args.workspace or None,
        store_name=args.store_name or None,
        payment_eligible=args.payment_eligible,
        initial_balance_paise=args.initial_balance_paise,
        fund_from_demo_treasury=args.fund_from_demo_treasury,
    )
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
