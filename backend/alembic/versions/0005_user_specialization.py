"""Add specialization column to users table

Revision ID: 0005_user_specialization
Revises: 0004_operations_full
Create Date: 2026-12-17 22:40:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005_user_specialization"
down_revision: Union[str, Sequence[str], None] = "0004_operations_full"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("specialization", sa.String(length=120), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "specialization")
