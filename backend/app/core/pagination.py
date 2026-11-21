"""Shared envelopes and scoped keyset cursors (docs/api/README.md, Pagination)."""

import base64
import binascii
import uuid
from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError

from app.core.errors import validation_error


class KeysetCursor(BaseModel):
    """Position in one list; scope includes its resource/filters, never credentials."""

    model_config = ConfigDict(extra="forbid")

    version: Literal[1] = 1
    # Bound even four-byte Unicode scopes so our own encoding fits the 1024-char limit.
    scope: str = Field(min_length=1, max_length=128)
    created_at: AwareDatetime
    id: uuid.UUID


def encode_cursor(scope: str, created_at: datetime, id: uuid.UUID) -> str:
    """Encode a (created_at, id) boundary for an explicitly scoped list."""
    cursor = KeysetCursor(scope=scope, created_at=created_at, id=id)
    return base64.urlsafe_b64encode(cursor.model_dump_json().encode()).decode().rstrip("=")


def decode_cursor(value: str | None, scope: str) -> KeysetCursor | None:
    """No cursor means the first page; malformed/foreign cursors raise a field-level 422."""
    if value is None:
        return None
    try:
        if not value or len(value) > 1024:
            raise ValueError("Invalid cursor length")
        data = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
        cursor = KeysetCursor.model_validate_json(data)
        if cursor.scope != scope:
            raise ValueError("Cursor belongs to a different list")
        return cursor
    except (ValueError, binascii.Error, ValidationError):
        raise validation_error("cursor", "Invalid cursor for this list.") from None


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
