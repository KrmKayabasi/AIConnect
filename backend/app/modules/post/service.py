"""Business rules and transaction boundaries for the post module."""

import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from . import repository
from .schemas import FollowStats


def follow_stats(
    db: Session,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID | None = None,
) -> FollowStats:
    """Return follow counts and whether `viewer_id` follows `user_id`."""
    # TODO(WBS-5.2): replace zero stub with real Follow queries once WBS-5.2 is merged.
    del db, user_id, viewer_id
    return FollowStats(follower_count=0, following_count=0, followed_by_me=False)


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
