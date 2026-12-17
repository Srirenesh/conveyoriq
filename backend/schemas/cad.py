from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class CadGenerateRequest(BaseModel):
    formats: list[Literal["stl", "dxf", "pdf", "step"]] = Field(
        default_factory=lambda: ["stl", "dxf", "pdf"]
    )


class CadParameterPatch(BaseModel):
    conveyor_type_code: str | None = None
    length_mm: float | None = Field(default=None, gt=0)
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float | None = Field(default=None, gt=0)
    incline_deg: float | None = Field(default=None, ge=-30, le=45)
    speed_m_per_min: float | None = Field(default=None, gt=0)
    load_per_meter_kg: float | None = Field(default=None, gt=0)
    side_guides: bool | None = None
    safety_guards: bool | None = None
    version: int = Field(ge=1)


class CadFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    configuration_id: str
    file_format: str
    filename: str
    size_bytes: int
    sha256_hash: str
    engine: str
    verified: bool
    revision_number: int
    created_by_username: str | None
    created_at: datetime


class CadCopilotMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class CadCopilotRequest(BaseModel):
    configuration_id: str
    prompt: str = Field(min_length=1, max_length=2000)
    history: list[CadCopilotMessage] = Field(default_factory=list)
    ollama_url: str | None = None
    model: str | None = None


class CadCopilotResponse(BaseModel):
    model: str
    reply: str
    active_view: Literal["3d", "top", "front", "side", "ga"] | None = None
    requested_export: Literal["stl", "dxf", "pdf", "step"] | None = None
    parameter_updates: dict[str, Any] = Field(default_factory=dict)
    preview_measurements: dict[str, Any] | None = None
    missing_parameters: list[str] = Field(default_factory=list)
    clarification_questions: list[str] = Field(default_factory=list)
