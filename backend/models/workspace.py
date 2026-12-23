from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from models.base import Base, TimestampMixin


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(32), primary_key=True, default="default")
    company_name: Mapped[str] = mapped_column(String(180), nullable=False, default="ConveyorIQ Engineering")
    default_currency: Mapped[str] = mapped_column(String(12), nullable=False, default="INR")
    measurement_system: Mapped[str] = mapped_column(String(16), nullable=False, default="metric")
    confirm_before_delete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_ollama_model: Mapped[str] = mapped_column(String(64), nullable=False, default="qwen3.5:2b")
    updated_by_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )


class WorkspaceDraft(Base, TimestampMixin):
    __tablename__ = "workspace_drafts"

    id: Mapped[str] = mapped_column(String(96), primary_key=True, default=lambda: str(uuid4()))
    entity_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    owner_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    owner_username: Mapped[str] = mapped_column(String(64), nullable=False)
