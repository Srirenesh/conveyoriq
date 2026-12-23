from datetime import UTC, datetime, timedelta
import hashlib
from typing import Any
from uuid import uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.config import get_settings

_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
_DEFAULT_DEV_SECRET = "dev-only-change-me-in-production-32bytes-min"


def is_default_secret(secret: str) -> bool:
    return not secret or secret == _DEFAULT_DEV_SECRET or len(secret.encode("utf-8")) < 32


def validate_password_strength(password: str) -> str:
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if not any(ch.isupper() for ch in password):
        raise ValueError("Password must include at least one uppercase letter.")
    if not any(ch.islower() for ch in password):
        raise ValueError("Password must include at least one lowercase letter.")
    if not any(ch.isdigit() for ch in password):
        raise ValueError("Password must include at least one number.")
    return password


def _signing_key() -> bytes | str:
    secret = get_settings().jwt_secret_key
    raw = secret.encode("utf-8")
    if len(raw) < 32:
        return hashlib.sha256(raw).digest()
    return secret


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False


def create_token(
    subject: str,
    role: str,
    token_type: str,
    expires_delta: timedelta,
    token_version: int | None = None,
) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "type": token_type,
        "jti": str(uuid4()),
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    if token_version is not None:
        payload["ver"] = token_version
    return jwt.encode(payload, _signing_key(), algorithm=settings.jwt_algorithm)


def create_access_token(
    user_id: str,
    role: str,
    token_version: int | None = None,
) -> str:
    settings = get_settings()
    return create_token(
        subject=user_id,
        role=role,
        token_type="access",
        expires_delta=timedelta(minutes=settings.access_token_expire_minutes),
        token_version=token_version,
    )


def create_refresh_token(
    user_id: str,
    role: str,
    token_version: int | None = None,
) -> str:
    settings = get_settings()
    return create_token(
        subject=user_id,
        role=role,
        token_type="refresh",
        expires_delta=timedelta(days=settings.refresh_token_expire_days),
        token_version=token_version,
    )


def decode_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    return jwt.decode(token, _signing_key(), algorithms=[settings.jwt_algorithm])
