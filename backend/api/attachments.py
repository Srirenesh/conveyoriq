from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.attachment import Attachment
from models.enquiry import Enquiry
from models.project import Project
from models.user import User
from schemas.project import AttachmentOut
from services.audit_service import record_audit_log
from services.storage_service import resolve_stored_file, save_uploaded_file

router = APIRouter(prefix="/attachments", tags=["attachments"])


def _verify_parent_exists(db: Session, entity_type: str, entity_id: str) -> None:
    if entity_type == "enquiry":
        if db.get(Enquiry, entity_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")
    elif entity_type == "project":
        if db.get(Project, entity_id) is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid entity_type.")


@router.get("/{entity_type}/{entity_id}", response_model=list[AttachmentOut])
def list_attachments(
    entity_type: str,
    entity_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AttachmentOut]:
    _verify_parent_exists(db, entity_type, entity_id)
    rows = db.scalars(
        select(Attachment)
        .where(Attachment.entity_type == entity_type, Attachment.entity_id == entity_id)
        .order_by(Attachment.created_at.desc())
    ).all()
    return [AttachmentOut.model_validate(r) for r in rows]


@router.post("/{entity_type}/{entity_id}", response_model=AttachmentOut, status_code=status.HTTP_201_CREATED)
def upload_attachment(
    entity_type: str,
    entity_id: str,
    request: Request,
    category: str = Form(default="supporting_doc"),
    file: UploadFile = File(...),
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> AttachmentOut:
    _verify_parent_exists(db, entity_type, entity_id)
    if category not in {"reference_cad", "specification", "supporting_doc"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid attachment category.")

    safe_name, rel_path, size_bytes, sha256_hex = save_uploaded_file(
        file, entity_type=entity_type, entity_id=entity_id
    )
    record = Attachment(
        entity_type=entity_type,
        entity_id=entity_id,
        category=category,
        original_filename=safe_name,
        storage_relpath=rel_path,
        content_type=file.content_type or "application/octet-stream",
        size_bytes=size_bytes,
        sha256_hash=sha256_hex,
        uploaded_by_id=actor.id,
        uploaded_by_username=actor.username,
    )
    db.add(record)
    db.flush()

    record_audit_log(
        db,
        action="attachment.uploaded",
        entity_type=entity_type,
        entity_id=entity_id,
        actor=actor,
        details={"filename": safe_name, "category": category, "sha256": sha256_hex},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(record)
    return AttachmentOut.model_validate(record)


@router.get("/file/{attachment_id}/download")
def download_attachment(
    attachment_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    record = db.get(Attachment, attachment_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found.")
    file_path = resolve_stored_file(record.storage_relpath)
    return FileResponse(
        path=file_path,
        filename=record.original_filename,
        media_type=record.content_type,
    )


@router.delete("/file/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attachment(
    attachment_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    record = db.get(Attachment, attachment_id)
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found.")
    try:
        file_path = resolve_stored_file(record.storage_relpath)
        file_path.unlink(missing_ok=True)
    except HTTPException:
        pass

    fname = record.original_filename
    db.delete(record)
    record_audit_log(
        db,
        action="attachment.deleted",
        entity_type="attachment",
        entity_id=attachment_id,
        actor=actor,
        details={"filename": fname},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
