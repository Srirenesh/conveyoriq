from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class AppSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    company_name: str
    default_currency: str
    measurement_system: str
    confirm_before_delete: bool
    default_ollama_model: str
    updated_at: datetime


class AppSettingsUpdate(BaseModel):
    company_name: str | None = Field(default=None, min_length=2, max_length=180)
    default_currency: str | None = Field(default=None, min_length=3, max_length=12)
    measurement_system: Literal["metric", "imperial"] | None = None
    confirm_before_delete: bool | None = None
    default_ollama_model: str | None = Field(default=None, min_length=1, max_length=64)


class WorkspaceDraftUpsert(BaseModel):
    entity_type: str = Field(min_length=2, max_length=48, pattern=r"^[a-zA-Z0-9_-]+$")
    title: str = Field(min_length=1, max_length=200)
    payload: dict = Field(default_factory=dict)


class WorkspaceDraftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    entity_type: str
    title: str
    payload: dict
    owner_id: str | None = None
    owner_username: str
    created_at: datetime
    updated_at: datetime
