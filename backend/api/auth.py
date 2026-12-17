from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from models.user import User
from schemas.auth import AuthTokenResponse, LoginRequest, RefreshRequest, UserSummary
from services.audit_service import record_audit_log

router = APIRouter(prefix="/auth", tags=["auth"])


def _to_user_summary(user: User) -> UserSummary:
    return UserSummary(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name if user.role else "",
        specialization=user.specialization,
        is_active=user.is_active,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


@router.post("/login", response_model=AuthTokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    settings = get_settings()
    user = db.scalar(select(User).where(User.username == payload.username))
    client_ip = request.client.host if request.client else None

    if user is None or not verify_password(payload.password, user.password_hash):
        record_audit_log(
            db,
            action="auth.login_failed",
            entity_type="user",
            entity_id=payload.username,
            details={"reason": "invalid_credentials"},
            ip_address=client_ip,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is disabled. Contact an Administrator.",
        )

    user.last_login_at = datetime.now(UTC)
    role_name = user.role.name if user.role else ""
    access_token = create_access_token(user.id, role_name)
    refresh_token = create_refresh_token(user.id, role_name)

    record_audit_log(
        db,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        actor=user,
        ip_address=client_ip,
    )
    db.commit()
    db.refresh(user)

    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=settings.access_token_expire_minutes * 60,
        user=_to_user_summary(user),
    )


@router.post("/refresh", response_model=AuthTokenResponse)
def refresh_tokens(payload: RefreshRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    settings = get_settings()
    try:
        decoded = decode_token(payload.refresh_token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token.",
        ) from exc

    if decoded.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type for refresh.",
        )

    user = db.get(User, decoded.get("sub"))
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or does not exist.",
        )

    role_name = user.role.name if user.role else ""
    return AuthTokenResponse(
        access_token=create_access_token(user.id, role_name),
        refresh_token=create_refresh_token(user.id, role_name),
        expires_in=settings.access_token_expire_minutes * 60,
        user=_to_user_summary(user),
    )


@router.get("/me", response_model=UserSummary)
def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return _to_user_summary(current_user)
