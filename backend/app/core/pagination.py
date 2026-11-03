"""Shared pagination response envelopes for cursor feeds and offset lists."""

from pydantic import BaseModel, Field


class CursorPage[T](BaseModel):
    """Cursor-paginated response envelope used by chronological feeds."""

    items: list[T]
    next_cursor: str | None = None


class Page[T](BaseModel):
    """Offset-paginated response envelope used by standard resource listings."""

    items: list[T]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    size: int = Field(ge=1)
