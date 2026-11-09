"""Shared pagination response envelopes. The rules are in docs/api/README.md (Pagination)."""

from pydantic import BaseModel, Field


class CursorPage[T](BaseModel):
    """Cursor-paginated envelope for every newest-first list (feeds, profile lists, comments)."""

    items: list[T]
    next_cursor: str | None = None


class Page[T](BaseModel):
    """Offset-paginated envelope, used only for search results and administrator queues."""

    items: list[T]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    size: int = Field(ge=1)
