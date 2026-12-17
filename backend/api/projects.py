from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.conveyor_type import ConveyorType
from models.customer import Customer
from models.project import DesignConfiguration, Project, ProjectRevision
from models.user import User
from schemas.project import (
    DesignConfigurationCreate,
    DesignConfigurationOut,
    DesignConfigurationUpdate,
    ProjectCreate,
    ProjectOut,
    ProjectRevisionCreate,
    ProjectRevisionOut,
    ProjectUpdate,
)
from services.audit_service import record_audit_log

router = APIRouter(prefix="/projects", tags=["projects"])


def _next_project_code(db: Session) -> str:
    year = datetime.now(UTC).year
    count = db.scalar(select(func.count()).select_from(Project)) or 0
    seq = count + 1
    while (
        db.scalar(select(Project).where(Project.project_code == f"PRJ-{year}-{seq:04d}"))
        is not None
    ):
        seq += 1
    return f"PRJ-{year}-{seq:04d}"


def _serialize_config(cfg: DesignConfiguration) -> DesignConfigurationOut:
    return DesignConfigurationOut(
        id=cfg.id,
        project_id=cfg.project_id,
        conveyor_type_id=cfg.conveyor_type_id,
        conveyor_type_code=cfg.conveyor_type.code if cfg.conveyor_type else "",
        conveyor_type_name=cfg.conveyor_type.name if cfg.conveyor_type else "",
        name=cfg.name,
        tag_number=cfg.tag_number,
        quantity=cfg.quantity,
        status=cfg.status,
        specifications=dict(cfg.specifications or {}),
        version=cfg.version,
        created_at=cfg.created_at,
        updated_at=cfg.updated_at,
    )


