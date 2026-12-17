from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class EngineeringPreviewRequest(BaseModel):
    conveyor_type_code: str
    specifications: dict[str, Any]


class SupplierCreate(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    contact_person: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    payment_terms: str | None = None
    lead_time_days_default: int = Field(default=7, ge=0, le=365)


class SupplierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    code: str
    name: str
    contact_person: str | None
    email: str | None
    phone: str | None
    address: str | None
    payment_terms: str | None
    lead_time_days_default: int
    is_active: bool
    version: int


class ComponentCreate(BaseModel):
    part_number: str = Field(min_length=2, max_length=64)
    description: str = Field(min_length=2, max_length=240)
    category: Literal["fabricated", "purchased", "standard"] = "purchased"
    material_name: str | None = None
    dimensions: str | None = None
    unit: str = "pcs"
    supplier_id: str | None = None
    purchase_price: float = Field(default=0.0, ge=0)
    currency: str = "INR"
    lead_time_days: int = Field(default=7, ge=0)
    alternative_part_number: str | None = None
    initial_stock: float = Field(default=0.0, ge=0)
    reorder_level: float = Field(default=5.0, ge=0)


class ComponentUpdate(BaseModel):
    description: str | None = None
    purchase_price: float | None = Field(default=None, ge=0)
    lead_time_days: int | None = Field(default=None, ge=0)
    supplier_id: str | None = None
    alternative_part_number: str | None = None
    version: int = Field(ge=1)


class ComponentOut(BaseModel):
    id: str
    part_number: str
    description: str
    category: str
    material_name: str | None
    dimensions: str | None
    unit: str
    supplier_id: str | None
    supplier_name: str | None = None
    purchase_price: float
    currency: str
    lead_time_days: int
    alternative_part_number: str | None
    is_active: bool
    version: int


class InventoryOut(BaseModel):
    id: str
    item_type: str
    component_id: str | None
    part_number: str | None = None
    description: str | None = None
    warehouse_location: str
    on_hand_qty: float
    reserved_qty: float
    available_qty: float
    incoming_qty: float
    reorder_level: float
    needs_reorder: bool
    version: int


class StockTransactionCreate(BaseModel):
    inventory_id: str
    tx_type: Literal["receipt", "issue", "reserve", "release", "adjust"]
    quantity: float = Field(gt=0)
    reference_type: str | None = None
    reference_id: str | None = None
    notes: str | None = None


class PurchaseRequisitionCreate(BaseModel):
    component_id: str
    supplier_id: str | None = None
    requested_qty: float = Field(gt=0)
    notes: str | None = None


class BomOut(BaseModel):
    id: str
    configuration_id: str
    revision_number: int
    status: str
    created_by_username: str | None
    approved_by_username: str | None
    items: list[dict[str, Any]]
    total_material_cost: float
    created_at: datetime


class CostRateUpdate(BaseModel):
    rate_value: float = Field(ge=0)


class MaterialCreate(BaseModel):
    code: str | None = Field(default=None, max_length=48)
    name: str = Field(min_length=2, max_length=160)
    grade: str | None = Field(default=None, max_length=80)
    unit: str = Field(default="kg", min_length=1, max_length=24)
    unit_cost: float = Field(ge=0)
    currency: str = Field(default="INR", max_length=8)


class CostEstimateMaterialLine(BaseModel):
    material_id: str | None = None
    name: str = Field(min_length=1, max_length=160)
    grade: str | None = Field(default=None, max_length=80)
    quantity: float = Field(gt=0)
    unit: str = Field(default="kg", min_length=1, max_length=24)
    unit_cost: float = Field(ge=0)


class CostEstimateCreate(BaseModel):
    project_id: str
    bom_id: str | None = None
    fabrication_hours: float = Field(default=14.0, ge=0)
    welding_hours: float = Field(default=8.0, ge=0)
    machining_hours: float = Field(default=4.0, ge=0)
    painting_sqm: float = Field(default=10.0, ge=0)
    assembly_hours: float = Field(default=10.0, ge=0)
    labour_hours: float = Field(default=12.0, ge=0)
    engineering_hours: float = Field(default=6.0, ge=0)
    raw_material_kg: float = Field(default=220.0, ge=0)
    materials: list[CostEstimateMaterialLine] = Field(default_factory=list)


class QuotationCreate(BaseModel):
    project_id: str
    cost_estimate_id: str
    delivery_terms: str = "Ex-Works, 4-6 Weeks"
    payment_terms: str = "40% Advance, 60% Prior to Dispatch"
    warranty_terms: str = "12 Months against manufacturing defects"
    validity_days: int = Field(default=30, ge=1, le=365)


class ApprovalCreate(BaseModel):
    entity_type: Literal["engineering", "quotation", "production_release"]
    entity_id: str
    title: str = Field(min_length=3, max_length=200)


class ApprovalDecision(BaseModel):
    decision: Literal["approved", "rejected"]
    decision_notes: str | None = None


class ProductionOrderCreate(BaseModel):
    project_id: str
    quotation_id: str | None = None
    target_date: str | None = None
    notes: str | None = None


class ProductionOrderUpdate(BaseModel):
    stage: Literal[
        "planned",
        "material_reserved",
        "cutting_welding",
        "machining_painting",
        "assembly",
        "qc_testing",
        "ready_to_dispatch",
        "dispatched",
    ]
    progress_pct: int = Field(ge=0, le=100)
    notes: str | None = None
    version: int = Field(ge=1)
