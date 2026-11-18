"""Pydantic request and response schemas for the article module."""

import uuid

from pydantic import BaseModel

from app.core.schemas import ORMModel


class TagResponse(ORMModel):
    """Public tag representation shared across articles, issues, and user interests."""

    id: uuid.UUID
    name: str
    slug: str


class TagListResponse(BaseModel):
    """Complete alphabetical tag list returned by GET /tags."""

    items: list[TagResponse]
