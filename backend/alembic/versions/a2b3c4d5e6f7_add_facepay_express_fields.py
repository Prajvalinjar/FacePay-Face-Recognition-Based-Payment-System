"""add_facepay_express_fields

Revision ID: a2b3c4d5e6f7
Revises: f1a2b3c4d5e6
Create Date: 2026-11-27 18:10:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "a2b3c4d5e6f7"
down_revision: Union[str, Sequence[str], None] = "f1a2b3c4d5e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("express_checkout_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "users",
        sa.Column("express_max_amount_paise", sa.Integer(), nullable=False, server_default="200000"),
    )
    op.add_column(
        "payment_sessions",
        sa.Column("express_challenge_type", sa.String(length=30), nullable=True),
    )
    op.add_column(
        "payment_sessions",
        sa.Column("express_challenge_nonce", sa.String(length=128), nullable=True),
    )
    op.add_column(
        "payment_sessions",
        sa.Column("express_challenge_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "payment_sessions",
        sa.Column("express_baseline_pose", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("payment_sessions", "express_baseline_pose")
    op.drop_column("payment_sessions", "express_challenge_expires_at")
    op.drop_column("payment_sessions", "express_challenge_nonce")
    op.drop_column("payment_sessions", "express_challenge_type")
    op.drop_column("users", "express_max_amount_paise")
    op.drop_column("users", "express_checkout_enabled")
