import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.user import User
from models.workspace import AppSetting, WorkspaceDraft
from schemas.workspace import (
    AppSettingsOut,
    AppSettingsUpdate,
    WorkspaceDraftOut,
    WorkspaceDraftUpsert,
)
from services.audit_service import record_audit_log

router = APIRouter(tags=["workspace"])


def _get_or_init_settings(db: Session) -> AppSetting:
    row = db.get(AppSetting, "default")
    if row is None:
        row = AppSetting(key="default")
        db.add(row)
        db.flush()
    return row


@router.get("/settings", response_model=AppSettingsOut)
def get_workspace_settings(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AppSettingsOut:
    row = _get_or_init_settings(db)
    db.commit()
    db.refresh(row)
    return AppSettingsOut.model_validate(row)


@router.patch("/settings", response_model=AppSettingsOut)
def update_workspace_settings(
    payload: AppSettingsUpdate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Management")),
    db: Session = Depends(get_db),
) -> AppSettingsOut:
    row = _get_or_init_settings(db)
    changes: dict[str, str | bool] = {}

    if payload.company_name is not None:
        row.company_name = payload.company_name.strip()
        changes["company_name"] = row.company_name
    if payload.default_currency is not None:
        row.default_currency = payload.default_currency.strip().upper()
        changes["default_currency"] = row.default_currency
    if payload.measurement_system is not None:
        row.measurement_system = payload.measurement_system
        changes["measurement_system"] = row.measurement_system
    if payload.confirm_before_delete is not None:
        row.confirm_before_delete = payload.confirm_before_delete
        changes["confirm_before_delete"] = row.confirm_before_delete
    if payload.default_ollama_model is not None:
        row.default_ollama_model = payload.default_ollama_model.strip()
        changes["default_ollama_model"] = row.default_ollama_model

    row.updated_by_id = actor.id

    record_audit_log(
        db,
        action="settings.updated",
        entity_type="app_settings",
        entity_id=row.key,
        actor=actor,
        details=changes,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(row)
    return AppSettingsOut.model_validate(row)


@router.get("/drafts", response_model=list[WorkspaceDraftOut])
def list_workspace_drafts(
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[WorkspaceDraftOut]:
    role_name = actor.role.name if actor.role else ""
    stmt = select(WorkspaceDraft).order_by(WorkspaceDraft.updated_at.desc())
    if role_name not in ("Administrator", "Management"):
        stmt = stmt.where(WorkspaceDraft.owner_id == actor.id)
    rows = db.scalars(stmt).all()
    return [WorkspaceDraftOut.model_validate(r) for r in rows]


@router.put("/drafts/{draft_id}", response_model=WorkspaceDraftOut)
def upsert_workspace_draft(
    draft_id: str,
    payload: WorkspaceDraftUpsert,
    request: Request,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WorkspaceDraftOut:
    safe_id = re.sub(r"[^a-zA-Z0-9._-]", "_", draft_id)[:96]
    if not safe_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid draft identifier.")

    role_name = actor.role.name if actor.role else ""
    existing = db.get(WorkspaceDraft, safe_id)
    if existing is not None:
        if existing.owner_id not in (None, actor.id) and role_name not in ("Administrator", "Management"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot overwrite another user's draft.",
            )
        existing.entity_type = payload.entity_type
        existing.title = payload.title.strip()
        existing.payload = payload.payload
        record = existing
    else:
        record = WorkspaceDraft(
            id=safe_id,
            entity_type=payload.entity_type,
            title=payload.title.strip(),
            payload=payload.payload,
            owner_id=actor.id,
            owner_username=actor.username,
        )
        db.add(record)

    record_audit_log(
        db,
        action="draft.saved",
        entity_type="workspace_draft",
        entity_id=safe_id,
        actor=actor,
        details={"entity_type": payload.entity_type, "title": record.title},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(record)
    return WorkspaceDraftOut.model_validate(record)


@router.delete("/drafts/{draft_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workspace_draft(
    draft_id: str,
    request: Request,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    record = db.get(WorkspaceDraft, draft_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")

    role_name = actor.role.name if actor.role else ""
    if record.owner_id not in (None, actor.id) and role_name not in ("Administrator", "Management"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot delete another user's draft.",
        )

    title = record.title
    db.delete(record)
    record_audit_log(
        db,
        action="draft.deleted",
        entity_type="workspace_draft",
        entity_id=draft_id,
        actor=actor,
        details={"title": title},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
