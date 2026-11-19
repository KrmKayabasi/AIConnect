"""Business rules and transaction boundaries for the post module."""

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError, ServiceUnavailableError
from app.core.pagination import CursorPage
from app.modules.account import service as account_service

from . import repository
from .follow_cursor import RelationList, decode_cursor, encode_cursor, invalid_follow_input
from .schemas import FollowResponse, FollowStats, UserSummary


def follow_stats(
    db: Session,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID | None = None,
) -> FollowStats:
    """Return follow counts and whether `viewer_id` follows `user_id`."""
    try:
        return FollowStats(**repository.get_follow_stats(db, user_id, viewer_id))
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def build_user_summaries(
    db: Session, viewer_id: uuid.UUID, user_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, UserSummary]:
    """Bulk, ordered ID-to-summary map; omit deleted users and deduplicate input IDs."""
    ids = list(dict.fromkeys(user_ids))
    if not ids:
        return {}
    users = account_service.get_public_users(db, ids)
    try:
        followed = repository.get_followed_ids(db, viewer_id, list(users))
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    return {
        user_id: UserSummary(
            **users[user_id].model_dump(),
            followed_by_me=user_id != viewer_id and user_id in followed,
        )
        for user_id in ids
        if user_id in users
    }


def following_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    """All followed IDs for the feed module, newest relation first; never commits."""
    try:
        return repository.get_following_ids(db, user_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def _require_follow_target(db: Session, user_id: uuid.UUID) -> None:
    if user_id not in account_service.get_public_users(db, [user_id]):
        raise NotFoundError("User not found.")


def set_follow(
    db: Session, *, follower_id: uuid.UUID, followee_id: uuid.UUID, follow: bool
) -> tuple[FollowResponse, bool]:
    """Change only the caller's relation; service owns the transaction and idempotency."""
    _require_follow_target(db, followee_id)
    if follow and follower_id == followee_id:
        raise invalid_follow_input("user_id", "You cannot follow yourself.")
    try:
        inserted = repository.insert_follow(db, follower_id, followee_id) if follow else False
        if not follow:
            repository.delete_follow(db, follower_id, followee_id)
        result = FollowResponse(
            follower_id=follower_id,
            followee_id=followee_id,
            **repository.get_follow_state(db, follower_id, followee_id),
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        # Account deletion can win between the public lookup and FK acquisition.
        if getattr(exc.orig, "pgcode", None) == "23503":
            raise NotFoundError("User not found.") from None
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    return result, inserted


def list_follows(
    db: Session,
    *,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID,
    kind: RelationList,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[UserSummary]:
    """Walk descending (relation timestamp, other user ID), never OFFSET or row lookups."""
    _require_follow_target(db, user_id)
    if not 1 <= limit <= 50:
        raise invalid_follow_input("limit", "Limit must be between 1 and 50.")
    marker = decode_cursor(cursor, kind, user_id)
    try:
        rows = repository.list_follow_relations(db, user_id, kind, marker, limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    page = rows[:limit]
    users = build_user_summaries(db, viewer_id, (row.user_id for row in page))
    next_cursor = (
        encode_cursor(kind, user_id, page[-1].created_at, page[-1].user_id)
        if len(rows) > limit
        else None
    )
    return CursorPage(
        items=[users[row.user_id] for row in page if row.user_id in users],
        next_cursor=next_cursor,
    )


def delete_user_content(db: Session, user_id: uuid.UUID) -> list[str]:
    """Prepare a user's post data for account deletion and return media object keys.

    Applies the `[deleted]` placeholder rule to comments with replies and deletes leaf
    comments before the caller deletes the `users` row (preserving `live_has_author`).
    Does not commit; the caller owns the enclosing database transaction.
    """
    db.flush()
    object_keys = repository.get_user_media_object_keys(db, user_id)
    repository.delete_user_leaf_comments(db, user_id)
    repository.anonymize_user_comments(db, user_id, datetime.now(UTC))
    return object_keys
