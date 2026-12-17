"""Cascading delete and cleanup helpers for related ConveyorIQ records and files."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from models.attachment import Attachment
from models.cad import CadFile
from models.commercial import Approval, CostEstimate, ProductionOrder, Quotation, QuotationRevision
from models.enquiry import Enquiry
from models.project import Project
from services.storage_service import resolve_stored_file


def delete_stored_file_safe(relpath: str | None) -> None:
    if not relpath:
        return
    try:
        resolve_stored_file(relpath).unlink(missing_ok=True)
    except (HTTPException, OSError):
        pass


def delete_quotation_cascade(db: Session, quotation: Quotation) -> None:
    for wo in db.scalars(select(ProductionOrder).where(ProductionOrder.quotation_id == quotation.id)).all():
        wo.quotation_id = None
    for app in db.scalars(
        select(Approval).where(Approval.entity_type == "quotation", Approval.entity_id == quotation.id)
    ).all():
        db.delete(app)
    for rev in db.scalars(
        select(QuotationRevision).where(QuotationRevision.quotation_id == quotation.id)
    ).all():
        db.delete(rev)
    db.flush()
    db.delete(quotation)


def delete_enquiry_cascade(db: Session, enquiry: Enquiry) -> None:
    for proj in db.scalars(select(Project).where(Project.enquiry_id == enquiry.id)).all():
        proj.enquiry_id = None
    for att in db.scalars(
        select(Attachment).where(Attachment.entity_type == "enquiry", Attachment.entity_id == enquiry.id)
    ).all():
        delete_stored_file_safe(att.storage_relpath)
        db.delete(att)
    db.flush()
    db.delete(enquiry)


def delete_project_cascade(db: Session, project: Project) -> None:
    for enq in db.scalars(select(Enquiry).where(Enquiry.converted_project_id == project.id)).all():
        enq.converted_project_id = None
        if enq.status == "converted":
            enq.status = "submitted"

    for wo in db.scalars(select(ProductionOrder).where(ProductionOrder.project_id == project.id)).all():
        db.delete(wo)

    for qt in db.scalars(select(Quotation).where(Quotation.project_id == project.id)).all():
        delete_quotation_cascade(db, qt)

    for est in db.scalars(select(CostEstimate).where(CostEstimate.project_id == project.id)).all():
        db.delete(est)

    config_ids = [cfg.id for cfg in project.configurations]
    for app in db.scalars(
        select(Approval).where(Approval.entity_type == "project", Approval.entity_id == project.id)
    ).all():
        db.delete(app)

    if config_ids:
        for app in db.scalars(
            select(Approval).where(Approval.entity_type == "engineering", Approval.entity_id.in_(config_ids))
        ).all():
            db.delete(app)
        for cad_file in db.scalars(
            select(CadFile).where(CadFile.configuration_id.in_(config_ids))
        ).all():
            delete_stored_file_safe(cad_file.storage_relpath)

    for att in db.scalars(
        select(Attachment).where(Attachment.entity_type == "project", Attachment.entity_id == project.id)
    ).all():
        delete_stored_file_safe(att.storage_relpath)
        db.delete(att)

    db.flush()
    db.delete(project)
