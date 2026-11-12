"""Public account DTOs. Credentials never appear in response schemas."""

import uuid
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    ValidationInfo,
    field_validator,
)


class RegisterRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "examples": [
                {
                    "username": "Alperen_KARA",
                    "email": "alperen@example.com",
                    "password": "An-example-password-123!",
                }
            ]
        },
    )

    username: str = Field(pattern=r"^[A-Za-z0-9_]{3,30}$", min_length=3, max_length=30)
    email: EmailStr = Field(max_length=254)
    password: SecretStr = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: str) -> str:
        return value.lower()

    @field_validator("password")
    @classmethod
    def password_differs_from_identity(cls, value: SecretStr, info: ValidationInfo) -> SecretStr:
        password = value.get_secret_value().casefold()
        if password in {
            str(info.data.get("username", "")).casefold(),
            str(info.data.get("email", "")).casefold(),
        }:
            raise ValueError("Password must differ from the username and email.")
        return value


class LoginRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "examples": [
                {
                    "identifier": "alperen@example.com",
                    "password": "An-example-password-123!",
                }
            ]
        },
    )

    identifier: str = Field(min_length=1, max_length=254, description="Username or email address")
    password: SecretStr = Field(max_length=128)


class UserResponse(BaseModel):
    """Stable cross-module user view; deliberately excludes ORM and credentials."""

    id: uuid.UUID
    username: str
    email: EmailStr
    display_name: str
    role: Literal["member", "admin"]
    avatar_url: str | None = None


class AccessTokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserResponse
