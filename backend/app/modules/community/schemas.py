"""Pydantic request and response schemas for the community module."""

import uuid
from datetime import datetime
from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.sanitize import clean_plain_text
from app.modules.post.schemas import UserSummary

NAME_MIN_LENGTH = 3
NAME_MAX_LENGTH = 80
DESCRIPTION_MAX_LENGTH = 500
REJECTION_REASON_MAX_LENGTH = 500
# Normalization only shortens text (line endings, control characters, trimming), so raw
# input far over the limit can be refused before it runs.
_RAW_LENGTH_FACTOR = 10

CommunityRoleValue = Literal["member", "admin"]
CommunityStatusValue = Literal["pending", "approved", "rejected", "archived"]


def _normalize(value: Any, field: str, *, max_length: int, allow_newlines: bool) -> str:
    """Store text as entered after normalization only (NFR-04); the client renders it as text."""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string.")
    if len(value) > max_length * _RAW_LENGTH_FACTOR:
        raise ValueError(f"{field} must be at most {max_length} characters.")
    normalized = clean_plain_text(value, allow_newlines=allow_newlines)
    if len(normalized) > max_length:
        raise ValueError(f"{field} must be at most {max_length} characters.")
    return normalized


def normalize_name(value: Any) -> str:
    """Plain text on one line, 3-80 characters after trimming (FR-41, NFR-04)."""
    if value is None:
        raise ValueError("Name cannot be null.")
    normalized = _normalize(value, "Name", max_length=NAME_MAX_LENGTH, allow_newlines=False)
    if len(normalized) < NAME_MIN_LENGTH:
        raise ValueError(
            f"Name must be between {NAME_MIN_LENGTH} and {NAME_MAX_LENGTH} characters "
            "after trimming."
        )
    return normalized


def normalize_description(value: Any) -> str | None:
    """Plain text up to 500 characters; blank text is stored as no description."""
    if value is None:
        raise ValueError("Description cannot be null; send an empty string to clear it.")
    normalized = _normalize(
        value, "Description", max_length=DESCRIPTION_MAX_LENGTH, allow_newlines=True
    )
    return normalized or None


class CommunityRequestCreate(BaseModel):
    """A member's request for a new community (FR-41)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="3-80 characters after trimming; unique among active ones.")
    description: str | None = Field(description="Up to 500 characters; may be empty.")

    @field_validator("name", mode="before")
    @classmethod
    def _normalize_name(cls, value: Any) -> str:
        return normalize_name(value)

    @field_validator("description", mode="before")
    @classmethod
    def _normalize_description(cls, value: Any) -> str | None:
        return normalize_description(value)


class CommunityReview(BaseModel):
    """A platform administrator's decision on a pending request (FR-43, FR-44)."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["approved", "rejected"]
    rejection_reason: str | None = Field(
        default=None,
        description="Required when rejecting: 1-500 characters after trimming.",
    )

    @field_validator("rejection_reason", mode="before")
    @classmethod
    def normalize_reason(cls, value: Any) -> str | None:
        if value is None:
            return None
        normalized = _normalize(
            value,
            "Rejection reason",
            max_length=REJECTION_REASON_MAX_LENGTH,
            allow_newlines=True,
        )
        return normalized or None


class CommunityUpdate(BaseModel):
    """Edit of an approved community's name, description or cover (FR-49)."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, description="3-80 characters; cannot be null.")
    description: str | None = Field(
        default=None, description="Up to 500 characters; an empty string clears it."
    )
    cover_media_id: uuid.UUID | None = Field(
        default=None,
        description="An unused image from the caller's `POST /media`; null removes the cover.",
    )

    @field_validator("name", mode="before")
    @classmethod
    def _normalize_name(cls, value: Any) -> str:
        return normalize_name(value)

    @field_validator("description", mode="before")
    @classmethod
    def _normalize_description(cls, value: Any) -> str | None:
        return normalize_description(value)

    @model_validator(mode="after")
    def require_at_least_one_field(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided.")
        return self


class CommunityArchive(BaseModel):
    """Archive an approved community (FR-50); archiving is the only status change."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["archived"]


class CommunityRoleUpdate(BaseModel):
    """Promote a member to community admin or demote a community admin (FR-83)."""

    model_config = ConfigDict(extra="forbid")

    role: CommunityRoleValue


class CommunityRequestResponse(BaseModel):
    """A community request as its requester or a platform administrator sees it (FR-42)."""

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    status: CommunityStatusValue
    requester: UserSummary | None
    reviewer: UserSummary | None
    reviewed_at: datetime | None
    rejection_reason: str | None
    created_at: datetime


class CommunityResponse(BaseModel):
    """An approved community in the directory or on its detail page (FR-45, FR-46)."""

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    # Signed link to the cover image; it expires (NFR-05), so clients never store it.
    cover_image_url: str | None
    status: CommunityStatusValue
    member_count: int = Field(ge=0)
    joined_by_me: bool
    my_role: CommunityRoleValue | None
    created_at: datetime


class MembershipResponse(BaseModel):
    """One user's membership and community role (FR-47, FR-83)."""

    community_id: uuid.UUID
    user_id: uuid.UUID
    role: CommunityRoleValue
    joined_at: datetime


class MemberResponse(UserSummary):
    """A community member in the member list (FR-84)."""

    role: CommunityRoleValue
    joined_at: datetime


class CommunitySearchDocument(BaseModel):
    """The public fields of an approved community that the search index stores (WBS-9.1).

    Requester, reviewer and rejection details are left out on purpose.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: uuid.UUID
    type: Literal["community"] = "community"
    name: str
    slug: str
    description: str | None
    created_at: datetime
