"""add_cashfree_topup_orders

Revision ID: 04ab43da23e7
Revises: a9c99adee459
Create Date: 2026-11-25 19:00:19.949430
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = '04ab43da23e7'
down_revision: Union[str, Sequence[str], None] = 'a9c99adee459'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'cashfree_topup_orders',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('order_id', sa.String(length=64), nullable=False),
        sa.Column('cf_order_id', sa.String(length=64), nullable=True),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('wallet_id', sa.String(length=36), nullable=False),
        sa.Column('amount_paise', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(length=10), nullable=False),
        sa.Column('payment_session_id', sa.Text(), nullable=True),
        sa.Column('order_status', sa.String(length=30), nullable=False),
        sa.Column('cf_payment_id', sa.String(length=64), nullable=True),
        sa.Column('payment_method', sa.String(length=50), nullable=True),
        sa.Column('bank_reference', sa.String(length=100), nullable=True),
        sa.Column('gateway_message', sa.Text(), nullable=True),
        sa.Column('ledger_transaction_id', sa.String(length=36), nullable=True),
        sa.Column('credited', sa.Boolean(), nullable=False),
        sa.Column('verified_via', sa.String(length=30), nullable=True),
        sa.Column('paid_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint('amount_paise > 0', name='check_cashfree_positive_amount'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['wallet_id'], ['wallets.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('ledger_transaction_id'),
    )
    op.create_index(op.f('ix_cashfree_topup_orders_cf_payment_id'), 'cashfree_topup_orders', ['cf_payment_id'], unique=False)
    op.create_index(op.f('ix_cashfree_topup_orders_order_id'), 'cashfree_topup_orders', ['order_id'], unique=True)
    op.create_index(op.f('ix_cashfree_topup_orders_order_status'), 'cashfree_topup_orders', ['order_status'], unique=False)
    op.create_index(op.f('ix_cashfree_topup_orders_user_id'), 'cashfree_topup_orders', ['user_id'], unique=False)
    op.create_index(op.f('ix_cashfree_topup_orders_wallet_id'), 'cashfree_topup_orders', ['wallet_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_cashfree_topup_orders_wallet_id'), table_name='cashfree_topup_orders')
    op.drop_index(op.f('ix_cashfree_topup_orders_user_id'), table_name='cashfree_topup_orders')
    op.drop_index(op.f('ix_cashfree_topup_orders_order_status'), table_name='cashfree_topup_orders')
    op.drop_index(op.f('ix_cashfree_topup_orders_order_id'), table_name='cashfree_topup_orders')
    op.drop_index(op.f('ix_cashfree_topup_orders_cf_payment_id'), table_name='cashfree_topup_orders')
    op.drop_table('cashfree_topup_orders')
