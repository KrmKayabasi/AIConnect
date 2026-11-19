"""SQLAlchemy 2.x database queries for the post module."""

import uuid
from datetime import datetime

from sqlalchemy import delete, exists, or_, select, update
from sqlalchemy.orm import Session, aliased

from .models import Comment, Media, Post


def get_user_media_object_keys(db: Session, user_id: uuid.UUID) -> list[str]:
    """Return distinct MinIO object keys for media owned by `user_id` or attached to their posts."""
    user_posts = select(Post.id).where(Post.author_id == user_id)
    stmt = (
        select(Media.object_key)
        .where(or_(Media.owner_id == user_id, Media.post_id.in_(user_posts)))
        .distinct()
    )
    return list(db.scalars(stmt).all())


def delete_user_leaf_comments(db: Session, user_id: uuid.UUID) -> int:
    """Iteratively delete comments authored by `user_id` that have no replies."""
    total_deleted = 0
    child = aliased(Comment)
    while True:
        has_child = exists(select(child.id).where(child.parent_id == Comment.id))
        result = db.execute(delete(Comment).where(Comment.author_id == user_id, ~has_child))
        deleted = result.rowcount or 0
        total_deleted += deleted
        if deleted == 0:
            break
    db.flush()
    return total_deleted


def anonymize_user_comments(db: Session, user_id: uuid.UUID, deleted_at: datetime) -> int:
    """Turn remaining comments authored by `user_id` (those with replies) into placeholders."""
    result = db.execute(
        update(Comment)
        .where(Comment.author_id == user_id)
        .values(author_id=None, body=None, deleted_at=deleted_at)
    )
    db.flush()
    return result.rowcount or 0
