"""widen_consent_and_identity_doc_columns

Revision ID: d4a7c9e31b10
Revises: c9f4d8e21a02
Create Date: 2026-11-26 16:30:00.000000
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "d4a7c9e31b10"
down_revision: Union[str, Sequence[str], None] = "c9f4d8e21a02"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("enrollments") as batch_op:
        batch_op.alter_column(
            "consent_version",
            existing_type=sa.String(length=20),
            type_=sa.String(length=50),
            existing_nullable=False,
        )

    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "identity_document_last4",
            existing_type=sa.String(length=16),
            type_=sa.String(length=40),
            existing_nullable=True,
        )
        batch_op.alter_column(
            "privacy_notice_version",
            existing_type=sa.String(length=30),
            type_=sa.String(length=50),
            existing_nullable=True,
        )

    with op.batch_alter_table("biometric_consent_records") as batch_op:
        batch_op.alter_column(
            "consent_version",
            existing_type=sa.String(length=30),
            type_=sa.String(length=50),
            existing_nullable=False,
        )
        batch_op.alter_column(
            "privacy_notice_version",
            existing_type=sa.String(length=30),
            type_=sa.String(length=50),
            existing_nullable=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("biometric_consent_records") as batch_op:
        batch_op.alter_column(
            "privacy_notice_version",
            existing_type=sa.String(length=50),
            type_=sa.String(length=30),
            existing_nullable=False,
        )
        batch_op.alter_column(
            "consent_version",
            existing_type=sa.String(length=50),
            type_=sa.String(length=30),
            existing_nullable=False,
        )

    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "privacy_notice_version",
            existing_type=sa.String(length=50),
            type_=sa.String(length=30),
            existing_nullable=True,
        )
        batch_op.alter_column(
            "identity_document_last4",
            existing_type=sa.String(length=40),
            type_=sa.String(length=16),
            existing_nullable=True,
        )

    with op.batch_alter_table("enrollments") as batch_op:
        batch_op.alter_column(
            "consent_version",
            existing_type=sa.String(length=50),
            type_=sa.String(length=20),
            existing_nullable=False,
        )
