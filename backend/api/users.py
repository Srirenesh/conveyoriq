from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.auth import _to_user_summary
from app.database import get_db
from app.dependencies import require_roles
from app.security import hash_password
from models.role import Role
from models.user import User
from schemas.auth import UserSummary
from schemas.user import RoleOut, UserCreate, UserUpdate
from services.audit_service import record_audit_log

router = APIRouter(tags=["users"])


ROLE_SPECIALIZATIONS: dict[str, list[str]] = {
    "Administrator": [
        "System & Security Administration",
        "Infrastructure & Backup Ops",
        "RBAC & Audit Governance",
    ],
    "Design Engineer": [
        "Belt & Bulk Conveyors",
        "Roller & Unit Handling",
        "Screw & Auger Conveyors",
        "Chain & Heavy Duty Conveyors",
        "Modular & Assembly Lines",
        "Parametric CAD & Structural",
        "Integrated Systems Engineering",
    ],
    "Sales Executive": [
        "Domestic Industrial Sales",
        "Turnkey & Export Quotations",
        "Key Accounts & Pricing",
        "Customer Intake & Enquiries",
    ],
    "Inventory Manager": [
        "Stores & Stock Control",
        "Procurement & Vendor Management",
        "Material Reservation & Kitting",
        "Component Master Curation",
    ],
    "Production Manager": [
        "Fabrication & Welding",
        "Machining & Surface Finish",
        "Mechanical Assembly & QC",
        "Dispatch & Site Commissioning",
    ],
    "Management": [
        "Commercial & P&L Approvals",
        "Operations & Production Oversight",
        "Executive Governance",
    ],
}


@router.get("/roles", response_model=list[RoleOut])
def list_roles(
    _: User = Depends(require_roles("Administrator", "Management")),
    db: Session = Depends(get_db),
) -> list[RoleOut]:
    roles = db.scalars(select(Role).order_by(Role.id)).all()
    return [
        RoleOut(
            id=r.id,
            name=r.name,
            description=r.description,
            permissions=list(r.permissions or []),
            specializations=ROLE_SPECIALIZATIONS.get(r.name, []),
        )
        for r in roles
    ]


@router.get("/users", response_model=list[UserSummary])
def list_users(
    _: User = Depends(require_roles("Administrator", "Management")),
    db: Session = Depends(get_db),
) -> list[UserSummary]:
    users = db.scalars(select(User).order_by(User.created_at.desc())).all()
    return [_to_user_summary(u) for u in users]


@router.post("/users", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    request: Request,
    admin: User = Depends(require_roles("Administrator")),
    db: Session = Depends(get_db),
) -> UserSummary:
    if db.scalar(select(User).where(User.username == payload.username)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username already exists.")
    if db.scalar(select(User).where(User.email == payload.email)) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists.")

    role = db.scalar(select(Role).where(Role.name == payload.role))
    if role is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown role '{payload.role}'.")

    spec = payload.specialization.strip() if payload.specialization else None
    if not spec and role.name in ROLE_SPECIALIZATIONS:
        spec = ROLE_SPECIALIZATIONS[role.name][0]

    user = User(
        username=payload.username,
        email=payload.email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role_id=role.id,
        specialization=spec,
        is_active=payload.is_active,
    )
    db.add(user)
    db.flush()

    record_audit_log(
        db,
        action="user.created",
        entity_type="user",
        entity_id=user.id,
        actor=admin,
        details={"username": user.username, "role": role.name, "specialization": spec},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(user)
    return _to_user_summary(user)


@router.patch("/users/{user_id}", response_model=UserSummary)
def update_user(
    user_id: str,
    payload: UserUpdate,
    request: Request,
    admin: User = Depends(require_roles("Administrator")),
    db: Session = Depends(get_db),
) -> UserSummary:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    changed_fields: dict[str, str | bool] = {}

    security_changed = False

    if payload.email is not None and payload.email != user.email:
        conflict = db.scalar(select(User).where(User.email == payload.email, User.id != user.id))
        if conflict is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already in use.")
        user.email = payload.email
        changed_fields["email"] = payload.email

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
        changed_fields["full_name"] = user.full_name

    if payload.role is not None:
        role = db.scalar(select(Role).where(Role.name == payload.role))
        if role is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown role '{payload.role}'.")
        if user.id == admin.id and role.id != user.role_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot change your own administrator role.",
            )
        if role.id != user.role_id:
            user.role_id = role.id
            changed_fields["role"] = role.name
            security_changed = True

    if payload.specialization is not None:
        spec_val = payload.specialization.strip() or None
        user.specialization = spec_val
        changed_fields["specialization"] = spec_val or ""

    if payload.is_active is not None:
        if user.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot deactivate your own account.")
        if user.is_active != payload.is_active:
            user.is_active = payload.is_active
            changed_fields["is_active"] = payload.is_active
            security_changed = True

    if payload.password is not None:
        user.password_hash = hash_password(payload.password)
        changed_fields["password_reset"] = True
        security_changed = True

    if security_changed:
        user.version += 1

    record_audit_log(
        db,
        action="user.updated",
        entity_type="user",
        entity_id=user.id,
        actor=admin,
        details={"changed": changed_fields},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(user)
    return _to_user_summary(user)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: str,
    request: Request,
    admin: User = Depends(require_roles("Administrator")),
    db: Session = Depends(get_db),
) -> None:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete your own account.")

    username = user.username
    db.delete(user)
    record_audit_log(
        db,
        action="user.deleted",
        entity_type="user",
        entity_id=user_id,
        actor=admin,
        details={"username": username},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
