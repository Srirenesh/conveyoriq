from typing import Any, Literal
from pydantic import BaseModel, Field

from schemas.project import TechnicalSpecsSchema


class AiHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class InterpretRequirementsRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=3000)
    history: list[AiHistoryMessage] = Field(default_factory=list)
    ollama_url: str | None = None
    model: str | None = None


class ComponentSuggestionOut(BaseModel):
    subsystem: str
    recommended_spec: str
    sizing_basis: str


class InterpretRequirementsResponse(BaseModel):
    model: str
    conveyor_type_code: str
    project_title_suggestion: str
    extracted_specs: dict[str, Any]
    missing_parameters: list[str]
    clarification_questions: list[str]
    explanation: str
    engineering_preview: dict[str, Any]
    recommended_components: list[ComponentSuggestionOut]
    approval_required: bool = True


class CreateProjectFromAiRequest(BaseModel):
    customer_id: str
    project_name: str = Field(min_length=3, max_length=200)
    site_location: str | None = Field(default=None, max_length=200)
    conveyor_type_code: str
    configuration_name: str = Field(min_length=2, max_length=160)
    tag_number: str | None = Field(default="CONV-01", max_length=64)
    specifications: TechnicalSpecsSchema
