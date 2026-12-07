"""Pydantic request and response schemas for the recommendation module."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.modules.article.responses import ArticleSummary
from app.modules.issue.schemas import IssueSummary
from app.modules.post.schemas import UserSummary


class ArticleRecommendation(ArticleSummary):
    """Recommended published article summary with type discriminator (FR-54, FR-56)."""

    type: Literal["article"] = "article"


class IssueRecommendation(IssueSummary):
    """Recommended issue summary with type discriminator (FR-54, FR-56)."""

    type: Literal["issue"] = "issue"


type ContentRecommendation = Annotated[
    ArticleRecommendation | IssueRecommendation,
    Field(discriminator="type"),
]


class UserRecommendationList(BaseModel):
    """Bounded, deterministically ranked "Who to follow" list (FR-55, FR-56)."""

    items: list[UserSummary]
