"""Pydantic request and response schemas for the saved module."""

import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel


class SavedKind(StrEnum):
    """What can be saved."""

    POST = "post"
    ARTICLE = "article"
    ISSUE = "issue"


class SavedItemResponse(BaseModel):
    """A reference to saved content; `id` is the id of the post, article or issue."""

    kind: SavedKind
    id: uuid.UUID
    saved_at: datetime
