"""Add composite performance indexes for biometric lookup, approvals, and ledger queries

Revision ID: c4d5e6f7a8b9
Revises: b3c4d5e6f7a8
Create Date: 2026-11-30 19:55:00.000000
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "c4d5e6f7a8b9"
down_revision: Union[str, Sequence[str], None] = "b3c4d5e6f7a8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


INDEXES = [
    ("ix_biometric_templates_status_user", "biometric_templates", ["status", "user_id"]),
    ("ix_biometric_templates_user_status_ver", "biometric_templates", ["user_id", "status", "version"]),
    ("ix_payment_sessions_merchant_created", "payment_sessions", ["merchant_user_id", "created_at"]),
    ("ix_payment_sessions_cust_status_live", "payment_sessions", ["customer_user_id", "status", "liveness_status"]),
    ("ix_ledger_entries_wallet_created", "ledger_entries", ["wallet_id", "created_at"]),
    ("ix_enrollments_user_status_created", "enrollments", ["user_id", "status", "created_at"]),
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_by_table = {
        tbl: {idx["name"] for idx in inspector.get_indexes(tbl)}
        for tbl in ("biometric_templates", "payment_sessions", "ledger_entries", "enrollments")
        if inspector.has_table(tbl)
    }
    for idx_name, table_name, cols in INDEXES:
        if table_name in existing_by_table and idx_name not in existing_by_table[table_name]:
            op.create_index(idx_name, table_name, cols, unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_by_table = {
        tbl: {idx["name"] for idx in inspector.get_indexes(tbl)}
        for tbl in ("biometric_templates", "payment_sessions", "ledger_entries", "enrollments")
        if inspector.has_table(tbl)
    }
    for idx_name, table_name, _cols in reversed(INDEXES):
        if table_name in existing_by_table and idx_name in existing_by_table[table_name]:
            op.drop_index(idx_name, table_name=table_name)
