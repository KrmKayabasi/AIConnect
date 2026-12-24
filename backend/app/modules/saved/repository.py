"""SQLAlchemy 2.x database queries for the saved module."""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import InstrumentedAttribute, Session

from app.core.pagination import KeysetCursor

from .models import SavedItem
from .schemas import SavedKind

_COLUMNS: dict[SavedKind, InstrumentedAttribute[uuid.UUID | None]] = {
    SavedKind.POST: SavedItem.post_id,
    SavedKind.ARTICLE: SavedItem.article_id,
    SavedKind.ISSUE: SavedItem.issue_id,
}


def add(db: Session, user_id: uuid.UUID, kind: SavedKind, item_id: uuid.UUID) -> bool:
    """Save the item; False when the user had already saved it."""
    created = db.scalar(
        insert(SavedItem)
        .values({"user_id": user_id, _COLUMNS[kind].key: item_id})
        .on_conflict_do_nothing(index_elements=[SavedItem.user_id, _COLUMNS[kind]])
        .returning(SavedItem.id)
    )
    return created is not None


def find(db: Session, user_id: uuid.UUID, kind: SavedKind, item_id: uuid.UUID) -> SavedItem | None:
    return db.scalar(
        select(SavedItem).where(SavedItem.user_id == user_id, _COLUMNS[kind] == item_id)
    )


def remove(db: Session, user_id: uuid.UUID, kind: SavedKind, item_id: uuid.UUID) -> None:
    db.execute(delete(SavedItem).where(SavedItem.user_id == user_id, _COLUMNS[kind] == item_id))


def page(
    db: Session, user_id: uuid.UUID, *, after: KeysetCursor | None, limit: int
) -> Sequence[SavedItem]:
    """The user's saved items, newest first."""
    stmt = (
        select(SavedItem)
        .where(SavedItem.user_id == user_id)
        .order_by(SavedItem.created_at.desc(), SavedItem.id.desc())
        .limit(limit)
    )
    if after is not None:
        stmt = stmt.where(tuple_(SavedItem.created_at, SavedItem.id) < (after.created_at, after.id))
    return db.scalars(stmt).all()
