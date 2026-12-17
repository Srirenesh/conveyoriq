from datetime import UTC, datetime
from io import BytesIO
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from engineering.measurements import compute_conveyor_measurements
from models.project import DesignConfiguration, Project
from models.supply import (
    Bom,
    BomItem,
    Component,
    InventoryItem,
    Material,
    PurchaseRequisition,
    StockTransaction,
    Supplier,
)
from models.user import User
from schemas.operations import (
    BomOut,
    ComponentCreate,
    ComponentOut,
    ComponentUpdate,
    InventoryOut,
    MaterialCreate,
    PurchaseRequisitionCreate,
    StockTransactionCreate,
    SupplierCreate,
    SupplierOut,
)
from services.audit_service import record_audit_log

router = APIRouter(tags=["supply"])


def _next_code(db: Session, model: Any, col: Any, prefix: str) -> str:
    count = db.scalar(select(func.count()).select_from(model)) or 0
    seq = count + 1
    while db.scalar(select(model).where(col == f"{prefix}{seq:04d}")) is not None:
        seq += 1
    return f"{prefix}{seq:04d}"


def _serialize_component(comp: Component) -> ComponentOut:
    return ComponentOut(
        id=comp.id,
        part_number=comp.part_number,
        description=comp.description,
        category=comp.category,
        material_name=comp.material_name,
        dimensions=comp.dimensions,
        unit=comp.unit,
        supplier_id=comp.supplier_id,
        supplier_name=comp.supplier.name if comp.supplier else None,
        purchase_price=comp.purchase_price,
        currency=comp.currency,
        lead_time_days=comp.lead_time_days,
        alternative_part_number=comp.alternative_part_number,
        is_active=comp.is_active,
        version=comp.version,
    )


def _serialize_inventory(inv: InventoryItem) -> InventoryOut:
    available = round(inv.on_hand_qty - inv.reserved_qty, 3)
    needs_reorder = (available + inv.incoming_qty) <= inv.reorder_level
    return InventoryOut(
        id=inv.id,
        item_type=inv.item_type,
        component_id=inv.component_id,
        part_number=inv.component.part_number if inv.component else (inv.material.code if inv.material else None),
        description=inv.component.description if inv.component else (inv.material.name if inv.material else None),
        warehouse_location=inv.warehouse_location,
        on_hand_qty=inv.on_hand_qty,
        reserved_qty=inv.reserved_qty,
        available_qty=available,
        incoming_qty=inv.incoming_qty,
        reorder_level=inv.reorder_level,
        needs_reorder=needs_reorder,
        version=inv.version,
    )


def _serialize_bom(bom: Bom, db: Session) -> BomOut:
    stock_by_comp: dict[str, float] = {}
    for inv in db.scalars(select(InventoryItem).where(InventoryItem.component_id.is_not(None))).all():
        if inv.component_id:
            stock_by_comp[inv.component_id] = round(inv.on_hand_qty - inv.reserved_qty, 2)

    items_out: list[dict[str, Any]] = []
    total_cost = 0.0
    for item in bom.items:
        line_total = round(item.quantity * item.unit_price, 2)
        total_cost += line_total
        items_out.append(
            {
                "id": item.id,
                "line_no": item.line_no,
                "component_id": item.component_id,
                "part_number": item.part_number,
                "description": item.description,
                "category": item.category,
                "material_name": item.material_name,
                "dimensions": item.dimensions,
                "quantity": item.quantity,
                "unit": item.unit,
                "supplier_name": item.supplier_name,
                "unit_price": item.unit_price,
                "line_total": line_total,
                "stock_available": stock_by_comp.get(item.component_id or "", 0.0),
                "lead_time_days": item.lead_time_days,
            }
        )

    return BomOut(
        id=bom.id,
        configuration_id=bom.configuration_id,
        revision_number=bom.revision_number,
        status=bom.status,
        created_by_username=bom.created_by_username,
        approved_by_username=bom.approved_by_username,
        items=items_out,
        total_material_cost=round(total_cost, 2),
        created_at=bom.created_at,
    )


