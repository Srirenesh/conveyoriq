from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict


class ConveyorTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str
    default_parameters: dict[str, Any]
    is_active: bool


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    actor_id: str | None
    actor_username: str | None
    actor_role: str | None
    action: str
    entity_type: str
    entity_id: str | None
    details: dict[str, Any] | None
    ip_address: str | None
    created_at: datetime


class HealthOut(BaseModel):
    status: str
    service: str
    version: str
    database: str
    redis: str
    timestamp: datetime
