"""add_pos_invoices_and_payment_auth_fields

Revision ID: f1a2b3c4d5e6
Revises: e7b9a4c2d801
Create Date: 2026-11-27 15:20:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "f1a2b3c4d5e6"
down_revision: Union[str, Sequence[str], None] = "e7b9a4c2d801"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("payment_sessions", sa.Column("pos_invoice_id", sa.String(length=36), nullable=True))
    op.add_column("payment_sessions", sa.Column("auth_token_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("payment_sessions", sa.Column("authorized_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("payment_sessions", sa.Column("authorized_by_user_id", sa.String(length=36), nullable=True))
    op.add_column("payment_sessions", sa.Column("auth_idempotency_key", sa.String(length=64), nullable=True))
    op.create_index(op.f("ix_payment_sessions_pos_invoice_id"), "payment_sessions", ["pos_invoice_id"], unique=False)

    op.create_table(
        "pos_invoices",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("invoice_reference", sa.String(length=40), nullable=False),
        sa.Column("store_id", sa.String(length=36), nullable=False),
        sa.Column("device_id", sa.String(length=36), nullable=False),
        sa.Column("merchant_user_id", sa.String(length=36), nullable=False),
        sa.Column("payment_session_id", sa.String(length=36), nullable=True),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("currency", sa.String(length=10), nullable=False),
        sa.Column("subtotal_paise", sa.BigInteger(), nullable=False),
        sa.Column("total_paise", sa.BigInteger(), nullable=False),
        sa.Column("line_items", sa.JSON(), nullable=False),
        sa.Column("receipt_number", sa.String(length=30), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("subtotal_paise > 0", name="check_pos_invoice_positive_subtotal"),
        sa.CheckConstraint("total_paise > 0", name="check_pos_invoice_positive_total"),
        sa.ForeignKeyConstraint(["device_id"], ["devices.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["merchant_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["payment_session_id"], ["payment_sessions.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["store_id"], ["stores.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("payment_session_id"),
    )
    op.create_index(op.f("ix_pos_invoices_invoice_reference"), "pos_invoices", ["invoice_reference"], unique=True)
    op.create_index(op.f("ix_pos_invoices_merchant_user_id"), "pos_invoices", ["merchant_user_id"], unique=False)
    op.create_index(op.f("ix_pos_invoices_status"), "pos_invoices", ["status"], unique=False)
    op.create_index(op.f("ix_pos_invoices_store_id"), "pos_invoices", ["store_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_pos_invoices_store_id"), table_name="pos_invoices")
    op.drop_index(op.f("ix_pos_invoices_status"), table_name="pos_invoices")
    op.drop_index(op.f("ix_pos_invoices_merchant_user_id"), table_name="pos_invoices")
    op.drop_index(op.f("ix_pos_invoices_invoice_reference"), table_name="pos_invoices")
    op.drop_table("pos_invoices")

    op.drop_index(op.f("ix_payment_sessions_pos_invoice_id"), table_name="payment_sessions")
    op.drop_column("payment_sessions", "auth_idempotency_key")
    op.drop_column("payment_sessions", "authorized_by_user_id")
    op.drop_column("payment_sessions", "authorized_at")
    op.drop_column("payment_sessions", "auth_token_expires_at")
    op.drop_column("payment_sessions", "pos_invoice_id")
