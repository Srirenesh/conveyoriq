from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class MaterialDetailsSchema(BaseModel):
    material_name: str = ""
    bulk_density_kg_m3: float | None = Field(default=None, ge=0)
    unit_weight_kg: float | None = Field(default=None, ge=0)
    abrasiveness: str = "medium"
    temperature_c: float | None = None
    lump_size_mm: float | None = Field(default=None, ge=0)


class CapacityRequirementsSchema(BaseModel):
    throughput_tph: float | None = Field(default=None, ge=0)
    units_per_hour: float | None = Field(default=None, ge=0)
    load_per_meter_kg: float | None = Field(default=None, ge=0)


class DimensionsSchema(BaseModel):
    length_mm: float | None = Field(default=None, gt=0)
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float | None = Field(default=None, gt=0)
    incline_deg: float | None = Field(default=None, ge=-45, le=90)
    roller_pitch_mm: float | None = Field(default=None, gt=0)
    screw_diameter_mm: float | None = Field(default=None, gt=0)
    pitch_mm: float | None = Field(default=None, gt=0)
    strands: int | None = Field(default=None, ge=1)
    stations: int | None = Field(default=None, ge=1)


class SpeedSchema(BaseModel):
    speed_m_per_min: float | None = Field(default=None, gt=0)
    operating_hours_per_day: float | None = Field(default=None, gt=0, le=24)


class EnvironmentalRequirementsSchema(BaseModel):
    environment: str = "indoor"
    ambient_temp_min_c: float | None = None
    ambient_temp_max_c: float | None = None
    ip_rating: str = "IP54"
    hazardous_area: str = "none"


class OperatingConditionsSchema(BaseModel):
    duty_cycle: str = "continuous"
    start_stop_frequency: str = "low"
    reversible: bool = False
    accumulation_required: bool = False


class SpecialRequirementsSchema(BaseModel):
    safety_guards: bool = True
    side_guides: bool = False
    notes: str = ""


class TechnicalSpecsSchema(BaseModel):
    material_details: MaterialDetailsSchema = Field(default_factory=MaterialDetailsSchema)
    capacity_requirements: CapacityRequirementsSchema = Field(default_factory=CapacityRequirementsSchema)
    dimensions: DimensionsSchema = Field(default_factory=DimensionsSchema)
    speed: SpeedSchema = Field(default_factory=SpeedSchema)
    environmental_requirements: EnvironmentalRequirementsSchema = Field(
        default_factory=EnvironmentalRequirementsSchema
    )
    operating_conditions: OperatingConditionsSchema = Field(default_factory=OperatingConditionsSchema)
    special_requirements: SpecialRequirementsSchema = Field(default_factory=SpecialRequirementsSchema)


class CustomerCreate(BaseModel):
    company_name: str = Field(min_length=2, max_length=180)
    contact_person: str = Field(min_length=2, max_length=120)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=48)
    address: str | None = None
    tax_id: str | None = Field(default=None, max_length=64)
    industry: str | None = Field(default=None, max_length=100)
    notes: str | None = None


class CustomerUpdate(BaseModel):
    company_name: str | None = Field(default=None, min_length=2, max_length=180)
    contact_person: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=48)
    address: str | None = None
    tax_id: str | None = Field(default=None, max_length=64)
    industry: str | None = Field(default=None, max_length=100)
    notes: str | None = None
    is_active: bool | None = None
    version: int = Field(ge=1)


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    code: str
    company_name: str
    contact_person: str
    email: str | None
    phone: str | None
    address: str | None
    tax_id: str | None
    industry: str | None
    notes: str | None
    is_active: bool
    version: int
    created_at: datetime
    updated_at: datetime


class EnquiryCreate(BaseModel):
    customer_id: str
    title: str = Field(min_length=3, max_length=200)
    conveyor_type_code: str = "belt"
    priority: Literal["low", "normal", "high", "urgent"] = "normal"
    status: Literal["draft", "submitted", "under_review", "converted", "closed"] = "draft"
    specifications: TechnicalSpecsSchema = Field(default_factory=TechnicalSpecsSchema)


class EnquiryUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    conveyor_type_code: str | None = None
    priority: Literal["low", "normal", "high", "urgent"] | None = None
    status: Literal["draft", "submitted", "under_review", "converted", "closed"] | None = None
    specifications: TechnicalSpecsSchema | None = None
    version: int = Field(ge=1)


class EnquiryOut(BaseModel):
    id: str
    enquiry_number: str
    customer_id: str
    customer_name: str | None = None
    title: str
    conveyor_type_code: str
    priority: str
    status: str
    specifications: dict[str, Any]
    converted_project_id: str | None
    version: int
    created_at: datetime
    updated_at: datetime


class DesignConfigurationCreate(BaseModel):
    conveyor_type_code: str
    name: str = Field(min_length=2, max_length=160)
    tag_number: str | None = Field(default=None, max_length=64)
    quantity: int = Field(default=1, ge=1, le=500)
    status: Literal["draft", "pending_calc", "calculated", "approved"] = "draft"
    specifications: TechnicalSpecsSchema = Field(default_factory=TechnicalSpecsSchema)


class DesignConfigurationUpdate(BaseModel):
    conveyor_type_code: str | None = None
    name: str | None = Field(default=None, min_length=2, max_length=160)
    tag_number: str | None = Field(default=None, max_length=64)
    quantity: int | None = Field(default=None, ge=1, le=500)
    status: Literal["draft", "pending_calc", "calculated", "approved"] | None = None
    specifications: TechnicalSpecsSchema | None = None
    version: int = Field(ge=1)


class DesignConfigurationOut(BaseModel):
    id: str
    project_id: str
    conveyor_type_id: int
    conveyor_type_code: str
    conveyor_type_name: str
    name: str
    tag_number: str | None
    quantity: int
    status: str
    specifications: dict[str, Any]
    version: int
    created_at: datetime
    updated_at: datetime


class ProjectCreate(BaseModel):
    customer_id: str
    enquiry_id: str | None = None
    name: str = Field(min_length=3, max_length=200)
    description: str | None = None
    site_location: str | None = Field(default=None, max_length=200)
    status: Literal[
        "draft",
        "active",
        "engineering_review",
        "approved",
        "quoted",
        "in_production",
        "completed",
        "archived",
    ] = "draft"
    initial_configurations: list[DesignConfigurationCreate] = Field(default_factory=list)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = None
    site_location: str | None = Field(default=None, max_length=200)
    status: (
        Literal[
            "draft",
            "active",
            "engineering_review",
            "approved",
            "quoted",
            "in_production",
            "completed",
            "archived",
        ]
        | None
    ) = None
    version: int = Field(ge=1)


class ProjectOut(BaseModel):
    id: str
    project_code: str
    customer_id: str
    customer_name: str | None = None
    enquiry_id: str | None
    name: str
    description: str | None
    site_location: str | None
    status: str
    revision_number: int
    version: int
    configurations: list[DesignConfigurationOut]
    created_at: datetime
    updated_at: datetime


class ProjectRevisionCreate(BaseModel):
    change_summary: str = Field(min_length=3, max_length=240)


class ProjectRevisionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    project_id: str
    revision_number: int
    change_summary: str
    created_by_username: str | None
    snapshot: dict[str, Any]
    created_at: datetime


class AttachmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    entity_type: str
    entity_id: str
    category: str
    original_filename: str
    content_type: str
    size_bytes: int
    sha256_hash: str
    uploaded_by_username: str | None
    created_at: datetime
