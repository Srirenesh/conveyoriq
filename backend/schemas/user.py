from pydantic import BaseModel, EmailStr, Field, field_validator

from app.security import validate_password_strength


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: str = Field(min_length=2, max_length=64)
    specialization: str | None = Field(default=None, max_length=120)
    is_active: bool = True

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, value: str) -> str:
        return validate_password_strength(value)


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: str | None = Field(default=None, min_length=2, max_length=64)
    specialization: str | None = Field(default=None, max_length=120)
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def check_password_strength(cls, value: str | None) -> str | None:
        if value is not None:
            return validate_password_strength(value)
        return value


class RoleOut(BaseModel):
    id: int
    name: str
    description: str
    permissions: list[str]
    specializations: list[str] = []
