"""Add engineering_calculations, cad_files, cad_revisions tables

Revision ID: 0003_cad_and_calc
Revises: 0002_projects_intake
Create Date: 2026-12-16 22:55:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_cad_and_calc"
down_revision: Union[str, Sequence[str], None] = "0002_projects_intake"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "engineering_calculations",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("configuration_id", sa.String(length=36), nullable=False),
        sa.Column("conveyor_type_code", sa.String(length=64), nullable=False),
        sa.Column("validation_status", sa.String(length=32), nullable=False),
        sa.Column("inputs", sa.JSON(), nullable=False),
        sa.Column("results", sa.JSON(), nullable=False),
        sa.Column("warnings", sa.JSON(), nullable=False),
        sa.Column("calculated_by_id", sa.String(length=36), nullable=True),
        sa.Column("calculated_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["calculated_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["configuration_id"], ["design_configurations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_engineering_calculations_configuration_id"), "engineering_calculations", ["configuration_id"], unique=False)
    op.create_index(op.f("ix_engineering_calculations_created_at"), "engineering_calculations", ["created_at"], unique=False)

    op.create_table(
        "cad_files",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("configuration_id", sa.String(length=36), nullable=False),
        sa.Column("file_format", sa.String(length=16), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("storage_relpath", sa.String(length=500), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256_hash", sa.String(length=64), nullable=False),
        sa.Column("engine", sa.String(length=120), nullable=False),
        sa.Column("verified", sa.Boolean(), nullable=False),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("created_by_id", sa.String(length=36), nullable=True),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["configuration_id"], ["design_configurations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cad_files_configuration_id"), "cad_files", ["configuration_id"], unique=False)

    op.create_table(
        "cad_revisions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("cad_file_id", sa.String(length=36), nullable=False),
        sa.Column("configuration_id", sa.String(length=36), nullable=False),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("file_format", sa.String(length=16), nullable=False),
        sa.Column("sha256_hash", sa.String(length=64), nullable=False),
        sa.Column("scene_snapshot", sa.JSON(), nullable=False),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["cad_file_id"], ["cad_files.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["configuration_id"], ["design_configurations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cad_revisions_cad_file_id"), "cad_revisions", ["cad_file_id"], unique=False)
    op.create_index(op.f("ix_cad_revisions_configuration_id"), "cad_revisions", ["configuration_id"], unique=False)
    op.create_index(op.f("ix_cad_revisions_created_at"), "cad_revisions", ["created_at"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_cad_revisions_created_at"), table_name="cad_revisions")
    op.drop_index(op.f("ix_cad_revisions_configuration_id"), table_name="cad_revisions")
    op.drop_index(op.f("ix_cad_revisions_cad_file_id"), table_name="cad_revisions")
    op.drop_table("cad_revisions")

    op.drop_index(op.f("ix_cad_files_configuration_id"), table_name="cad_files")
    op.drop_table("cad_files")

    op.drop_index(op.f("ix_engineering_calculations_created_at"), table_name="engineering_calculations")
    op.drop_index(op.f("ix_engineering_calculations_configuration_id"), table_name="engineering_calculations")
    op.drop_table("engineering_calculations")