# ---- Suppliers ----
@router.get("/suppliers", response_model=list[SupplierOut])
def list_suppliers(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SupplierOut]:
    rows = db.scalars(select(Supplier).order_by(Supplier.name.asc())).all()
    return [SupplierOut.model_validate(r) for r in rows]


@router.post("/suppliers", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> SupplierOut:
    supplier = Supplier(
        code=_next_code(db, Supplier, Supplier.code, "SUP-"),
        name=payload.name,
        contact_person=payload.contact_person,
        email=payload.email,
        phone=payload.phone,
        address=payload.address,
        payment_terms=payload.payment_terms,
        lead_time_days_default=payload.lead_time_days_default,
    )
    db.add(supplier)
    db.flush()
    record_audit_log(
        db,
        action="supplier.created",
        entity_type="supplier",
        entity_id=supplier.id,
        actor=actor,
        details={"code": supplier.code, "name": supplier.name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(supplier)
    return SupplierOut.model_validate(supplier)


# ---- Component Catalogue ----
@router.get("/components", response_model=list[ComponentOut])
def list_components(
    q: str | None = Query(default=None, max_length=100),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ComponentOut]:
    stmt = select(Component).order_by(Component.part_number.asc())
    if q:
        pat = f"%{q.strip()}%"
        stmt = stmt.where(Component.part_number.ilike(pat) | Component.description.ilike(pat))
    return [_serialize_component(c) for c in db.scalars(stmt).all()]


@router.post("/components", response_model=ComponentOut, status_code=status.HTTP_201_CREATED)
def create_component(
    payload: ComponentCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Inventory Manager", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> ComponentOut:
    if db.scalar(select(Component).where(Component.part_number == payload.part_number)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Part number already exists.")

    comp = Component(
        part_number=payload.part_number,
        description=payload.description,
        category=payload.category,
        material_name=payload.material_name,
        dimensions=payload.dimensions,
        unit=payload.unit,
        supplier_id=payload.supplier_id or None,
        purchase_price=payload.purchase_price,
        currency=payload.currency,
        lead_time_days=payload.lead_time_days,
        alternative_part_number=payload.alternative_part_number,
    )
    db.add(comp)
    db.flush()

    inv = InventoryItem(
        item_type="component",
        component_id=comp.id,
        on_hand_qty=payload.initial_stock,
        reserved_qty=0.0,
        incoming_qty=0.0,
        reorder_level=payload.reorder_level,
    )
    db.add(inv)
    db.flush()

    if payload.initial_stock > 0:
        db.add(
            StockTransaction(
                inventory_id=inv.id,
                tx_type="receipt",
                quantity=payload.initial_stock,
                reference_type="opening_stock",
                notes="Initial catalogue stock",
                actor_id=actor.id,
                actor_username=actor.username,
            )
        )

    record_audit_log(
        db,
        action="component.created",
        entity_type="component",
        entity_id=comp.id,
        actor=actor,
        details={"part_number": comp.part_number, "price": comp.purchase_price},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(comp)
    return _serialize_component(comp)


@router.patch("/components/{component_id}", response_model=ComponentOut)
def update_component(
    component_id: str,
    payload: ComponentUpdate,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> ComponentOut:
    comp = db.get(Component, component_id)
    if comp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Component not found.")
    if payload.version != comp.version:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Component version conflict.")

    updates = payload.model_dump(exclude_unset=True, exclude={"version"})
    for k, v in updates.items():
        setattr(comp, k, v)
    comp.version += 1

    record_audit_log(
        db,
        action="component.price_or_spec_updated",
        entity_type="component",
        entity_id=comp.id,
        actor=actor,
        details=updates,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(comp)
    return _serialize_component(comp)


# ---- Inventory & Transactional Stock Ledger ----
@router.get("/inventory", response_model=list[InventoryOut])
def list_inventory(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InventoryOut]:
    rows = db.scalars(select(InventoryItem).order_by(InventoryItem.updated_at.desc())).all()
    return [_serialize_inventory(r) for r in rows]


@router.get("/inventory/transactions")
def list_stock_transactions(
    limit: int = Query(default=50, ge=1, le=200),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(
        select(StockTransaction).order_by(StockTransaction.created_at.desc()).limit(limit)
    ).all()
    return [
        {
            "id": r.id,
            "inventory_id": r.inventory_id,
            "tx_type": r.tx_type,
            "quantity": r.quantity,
            "reference_type": r.reference_type,
            "reference_id": r.reference_id,
            "notes": r.notes,
            "actor_username": r.actor_username,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/inventory/transactions", response_model=InventoryOut)
def post_stock_transaction(
    payload: StockTransactionCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Inventory Manager", "Production Manager", "Management")
    ),
    db: Session = Depends(get_db),
) -> InventoryOut:
    inv = db.scalar(
        select(InventoryItem)
        .where(InventoryItem.id == payload.inventory_id)
        .with_for_update(of=InventoryItem)
    )
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inventory item not found.")

    available = inv.on_hand_qty - inv.reserved_qty
    if payload.tx_type == "receipt":
        inv.on_hand_qty += payload.quantity
        if inv.incoming_qty >= payload.quantity:
            inv.incoming_qty -= payload.quantity
    elif payload.tx_type == "issue":
        if inv.on_hand_qty < payload.quantity:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Insufficient on-hand stock.")
        inv.on_hand_qty -= payload.quantity
        if inv.reserved_qty >= payload.quantity:
            inv.reserved_qty -= payload.quantity
    elif payload.tx_type == "reserve":
        if available < payload.quantity:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Insufficient available stock ({available} available, requested {payload.quantity}).",
            )
        inv.reserved_qty += payload.quantity
    elif payload.tx_type == "release":
        if inv.reserved_qty < payload.quantity:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot release more than reserved.")
        inv.reserved_qty -= payload.quantity
    elif payload.tx_type == "adjust":
        inv.on_hand_qty = payload.quantity

    inv.version += 1
    db.add(
        StockTransaction(
            inventory_id=inv.id,
            tx_type=payload.tx_type,
            quantity=payload.quantity,
            reference_type=payload.reference_type,
            reference_id=payload.reference_id,
            notes=payload.notes,
            actor_id=actor.id,
            actor_username=actor.username,
        )
    )
    record_audit_log(
        db,
        action=f"inventory.{payload.tx_type}",
        entity_type="inventory",
        entity_id=inv.id,
        actor=actor,
        details={"qty": payload.quantity, "on_hand": inv.on_hand_qty, "reserved": inv.reserved_qty},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(inv)
    return _serialize_inventory(inv)


@router.get("/purchase-requisitions")
def list_purchase_requisitions(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(PurchaseRequisition).order_by(PurchaseRequisition.created_at.desc())).all()
    return [
        {
            "id": r.id,
            "pr_number": r.pr_number,
            "part_number": r.component.part_number if r.component else None,
            "description": r.component.description if r.component else None,
            "supplier_name": r.supplier.name if r.supplier else None,
            "requested_qty": r.requested_qty,
            "status": r.status,
            "notes": r.notes,
            "requested_by_username": r.requested_by_username,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/purchase-requisitions", status_code=status.HTTP_201_CREATED)
def create_purchase_requisition(
    payload: PurchaseRequisitionCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Inventory Manager", "Production Manager", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    comp = db.get(Component, payload.component_id)
    if comp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Component not found.")

    pr = PurchaseRequisition(
        pr_number=_next_code(db, PurchaseRequisition, PurchaseRequisition.pr_number, f"PR-{datetime.now(UTC).year}-"),
        component_id=comp.id,
        supplier_id=payload.supplier_id or comp.supplier_id,
        requested_qty=payload.requested_qty,
        status="submitted",
        notes=payload.notes,
        requested_by_username=actor.username,
    )
    db.add(pr)

    inv = db.scalar(select(InventoryItem).where(InventoryItem.component_id == comp.id))
    if inv is not None:
        inv.incoming_qty += payload.requested_qty

    record_audit_log(
        db,
        action="purchase_requisition.created",
        entity_type="purchase_requisition",
        entity_id=pr.id,
        actor=actor,
        details={"pr_number": pr.pr_number, "part_number": comp.part_number, "qty": payload.requested_qty},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(pr)
    return {"id": pr.id, "pr_number": pr.pr_number, "status": pr.status}


# ---- BOM Management & Export ----
@router.get("/bom", response_model=list[BomOut])
def list_boms(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[BomOut]:
    rows = db.scalars(select(Bom).order_by(Bom.created_at.desc())).all()
    return [_serialize_bom(b, db) for b in rows]


@router.post("/bom/configurations/{config_id}/generate", response_model=BomOut, status_code=status.HTTP_201_CREATED)
def generate_bom_for_configuration(
    config_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> BomOut:
    cfg = db.get(DesignConfiguration, config_id)
    if cfg is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Configuration not found.")

    ct_code = cfg.conveyor_type.code if cfg.conveyor_type else "belt"
    meas = compute_conveyor_measurements(ct_code, cfg.specifications or {})
    geom = meas["geometry"]
    eng = meas["engineering"]
    inp = meas["inputs"]

    catalogue_by_pn = {
        c.part_number: c for c in db.scalars(select(Component)).all()
    }

    next_rev = (
        db.scalar(select(func.max(Bom.revision_number)).where(Bom.configuration_id == cfg.id)) or 0
    ) + 1
    bom = Bom(
        configuration_id=cfg.id,
        revision_number=next_rev,
        status="draft",
        created_by_username=actor.username,
    )
    db.add(bom)
    db.flush()

    raw_lines: list[dict[str, Any]] = [
        {
            "part_number": f"FAB-FRM-{int(geom['frame_depth_mm'])}",
            "description": f"Main Conveyor Side Frame Channels (L={int(geom['length_mm'])} mm)",
            "category": "fabricated",
            "material_name": "Mild Steel IS 2062",
            "dimensions": f"{int(geom['length_mm'])} x {int(geom['frame_depth_mm'])} x {int(geom['frame_flange_mm'])} mm",
            "quantity": 2.0 * cfg.quantity,
            "unit": "pcs",
        },
        {
            "part_number": f"FAB-LEG-{int(geom['infeed_height_mm'])}",
            "description": "Adjustable Support Leg Stands with Cross Bracing",
            "category": "fabricated",
            "material_name": "Mild Steel SHS/Channel",
            "dimensions": f"H={int(geom['infeed_height_mm'])} mm",
            "quantity": float(geom["support_count"]) * cfg.quantity,
            "unit": "sets",
        },
        {
            "part_number": f"STD-MTR-{str(eng['selected_motor_kw']).replace('.', 'P')}KW",
            "description": f"IEC Geared Drive Motor ({eng['selected_motor_kw']} kW, {eng['drive_torque_nm']} Nm)",
            "category": "purchased",
            "material_name": "Cast Iron / Steel",
            "dimensions": f"{eng['selected_motor_kw']} kW @ {eng['drive_rpm']} RPM",
            "quantity": float(cfg.quantity),
            "unit": "pcs",
        },
        {
            "part_number": f"STD-RLR-{int(geom['roller_diameter_mm'])}",
            "description": f"Precision Conveyor Rollers / Elements (Dia {int(geom['roller_diameter_mm'])} mm)",
            "category": "purchased",
            "material_name": "ERW Steel / Zinc Plated",
            "dimensions": f"Dia {int(geom['roller_diameter_mm'])} x W {int(geom['nominal_width_mm'])} mm",
            "quantity": float(geom["roller_count"]) * cfg.quantity,
            "unit": "pcs",
        },
    ]

    if ct_code in {"belt", "modular", "assembly-line", "custom", "integrated-system"}:
        raw_lines.append(
            {
                "part_number": f"PUR-BLT-{int(geom['nominal_width_mm'])}",
                "description": f"Conveyor Belt / Carrying Surface ({ct_code})",
                "category": "purchased",
                "material_name": "2-Ply EP / PU Industrial Belt",
                "dimensions": f"W={int(geom['nominal_width_mm'])} mm, Loop={geom['belt_loop_length_mm']} mm",
                "quantity": round((float(geom["belt_loop_length_mm"]) / 1000.0) * cfg.quantity, 2),
                "unit": "m",
            }
        )

    if inp.get("side_guides"):
        raw_lines.append(
            {
                "part_number": "FAB-SG-ADJ",
                "description": "Adjustable Side Guide Rails with UHMW-PE Strip",
                "category": "fabricated",
                "material_name": "SS / UHMW-PE",
                "dimensions": f"L={int(geom['length_mm'])} mm (Pair)",
                "quantity": 2.0 * cfg.quantity,
                "unit": "pcs",
            }
        )

    raw_lines.append(
        {
            "part_number": "STD-FST-KIT",
            "description": "High-Tensile Fasteners, Bearings & Safety Guard Hardware Kit",
            "category": "standard",
            "material_name": "Grade 8.8 Zinc Plated",
            "dimensions": "Assorted M10/M12",
            "quantity": float(cfg.quantity),
            "unit": "lot",
        }
    )

    for idx, line in enumerate(raw_lines, start=1):
        matched = catalogue_by_pn.get(line["part_number"])
        db.add(
            BomItem(
                bom_id=bom.id,
                line_no=idx,
                component_id=matched.id if matched else None,
                part_number=line["part_number"],
                description=line["description"],
                category=line["category"],
                material_name=matched.material_name if matched and matched.material_name else line["material_name"],
                dimensions=matched.dimensions if matched and matched.dimensions else line["dimensions"],
                quantity=line["quantity"],
                unit=matched.unit if matched else line["unit"],
                supplier_name=matched.supplier.name if matched and matched.supplier else None,
                unit_price=matched.purchase_price if matched else 0.0,
                lead_time_days=matched.lead_time_days if matched else 7,
            )
        )

    record_audit_log(
        db,
        action="bom.generated",
        entity_type="bom",
        entity_id=bom.id,
        actor=actor,
        details={"configuration_id": cfg.id, "revision": next_rev, "lines": len(raw_lines)},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(bom)
    return _serialize_bom(bom, db)


@router.post("/bom/{bom_id}/approve", response_model=BomOut)
def approve_bom(
    bom_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> BomOut:
    bom = db.get(Bom, bom_id)
    if bom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BOM not found.")
    bom.status = "approved"
    bom.approved_by_username = actor.username
    bom.approved_at = datetime.now(UTC)
    bom.version += 1

    record_audit_log(
        db,
        action="bom.approved",
        entity_type="bom",
        entity_id=bom.id,
        actor=actor,
        details={"revision": bom.revision_number},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(bom)
    return _serialize_bom(bom, db)


@router.get("/bom/{bom_id}/export")
def export_bom(
    bom_id: str,
    format: str = Query(default="xlsx", pattern="^(xlsx|pdf)$"),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    bom = db.get(Bom, bom_id)
    if bom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BOM not found.")
    serialized = _serialize_bom(bom, db)

    if format == "xlsx":
        wb = Workbook()
        ws = wb.active or wb.create_sheet("Bill of Materials")
        ws.title = "Bill of Materials"
        headers = [
            "Line",
            "Part Number",
            "Description",
            "Category",
            "Material",
            "Dimensions",
            "Qty",
            "Unit",
            "Supplier",
            "Unit Price",
            "Line Total",
            "Lead Time (d)",
        ]
        ws.append(headers)
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for item in serialized.items:
            ws.append(
                [
                    item["line_no"],
                    item["part_number"],
                    item["description"],
                    item["category"],
                    item["material_name"] or "",
                    item["dimensions"] or "",
                    item["quantity"],
                    item["unit"],
                    item["supplier_name"] or "",
                    item["unit_price"],
                    item["line_total"],
                    item["lead_time_days"],
                ]
            )
        buf = BytesIO()
        wb.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="BOM_R{bom.revision_number}.xlsx"'},
        )

    # Pure-Python PDF BOM Table
    def esc(txt: str) -> str:
        return txt.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    cmds = [
        "BT /F2 13 Tf 40 790 Td (CONVEYORIQ - BILL OF MATERIALS) Tj ET",
        f"BT /F1 9 Tf 40 772 Td (BOM ID: {esc(bom.id[:8])} | Revision: R{bom.revision_number} | Status: {esc(bom.status.upper())}) Tj ET",
    ]
    y = 740
    for item in serialized.items:
        line_txt = f"{item['line_no']:02d}. {item['part_number']} | {item['description'][:42]} | {item['quantity']} {item['unit']} | Price: {item['unit_price']:.2f}"
        cmds.append(f"BT /F1 8.5 Tf 40 {y} Td ({esc(line_txt)}) Tj ET")
        y -= 16
        if y < 60:
            break
    cmds.append(f"BT /F2 10 Tf 40 40 Td (Total Catalogue Value: {serialized.total_material_cost:.2f}) Tj ET")
    stream = "\n".join(cmds).encode("latin-1", errors="replace")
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
        headers={"Content-Disposition": f'attachment; filename="BOM_R{bom.revision_number}.pdf"'},
    )


@router.delete("/suppliers/{supplier_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_supplier(
    supplier_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    supplier = db.get(Supplier, supplier_id)
    if supplier is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Supplier not found.")
    for comp in db.scalars(select(Component).where(Component.supplier_id == supplier_id)).all():
        comp.supplier_id = None
    for pr in db.scalars(select(PurchaseRequisition).where(PurchaseRequisition.supplier_id == supplier_id)).all():
        pr.supplier_id = None
    db.flush()
    name = supplier.name
    db.delete(supplier)
    record_audit_log(db, action="supplier.deleted", entity_type="supplier", entity_id=supplier_id, actor=actor, details={"name": name}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/components/{component_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_component(
    component_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    comp = db.get(Component, component_id)
    if comp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Component not found.")
    for bom_item in db.scalars(select(BomItem).where(BomItem.component_id == component_id)).all():
        bom_item.component_id = None
    for pr in db.scalars(select(PurchaseRequisition).where(PurchaseRequisition.component_id == component_id)).all():
        db.delete(pr)
    inv = db.scalar(select(InventoryItem).where(InventoryItem.component_id == component_id))
    if inv is not None:
        db.delete(inv)
    db.flush()
    pn = comp.part_number
    db.delete(comp)
    record_audit_log(db, action="component.deleted", entity_type="component", entity_id=component_id, actor=actor, details={"part_number": pn}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/inventory/{inventory_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_inventory_item(
    inventory_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    inv = db.get(InventoryItem, inventory_id)
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inventory item not found.")
    reserved_qty = inv.reserved_qty
    db.delete(inv)
    record_audit_log(db, action="inventory.deleted", entity_type="inventory", entity_id=inventory_id, actor=actor, details={"reserved_qty": reserved_qty}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/inventory/transactions/{tx_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_stock_transaction(
    tx_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    tx = db.get(StockTransaction, tx_id)
    if tx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock transaction not found.")
    tx_type = tx.tx_type
    qty = tx.quantity
    db.delete(tx)
    record_audit_log(db, action="stock_transaction.deleted", entity_type="stock_transaction", entity_id=tx_id, actor=actor, details={"tx_type": tx_type, "quantity": qty}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.delete("/purchase-requisitions/{pr_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_purchase_requisition(
    pr_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Inventory Manager", "Management")),
    db: Session = Depends(get_db),
) -> None:
    pr = db.get(PurchaseRequisition, pr_id)
    if pr is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase requisition not found.")
    inv = db.scalar(select(InventoryItem).where(InventoryItem.component_id == pr.component_id))
    if inv and inv.incoming_qty >= pr.requested_qty:
        inv.incoming_qty -= pr.requested_qty
    pr_num = pr.pr_number
    db.delete(pr)
    record_audit_log(db, action="purchase_requisition.deleted", entity_type="purchase_requisition", entity_id=pr_id, actor=actor, details={"pr_number": pr_num}, ip_address=request.client.host if request.client else None)
    db.commit()


@router.get("/materials")
def list_materials(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = db.scalars(select(Material).order_by(Material.name)).all()
    return [
        {
            "id": m.id,
            "code": m.code,
            "name": m.name,
            "grade": m.grade,
            "unit": m.unit,
            "unit_cost": m.unit_cost,
            "currency": m.currency,
        }
        for m in rows
    ]


@router.post("/materials", status_code=status.HTTP_201_CREATED)
def create_material(
    payload: MaterialCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Design Engineer", "Inventory Manager", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    code = (payload.code or "").strip()
    if not code:
        count = db.scalar(select(func.count()).select_from(Material)) or 0
        seq = count + 1
        while db.scalar(select(Material).where(Material.code == f"MAT-{seq:04d}")) is not None:
            seq += 1
        code = f"MAT-{seq:04d}"
    elif db.scalar(select(Material).where(Material.code == code)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Material code '{code}' already exists.",
        )

    mat = Material(
        code=code,
        name=payload.name.strip(),
        grade=payload.grade.strip() if payload.grade else None,
        unit=payload.unit.strip(),
        unit_cost=payload.unit_cost,
        currency=payload.currency,
    )
    db.add(mat)
    db.flush()
    record_audit_log(
        db,
        action="material.created",
        entity_type="material",
        entity_id=mat.id,
        actor=actor,
        details={"code": mat.code, "name": mat.name, "unit_cost": mat.unit_cost},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(mat)
    return {
        "id": mat.id,
        "code": mat.code,
        "name": mat.name,
        "grade": mat.grade,
        "unit": mat.unit,
        "unit_cost": mat.unit_cost,
        "currency": mat.currency,
    }


@router.delete("/materials/{material_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_material(
    material_id: str,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Inventory Manager", "Sales Executive", "Management")
    ),
    db: Session = Depends(get_db),
) -> None:
    mat = db.get(Material, material_id)
    if mat is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Material not found.")
    for comp in db.scalars(select(Component).where(Component.material_id == material_id)).all():
        comp.material_id = None
    code = mat.code
    db.delete(mat)
    record_audit_log(
        db,
        action="material.deleted",
        entity_type="material",
        entity_id=material_id,
        actor=actor,
        details={"code": code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()


@router.delete("/bom/{bom_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bom(
    bom_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Design Engineer", "Management")),
    db: Session = Depends(get_db),
) -> None:
    from models.commercial import CostEstimate

    bom = db.get(Bom, bom_id)
    if bom is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BOM not found.")
    for est in db.scalars(select(CostEstimate).where(CostEstimate.bom_id == bom_id)).all():
        est.bom_id = None
    db.flush()
    db.delete(bom)
    record_audit_log(db, action="bom.deleted", entity_type="bom", entity_id=bom_id, actor=actor, ip_address=request.client.host if request.client else None)
    db.commit()
