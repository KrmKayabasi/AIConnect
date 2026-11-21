"""Business rules and transaction boundaries for the article module."""

import uuid
from collections.abc import Iterable

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import ServiceUnavailableError

from . import repository
from .schemas import TagListResponse, TagResponse


def list_tags(db: Session) -> TagListResponse:
    """Return the complete unpaged tag list in alphabetical order."""
    try:
        tags = repository.list_tags(db)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None
    return TagListResponse(items=[TagResponse.model_validate(tag) for tag in tags])


def get_tags(db: Session, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, TagResponse]:
    """Look up existing tags by ID for interest validation and serialization."""
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        return {}
    try:
        tags = repository.get_tags_by_ids(db, unique_ids)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None
    return {tag.id: TagResponse.model_validate(tag) for tag in tags}
