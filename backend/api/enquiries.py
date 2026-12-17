from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.conveyor_type import ConveyorType
from models.customer import Customer
from models.enquiry import Enquiry
from models.project import DesignConfiguration, Project, ProjectRevision
from models.user import User
from schemas.project import EnquiryCreate, EnquiryOut, EnquiryUpdate, ProjectOut
from services.audit_service import record_audit_log

router = APIRouter(prefix="/enquiries", tags=["enquiries"])


def _next_enquiry_number(db: Session) -> str:
    year = datetime.now(UTC).year
    count = db.scalar(select(func.count()).select_from(Enquiry)) or 0
    seq = count + 1
    while (
        db.scalar(select(Enquiry).where(Enquiry.enquiry_number == f"ENQ-{year}-{seq:04d}"))
        is not None
    ):
        seq += 1
    return f"ENQ-{year}-{seq:04d}"


def _to_enquiry_out(enquiry: Enquiry) -> EnquiryOut:
    return EnquiryOut(
        id=enquiry.id,
        enquiry_number=enquiry.enquiry_number,
        customer_id=enquiry.customer_id,
        customer_name=enquiry.customer.company_name if enquiry.customer else None,
        title=enquiry.title,
        conveyor_type_code=enquiry.conveyor_type_code,
        priority=enquiry.priority,
        status=enquiry.status,
        specifications=dict(enquiry.specifications or {}),
        converted_project_id=enquiry.converted_project_id,
        version=enquiry.version,
        created_at=enquiry.created_at,
        updated_at=enquiry.updated_at,
    )


@router.get("", response_model=list[EnquiryOut])
def list_enquiries(
    status_filter: str | None = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[EnquiryOut]:
    stmt = select(Enquiry).order_by(Enquiry.created_at.desc())
    if status_filter:
        stmt = stmt.where(Enquiry.status == status_filter)
    return [_to_enquiry_out(e) for e in db.scalars(stmt).all()]


@router.get("/{enquiry_id}", response_model=EnquiryOut)
def get_enquiry(
    enquiry_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EnquiryOut:
    enquiry = db.get(Enquiry, enquiry_id)
    if enquiry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")
    return _to_enquiry_out(enquiry)


@router.post("", response_model=EnquiryOut, status_code=status.HTTP_201_CREATED)
def create_enquiry(
    payload: EnquiryCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> EnquiryOut:
    customer = db.get(Customer, payload.customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
    if ct is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
        )

    enquiry = Enquiry(
        enquiry_number=_next_enquiry_number(db),
        customer_id=customer.id,
        title=payload.title,
        conveyor_type_code=payload.conveyor_type_code,
        priority=payload.priority,
        status=payload.status,
        specifications=payload.specifications.model_dump(),
        created_by_id=actor.id,
    )
    db.add(enquiry)
    db.flush()

    record_audit_log(
        db,
        action="enquiry.created",
        entity_type="enquiry",
        entity_id=enquiry.id,
        actor=actor,
        details={"enquiry_number": enquiry.enquiry_number, "customer_id": customer.id},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(enquiry)
    return _to_enquiry_out(enquiry)


@router.patch("/{enquiry_id}", response_model=EnquiryOut)
def update_enquiry(
    enquiry_id: str,
    payload: EnquiryUpdate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> EnquiryOut:
    enquiry = db.get(Enquiry, enquiry_id)
    if enquiry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")

    if payload.version != enquiry.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version conflict: client sent v{payload.version}, server is at v{enquiry.version}.",
        )

    if payload.conveyor_type_code is not None:
        ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
        if ct is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
            )
        enquiry.conveyor_type_code = payload.conveyor_type_code

    if payload.title is not None:
        enquiry.title = payload.title
    if payload.priority is not None:
        enquiry.priority = payload.priority
    if payload.status is not None:
        enquiry.status = payload.status
    if payload.specifications is not None:
        enquiry.specifications = payload.specifications.model_dump()

    enquiry.version += 1
    record_audit_log(
        db,
        action="enquiry.updated",
        entity_type="enquiry",
        entity_id=enquiry.id,
        actor=actor,
        details={"status": enquiry.status, "version": enquiry.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(enquiry)
    return _to_enquiry_out(enquiry)


@router.post("/{enquiry_id}/convert-to-project", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def convert_enquiry_to_project(
    enquiry_id: str,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> ProjectOut:
    from api.projects import _next_project_code, _serialize_project

    enquiry = db.get(Enquiry, enquiry_id)
    if enquiry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")
    if enquiry.converted_project_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Enquiry has already been converted to a project.",
        )

    ct = db.scalar(select(ConveyorType).where(ConveyorType.code == enquiry.conveyor_type_code))
    if ct is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid conveyor type.")

    project = Project(
        project_code=_next_project_code(db),
        customer_id=enquiry.customer_id,
        enquiry_id=enquiry.id,
        name=enquiry.title,
        description=f"Converted from enquiry {enquiry.enquiry_number}",
        status="active",
        created_by_id=actor.id,
    )
    db.add(project)
    db.flush()

    config = DesignConfiguration(
        project_id=project.id,
        conveyor_type_id=ct.id,
        name=f"{ct.name} - Line 1",
        tag_number="CONV-01",
        quantity=1,
        status="draft",
        specifications=dict(enquiry.specifications or {}),
    )
    db.add(config)
    db.flush()

    enquiry.status = "converted"
    enquiry.converted_project_id = project.id
    enquiry.version += 1

    db.refresh(project)
    snapshot = _serialize_project(project).model_dump(mode="json")
    db.add(
        ProjectRevision(
            project_id=project.id,
            revision_number=1,
            change_summary=f"Initial project created from enquiry {enquiry.enquiry_number}",
            created_by_id=actor.id,
            created_by_username=actor.username,
            snapshot=snapshot,
        )
    )

    record_audit_log(
        db,
        action="enquiry.converted",
        entity_type="project",
        entity_id=project.id,
        actor=actor,
        details={"enquiry_id": enquiry.id, "project_code": project.project_code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(project)


@router.delete("/{enquiry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_enquiry(
    enquiry_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    from services.cleanup_service import delete_enquiry_cascade

    enquiry = db.get(Enquiry, enquiry_id)
    if enquiry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")

    num = enquiry.enquiry_number
    delete_enquiry_cascade(db, enquiry)
    record_audit_log(
        db,
        action="enquiry.deleted",
        entity_type="enquiry",
        entity_id=enquiry_id,
        actor=actor,
        details={"enquiry_number": num},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
