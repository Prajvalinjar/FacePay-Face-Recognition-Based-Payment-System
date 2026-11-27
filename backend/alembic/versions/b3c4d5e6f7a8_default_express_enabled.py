"""default_express_enabled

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
    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "express_checkout_enabled",
            existing_type=sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        )

    op.execute(
        sa.text(
            """
            UPDATE users
            SET express_checkout_enabled = TRUE
            WHERE role = 'user'
              AND status = 'active'
              AND express_checkout_enabled = FALSE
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
