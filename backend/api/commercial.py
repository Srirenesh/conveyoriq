from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.audit_log import AuditLog
from models.commercial import (
    Approval,
    CostEstimate,
    CostRate,
    ProductionOrder,
    Quotation,
    QuotationRevision,
)
from models.customer import Customer
from models.enquiry import Enquiry
from models.project import Project
from models.supply import Bom, InventoryItem, Material
from models.user import User
from schemas.operations import (
    ApprovalCreate,
    ApprovalDecision,
    CostEstimateCreate,
    CostRateUpdate,
    ProductionOrderCreate,
    ProductionOrderUpdate,
    QuotationCreate,
)
from services.audit_service import record_audit_log

router = APIRouter(tags=["commercial"])


def _next_numbered(db: Session, model: Any, col: Any, prefix: str) -> str:
    count = db.scalar(select(func.count()).select_from(model)) or 0
    seq = count + 1
    while db.scalar(select(model).where(col == f"{prefix}{seq:04d}")) is not None:
        seq += 1
    return f"{prefix}{seq:04d}"


# ---- Cost Rates & Estimation ----
@router.get("/costing/rates")
def list_cost_rates(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(CostRate).order_by(CostRate.id)).all()
    return [
        {
            "id": r.id,
            "rate_key": r.rate_key,
            "label": r.label,
            "unit": r.unit,
            "rate_value": r.rate_value,
            "currency": r.currency,
            "updated_by_username": r.updated_by_username,
        }
        for r in rows
    ]


