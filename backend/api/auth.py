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
    hash_password,
    verify_password,
)
from models.user import User
from schemas.auth import (
    AuthTokenResponse,
    ChangePasswordRequest,
    LoginRequest,
    RefreshRequest,
    UserSummary,
)
from services.audit_service import record_audit_log
from services.rate_limit import login_rate_limiter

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
    client_ip = request.client.host if request.client else None

    retry_after = login_rate_limiter.check_blocked(payload.username, client_ip)
    if retry_after > 0:
        record_audit_log(
            db,
            action="auth.rate_limited",
            entity_type="user",
            entity_id=payload.username,
            details={"retry_after_seconds": retry_after},
            ip_address=client_ip,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Try again in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    user = db.scalar(select(User).where(User.username == payload.username))

    if user is None or not verify_password(payload.password, user.password_hash):
        login_rate_limiter.record_failure(payload.username, client_ip)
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

    login_rate_limiter.clear_failures(payload.username, client_ip)
    user.last_login_at = datetime.now(UTC)
    role_name = user.role.name if user.role else ""
    access_token = create_access_token(user.id, role_name, token_version=user.version)
    refresh_token = create_refresh_token(user.id, role_name, token_version=user.version)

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
    token_ver = decoded.get("ver")
    if token_ver is not None and token_ver != user.version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session invalidated. Please sign in again.",
        )

    role_name = user.role.name if user.role else ""
    return AuthTokenResponse(
        access_token=create_access_token(user.id, role_name, token_version=user.version),
        refresh_token=create_refresh_token(user.id, role_name, token_version=user.version),
        expires_in=settings.access_token_expire_minutes * 60,
        user=_to_user_summary(user),
    )


@router.post("/change-password", response_model=AuthTokenResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    settings = get_settings()
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from your current password.",
        )

    current_user.password_hash = hash_password(payload.new_password)
    current_user.version += 1
    role_name = current_user.role.name if current_user.role else ""

    record_audit_log(
        db,
        action="auth.password_changed",
        entity_type="user",
        entity_id=current_user.id,
        actor=current_user,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(current_user)

    return AuthTokenResponse(
        access_token=create_access_token(
            current_user.id, role_name, token_version=current_user.version
        ),
        refresh_token=create_refresh_token(
            current_user.id, role_name, token_version=current_user.version
        ),
        expires_in=settings.access_token_expire_minutes * 60,
        user=_to_user_summary(current_user),
    )


@router.get("/me", response_model=UserSummary)
def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return _to_user_summary(current_user)
