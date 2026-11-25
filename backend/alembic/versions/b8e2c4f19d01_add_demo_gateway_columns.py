"""add_demo_gateway_columns

Revision ID: b8e2c4f19d01
Revises: 04ab43da23e7
Create Date: 2026-11-25 19:46:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = 'b8e2c4f19d01'
down_revision: Union[str, Sequence[str], None] = '04ab43da23e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('cashfree_topup_orders', sa.Column('provider_mode', sa.String(length=30), server_default='cashfree_sandbox', nullable=False))
    op.add_column('cashfree_topup_orders', sa.Column('idempotency_key', sa.String(length=64), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('dummy_instrument', sa.String(length=120), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('failure_reason', sa.Text(), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('receipt_number', sa.String(length=40), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True))
    op.create_index(op.f('ix_cashfree_topup_orders_idempotency_key'), 'cashfree_topup_orders', ['idempotency_key'], unique=True)
    op.create_index(op.f('ix_cashfree_topup_orders_provider_mode'), 'cashfree_topup_orders', ['provider_mode'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_cashfree_topup_orders_provider_mode'), table_name='cashfree_topup_orders')
    op.drop_index(op.f('ix_cashfree_topup_orders_idempotency_key'), table_name='cashfree_topup_orders')
    op.drop_column('cashfree_topup_orders', 'expires_at')
    op.drop_column('cashfree_topup_orders', 'receipt_number')
    op.drop_column('cashfree_topup_orders', 'failure_reason')
    op.drop_column('cashfree_topup_orders', 'dummy_instrument')
    op.drop_column('cashfree_topup_orders', 'idempotency_key')
    op.drop_column('cashfree_topup_orders', 'provider_mode')
