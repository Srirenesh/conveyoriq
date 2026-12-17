"""Add supply chain, BOM, costing, quotation, approval, production tables

Revision ID: 0004_operations_full
Revises: 0003_cad_and_calc
Create Date: 2026-12-16 23:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_operations_full"
down_revision: Union[str, Sequence[str], None] = "0003_cad_and_calc"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("engineering_calculations", sa.Column("is_approved", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("engineering_calculations", sa.Column("approved_by_username", sa.String(length=64), nullable=True))
    op.add_column("engineering_calculations", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "suppliers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=180), nullable=False),
        sa.Column("contact_person", sa.String(length=120), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("phone", sa.String(length=48), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("payment_terms", sa.String(length=120), nullable=True),
        sa.Column("lead_time_days_default", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_suppliers_code"), "suppliers", ["code"], unique=True)
    op.create_index(op.f("ix_suppliers_name"), "suppliers", ["name"], unique=False)

    op.create_table(
        "materials",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("code", sa.String(length=48), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("grade", sa.String(length=80), nullable=True),
        sa.Column("unit", sa.String(length=24), nullable=False),
        sa.Column("unit_cost", sa.Float(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_materials_code"), "materials", ["code"], unique=True)

    op.create_table(
        "components",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("part_number", sa.String(length=64), nullable=False),
        sa.Column("description", sa.String(length=240), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("material_id", sa.String(length=36), nullable=True),
        sa.Column("material_name", sa.String(length=120), nullable=True),
        sa.Column("dimensions", sa.String(length=120), nullable=True),
        sa.Column("unit", sa.String(length=24), nullable=False),
        sa.Column("supplier_id", sa.String(length=36), nullable=True),
        sa.Column("purchase_price", sa.Float(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("lead_time_days", sa.Integer(), nullable=False),
        sa.Column("alternative_part_number", sa.String(length=64), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["material_id"], ["materials.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_components_part_number"), "components", ["part_number"], unique=True)

    op.create_table(
        "inventory",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("item_type", sa.String(length=24), nullable=False),
        sa.Column("component_id", sa.String(length=36), nullable=True),
        sa.Column("material_id", sa.String(length=36), nullable=True),
        sa.Column("warehouse_location", sa.String(length=64), nullable=False),
        sa.Column("on_hand_qty", sa.Float(), nullable=False),
        sa.Column("reserved_qty", sa.Float(), nullable=False),
        sa.Column("incoming_qty", sa.Float(), nullable=False),
        sa.Column("reorder_level", sa.Float(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["component_id"], ["components.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["material_id"], ["materials.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("component_id"),
        sa.UniqueConstraint("material_id"),
    )

    op.create_table(
        "stock_transactions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("inventory_id", sa.String(length=36), nullable=False),
        sa.Column("tx_type", sa.String(length=24), nullable=False),
        sa.Column("quantity", sa.Float(), nullable=False),
        sa.Column("reference_type", sa.String(length=48), nullable=True),
        sa.Column("reference_id", sa.String(length=64), nullable=True),
        sa.Column("notes", sa.String(length=240), nullable=True),
        sa.Column("actor_id", sa.String(length=36), nullable=True),
        sa.Column("actor_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["inventory_id"], ["inventory.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_stock_transactions_created_at"), "stock_transactions", ["created_at"], unique=False)
    op.create_index(op.f("ix_stock_transactions_inventory_id"), "stock_transactions", ["inventory_id"], unique=False)
    op.create_index(op.f("ix_stock_transactions_tx_type"), "stock_transactions", ["tx_type"], unique=False)

    op.create_table(
        "purchase_requisitions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("pr_number", sa.String(length=32), nullable=False),
        sa.Column("component_id", sa.String(length=36), nullable=False),
        sa.Column("supplier_id", sa.String(length=36), nullable=True),
        sa.Column("requested_qty", sa.Float(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("notes", sa.String(length=240), nullable=True),
        sa.Column("requested_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["component_id"], ["components.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["supplier_id"], ["suppliers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_purchase_requisitions_pr_number"), "purchase_requisitions", ["pr_number"], unique=True)

    op.create_table(
        "bom",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("configuration_id", sa.String(length=36), nullable=False),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("approved_by_username", sa.String(length=64), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["configuration_id"], ["design_configurations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_bom_configuration_id"), "bom", ["configuration_id"], unique=False)

    op.create_table(
        "bom_items",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("bom_id", sa.String(length=36), nullable=False),
        sa.Column("line_no", sa.Integer(), nullable=False),
        sa.Column("component_id", sa.String(length=36), nullable=True),
        sa.Column("part_number", sa.String(length=64), nullable=False),
        sa.Column("description", sa.String(length=240), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("material_name", sa.String(length=120), nullable=True),
        sa.Column("dimensions", sa.String(length=120), nullable=True),
        sa.Column("quantity", sa.Float(), nullable=False),
        sa.Column("unit", sa.String(length=24), nullable=False),
        sa.Column("supplier_name", sa.String(length=180), nullable=True),
        sa.Column("unit_price", sa.Float(), nullable=False),
        sa.Column("lead_time_days", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["bom_id"], ["bom.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["component_id"], ["components.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_bom_items_bom_id"), "bom_items", ["bom_id"], unique=False)

    op.create_table(
        "cost_rates",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("rate_key", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("unit", sa.String(length=32), nullable=False),
        sa.Column("rate_value", sa.Float(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("updated_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cost_rates_rate_key"), "cost_rates", ["rate_key"], unique=True)

    op.create_table(
        "cost_estimates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("bom_id", sa.String(length=36), nullable=True),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("raw_material_cost", sa.Float(), nullable=False),
        sa.Column("purchased_component_cost", sa.Float(), nullable=False),
        sa.Column("fabrication_cost", sa.Float(), nullable=False),
        sa.Column("welding_cost", sa.Float(), nullable=False),
        sa.Column("machining_cost", sa.Float(), nullable=False),
        sa.Column("painting_cost", sa.Float(), nullable=False),
        sa.Column("assembly_cost", sa.Float(), nullable=False),
        sa.Column("labour_cost", sa.Float(), nullable=False),
        sa.Column("engineering_cost", sa.Float(), nullable=False),
        sa.Column("transport_cost", sa.Float(), nullable=False),
        sa.Column("packaging_cost", sa.Float(), nullable=False),
        sa.Column("overhead_amount", sa.Float(), nullable=False),
        sa.Column("profit_amount", sa.Float(), nullable=False),
        sa.Column("subtotal_before_tax", sa.Float(), nullable=False),
        sa.Column("tax_amount", sa.Float(), nullable=False),
        sa.Column("total_cost", sa.Float(), nullable=False),
        sa.Column("breakdown", sa.JSON(), nullable=False),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["bom_id"], ["bom.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cost_estimates_project_id"), "cost_estimates", ["project_id"], unique=False)

    op.create_table(
        "quotations",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("quotation_number", sa.String(length=32), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("customer_id", sa.String(length=36), nullable=False),
        sa.Column("cost_estimate_id", sa.String(length=36), nullable=True),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("subtotal", sa.Float(), nullable=False),
        sa.Column("tax_amount", sa.Float(), nullable=False),
        sa.Column("total_amount", sa.Float(), nullable=False),
        sa.Column("delivery_terms", sa.String(length=240), nullable=False),
        sa.Column("payment_terms", sa.String(length=240), nullable=False),
        sa.Column("warranty_terms", sa.String(length=240), nullable=False),
        sa.Column("validity_days", sa.Integer(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["cost_estimate_id"], ["cost_estimates.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["customer_id"], ["customers.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_quotations_customer_id"), "quotations", ["customer_id"], unique=False)
    op.create_index(op.f("ix_quotations_project_id"), "quotations", ["project_id"], unique=False)
    op.create_index(op.f("ix_quotations_quotation_number"), "quotations", ["quotation_number"], unique=True)
    op.create_index(op.f("ix_quotations_status"), "quotations", ["status"], unique=False)

    op.create_table(
        "quotation_revisions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("quotation_id", sa.String(length=36), nullable=False),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.Column("change_summary", sa.String(length=240), nullable=False),
        sa.Column("created_by_username", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["quotation_id"], ["quotations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_quotation_revisions_quotation_id"), "quotation_revisions", ["quotation_id"], unique=False)

    op.create_table(
        "approvals",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("entity_type", sa.String(length=48), nullable=False),
        sa.Column("entity_id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("requested_by_username", sa.String(length=64), nullable=True),
        sa.Column("decided_by_username", sa.String(length=64), nullable=True),
        sa.Column("decision_notes", sa.Text(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_approvals_created_at"), "approvals", ["created_at"], unique=False)
    op.create_index(op.f("ix_approvals_entity_id"), "approvals", ["entity_id"], unique=False)
    op.create_index(op.f("ix_approvals_entity_type"), "approvals", ["entity_type"], unique=False)
    op.create_index(op.f("ix_approvals_status"), "approvals", ["status"], unique=False)

    op.create_table(
        "production_orders",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("order_number", sa.String(length=32), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("quotation_id", sa.String(length=36), nullable=True),
        sa.Column("stage", sa.String(length=48), nullable=False),
        sa.Column("progress_pct", sa.Integer(), nullable=False),
        sa.Column("target_date", sa.String(length=32), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("released_by_username", sa.String(length=64), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["quotation_id"], ["quotations.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_production_orders_order_number"), "production_orders", ["order_number"], unique=True)
    op.create_index(op.f("ix_production_orders_project_id"), "production_orders", ["project_id"], unique=False)
    op.create_index(op.f("ix_production_orders_stage"), "production_orders", ["stage"], unique=False)


def downgrade() -> None:
    op.drop_table("production_orders")
    op.drop_table("approvals")
    op.drop_table("quotation_revisions")
    op.drop_table("quotations")
    op.drop_table("cost_estimates")
    op.drop_table("cost_rates")
    op.drop_table("bom_items")
    op.drop_table("bom")
    op.drop_table("purchase_requisitions")
    op.drop_table("stock_transactions")
    op.drop_table("inventory")
    op.drop_table("components")
    op.drop_table("materials")
    op.drop_table("suppliers")
    op.drop_column("engineering_calculations", "approved_at")
    op.drop_column("engineering_calculations", "approved_by_username")
    op.drop_column("engineering_calculations", "is_approved")
