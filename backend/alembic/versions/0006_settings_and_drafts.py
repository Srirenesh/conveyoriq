"""Add app_settings and workspace_drafts tables

Revision ID: 0006_settings_and_drafts
Revises: 0005_user_specialization
Create Date: 2026-12-23 23:45:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006_settings_and_drafts"
down_revision: Union[str, Sequence[str], None] = "0005_user_specialization"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=32), nullable=False),
        sa.Column("company_name", sa.String(length=180), nullable=False),
        sa.Column("default_currency", sa.String(length=12), nullable=False),
        sa.Column("measurement_system", sa.String(length=16), nullable=False),
        sa.Column("confirm_before_delete", sa.Boolean(), nullable=False),
        sa.Column("default_ollama_model", sa.String(length=64), nullable=False),
        sa.Column("updated_by_id", sa.String(length=36), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["updated_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("key"),
    )

    op.create_table(
        "workspace_drafts",
        sa.Column("id", sa.String(length=96), nullable=False),
        sa.Column("entity_type", sa.String(length=48), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("owner_id", sa.String(length=36), nullable=True),
        sa.Column("owner_username", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_workspace_drafts_entity_type", "workspace_drafts", ["entity_type"])
    op.create_index("ix_workspace_drafts_owner_id", "workspace_drafts", ["owner_id"])


def downgrade() -> None:
    op.drop_index("ix_workspace_drafts_owner_id", table_name="workspace_drafts")
    op.drop_index("ix_workspace_drafts_entity_type", table_name="workspace_drafts")
    op.drop_table("workspace_drafts")
    op.drop_table("app_settings")
