from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from models.base import Base, TimestampMixin, utc_now


class CostRate(Base, TimestampMixin):
    __tablename__ = "cost_rates"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    rate_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    rate_value: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="INR")
    updated_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)


class CostEstimate(Base, TimestampMixin):
    __tablename__ = "cost_estimates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bom_id: Mapped[str | None] = mapped_column(
        ForeignKey("bom.id", ondelete="SET NULL"), nullable=True
    )
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="INR")
    raw_material_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    purchased_component_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    fabrication_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    welding_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    machining_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    painting_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    assembly_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    labour_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    engineering_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    transport_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    packaging_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    overhead_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    profit_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    subtotal_before_tax: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_cost: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    breakdown: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class Quotation(Base, TimestampMixin):
    __tablename__ = "quotations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    quotation_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    customer_id: Mapped[str] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    cost_estimate_id: Mapped[str | None] = mapped_column(
        ForeignKey("cost_estimates.id", ondelete="SET NULL"), nullable=True
    )
    revision_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft", index=True)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="INR")
    subtotal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    tax_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    delivery_terms: Mapped[str] = mapped_column(String(240), nullable=False, default="Ex-Works, 4-6 Weeks")
    payment_terms: Mapped[str] = mapped_column(String(240), nullable=False, default="40% Advance, 60% Prior to Dispatch")
    warranty_terms: Mapped[str] = mapped_column(String(240), nullable=False, default="12 Months against manufacturing defects")
    validity_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    issued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    customer = relationship("Customer", lazy="joined")
    project = relationship("Project", lazy="joined")


class QuotationRevision(Base):
    __tablename__ = "quotation_revisions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    quotation_id: Mapped[str] = mapped_column(
        ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    revision_number: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSON, nullable=False)
    change_summary: Mapped[str] = mapped_column(String(240), nullable=False)
    created_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )


class Approval(Base):
    __tablename__ = "approvals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    entity_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    entity_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending", index=True)
    requested_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    decided_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    decision_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False, index=True
    )


class ProductionOrder(Base, TimestampMixin):
    __tablename__ = "production_orders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    order_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    quotation_id: Mapped[str | None] = mapped_column(
        ForeignKey("quotations.id", ondelete="SET NULL"), nullable=True
    )
    stage: Mapped[str] = mapped_column(String(48), nullable=False, default="planned", index=True)
    progress_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    released_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    project = relationship("Project", lazy="joined")