def _serialize_project(project: Project) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        project_code=project.project_code,
        customer_id=project.customer_id,
        customer_name=project.customer.company_name if project.customer else None,
        enquiry_id=project.enquiry_id,
        name=project.name,
        description=project.description,
        site_location=project.site_location,
        status=project.status,
        revision_number=project.revision_number,
        version=project.version,
        configurations=[_serialize_config(c) for c in project.configurations],
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("", response_model=list[ProjectOut])
def list_projects(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectOut]:
    projects = db.scalars(select(Project).order_by(Project.created_at.desc())).all()
    return [_serialize_project(p) for p in projects]


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(
    project_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    return _serialize_project(project)


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> ProjectOut:
    customer = db.get(Customer, payload.customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    project = Project(
        project_code=_next_project_code(db),
        customer_id=customer.id,
        enquiry_id=payload.enquiry_id,
        name=payload.name,
        description=payload.description,
        site_location=payload.site_location,
        status=payload.status,
        created_by_id=actor.id,
    )
    db.add(project)
    db.flush()

    for item in payload.initial_configurations:
        ct = db.scalar(select(ConveyorType).where(ConveyorType.code == item.conveyor_type_code))
        if ct is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown conveyor type '{item.conveyor_type_code}'.",
            )
        db.add(
            DesignConfiguration(
                project_id=project.id,
                conveyor_type_id=ct.id,
                name=item.name,
                tag_number=item.tag_number,
                quantity=item.quantity,
                status=item.status,
                specifications=item.specifications.model_dump(),
            )
        )

    db.flush()
    db.refresh(project)

    snapshot = _serialize_project(project).model_dump(mode="json")
    db.add(
        ProjectRevision(
            project_id=project.id,
            revision_number=1,
            change_summary="Initial project creation",
            created_by_id=actor.id,
            created_by_username=actor.username,
            snapshot=snapshot,
        )
    )

    record_audit_log(
        db,
        action="project.created",
        entity_type="project",
        entity_id=project.id,
        actor=actor,
        details={"project_code": project.project_code, "name": project.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(project)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(
    project_id: str,
    payload: ProjectUpdate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    if payload.version != project.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version conflict: client sent v{payload.version}, server is at v{project.version}.",
        )

    updates = payload.model_dump(exclude_unset=True, exclude={"version"})
    for field, value in updates.items():
        setattr(project, field, value)
    project.version += 1

    record_audit_log(
        db,
        action="project.updated",
        entity_type="project",
        entity_id=project.id,
        actor=actor,
        details={"updated_fields": sorted(updates.keys()), "version": project.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(project)


@router.post("/{project_id}/configurations", response_model=DesignConfigurationOut, status_code=status.HTTP_201_CREATED)
def add_configuration(
    project_id: str,
    payload: DesignConfigurationCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> DesignConfigurationOut:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
    if ct is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
        )

    cfg = DesignConfiguration(
        project_id=project.id,
        conveyor_type_id=ct.id,
        name=payload.name,
        tag_number=payload.tag_number,
        quantity=payload.quantity,
        status=payload.status,
        specifications=payload.specifications.model_dump(),
    )
    db.add(cfg)
    project.version += 1
    db.flush()

    record_audit_log(
        db,
        action="configuration.created",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={"project_id": project.id, "conveyor_type": ct.code, "name": cfg.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(cfg)
    return _serialize_config(cfg)


@router.patch("/{project_id}/configurations/{config_id}", response_model=DesignConfigurationOut)
def update_configuration(
    project_id: str,
    config_id: str,
    payload: DesignConfigurationUpdate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> DesignConfigurationOut:
    cfg = db.get(DesignConfiguration, config_id)
    if cfg is None or cfg.project_id != project_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Design configuration not found.",
        )

    if payload.version != cfg.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version conflict: client sent v{payload.version}, server is at v{cfg.version}.",
        )

    if payload.conveyor_type_code is not None:
        ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
        if ct is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
            )
        cfg.conveyor_type_id = ct.id

    if payload.name is not None:
        cfg.name = payload.name
    if payload.tag_number is not None:
        cfg.tag_number = payload.tag_number
    if payload.quantity is not None:
        cfg.quantity = payload.quantity
    if payload.status is not None:
        cfg.status = payload.status
    if payload.specifications is not None:
        cfg.specifications = payload.specifications.model_dump()

    cfg.version += 1

    record_audit_log(
        db,
        action="configuration.updated",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={"project_id": project_id, "version": cfg.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(cfg)
    return _serialize_config(cfg)


@router.get("/{project_id}/revisions", response_model=list[ProjectRevisionOut])
def list_project_revisions(
    project_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectRevisionOut]:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    revisions = db.scalars(
        select(ProjectRevision)
        .where(ProjectRevision.project_id == project_id)
        .order_by(ProjectRevision.revision_number.desc())
    ).all()
    return [ProjectRevisionOut.model_validate(r) for r in revisions]


@router.post("/{project_id}/revisions", response_model=ProjectRevisionOut, status_code=status.HTTP_201_CREATED)
def create_project_revision(
    project_id: str,
    payload: ProjectRevisionCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> ProjectRevisionOut:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    project.revision_number += 1
    project.version += 1
    snapshot = _serialize_project(project).model_dump(mode="json")

    revision = ProjectRevision(
        project_id=project.id,
        revision_number=project.revision_number,
        change_summary=payload.change_summary,
        created_by_id=actor.id,
        created_by_username=actor.username,
        snapshot=snapshot,
    )
    db.add(revision)

    record_audit_log(
        db,
        action="project.revision_created",
        entity_type="project",
        entity_id=project.id,
        actor=actor,
        details={"revision_number": project.revision_number, "summary": payload.change_summary},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(revision)
    return ProjectRevisionOut.model_validate(revision)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    from services.cleanup_service import delete_project_cascade

    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    code = project.project_code
    delete_project_cascade(db, project)
    record_audit_log(
        db,
        action="project.deleted",
        entity_type="project",
        entity_id=project_id,
        actor=actor,
        details={"project_code": code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()


@router.delete("/{project_id}/revisions/{revision_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project_revision(
    project_id: str,
    revision_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    rev = db.get(ProjectRevision, revision_id)
    if rev is None or rev.project_id != project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project revision not found.")

    rev_num = rev.revision_number
    db.delete(rev)
    record_audit_log(
        db,
        action="project.revision_deleted",
        entity_type="project_revision",
        entity_id=revision_id,
        actor=actor,
        details={"project_id": project_id, "revision_number": rev_num},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()


@router.delete("/{project_id}/configurations/{config_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_configuration(
    project_id: str,
    config_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    cfg = db.get(DesignConfiguration, config_id)
    if cfg is None or cfg.project_id != project_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Design configuration not found.")

    name = cfg.name
    db.delete(cfg)
    record_audit_log(
        db,
        action="configuration.deleted",
        entity_type="design_configuration",
        entity_id=config_id,
        actor=actor,
        details={"project_id": project_id, "name": name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
