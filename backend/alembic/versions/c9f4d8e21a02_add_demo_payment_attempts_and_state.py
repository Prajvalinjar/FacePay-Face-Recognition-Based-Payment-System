"""add_demo_payment_attempts_and_state

Revision ID: c9f4d8e21a02
Revises: b8e2c4f19d01
Create Date: 2026-11-25 20:06:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = 'c9f4d8e21a02'
down_revision: Union[str, Sequence[str], None] = 'b8e2c4f19d01'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('cashfree_topup_orders', sa.Column('attempt_status', sa.String(length=30), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('attempt_count', sa.Integer(), server_default='0', nullable=False))
    op.add_column('cashfree_topup_orders', sa.Column('upi_sub_method', sa.String(length=30), nullable=True))
    op.add_column('cashfree_topup_orders', sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        'demo_payment_attempts',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('order_id', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('attempt_number', sa.Integer(), server_default='1', nullable=False),
        sa.Column('provider', sa.String(length=30), server_default='facepay_demo', nullable=False),
        sa.Column('payment_method', sa.String(length=30), server_default='demo_upi', nullable=False),
        sa.Column('sub_method', sa.String(length=40), server_default='upi_app', nullable=False),
        sa.Column('instrument_label', sa.String(length=120), nullable=False),
        sa.Column('fictional_reference', sa.String(length=64), nullable=False),
        sa.Column('attempt_status', sa.String(length=30), server_default='AWAITING_AUTHORIZATION', nullable=False),
        sa.Column('failure_reason', sa.Text(), nullable=True),
        sa.Column('idempotency_key', sa.String(length=80), nullable=True),
        sa.Column('authorized_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['order_id'], ['cashfree_topup_orders.order_id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_demo_payment_attempts_attempt_status'), 'demo_payment_attempts', ['attempt_status'], unique=False)
    op.create_index(op.f('ix_demo_payment_attempts_fictional_reference'), 'demo_payment_attempts', ['fictional_reference'], unique=True)
    op.create_index(op.f('ix_demo_payment_attempts_idempotency_key'), 'demo_payment_attempts', ['idempotency_key'], unique=True)
    op.create_index(op.f('ix_demo_payment_attempts_order_id'), 'demo_payment_attempts', ['order_id'], unique=False)
    op.create_index(op.f('ix_demo_payment_attempts_user_id'), 'demo_payment_attempts', ['user_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_demo_payment_attempts_user_id'), table_name='demo_payment_attempts')
    op.drop_index(op.f('ix_demo_payment_attempts_order_id'), table_name='demo_payment_attempts')
    op.drop_index(op.f('ix_demo_payment_attempts_idempotency_key'), table_name='demo_payment_attempts')
    op.drop_index(op.f('ix_demo_payment_attempts_fictional_reference'), table_name='demo_payment_attempts')
    op.drop_index(op.f('ix_demo_payment_attempts_attempt_status'), table_name='demo_payment_attempts')
    op.drop_table('demo_payment_attempts')
    op.drop_column('cashfree_topup_orders', 'completed_at')
    op.drop_column('cashfree_topup_orders', 'upi_sub_method')
    op.drop_column('cashfree_topup_orders', 'attempt_count')
    op.drop_column('cashfree_topup_orders', 'attempt_status')
