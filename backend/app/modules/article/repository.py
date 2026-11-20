"""SQLAlchemy 2.x database queries for the article module."""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Tag


def list_tags(db: Session) -> list[Tag]:
    """Return all tags in case-insensitive alphabetical order with id tie-breaker."""
    return list(db.scalars(select(Tag).order_by(func.lower(Tag.name).asc(), Tag.id.asc())).all())


def get_tags_by_ids(db: Session, ids: Sequence[uuid.UUID]) -> list[Tag]:
    """Return existing tags matching `ids`, ordered alphabetically."""
    if not ids:
        return []
    stmt = select(Tag).where(Tag.id.in_(ids)).order_by(func.lower(Tag.name).asc(), Tag.id.asc())
    return list(db.scalars(stmt).all())
