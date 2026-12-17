from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ai.design_assistant import interpret_design_requirements
from ai.ollama_client import OllamaClient
from api.projects import _next_project_code, _serialize_project
from app.database import get_db
from app.dependencies import get_current_user, require_roles
from engineering.measurements import compute_conveyor_measurements
from models.cad import EngineeringCalculation
from models.conveyor_type import ConveyorType
from models.customer import Customer
from models.project import DesignConfiguration, Project, ProjectRevision
from models.user import User
from schemas.ai import (
    CreateProjectFromAiRequest,
    InterpretRequirementsRequest,
    InterpretRequirementsResponse,
)
from schemas.project import ProjectOut
from services.audit_service import record_audit_log

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/status")
def ai_assistant_status(
    ollama_url: str | None = None,
    model: str | None = None,
    _: User = Depends(get_current_user),
) -> dict:
    return OllamaClient(base_url=ollama_url, model=model).status()


@router.post("/interpret-requirements", response_model=InterpretRequirementsResponse)
def interpret_requirements(
    payload: InterpretRequirementsRequest,
    request: Request,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InterpretRequirementsResponse:
    try:
        result = interpret_design_requirements(
            prompt=payload.prompt,
            history=[m.model_dump() for m in payload.history],
            ollama_url=payload.ollama_url,
            model=payload.model,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Ollama local LLM error: {exc}",
        ) from exc

    record_audit_log(
        db,
        action="ai.requirements_interpreted",
        entity_type="ai_design_assistant",
        entity_id=result["conveyor_type_code"],
        actor=actor,
        details={
            "model": result["model"],
            "conveyor_type_code": result["conveyor_type_code"],
            "missing_count": len(result["missing_parameters"]),
        },
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return InterpretRequirementsResponse(**result)


@router.post("/create-project-from-design", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project_from_ai_design(
    payload: CreateProjectFromAiRequest,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> ProjectOut:
    customer = db.get(Customer, payload.customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
    if ct is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
        )

    specs_dict = payload.specifications.model_dump()
    measurements = compute_conveyor_measurements(ct.code, specs_dict)

    project = Project(
        project_code=_next_project_code(db),
        customer_id=customer.id,
        name=payload.project_name,
        description="Created via AI Design Assistant (awaiting Design Engineer approval)",
        site_location=payload.site_location,
        status="active",
        created_by_id=actor.id,
    )
    db.add(project)
    db.flush()

    cfg = DesignConfiguration(
        project_id=project.id,
        conveyor_type_id=ct.id,
        name=payload.configuration_name,
        tag_number=payload.tag_number,
        quantity=1,
        status="calculated",
        specifications=specs_dict,
    )
    db.add(cfg)
    db.flush()

    db.add(
        EngineeringCalculation(
            configuration_id=cfg.id,
            conveyor_type_code=ct.code,
            validation_status=measurements["validation_status"],
            inputs=measurements["inputs"],
            results=measurements,
            warnings=measurements["warnings"],
            calculated_by_id=actor.id,
            calculated_by_username=actor.username,
        )
    )

    db.refresh(project)
    snapshot = _serialize_project(project).model_dump(mode="json")
    db.add(
        ProjectRevision(
            project_id=project.id,
            revision_number=1,
            change_summary="Initial project from AI Design Assistant + deterministic calculation",
            created_by_id=actor.id,
            created_by_username=actor.username,
            snapshot=snapshot,
        )
    )

    record_audit_log(
        db,
        action="ai.project_created",
        entity_type="project",
        entity_id=project.id,
        actor=actor,
        details={"project_code": project.project_code, "conveyor_type": ct.code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(project)
    return _serialize_project(project)
