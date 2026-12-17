from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from engineering.measurements import compute_conveyor_measurements
from models.cad import EngineeringCalculation
from models.commercial import Approval
from models.conveyor_type import ConveyorType
from models.project import DesignConfiguration
from models.user import User
from schemas.operations import EngineeringPreviewRequest
from services.audit_service import record_audit_log

router = APIRouter(prefix="/engineering", tags=["engineering"])


@router.get("/standards")
def get_engineering_standards(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    types = db.scalars(select(ConveyorType).order_by(ConveyorType.id)).all()
    return {
        "conveyor_families": [
            {
                "code": t.code,
                "name": t.name,
                "description": t.description,
                "default_parameters": t.default_parameters,
            }
            for t in types
        ],
        "standards": [
            "CEMA Belt Conveyors for Bulk Materials (7th Ed.)",
            "ISO 5048 Continuous mechanical handling equipment",
            "IS 11592 Selection and design of belt conveyors",
            "IEC 60034 Rotating electrical machines (Motor sizing)",
        ],
    }


@router.post("/calculate")
def preview_calculation(
    payload: EngineeringPreviewRequest,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ct = db.scalar(select(ConveyorType).where(ConveyorType.code == payload.conveyor_type_code))
    if ct is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown conveyor type '{payload.conveyor_type_code}'.",
        )
    return compute_conveyor_measurements(ct.code, payload.specifications)


@router.get("/configurations/{config_id}/calculations")
def list_configuration_calculations(
    config_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(EngineeringCalculation)
        .where(EngineeringCalculation.configuration_id == config_id)
        .order_by(EngineeringCalculation.created_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "configuration_id": r.configuration_id,
            "conveyor_type_code": r.conveyor_type_code,
            "validation_status": r.validation_status,
            "inputs": r.inputs,
            "results": r.results,
            "warnings": r.warnings,
            "calculated_by_username": r.calculated_by_username,
            "is_approved": r.is_approved,
            "approved_by_username": r.approved_by_username,
            "approved_at": r.approved_at.isoformat() if r.approved_at else None,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/configurations/{config_id}/approve")
def approve_configuration_engineering(
    config_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cfg = db.get(DesignConfiguration, config_id)
    if cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Configuration not found.")

    latest_calc = db.scalar(
        select(EngineeringCalculation)
        .where(EngineeringCalculation.configuration_id == cfg.id)
        .order_by(EngineeringCalculation.created_at.desc())
    )
    if latest_calc is None:
        ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
        meas = compute_conveyor_measurements(ct_code, cfg.specifications or {})
        latest_calc = EngineeringCalculation(
            configuration_id=cfg.id,
            conveyor_type_code=ct_code,
            validation_status=meas["validation_status"],
            inputs=meas["inputs"],
            results=meas,
            warnings=meas["warnings"],
            calculated_by_id=actor.id,
            calculated_by_username=actor.username,
        )
        db.add(latest_calc)
        db.flush()

    now = datetime.now(UTC)
    latest_calc.is_approved = True
    latest_calc.approved_by_username = actor.username
    latest_calc.approved_at = now
    cfg.status = "approved"
    cfg.version += 1

    db.add(
        Approval(
            entity_type="engineering",
            entity_id=cfg.id,
            title=f"Engineering Approval: {cfg.tag_number or cfg.name}",
            status="approved",
            requested_by_username=latest_calc.calculated_by_username or actor.username,
            decided_by_username=actor.username,
            decision_notes="Approved by Design Engineer / Management",
            decided_at=now,
        )
    )

    record_audit_log(
        db,
        action="engineering.approved",
        entity_type="design_configuration",
        entity_id=cfg.id,
        actor=actor,
        details={"calculation_id": latest_calc.id, "config_version": cfg.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {
        "configuration_id": cfg.id,
        "calculation_id": latest_calc.id,
        "status": cfg.status,
        "approved_by": actor.username,
        "approved_at": now.isoformat(),
    }


@router.delete("/calculations/{calc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_calculation(
    calc_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    calc = db.get(EngineeringCalculation, calc_id)
    if calc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Calculation not found.")

    was_approved = calc.is_approved
    db.delete(calc)
    record_audit_log(
        db,
        action="engineering.calculation_deleted",
        entity_type="engineering_calculation",
        entity_id=calc_id,
        actor=actor,
        details={"was_approved": was_approved},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
