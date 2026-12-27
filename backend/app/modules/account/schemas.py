"""Public account DTOs. Credentials never appear in response schemas."""

import uuid
from datetime import datetime
from typing import Any, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.core.sanitize import clean_plain_text
from app.modules.article.schemas import TagResponse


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
    """Caller's own user view for auth and /users/me; deliberately excludes credentials."""

    id: uuid.UUID
    username: str
    email: EmailStr
    display_name: str
    role: Literal["member", "admin"]
    avatar_url: str | None = None


class PlatformStatsResponse(BaseModel):
    """Public platform figures shown to guests on the sign-in and sign-up pages."""

    members: int
    communities: int


class AccessTokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserResponse


class PublicUser(BaseModel):
    """Minimal public user identity returned to other modules (never includes email)."""

    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None = None


class UserProfileResponse(BaseModel):
    """Public-to-members profile view (FR-05); never exposes email or storage keys."""

    id: uuid.UUID
    username: str
    display_name: str
    bio: str | None = None
    avatar_url: str | None = None
    interest_tags: list[TagResponse]
    follower_count: int = 0
    following_count: int = 0
    followed_by_me: bool = False


class ProfileUpdate(BaseModel):
    """Self-service profile edit payload (FR-06). Rejects username, email, role, etc."""

    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(
        default=None,
        description="Display name (1-50 characters after trimming; cannot be null).",
    )
    bio: str | None = Field(
        default=None,
        description="Short bio (up to 300 characters; null clears it).",
    )
    interest_tag_ids: list[uuid.UUID] | None = Field(
        default=None,
        description="Up to 10 unique existing tag UUIDs ([] clears interests; cannot be null).",
    )

    @field_validator("display_name", mode="before")
    @classmethod
    def sanitize_and_validate_display_name(cls, value: Any) -> str:
        if value is None:
            raise ValueError("Display name cannot be null.")
        if not isinstance(value, str):
            raise ValueError("Display name must be a string.")
        cleaned = clean_plain_text(value, allow_newlines=False)
        if not (1 <= len(cleaned) <= 50):
            raise ValueError("Display name must be between 1 and 50 characters after trimming.")
        return cleaned

    @field_validator("bio", mode="before")
    @classmethod
    def sanitize_and_validate_bio(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Bio must be a string or null.")
        cleaned = clean_plain_text(value, allow_newlines=True)
        if not cleaned:
            return None
        if len(cleaned) > 300:
            raise ValueError("Bio must be at most 300 characters.")
        return cleaned

    @field_validator("interest_tag_ids", mode="after")
    @classmethod
    def validate_interest_tag_ids(cls, value: list[uuid.UUID] | None) -> list[uuid.UUID]:
        if value is None:
            raise ValueError("Interest tag IDs cannot be null; use [] to clear them.")
        if len(value) > 10:
            raise ValueError("You can select at most 10 interest tags.")
        if len(set(value)) != len(value):
            raise ValueError("Duplicate interest tag IDs are not allowed.")
        return value

    @model_validator(mode="after")
    def require_at_least_one_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided.")
        return self


class AvatarResponse(BaseModel):
    """Response returned after uploading or replacing the caller's avatar."""

    avatar_url: str


class DeleteAccountRequest(BaseModel):
    """Password re-authentication payload for account deletion (FR-10, UC-05)."""

    model_config = ConfigDict(extra="forbid")

    password: SecretStr = Field(min_length=1, max_length=128)


class AINoticeResponse(BaseModel):
    """The AI usage notice and whether the member has acknowledged it (FR-69)."""

    model_config = ConfigDict(from_attributes=True)

    text: str = Field(..., description="AI usage notice shown before any AI feature.")
    acknowledged_at: datetime | None = Field(
        default=None, description="When the member acknowledged the notice, or null."
    )


class AINoticeAcknowledgement(BaseModel):
    """Request body to acknowledge the AI usage notice (FR-69)."""

    model_config = ConfigDict(extra="forbid")

    acknowledged: bool = Field(..., description="Must be true to record acknowledgement.")


class UserSearchDocument(BaseModel):
    """The public profile fields of a user that the search index stores (WBS-9.1).

    Email, password hash, role and avatar key are left out on purpose.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: uuid.UUID
    type: Literal["user"] = "user"
    username: str
    display_name: str
    bio: str | None
    tag_ids: list[uuid.UUID]
    created_at: datetime