@router.patch("/costing/rates/{rate_key}")
def update_cost_rate(
    rate_key: str,
    payload: CostRateUpdate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Management", "Sales Executive")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rate = db.scalar(select(CostRate).where(CostRate.rate_key == rate_key))
    if rate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cost rate not found.")
    old_val = rate.rate_value
    rate.rate_value = payload.rate_value
    rate.updated_by_username = actor.username

    record_audit_log(
        db,
        action="cost_rate.updated",
        entity_type="cost_rate",
        entity_id=rate.rate_key,
        actor=actor,
        details={"old_value": old_val, "new_value": payload.rate_value},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(rate)
    return {
        "rate_key": rate.rate_key,
        "label": rate.label,
        "unit": rate.unit,
        "rate_value": rate.rate_value,
        "currency": rate.currency,
    }


@router.get("/costing/estimates")
def list_cost_estimates(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(CostEstimate).order_by(CostEstimate.created_at.desc())).all()
    return [
        {
            "id": e.id,
            "project_id": e.project_id,
            "bom_id": e.bom_id,
            "currency": e.currency,
            "raw_material_cost": e.raw_material_cost,
            "purchased_component_cost": e.purchased_component_cost,
            "fabrication_cost": e.fabrication_cost,
            "welding_cost": e.welding_cost,
            "machining_cost": e.machining_cost,
            "painting_cost": e.painting_cost,
            "assembly_cost": e.assembly_cost,
            "labour_cost": e.labour_cost,
            "engineering_cost": e.engineering_cost,
            "transport_cost": e.transport_cost,
            "packaging_cost": e.packaging_cost,
            "overhead_amount": e.overhead_amount,
            "profit_amount": e.profit_amount,
            "subtotal_before_tax": e.subtotal_before_tax,
            "tax_amount": e.tax_amount,
            "total_cost": e.total_cost,
            "materials": (e.breakdown or {}).get("materials", []),
            "created_by_username": e.created_by_username,
            "created_at": e.created_at.isoformat(),
        }
        for e in rows
    ]


@router.post("/costing/estimates", status_code=status.HTTP_201_CREATED)
def create_cost_estimate(
    payload: CostEstimateCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = db.get(Project, payload.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    purchased_cost = 0.0
    if payload.bom_id:
        bom = db.get(Bom, payload.bom_id)
        if bom is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BOM not found.")
        purchased_cost = round(sum(i.quantity * i.unit_price for i in bom.items), 2)

    rates = {r.rate_key: r.rate_value for r in db.scalars(select(CostRate)).all()}
    base_raw_material_cost = round(payload.raw_material_kg * rates.get("raw_material_per_kg", 0.0), 2)

    material_lines: list[dict[str, Any]] = []
    material_lines_cost = 0.0
    for line in payload.materials:
        unit_cost = line.unit_cost
        if line.material_id and unit_cost == 0:
            saved_mat = db.get(Material, line.material_id)
            if saved_mat is not None:
                unit_cost = saved_mat.unit_cost
        line_total = round(line.quantity * unit_cost, 2)
        material_lines_cost += line_total
        material_lines.append(
            {
                "material_id": line.material_id,
                "name": line.name.strip(),
                "grade": line.grade.strip() if line.grade else None,
                "quantity": line.quantity,
                "unit": line.unit.strip(),
                "unit_cost": unit_cost,
                "line_total": line_total,
            }
        )

    raw_material_cost = round(base_raw_material_cost + material_lines_cost, 2)
    fabrication_cost = round(payload.fabrication_hours * rates.get("fabrication_per_hour", 0.0), 2)
    welding_cost = round(payload.welding_hours * rates.get("welding_per_hour", 0.0), 2)
    machining_cost = round(payload.machining_hours * rates.get("machining_per_hour", 0.0), 2)
    painting_cost = round(payload.painting_sqm * rates.get("painting_per_sqm", 0.0), 2)
    assembly_cost = round(payload.assembly_hours * rates.get("assembly_per_hour", 0.0), 2)
    labour_cost = round(payload.labour_hours * rates.get("labour_per_hour", 0.0), 2)
    engineering_cost = round(payload.engineering_hours * rates.get("engineering_per_hour", 0.0), 2)
    packaging_cost = round(rates.get("packaging_flat", 0.0), 2)
    transport_cost = round(rates.get("transportation_flat", 0.0), 2)

    direct_cost = (
        raw_material_cost
        + purchased_cost
        + fabrication_cost
        + welding_cost
        + machining_cost
        + painting_cost
        + assembly_cost
        + labour_cost
        + engineering_cost
        + packaging_cost
        + transport_cost
    )
    overhead_amount = round(direct_cost * (rates.get("overhead_pct", 0.0) / 100.0), 2)
    cost_plus_overhead = direct_cost + overhead_amount
    profit_amount = round(cost_plus_overhead * (rates.get("profit_pct", 0.0) / 100.0), 2)
    subtotal_before_tax = round(cost_plus_overhead + profit_amount, 2)
    tax_amount = round(subtotal_before_tax * (rates.get("tax_pct", 0.0) / 100.0), 2)
    total_cost = round(subtotal_before_tax + tax_amount, 2)

    est = CostEstimate(
        project_id=project.id,
        bom_id=payload.bom_id,
        currency="INR",
        raw_material_cost=raw_material_cost,
        purchased_component_cost=purchased_cost,
        fabrication_cost=fabrication_cost,
        welding_cost=welding_cost,
        machining_cost=machining_cost,
        painting_cost=painting_cost,
        assembly_cost=assembly_cost,
        labour_cost=labour_cost,
        engineering_cost=engineering_cost,
        transport_cost=transport_cost,
        packaging_cost=packaging_cost,
        overhead_amount=overhead_amount,
        profit_amount=profit_amount,
        subtotal_before_tax=subtotal_before_tax,
        tax_amount=tax_amount,
        total_cost=total_cost,
        breakdown={"rates_used": rates, "inputs": payload.model_dump(), "materials": material_lines},
        created_by_username=actor.username,
    )
    db.add(est)
    db.flush()
    record_audit_log(
        db,
        action="cost_estimate.created",
        entity_type="cost_estimate",
        entity_id=est.id,
        actor=actor,
        details={"project_id": project.id, "total_cost": total_cost, "material_lines": len(material_lines)},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(est)
    return {
        "id": est.id,
        "raw_material_cost": raw_material_cost,
        "materials": material_lines,
        "subtotal_before_tax": subtotal_before_tax,
        "tax_amount": tax_amount,
        "total_cost": total_cost,
    }


# ---- Quotations ----
@router.get("/quotations")
def list_quotations(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(Quotation).order_by(Quotation.created_at.desc())).all()
    return [
        {
            "id": q.id,
            "quotation_number": q.quotation_number,
            "project_id": q.project_id,
            "project_code": q.project.project_code if q.project else None,
            "customer_name": q.customer.company_name if q.customer else None,
            "revision_number": q.revision_number,
            "status": q.status,
            "currency": q.currency,
            "subtotal": q.subtotal,
            "tax_amount": q.tax_amount,
            "total_amount": q.total_amount,
            "delivery_terms": q.delivery_terms,
            "payment_terms": q.payment_terms,
            "warranty_terms": q.warranty_terms,
            "validity_days": q.validity_days,
            "approved_by_username": q.approved_by_username,
            "issued_at": q.issued_at.isoformat() if q.issued_at else None,
            "created_at": q.created_at.isoformat(),
        }
        for q in rows
    ]


@router.post("/quotations", status_code=status.HTTP_201_CREATED)
def create_quotation(
    payload: QuotationCreate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = db.get(Project, payload.project_id)
    est = db.get(CostEstimate, payload.cost_estimate_id)
    if project is None or est is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project or Cost Estimate not found.")

    qt = Quotation(
        quotation_number=_next_numbered(db, Quotation, Quotation.quotation_number, f"QT-{datetime.now(UTC).year}-"),
        project_id=project.id,
        customer_id=project.customer_id,
        cost_estimate_id=est.id,
        subtotal=est.subtotal_before_tax,
        tax_amount=est.tax_amount,
        total_amount=est.total_cost,
        delivery_terms=payload.delivery_terms,
        payment_terms=payload.payment_terms,
        warranty_terms=payload.warranty_terms,
        validity_days=payload.validity_days,
        created_by_username=actor.username,
    )
    db.add(qt)
    db.flush()

    db.add(
        QuotationRevision(
            quotation_id=qt.id,
            revision_number=1,
            snapshot={"subtotal": qt.subtotal, "tax": qt.tax_amount, "total": qt.total_amount},
            change_summary="Initial quotation generated from cost estimate",
            created_by_username=actor.username,
        )
    )
    record_audit_log(
        db,
        action="quotation.created",
        entity_type="quotation",
        entity_id=qt.id,
        actor=actor,
        details={"quotation_number": qt.quotation_number, "total": qt.total_amount},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(qt)
    return {"id": qt.id, "quotation_number": qt.quotation_number, "status": qt.status}


@router.post("/quotations/{quotation_id}/request-approval")
def request_quotation_approval(
    quotation_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    qt = db.get(Quotation, quotation_id)
    if qt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    qt.status = "pending_approval"
    approval = Approval(
        entity_type="quotation",
        entity_id=qt.id,
        title=f"Quotation Approval: {qt.quotation_number} ({qt.currency} {qt.total_amount:,.2f})",
        status="pending",
        requested_by_username=actor.username,
    )
    db.add(approval)
    record_audit_log(
        db,
        action="quotation.approval_requested",
        entity_type="quotation",
        entity_id=qt.id,
        actor=actor,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"quotation_id": qt.id, "approval_id": approval.id, "status": qt.status}


@router.post("/quotations/{quotation_id}/issue")
def issue_quotation(
    quotation_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    qt = db.get(Quotation, quotation_id)
    if qt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if qt.status != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation must obtain Management approval before issuance.",
        )
    issued_at = datetime.now(UTC)
    qt.status = "issued"
    qt.issued_at = issued_at
    if qt.project:
        qt.project.status = "quoted"
    record_audit_log(
        db,
        action="quotation.issued",
        entity_type="quotation",
        entity_id=qt.id,
        actor=actor,
        details={"quotation_number": qt.quotation_number},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"quotation_id": qt.id, "status": qt.status, "issued_at": issued_at.isoformat()}


@router.post("/quotations/{quotation_id}/revise")
def revise_quotation(
    quotation_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    qt = db.get(Quotation, quotation_id)
    if qt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    qt.revision_number += 1
    qt.status = "draft"
    qt.approved_by_username = None
    qt.issued_at = None
    qt.version += 1

    if qt.cost_estimate_id:
        est = db.get(CostEstimate, qt.cost_estimate_id)
        if est:
            qt.subtotal = est.subtotal_before_tax
            qt.tax_amount = est.tax_amount
            qt.total_amount = est.total_cost

    db.add(
        QuotationRevision(
            quotation_id=qt.id,
            revision_number=qt.revision_number,
            snapshot={"subtotal": qt.subtotal, "tax": qt.tax_amount, "total": qt.total_amount},
            change_summary=f"Created revision R{qt.revision_number}",
            created_by_username=actor.username,
        )
    )
    record_audit_log(
        db,
        action="quotation.revised",
        entity_type="quotation",
        entity_id=qt.id,
        actor=actor,
        details={"quotation_number": qt.quotation_number, "revision_number": qt.revision_number},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"quotation_id": qt.id, "revision_number": qt.revision_number, "status": qt.status}


@router.get("/quotations/{quotation_id}/pdf")
def export_quotation_pdf(
    quotation_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    qt = db.get(Quotation, quotation_id)
    if qt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    def esc(txt: str) -> str:
        return txt.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    cust_name = qt.customer.company_name if qt.customer else "Customer"
    proj_name = qt.project.name if qt.project else "Conveyor Project"
    lines = [
        ("BT /F2 15 Tf 45 790 Td (CONVEYORIQ INDUSTRIAL CONVEYOR SYSTEMS - COMMERCIAL QUOTATION) Tj ET"),
        f"BT /F1 10 Tf 45 765 Td (Quotation No: {esc(qt.quotation_number)} | Rev: R{qt.revision_number} | Status: {esc(qt.status.upper())}) Tj ET",
        f"BT /F1 10 Tf 45 745 Td (Customer: {esc(cust_name)} | Project: {esc(proj_name)}) Tj ET",
        f"BT /F2 11 Tf 45 705 Td (PRICING SUMMARY ({esc(qt.currency)})) Tj ET",
        f"BT /F1 10 Tf 45 685 Td (Subtotal Before Tax: {qt.subtotal:,.2f}) Tj ET",
        f"BT /F1 10 Tf 45 667 Td (Applicable Taxes: {qt.tax_amount:,.2f}) Tj ET",
        f"BT /F2 11 Tf 45 645 Td (Total Quoted Value: {qt.currency} {qt.total_amount:,.2f}) Tj ET",
        "BT /F2 10 Tf 45 600 Td (COMMERCIAL TERMS & WARRANTY) Tj ET",
        f"BT /F1 9.5 Tf 45 582 Td (Delivery Terms: {esc(qt.delivery_terms)}) Tj ET",
        f"BT /F1 9.5 Tf 45 566 Td (Payment Terms: {esc(qt.payment_terms)}) Tj ET",
        f"BT /F1 9.5 Tf 45 550 Td (Warranty: {esc(qt.warranty_terms)}) Tj ET",
        f"BT /F1 9.5 Tf 45 534 Td (Quotation Validity: {qt.validity_days} Days from issue date) Tj ET",
        f"BT /F1 9.5 Tf 45 505 Td (Approval Status: {esc(qt.approved_by_username or 'Pending Management Approval')}) Tj ET",
    ]
    stream = "\n".join(lines).encode("latin-1", errors="replace")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n",
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
        f"6 0 obj << /Length {len(stream)} >> stream\n".encode("ascii") + stream + b"\nendstream endobj\n",
    ]
    parts = [b"%PDF-1.4\n"]
    offs: list[int] = []
    pos = len(parts[0])
    for o in objs:
        offs.append(pos)
        parts.append(o)
        pos += len(o)
    xref = [f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii")] + [
        f"{p:010d} 00000 n \n".encode("ascii") for p in offs
    ]
    trailer = f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{pos}\n%%EOF\n".encode("ascii")
    return Response(
        content=b"".join(parts + xref + [trailer]),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{qt.quotation_number}_R{qt.revision_number}.pdf"'},
    )


# ---- Approvals ----
@router.get("/approvals")
def list_approvals(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(Approval).order_by(Approval.created_at.desc())).all()
    return [
        {
            "id": a.id,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "title": a.title,
            "status": a.status,
            "requested_by_username": a.requested_by_username,
            "decided_by_username": a.decided_by_username,
            "decision_notes": a.decision_notes,
            "decided_at": a.decided_at.isoformat() if a.decided_at else None,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


@router.post("/approvals", status_code=status.HTTP_201_CREATED)
def create_approval_request(
    payload: ApprovalCreate,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    approval = Approval(
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        title=payload.title,
        status="pending",
        requested_by_username=actor.username,
    )
    db.add(approval)
    db.commit()
    db.refresh(approval)
    return {"id": approval.id, "status": approval.status}


@router.post("/approvals/{approval_id}/decide")
def decide_approval(
    approval_id: str,
    payload: ApprovalDecision,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Management", "Design Engineer")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    approval = db.get(Approval, approval_id)
    if approval is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval not found.")

    role_name = actor.role.name if actor.role else ""
    if approval.entity_type in {"quotation", "production_release"} and role_name not in {"Administrator", "Management"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Management or Administrator may decide commercial/production approvals.",
        )

    approval.status = payload.decision
    approval.decided_by_username = actor.username
    approval.decision_notes = payload.decision_notes
    approval.decided_at = datetime.now(UTC)

    if approval.entity_type == "quotation":
        qt = db.get(Quotation, approval.entity_id)
        if qt:
            qt.status = "approved" if payload.decision == "approved" else "rejected"
            if payload.decision == "approved":
                qt.approved_by_username = actor.username

    record_audit_log(
        db,
        action=f"approval.{payload.decision}",
        entity_type=approval.entity_type,
        entity_id=approval.entity_id,
        actor=actor,
        details={"approval_id": approval.id, "notes": payload.decision_notes},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"id": approval.id, "status": approval.status, "decided_by": actor.username}


# ---- Production Orders ----
@router.get("/production/orders")
def list_production_orders(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(ProductionOrder).order_by(ProductionOrder.created_at.desc())).all()
    return [
        {
            "id": o.id,
            "order_number": o.order_number,
            "project_id": o.project_id,
            "project_code": o.project.project_code if o.project else None,
            "project_name": o.project.name if o.project else None,
            "quotation_id": o.quotation_id,
            "stage": o.stage,
            "progress_pct": o.progress_pct,
            "target_date": o.target_date,
            "notes": o.notes,
            "released_by_username": o.released_by_username,
            "version": o.version,
        }
        for o in rows
    ]


@router.post("/production/orders", status_code=status.HTTP_201_CREATED)
def release_production_order(
    payload: ProductionOrderCreate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Production Manager", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = db.get(Project, payload.project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    approved_configs = any(c.status == "approved" for c in project.configurations)
    if not approved_configs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Manufacturing release blocked: at least one conveyor configuration must have Engineering Approval.",
        )

    order = ProductionOrder(
        order_number=_next_numbered(db, ProductionOrder, ProductionOrder.order_number, f"WO-{datetime.now(UTC).year}-"),
        project_id=project.id,
        quotation_id=payload.quotation_id,
        stage="planned",
        progress_pct=0,
        target_date=payload.target_date,
        notes=payload.notes,
        released_by_username=actor.username,
    )
    project.status = "in_production"
    db.add(order)
    db.flush()
    record_audit_log(
        db,
        action="production_order.released",
        entity_type="production_order",
        entity_id=order.id,
        actor=actor,
        details={"order_number": order.order_number, "project_code": project.project_code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(order)
    return {"id": order.id, "order_number": order.order_number, "stage": order.stage}


@router.patch("/production/orders/{order_id}")
def update_production_order(
    order_id: str,
    payload: ProductionOrderUpdate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Production Manager", "Management")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    order = db.get(ProductionOrder, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Production order not found.")
    if payload.version != order.version:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Production order version conflict.")

    order.stage = payload.stage
    order.progress_pct = payload.progress_pct
    if payload.notes is not None:
        order.notes = payload.notes
    order.version += 1

    record_audit_log(
        db,
        action="production_order.stage_updated",
        entity_type="production_order",
        entity_id=order.id,
        actor=actor,
        details={"stage": order.stage, "progress_pct": order.progress_pct},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"id": order.id, "stage": order.stage, "progress_pct": order.progress_pct, "version": order.version}


# ---- Reports ----
@router.get("/reports/summary")
def get_operational_reports(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    inv_items = db.scalars(select(InventoryItem)).all()
    reorder_alerts = sum(
        1 for i in inv_items if (i.on_hand_qty - i.reserved_qty + i.incoming_qty) <= i.reorder_level
    )
    quotations = db.scalars(select(Quotation)).all()
    quoted_total = round(sum(q.total_amount for q in quotations), 2)

    recent_audits = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(20)).all()
    return {
        "counts": {
            "customers": db.scalar(select(func.count()).select_from(Customer)) or 0,
            "enquiries": db.scalar(select(func.count()).select_from(Enquiry)) or 0,
            "projects": db.scalar(select(func.count()).select_from(Project)) or 0,
            "quotations": len(quotations),
            "pending_approvals": db.scalar(
                select(func.count()).select_from(Approval).where(Approval.status == "pending")
            )
            or 0,
            "production_orders": db.scalar(select(func.count()).select_from(ProductionOrder)) or 0,
            "inventory_reorder_alerts": reorder_alerts,
        },
        "quotation_pipeline_value": quoted_total,
        "recent_audit": [
            {
                "id": a.id,
                "action": a.action,
                "entity_type": a.entity_type,
                "actor_username": a.actor_username,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_audits
        ],
    }


def _estimate_cost_components(est: CostEstimate | None) -> dict[str, float]:
    if est is None:
        return {
            "materials": 0.0,
            "manufacturing": 0.0,
            "logistics_overhead": 0.0,
            "direct_cost": 0.0,
            "overhead": 0.0,
            "total_cost": 0.0,
        }
    materials = round(est.raw_material_cost + est.purchased_component_cost, 2)
    manufacturing = round(
        est.fabrication_cost
        + est.welding_cost
        + est.machining_cost
        + est.painting_cost
        + est.assembly_cost
        + est.labour_cost
        + est.engineering_cost,
        2,
    )
    logistics_only = round(est.packaging_cost + est.transport_cost, 2)
    direct_cost = round(materials + manufacturing + logistics_only, 2)
    overhead = round(est.overhead_amount, 2)
    total_cost = round(direct_cost + overhead, 2)
    return {
        "materials": materials,
        "manufacturing": manufacturing,
        "logistics_overhead": round(logistics_only + overhead, 2),
        "direct_cost": direct_cost,
        "overhead": overhead,
        "total_cost": total_cost,
    }


@router.get("/reports/profit-loss")
def get_profit_loss_report(
    scope: str = "all",
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    normalized_scope = scope.lower() if scope.lower() in {"all", "realized"} else "all"

    quotations = db.scalars(select(Quotation).order_by(Quotation.created_at.desc())).all()
    estimates = db.scalars(select(CostEstimate).order_by(CostEstimate.created_at.desc())).all()
    projects = db.scalars(select(Project).order_by(Project.created_at.desc())).all()

    est_by_id = {e.id: e for e in estimates}
    latest_est_by_project: dict[str, CostEstimate] = {}
    for est in estimates:
        latest_est_by_project.setdefault(est.project_id, est)

    rows: list[dict[str, Any]] = []
    projects_with_quotes: set[str] = set()

    for qt in quotations:
        if normalized_scope == "realized" and qt.status not in {"approved", "issued"}:
            continue
        projects_with_quotes.add(qt.project_id)
        est = est_by_id.get(qt.cost_estimate_id) if qt.cost_estimate_id else latest_est_by_project.get(qt.project_id)
        costs = _estimate_cost_components(est)
        revenue = round(qt.subtotal, 2)
        tax_amount = round(qt.tax_amount, 2)
        gross_profit = round(revenue - costs["direct_cost"], 2)
        net_profit = round(revenue - costs["total_cost"], 2)
        margin_pct = round((net_profit / revenue) * 100.0, 2) if revenue > 0 else 0.0
        outcome = "profit" if net_profit > 0 else ("loss" if net_profit < 0 else "break_even")
        rows.append(
            {
                "id": qt.id,
                "record_type": "quotation",
                "project_id": qt.project_id,
                "project_code": qt.project.project_code if qt.project else None,
                "project_name": qt.project.name if qt.project else None,
                "customer_name": qt.customer.company_name if qt.customer else None,
                "reference": f"{qt.quotation_number} (R{qt.revision_number})",
                "status": qt.status,
                "currency": qt.currency,
                "revenue_pre_tax": revenue,
                "tax_amount": tax_amount,
                "total_billed": round(qt.total_amount, 2),
                "materials_cost": costs["materials"],
                "manufacturing_cost": costs["manufacturing"],
                "logistics_overhead_cost": costs["logistics_overhead"],
                "direct_cost": costs["direct_cost"],
                "overhead_cost": costs["overhead"],
                "total_cost": costs["total_cost"],
                "gross_profit": gross_profit,
                "net_profit": net_profit,
                "margin_pct": margin_pct,
                "outcome": outcome,
                "has_cost_estimate": est is not None,
            }
        )

    if normalized_scope == "all":
        for proj in projects:
            if proj.id in projects_with_quotes:
                continue
            est = latest_est_by_project.get(proj.id)
            if est is None:
                continue
            costs = _estimate_cost_components(est)
            net_profit = round(-costs["total_cost"], 2)
            rows.append(
                {
                    "id": est.id,
                    "record_type": "estimate_only",
                    "project_id": proj.id,
                    "project_code": proj.project_code,
                    "project_name": proj.name,
                    "customer_name": proj.customer.company_name if proj.customer else None,
                    "reference": f"EST-{est.id[:8]}",
                    "status": "unquoted",
                    "currency": est.currency,
                    "revenue_pre_tax": 0.0,
                    "tax_amount": 0.0,
                    "total_billed": 0.0,
                    "materials_cost": costs["materials"],
                    "manufacturing_cost": costs["manufacturing"],
                    "logistics_overhead_cost": costs["logistics_overhead"],
                    "direct_cost": costs["direct_cost"],
                    "overhead_cost": costs["overhead"],
                    "total_cost": costs["total_cost"],
                    "gross_profit": round(-costs["direct_cost"], 2),
                    "net_profit": net_profit,
                    "margin_pct": 0.0,
                    "outcome": "loss" if net_profit < 0 else "break_even",
                    "has_cost_estimate": True,
                }
            )

    total_revenue = round(sum(r["revenue_pre_tax"] for r in rows), 2)
    total_tax = round(sum(r["tax_amount"] for r in rows), 2)
    total_materials = round(sum(r["materials_cost"] for r in rows), 2)
    total_manufacturing = round(sum(r["manufacturing_cost"] for r in rows), 2)
    total_logistics_overhead = round(sum(r["logistics_overhead_cost"] for r in rows), 2)
    total_direct_cost = round(sum(r["direct_cost"] for r in rows), 2)
    total_overhead = round(sum(r["overhead_cost"] for r in rows), 2)
    total_cost = round(sum(r["total_cost"] for r in rows), 2)
    gross_profit = round(total_revenue - total_direct_cost, 2)
    net_profit = round(total_revenue - total_cost, 2)
    net_margin_pct = round((net_profit / total_revenue) * 100.0, 2) if total_revenue > 0 else 0.0
    overall_outcome = "profit" if net_profit > 0 else ("loss" if net_profit < 0 else "break_even")

    return {
        "scope": normalized_scope,
        "currency": "INR",
        "summary": {
            "total_revenue_pre_tax": total_revenue,
            "total_tax": total_tax,
            "total_billed": round(total_revenue + total_tax, 2),
            "materials_cost": total_materials,
            "manufacturing_cost": total_manufacturing,
            "logistics_overhead_cost": total_logistics_overhead,
            "direct_cost": total_direct_cost,
            "overhead_cost": total_overhead,
            "total_cost": total_cost,
            "gross_profit": gross_profit,
            "net_profit": net_profit,
            "net_margin_pct": net_margin_pct,
            "outcome": overall_outcome,
            "profitable_count": sum(1 for r in rows if r["net_profit"] > 0),
            "loss_count": sum(1 for r in rows if r["net_profit"] < 0),
        },
        "items": rows,
    }


@router.delete("/costing/estimates/{estimate_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cost_estimate(
    estimate_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> None:
    est = db.get(CostEstimate, estimate_id)
    if est is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cost estimate not found.")
    for qt in db.scalars(select(Quotation).where(Quotation.cost_estimate_id == estimate_id)).all():
        qt.cost_estimate_id = None
    db.flush()
    db.delete(est)
    record_audit_log(db, action="cost_estimate.deleted", entity_type="cost_estimate", entity_id=estimate_id, actor=actor, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/quotations/{quotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quotation(
    quotation_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> None:
    from services.cleanup_service import delete_quotation_cascade

    qt = db.get(Quotation, quotation_id)
    if qt is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    qnum = qt.quotation_number
    delete_quotation_cascade(db, qt)
    record_audit_log(db, action="quotation.deleted", entity_type="quotation", entity_id=quotation_id, actor=actor, details={"quotation_number": qnum}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/approvals/{approval_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_approval(
    approval_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Management")),
    db: Session = Depends(get_db),
) -> None:
    approval = db.get(Approval, approval_id)
    if approval is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval not found.")
    db.delete(approval)
    record_audit_log(db, action="approval.deleted", entity_type="approval", entity_id=approval_id, actor=actor, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/production/orders/{order_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_production_order(
    order_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Production Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    order = db.get(ProductionOrder, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Production order not found.")
    onum = order.order_number
    stage = order.stage
    db.delete(order)
    record_audit_log(db, action="production_order.deleted", entity_type="production_order", entity_id=order_id, actor=actor, details={"order_number": onum, "stage": stage}, ip_address=request.client.host if request.client else None)
    db.commit()
