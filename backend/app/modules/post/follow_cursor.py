"""Opaque keyset cursors scoped to one user's followers or following list."""

import base64
import binascii
import uuid
from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, ValidationError

from app.core.errors import AppException, FieldError

RelationList = Literal["followers", "following"]


def invalid_follow_input(field: str, message: str) -> AppException:
    return AppException(
        "Request validation failed.",
        code="validation_error",
        error="Validation Error",
        status_code=422,
        errors=[FieldError(field=field, message=message)],
    )


class FollowCursor(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal[1] = 1
    kind: RelationList
    target_id: uuid.UUID
    created_at: AwareDatetime
    user_id: uuid.UUID


def encode_cursor(
    kind: RelationList, target_id: uuid.UUID, created_at: datetime, user_id: uuid.UUID
) -> str:
    cursor = FollowCursor(kind=kind, target_id=target_id, created_at=created_at, user_id=user_id)
    return base64.urlsafe_b64encode(cursor.model_dump_json().encode()).decode().rstrip("=")


def decode_cursor(
    value: str | None, kind: RelationList, target_id: uuid.UUID
) -> FollowCursor | None:
    if value is None:
        return None
    try:
        if not value or len(value) > 1024:
            raise ValueError("Invalid cursor length")
        data = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
        cursor = FollowCursor.model_validate_json(data)
        if cursor.kind != kind or cursor.target_id != target_id:
            raise ValueError("Cursor belongs to a different list")
        return cursor
    except (ValueError, binascii.Error, ValidationError):
        raise invalid_follow_input("cursor", "Invalid cursor for this follow list.") from None
