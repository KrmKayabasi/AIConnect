"""Pydantic request and response schemas for the post module."""

import uuid
from typing import Literal

from pydantic import BaseModel, Field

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
