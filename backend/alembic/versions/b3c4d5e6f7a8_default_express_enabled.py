"""guard_express_default_with_consent_and_eligibility

Revision ID: b3c4d5e6f7a8
Revises: a2b3c4d5e6f7
Create Date: 2026-11-27 18:35:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "b3c4d5e6f7a8"
down_revision: Union[str, Sequence[str], None] = "a2b3c4d5e6f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Keep SQL column default FALSE so newly created / unconsented rows
    # never automatically receive Express checkout capability at DB level.
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "express_checkout_enabled",
            existing_type=sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        )

    # Backfill Express opt-in ONLY for existing active customers who ALREADY meet
    # all eligibility and consent safeguards:
    #   1. role = 'user' and status = 'active'
    #   2. payment_eligible = TRUE and identity_verified = TRUE
    #   3. Have at least one Active biometric template
    #   4. Have explicit unrevoked biometric consent (privacy_notice_accepted_at,
    #      active BiometricConsentRecord, or explicitly seeded demo user)
    #   5. Have NOT explicitly updated/opted out via user.express_preference_updated
    #   6. Latest consent record is NOT revoked
    op.execute(
        sa.text(
            """
            UPDATE users
            SET express_checkout_enabled = TRUE
            WHERE role = 'user'
              AND status = 'active'
              AND payment_eligible = TRUE
              AND identity_verified = TRUE
              AND express_checkout_enabled = FALSE
              AND EXISTS (
                SELECT 1
                FROM biometric_templates bt
                WHERE bt.user_id = users.id
                  AND bt.status = 'Active'
              )
              AND (
                users.privacy_notice_accepted_at IS NOT NULL
                OR users.identity_verification_level = 'seed_verified'
                OR EXISTS (
                  SELECT 1
                  FROM biometric_consent_records bcr
                  WHERE bcr.user_id = users.id
                    AND bcr.consent_given = TRUE
                    AND bcr.revoked_at IS NULL
                )
              )
              AND NOT EXISTS (
                SELECT 1
                FROM biometric_consent_records bcr_rev
                WHERE bcr_rev.user_id = users.id
                  AND (bcr_rev.revoked_at IS NOT NULL OR bcr_rev.consent_given = FALSE)
                  AND bcr_rev.accepted_at = (
                    SELECT MAX(bcr2.accepted_at)
                    FROM biometric_consent_records bcr2
                    WHERE bcr2.user_id = users.id
                  )
              )
              AND NOT EXISTS (
                SELECT 1
                FROM audit_logs
                WHERE audit_logs.resource_id = users.id
                  AND audit_logs.action = 'user.express_preference_updated'
              )
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE users
            SET express_max_amount_paise = 200000
            WHERE express_max_amount_paise IS NULL OR express_max_amount_paise <= 0
            """
        )
    )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "express_checkout_enabled",
            existing_type=sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        )
