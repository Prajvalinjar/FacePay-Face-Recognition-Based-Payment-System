"""
Non-destructive Biometric Template Compatibility Audit & Targeted Repair Utility.

Guarantees:
- Never deletes user accounts, wallets, balances, or transaction history.
- Never fabricates or converts incompatible embeddings (e.g. legacy 128-d MobileNet/SFace -> 512-d MBF).
- Dry-run by default (`--apply` required to persist changes).
- Preserves all valid active 512-d InsightFace MBF templates untouched.
- Deduplicates redundant multiple Active templates per user (superseding older copies).
- Flags genuinely incompatible or corrupted Active templates as ReEnrollmentRequired with audit trail.
"""

from __future__ import annotations

import argparse
import asyncio
import json
from typing import Any, Dict, List

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.db.models.audit import AuditLog
from backend.app.db.models.biometric import BiometricTemplate
from backend.app.db.models.user import User
from backend.app.db.session import AsyncSessionLocal
from backend.app.ml.adapter import ml_adapter


async def audit_and_repair_biometrics(
    db: AsyncSession,
    *,
    apply: bool = False,
) -> Dict[str, Any]:
    """Audit all biometric templates and optionally apply safe non-destructive remediation."""
    rows = (
        await db.execute(
            select(BiometricTemplate, User)
            .outerjoin(User, BiometricTemplate.user_id == User.id)
            .order_by(BiometricTemplate.user_id.asc(), BiometricTemplate.version.desc(), BiometricTemplate.created_at.desc())
        )
    ).all()

    report: Dict[str, Any] = {
        "apply": apply,
        "total_templates": len(rows),
        "valid_active": 0,
        "superseded_or_inactive": 0,
        "duplicate_active_found": 0,
        "duplicate_active_superseded": 0,
        "incompatible_or_corrupt": [],
        "orphaned": [],
        "repaired_count": 0,
    }

    seen_active_users: set[str] = set()

    for tmpl, user in rows:
        if user is None:
            report["orphaned"].append(
                {"template_id": tmpl.id, "user_id": tmpl.user_id, "status": tmpl.status}
            )
            continue

        if tmpl.status not in ("Active", "ReviewRequired"):
            report["superseded_or_inactive"] += 1
            continue

        compat = ml_adapter.assess_template_compatibility(
            model_version=tmpl.model_version,
            preprocessing_version=tmpl.preprocessing_version,
            encrypted_template=tmpl.template_data,
        )

        if not compat["compatible"]:
            entry = {
                "template_id": tmpl.id,
                "user_id": tmpl.user_id,
                "email": user.email,
                "status": tmpl.status,
                "model_version": tmpl.model_version,
                "code": compat["code"],
                "reason": compat["reason"],
            }
            report["incompatible_or_corrupt"].append(entry)
            if apply:
                prev_status = tmpl.status
                tmpl.status = "ReEnrollmentRequired"
                tmpl.review_reason = compat["reason"] or "Incompatible or corrupt biometric template requires fresh enrollment."
                user.payment_eligible = False
                user.express_checkout_enabled = False
                db.add(
                    AuditLog(
                        actor_id="SYSTEM",
                        action="biometric.compatibility_flagged",
                        resource_type="biometric_template",
                        resource_id=tmpl.id,
                        details={
                            "user_id": tmpl.user_id,
                            "previous_status": prev_status,
                            "code": compat["code"],
                            "reason": compat["reason"],
                        },
                    )
                )
                report["repaired_count"] += 1
            continue

        if tmpl.status == "Active":
            if tmpl.user_id in seen_active_users:
                report["duplicate_active_found"] += 1
                if apply:
                    tmpl.status = "Superseded"
                    tmpl.review_reason = "Superseded redundant active biometric template copy during compatibility audit."
                    db.add(
                        AuditLog(
                            actor_id="SYSTEM",
                            action="biometric.duplicate_active_superseded",
                            resource_type="biometric_template",
                            resource_id=tmpl.id,
                            details={"user_id": tmpl.user_id, "version": tmpl.version},
                        )
                    )
                    report["duplicate_active_superseded"] += 1
                    report["repaired_count"] += 1
                continue
            seen_active_users.add(tmpl.user_id)
            report["valid_active"] += 1

    if apply and report["repaired_count"] > 0:
        await db.commit()
        ml_adapter.invalidate_template_cache()

    return report


async def _main(apply: bool) -> None:
    async with AsyncSessionLocal() as db:
        summary = await audit_and_repair_biometrics(db, apply=apply)
        print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Audit and safely repair FacePay biometric templates.")
    parser.add_argument("--apply", action="store_true", help="Persist non-destructive deduplication and ReEnrollmentRequired flags.")
    args = parser.parse_args()
    asyncio.run(_main(apply=args.apply))
