"""Pydantic request and response schemas for the recommendation module."""

from pydantic import BaseModel

from app.modules.post.schemas import UserSummary


class UserRecommendationList(BaseModel):
    """Bounded, deterministically ranked "Who to follow" list (FR-55, FR-56)."""

    items: list[UserSummary]
