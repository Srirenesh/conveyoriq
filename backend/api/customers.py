from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_current_user, require_roles
from models.customer import Customer
from models.user import User
from schemas.project import CustomerCreate, CustomerOut, CustomerUpdate
from services.audit_service import record_audit_log

router = APIRouter(prefix="/customers", tags=["customers"])


def _next_customer_code(db: Session) -> str:
    count = db.scalar(select(func.count()).select_from(Customer)) or 0
    seq = count + 1
    while db.scalar(select(Customer).where(Customer.code == f"CUST-{seq:04d}")) is not None:
        seq += 1
    return f"CUST-{seq:04d}"


@router.get("", response_model=list[CustomerOut])
def list_customers(
    q: str | None = Query(default=None, max_length=100),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CustomerOut]:
    stmt = select(Customer).order_by(Customer.company_name.asc())
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            Customer.company_name.ilike(pattern) | Customer.code.ilike(pattern)
        )
    return [CustomerOut.model_validate(c) for c in db.scalars(stmt).all()]


@router.get("/{customer_id}", response_model=CustomerOut)
def get_customer(
    customer_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    return CustomerOut.model_validate(customer)


@router.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = Customer(
        code=_next_customer_code(db),
        company_name=payload.company_name,
        contact_person=payload.contact_person,
        email=payload.email,
        phone=payload.phone,
        address=payload.address,
        tax_id=payload.tax_id,
        industry=payload.industry,
        notes=payload.notes,
        created_by_id=actor.id,
    )
    db.add(customer)
    db.flush()

    record_audit_log(
        db,
        action="customer.created",
        entity_type="customer",
        entity_id=customer.id,
        actor=actor,
        details={"code": customer.code, "company_name": customer.company_name},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.patch("/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: str,
    payload: CustomerUpdate,
    request: Request,
    actor: User = Depends(
        require_roles("Administrator", "Sales Executive", "Design Engineer", "Management")
    ),
    db: Session = Depends(get_db),
) -> CustomerOut:
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    if payload.version != customer.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Version conflict: client sent v{payload.version}, server is at v{customer.version}.",
        )

    updates = payload.model_dump(exclude_unset=True, exclude={"version"})
    for field, value in updates.items():
        setattr(customer, field, value)
    customer.version += 1

    record_audit_log(
        db,
        action="customer.updated",
        entity_type="customer",
        entity_id=customer.id,
        actor=actor,
        details={"updated_fields": sorted(updates.keys()), "version": customer.version},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(customer)
    return CustomerOut.model_validate(customer)


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_customer(
    customer_id: str,
    request: Request,
    actor: User = Depends(require_roles("Administrator", "Sales Executive", "Management")),
    db: Session = Depends(get_db),
) -> None:
    from models.commercial import Quotation
    from models.enquiry import Enquiry
    from models.project import Project
    from services.cleanup_service import (
        delete_enquiry_cascade,
        delete_project_cascade,
        delete_quotation_cascade,
    )

    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")

    for proj in db.scalars(select(Project).where(Project.customer_id == customer_id)).all():
        delete_project_cascade(db, proj)
    for qt in db.scalars(select(Quotation).where(Quotation.customer_id == customer_id)).all():
        delete_quotation_cascade(db, qt)
    for enq in db.scalars(select(Enquiry).where(Enquiry.customer_id == customer_id)).all():
        delete_enquiry_cascade(db, enq)

    code = customer.code
    db.flush()
    db.delete(customer)
    record_audit_log(
        db,
        action="customer.deleted",
        entity_type="customer",
        entity_id=customer_id,
        actor=actor,
        details={"code": code},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
