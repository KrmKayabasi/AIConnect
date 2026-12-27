"""Pydantic request and response schemas for the post module."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.account.schemas import PublicUser

RelationList = Literal["followers", "following"]


class FollowStats(BaseModel):
    """Follow counts and caller relation status returned to Account profiles."""

    follower_count: int = Field(default=0, ge=0)
    following_count: int = Field(default=0, ge=0)
    followed_by_me: bool = False


class UserSummary(PublicUser):
    """Public identity plus the viewer's relation; never includes email/storage keys."""

    followed_by_me: bool


class FollowResponse(BaseModel):
    """Resulting relation and counts, returned by both PUT and DELETE."""

    follower_id: uuid.UUID
    followee_id: uuid.UUID
    followed_by_me: bool
    follower_following_count: int = Field(ge=0)
    followee_follower_count: int = Field(ge=0)


class MediaResponse(BaseModel):
    """Public view of an uploaded object. Holds time-limited URLs, never an object key.

    `preview_url` is a smaller copy for cards and lists; null when `url` is already small
    enough, and for videos.
    """

    id: uuid.UUID
    kind: str
    content_type: str
    size_bytes: int
    url: str
    preview_url: str | None = None


class PostCreate(BaseModel):
    """Request payload for creating a post (FR-11)."""

    model_config = ConfigDict(extra="forbid")

    body: str | None = None
    media_ids: list[uuid.UUID] = Field(default_factory=list)
    community_id: uuid.UUID | None = None
    ai_suggestion_id: uuid.UUID | None = None

    @field_validator("media_ids", mode="before")
    @classmethod
    def reject_null_media_ids(cls, value: object) -> object:
        if value is None:
            raise ValueError("media_ids cannot be null.")
        return value


class PostUpdate(BaseModel):
    """Request payload for editing a post's text or AI provenance (FR-13, FR-68)."""

    model_config = ConfigDict(extra="forbid")

    body: str | None = None
    ai_suggestion_id: uuid.UUID | None = None


class PostCommunity(BaseModel):
    """The community a post belongs to, as its card names it."""

    id: uuid.UUID
    name: str


class PostResponse(BaseModel):
    """Public representation of a single post (FR-12)."""

    id: uuid.UUID
    author: UserSummary
    body: str | None
    media: list[MediaResponse]
    created_at: datetime
    edited_at: datetime | None
    community_id: uuid.UUID | None
    community: PostCommunity | None
    ai_assisted: bool
    like_count: int
    comment_count: int
    liked_by_me: bool


class LikeResponse(BaseModel):
    """Resulting like state for a post, returned by both PUT and DELETE (FR-17)."""

    post_id: uuid.UUID
    liked_by_me: bool
    like_count: int = Field(ge=0)


class CommentCreate(BaseModel):
    """Request payload for adding a comment or a reply (FR-18)."""

    model_config = ConfigDict(extra="forbid")

    body: str
    parent_id: uuid.UUID | None = None


class CommentUpdate(BaseModel):
    """Request payload for editing a comment's text (FR-19)."""

    model_config = ConfigDict(extra="forbid")

    body: str


class CommentResponse(BaseModel):
    """A comment; `author` and `body` are null for a `[deleted]` placeholder (FR-20)."""

    id: uuid.UUID
    parent_id: uuid.UUID | None
    author: UserSummary | None
    body: str | None
    created_at: datetime
    edited_at: datetime | None
    deleted_at: datetime | None
    reply_count: int = Field(ge=0)


class PostSearchDocument(BaseModel):
    """The public fields of a visible post that the search index stores (WBS-9.1).

    Media object keys, likes and comments are left out on purpose.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: uuid.UUID
    type: Literal["post"] = "post"
    author_id: uuid.UUID
    community_id: uuid.UUID | None
    body: str | None
    created_at: datetime
