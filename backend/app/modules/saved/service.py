"""Business rules and transaction boundaries for the saved module."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError, ServiceUnavailableError
from app.core.pagination import CursorPage, decode_cursor, encode_cursor
from app.modules.article import service as articles
from app.modules.issue import service as issues
from app.modules.post import service as posts

from . import repository
from .models import SavedItem
from .schemas import SavedItemResponse, SavedKind

# Each returns None for content that is missing or that members cannot see: a draft article, or
# a post of an archived community.
_FIND_VISIBLE = {
    SavedKind.POST: posts.get_search_document,
    SavedKind.ARTICLE: articles.get_search_document,
    SavedKind.ISSUE: issues.get_search_document,
}


@contextmanager
def _database(db: Session) -> Iterator[None]:
    try:
        yield
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Saved items are unavailable. Try again later.") from None


def _not_found(kind: SavedKind) -> NotFoundError:
    return NotFoundError(f"{kind.value.capitalize()} not found.")


def _response(item: SavedItem) -> SavedItemResponse:
    if item.post_id is not None:
        kind, item_id = SavedKind.POST, item.post_id
    elif item.article_id is not None:
        kind, item_id = SavedKind.ARTICLE, item.article_id
    else:
        assert item.issue_id is not None  # ck_saved_items_one_item
        kind, item_id = SavedKind.ISSUE, item.issue_id
    return SavedItemResponse(kind=kind, id=item_id, saved_at=item.created_at)


def save(
    db: Session, *, user_id: uuid.UUID, kind: SavedKind, item_id: uuid.UUID
) -> tuple[SavedItemResponse, bool]:
    """Save visible content for the user; the flag is False when it was saved before."""
    with _database(db):
        if _FIND_VISIBLE[kind](db, item_id) is None:
            raise _not_found(kind)
        try:
            created = repository.add(db, user_id, kind, item_id)
        except IntegrityError:
            # Deleted between the check and the insert.
            db.rollback()
            raise _not_found(kind) from None
        item = repository.find(db, user_id, kind, item_id)
        if item is None:
            raise _not_found(kind)
        result = _response(item)
        db.commit()
        return result, created


def remove(db: Session, *, user_id: uuid.UUID, kind: SavedKind, item_id: uuid.UUID) -> None:
    """Take the item off the user's list. Works for hidden content too, and when it is not there."""
    with _database(db):
        repository.remove(db, user_id, kind, item_id)
        db.commit()


def list_saved(
    db: Session, *, user_id: uuid.UUID, cursor: str | None, limit: int
) -> CursorPage[SavedItemResponse]:
    scope = f"saved:{user_id}"
    after = decode_cursor(cursor, scope)
    with _database(db):
        rows = repository.page(db, user_id, after=after, limit=limit + 1)
        items = rows[:limit]
        next_cursor = (
            encode_cursor(scope, items[-1].created_at, items[-1].id) if len(rows) > limit else None
        )
        return CursorPage(items=[_response(item) for item in items], next_cursor=next_cursor)
