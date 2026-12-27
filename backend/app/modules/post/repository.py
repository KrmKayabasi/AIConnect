"""SQLAlchemy 2.x database queries for the post module."""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Select,
    String,
    Uuid,
    column,
    delete,
    exists,
    false,
    func,
    literal,
    or_,
    select,
    table,
    true,
    tuple_,
    union_all,
    update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, aliased, selectinload

from app.core.pagination import KeysetCursor

from .models import Comment, DocumentKind, Follow, Media, Post, PostLike

if TYPE_CHECKING:
    from .schemas import RelationList

_communities_table = table(
    "communities",
    column("id", Uuid),
    column("status", String(20)),
)
_memberships_table = table(
    "community_memberships",
    column("community_id", Uuid),
    column("user_id", Uuid),
)


def _visible_post_condition():
    """Only include independent posts or posts belonging to approved communities (FR-50)."""
    return or_(
        Post.community_id.is_(None),
        exists(
            select(1)
            .select_from(_communities_table)
            .where(
                _communities_table.c.id == Post.community_id,
                _communities_table.c.status == "approved",
            )
        ),
    )


def get_document_media(
    db: Session, kind: DocumentKind, document_ids: Iterable[uuid.UUID]
) -> list[Media]:
    """The uploaded images of the given articles or issues."""
    column = Media.article_id if kind == "article" else Media.issue_id
    return list(db.scalars(select(Media).where(column.in_(set(document_ids)))).all())


def get_community_covers(db: Session, community_ids: Iterable[uuid.UUID]) -> list[Media]:
    """The cover images of the given communities; at most one row each."""
    return list(db.scalars(select(Media).where(Media.community_id.in_(set(community_ids)))).all())


def get_media_for_update(db: Session, media_ids: list[uuid.UUID]) -> dict[uuid.UUID, Media]:
    """Lock requested media rows in deterministic UUID order to prevent concurrent double-attach."""
    if not media_ids:
        return {}
    stmt = (
        select(Media)
        .where(Media.id.in_(media_ids))
        .order_by(Media.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return {row.id: row for row in db.scalars(stmt).all()}


def create_post(
    db: Session,
    *,
    author_id: uuid.UUID,
    body: str | None,
    community_id: uuid.UUID | None = None,
    ai_assisted: bool = False,
) -> Post:
    """Insert and flush a new post row."""
    post = Post(
        author_id=author_id,
        body=body,
        community_id=community_id,
        ai_assisted=ai_assisted,
    )
    db.add(post)
    db.flush()
    return post


def get_visible_post(
    db: Session,
    post_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> Post | None:
    """Return a visible post with its media attachments, or None if missing/archived."""
    stmt = (
        select(Post)
        .options(selectinload(Post.media))
        .where(Post.id == post_id, _visible_post_condition())
    )
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return db.scalar(stmt)


def visible_posts_after(db: Session, after_id: uuid.UUID | None, limit: int) -> list[Post]:
    """Visible posts in ascending id order after `after_id`, without media (search reindex)."""
    stmt = select(Post).where(_visible_post_condition()).order_by(Post.id.asc()).limit(limit)
    if after_id is not None:
        stmt = stmt.where(Post.id > after_id)
    return list(db.scalars(stmt).all())


def visible_posts_by_ids(db: Session, post_ids: Sequence[uuid.UUID]) -> list[Post]:
    """The visible posts among `post_ids`, without media (search results); order unspecified."""
    if not post_ids:
        return []
    stmt = select(Post).where(Post.id.in_(post_ids), _visible_post_condition())
    return list(db.scalars(stmt.execution_options(populate_existing=True)).all())


def delete_post(db: Session, post: Post) -> None:
    """Delete a post row; database cascades remove media rows, likes, and comments."""
    db.delete(post)
    db.flush()


def list_user_posts(
    db: Session,
    *,
    author_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
) -> list[Post]:
    """Return up to `limit + 1` visible posts by `author_id`, newest first."""
    stmt = (
        select(Post)
        .options(selectinload(Post.media))
        .where(Post.author_id == author_id, _visible_post_condition())
    )
    if cursor is not None:
        stmt = stmt.where(tuple_(Post.created_at, Post.id) < tuple_(cursor.created_at, cursor.id))
    stmt = stmt.order_by(Post.created_at.desc(), Post.id.desc()).limit(limit + 1)
    return list(db.scalars(stmt).all())


def list_community_posts(
    db: Session,
    *,
    community_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
) -> list[Post]:
    """Up to `limit + 1` posts of one community, newest first (ix_posts_community_feed)."""
    stmt = select(Post).options(selectinload(Post.media)).where(Post.community_id == community_id)
    if cursor is not None:
        stmt = stmt.where(tuple_(Post.created_at, Post.id) < tuple_(cursor.created_at, cursor.id))
    stmt = stmt.order_by(Post.created_at.desc(), Post.id.desc()).limit(limit + 1)
    return list(db.scalars(stmt).all())


def feed_post_ids_statement(
    viewer_id: uuid.UUID, cursor: KeysetCursor | None = None, limit: int = 20
) -> Select:
    """Select up to `limit + 1` `(id, created_at)` keys of the Following feed (FR-21).

    Two disjoint sources: posts outside communities by the viewer and their followees, and
    every post of the approved communities the viewer has joined. A followee's post in a
    community the viewer has not joined is in neither.

    Each author and each community contributes its newest `limit + 1` posts through its own
    index (`ix_posts_author_feed`, `ix_posts_community_feed`). One flat condition would let
    the planner walk `ix_posts_created` instead, which reads the whole table for a viewer
    who follows few people.
    """
    authors = union_all(
        select(literal(viewer_id, type_=Uuid).label("id")),
        select(Follow.followee_id).where(Follow.follower_id == viewer_id),
    ).subquery("authors")
    joined = (
        select(_memberships_table.c.community_id.label("id"))
        .join(_communities_table, _communities_table.c.id == _memberships_table.c.community_id)
        .where(
            _memberships_table.c.user_id == viewer_id,
            _communities_table.c.status == "approved",
        )
        .subquery("joined")
    )

    def newest_of_each(source, *conditions):
        stmt = select(Post.id, Post.created_at).where(*conditions)
        if cursor is not None:
            stmt = stmt.where(
                tuple_(Post.created_at, Post.id) < tuple_(cursor.created_at, cursor.id)
            )
        newest = stmt.order_by(Post.created_at.desc(), Post.id.desc()).limit(limit + 1).lateral()
        return select(newest.c.id, newest.c.created_at).select_from(source.join(newest, true()))

    merged = union_all(
        newest_of_each(authors, Post.author_id == authors.c.id, Post.community_id.is_(None)),
        newest_of_each(joined, Post.community_id == joined.c.id),
    ).subquery("merged")
    return (
        select(merged.c.id, merged.c.created_at)
        .order_by(merged.c.created_at.desc(), merged.c.id.desc())
        .limit(limit + 1)
    )


def list_feed_post_ids(
    db: Session,
    viewer_id: uuid.UUID,
    cursor: KeysetCursor | None = None,
    limit: int = 20,
) -> list[tuple[uuid.UUID, datetime]]:
    """Return up to `limit + 1` `(id, created_at)` keys of the Following feed (FR-21)."""
    rows = db.execute(feed_post_ids_statement(viewer_id, cursor, limit)).all()
    return [(row.id, row.created_at) for row in rows]


def list_latest_posts(db: Session, *, cursor: KeysetCursor | None, limit: int) -> list[Post]:
    """Up to `limit + 1` visible posts of all authors, newest first (ix_posts_created)."""
    stmt = select(Post).options(selectinload(Post.media)).where(_visible_post_condition())
    if cursor is not None:
        stmt = stmt.where(tuple_(Post.created_at, Post.id) < tuple_(cursor.created_at, cursor.id))
    stmt = stmt.order_by(Post.created_at.desc(), Post.id.desc()).limit(limit + 1)
    return list(db.scalars(stmt).all())


def get_posts_by_ids(
    db: Session,
    post_ids: Sequence[uuid.UUID],
) -> list[Post]:
    """Load visible posts with their media attachments in the caller-supplied ID order.

    Visibility is checked again here because the IDs may come from a cached feed window.
    """
    if not post_ids:
        return []
    stmt = (
        select(Post)
        .options(selectinload(Post.media))
        .where(Post.id.in_(post_ids), _visible_post_condition())
    )
    posts_by_id = {post.id: post for post in db.scalars(stmt).all()}
    return [posts_by_id[post_id] for post_id in post_ids if post_id in posts_by_id]


def get_community_media_object_keys(db: Session, community_id: uuid.UUID) -> list[str]:
    """Distinct MinIO object keys of a community's cover and the media attached to its posts."""
    community_posts = select(Post.id).where(Post.community_id == community_id)
    stmt = (
        select(Media.object_key, Media.preview_key)
        .where(or_(Media.community_id == community_id, Media.post_id.in_(community_posts)))
        .distinct()
    )
    return [key for row in db.execute(stmt) for key in row if key]


def get_post_engagement(
    db: Session,
    post_ids: list[uuid.UUID],
    viewer_id: uuid.UUID | None,
) -> tuple[dict[uuid.UUID, int], dict[uuid.UUID, int], set[uuid.UUID]]:
    """Return (like_counts, live_comment_counts, liked_by_viewer_ids) for a batch of posts.

    A signed-out viewer (`None`) has liked nothing.
    """
    if not post_ids:
        return {}, {}, set()

    like_rows = db.execute(
        select(PostLike.post_id, func.count().label("cnt"))
        .where(PostLike.post_id.in_(post_ids))
        .group_by(PostLike.post_id)
    ).all()
    like_counts = {row.post_id: int(row.cnt) for row in like_rows}

    comment_rows = db.execute(
        select(Comment.post_id, func.count().label("cnt"))
        .where(Comment.post_id.in_(post_ids), Comment.deleted_at.is_(None))
        .group_by(Comment.post_id)
    ).all()
    comment_counts = {row.post_id: int(row.cnt) for row in comment_rows}

    if viewer_id is None:
        return like_counts, comment_counts, set()

    liked_ids = set(
        db.scalars(
            select(PostLike.post_id).where(
                PostLike.post_id.in_(post_ids),
                PostLike.user_id == viewer_id,
            )
        ).all()
    )
    return like_counts, comment_counts, liked_ids


def insert_follow(db: Session, follower_id: uuid.UUID, followee_id: uuid.UUID) -> bool:
    """The unique key arbitrates concurrent requests; only the inserter returns True."""
    statement = (
        insert(Follow)
        .values(follower_id=follower_id, followee_id=followee_id)
        .on_conflict_do_nothing(index_elements=[Follow.follower_id, Follow.followee_id])
        .returning(Follow.follower_id)
    )
    return db.scalar(statement) is not None


def delete_follow(db: Session, follower_id: uuid.UUID, followee_id: uuid.UUID) -> None:
    db.execute(
        delete(Follow).where(
            Follow.follower_id == follower_id,
            Follow.followee_id == followee_id,
        )
    )


def _count_follows(column, user_id: uuid.UUID):
    return select(func.count()).select_from(Follow).where(column == user_id).scalar_subquery()


def _is_following(follower_id: uuid.UUID, followee_id: uuid.UUID):
    return exists(
        select(Follow.follower_id).where(
            Follow.follower_id == follower_id,
            Follow.followee_id == followee_id,
        )
    )


def get_follow_state(db: Session, follower_id: uuid.UUID, followee_id: uuid.UUID):
    """One statement gives all response fields the same database snapshot."""
    return (
        db.execute(
            select(
                _count_follows(Follow.follower_id, follower_id).label("follower_following_count"),
                _count_follows(Follow.followee_id, followee_id).label("followee_follower_count"),
                _is_following(follower_id, followee_id).label("followed_by_me"),
            )
        )
        .mappings()
        .one()
    )


def get_follow_stats(db: Session, user_id: uuid.UUID, viewer_id: uuid.UUID | None):
    followed = _is_following(viewer_id, user_id) if viewer_id and viewer_id != user_id else false()
    return (
        db.execute(
            select(
                _count_follows(Follow.followee_id, user_id).label("follower_count"),
                _count_follows(Follow.follower_id, user_id).label("following_count"),
                followed.label("followed_by_me"),
            )
        )
        .mappings()
        .one()
    )


def get_followed_ids(
    db: Session, viewer_id: uuid.UUID, user_ids: list[uuid.UUID]
) -> set[uuid.UUID]:
    if not user_ids:
        return set()
    return set(
        db.scalars(
            select(Follow.followee_id).where(
                Follow.follower_id == viewer_id,
                Follow.followee_id.in_(user_ids),
            )
        )
    )


def get_following_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(
            select(Follow.followee_id)
            .where(Follow.follower_id == user_id)
            .order_by(Follow.created_at.desc(), Follow.followee_id.desc())
        )
    )


def get_follower_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    """Return all follower user IDs of `user_id` for feed cache invalidation."""
    return list(db.scalars(select(Follow.follower_id).where(Follow.followee_id == user_id)).all())


def get_community_member_ids(db: Session, community_id: uuid.UUID) -> list[uuid.UUID]:
    """Return all member IDs of a community for feed cache invalidation."""
    stmt = select(_memberships_table.c.user_id).where(
        _memberships_table.c.community_id == community_id
    )
    return list(db.scalars(stmt).all())


def get_co_member_ids(db: Session, author_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the members of every community `author_id` has posted in."""
    posted_in = select(Post.community_id).where(
        Post.author_id == author_id, Post.community_id.is_not(None)
    )
    stmt = (
        select(_memberships_table.c.user_id)
        .where(_memberships_table.c.community_id.in_(posted_in))
        .distinct()
    )
    return list(db.scalars(stmt).all())


def count_followed_by_users(
    db: Session,
    follower_ids: Sequence[uuid.UUID],
    exclude_user_ids: Sequence[uuid.UUID] = (),
) -> dict[uuid.UUID, int]:
    """Return ``{candidate_id: count_of_follower_ids_following_candidate}``."""
    if not follower_ids:
        return {}
    stmt = select(Follow.followee_id, func.count().label("cnt")).where(
        Follow.follower_id.in_(follower_ids)
    )
    if exclude_user_ids:
        stmt = stmt.where(Follow.followee_id.notin_(exclude_user_ids))
    stmt = stmt.group_by(Follow.followee_id)
    return {row.followee_id: int(row.cnt) for row in db.execute(stmt).all()}


def get_follower_counts(
    db: Session,
    user_ids: Sequence[uuid.UUID],
) -> dict[uuid.UUID, int]:
    """Return ``{user_id: total_follower_count}`` for the requested users (omitting zeros)."""
    if not user_ids:
        return {}
    rows = db.execute(
        select(Follow.followee_id, func.count().label("cnt"))
        .where(Follow.followee_id.in_(user_ids))
        .group_by(Follow.followee_id)
    ).all()
    return {row.followee_id: int(row.cnt) for row in rows}


def list_most_followed_user_ids(
    db: Session,
    *,
    exclude_user_ids: Sequence[uuid.UUID] = (),
    limit: int,
) -> list[uuid.UUID]:
    """Return up to ``limit`` followee IDs ordered by follower count desc, user ID asc."""
    if limit <= 0:
        return []
    stmt = select(Follow.followee_id)
    if exclude_user_ids:
        stmt = stmt.where(Follow.followee_id.notin_(exclude_user_ids))
    stmt = (
        stmt.group_by(Follow.followee_id)
        .order_by(func.count().desc(), Follow.followee_id.asc())
        .limit(limit)
    )
    return list(db.scalars(stmt).all())


def list_follow_relations(
    db: Session,
    user_id: uuid.UUID,
    kind: RelationList,
    cursor: KeysetCursor | None,
    limit: int,
):
    other_id = Follow.follower_id if kind == "followers" else Follow.followee_id
    target = Follow.followee_id if kind == "followers" else Follow.follower_id
    statement = select(Follow.created_at, other_id.label("user_id")).where(target == user_id)
    if cursor is not None:
        statement = statement.where(
            tuple_(Follow.created_at, other_id) < tuple_(cursor.created_at, cursor.id)
        )
    return db.execute(
        statement.order_by(Follow.created_at.desc(), other_id.desc()).limit(limit + 1)
    ).all()


def delete_user_media(db: Session, user_id: uuid.UUID) -> list[str]:
    """Delete media owned by `user_id` or attached to their posts; return the MinIO object keys.

    Community covers stay: they belong to the community, which outlives its uploader. One
    statement deletes and reports, so an upload that becomes a cover meanwhile is either
    deleted or kept as a whole, never left as a row without its object.
    """
    user_posts = select(Post.id).where(Post.author_id == user_id)
    stmt = (
        delete(Media)
        .where(
            Media.community_id.is_(None),
            or_(Media.owner_id == user_id, Media.post_id.in_(user_posts)),
        )
        .returning(Media.object_key, Media.preview_key)
        .execution_options(synchronize_session=False)
    )
    return [key for row in db.execute(stmt) for key in row if key]


def comment_has_replies(db: Session, comment_id: uuid.UUID) -> bool:
    """Return True if any child comment references `comment_id` as its parent."""
    return bool(db.scalar(select(exists().where(Comment.parent_id == comment_id))))


def delete_or_anonymize_comment(
    db: Session,
    comment: Comment,
    deleted_at: datetime,
) -> bool:
    """Apply FR-20: delete a leaf comment (True) or convert to a `[deleted]` placeholder."""
    if comment_has_replies(db, comment.id):
        comment.author_id = None
        comment.body = None
        comment.deleted_at = deleted_at
        db.flush()
        return False
    db.delete(comment)
    db.flush()
    return True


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


# --- Likes (FR-17) ------------------------------------------------------------


def insert_like(db: Session, post_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """The composite key arbitrates concurrent likes; only the inserter returns True."""
    statement = (
        insert(PostLike)
        .values(post_id=post_id, user_id=user_id)
        .on_conflict_do_nothing(index_elements=[PostLike.post_id, PostLike.user_id])
        .returning(PostLike.post_id)
    )
    return db.scalar(statement) is not None


def delete_like(db: Session, post_id: uuid.UUID, user_id: uuid.UUID) -> None:
    db.execute(delete(PostLike).where(PostLike.post_id == post_id, PostLike.user_id == user_id))


def get_like_state(db: Session, post_id: uuid.UUID, user_id: uuid.UUID):
    """One statement gives like_count and liked_by_me the same database snapshot."""
    like_count = (
        select(func.count())
        .select_from(PostLike)
        .where(PostLike.post_id == post_id)
        .scalar_subquery()
    )
    liked = exists(
        select(PostLike.post_id).where(
            PostLike.post_id == post_id,
            PostLike.user_id == user_id,
        )
    )
    return (
        db.execute(select(like_count.label("like_count"), liked.label("liked_by_me")))
        .mappings()
        .one()
    )


# --- Comments (FR-18, FR-19, FR-20) -------------------------------------------


def create_comment(
    db: Session,
    *,
    post_id: uuid.UUID,
    author_id: uuid.UUID,
    parent_id: uuid.UUID | None,
    body: str,
) -> Comment:
    """Insert and flush a new comment row."""
    comment = Comment(post_id=post_id, author_id=author_id, parent_id=parent_id, body=body)
    db.add(comment)
    db.flush()
    return comment


def get_comment(db: Session, comment_id: uuid.UUID) -> Comment | None:
    return db.scalar(select(Comment).where(Comment.id == comment_id))


def lock_comment(db: Session, comment_id: uuid.UUID) -> Comment | None:
    """Lock a comment row (FOR UPDATE) so a reply and a delete cannot race it."""
    return db.scalar(
        select(Comment)
        .where(Comment.id == comment_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def _reply_count_label():
    child = aliased(Comment)
    return (
        select(func.count())
        .select_from(child)
        .where(child.parent_id == Comment.id)
        .scalar_subquery()
        .label("reply_count")
    )


def list_root_comments(
    db: Session,
    post_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
):
    """Root comments of a post, newest first, with each comment's live reply count."""
    stmt = select(Comment, _reply_count_label()).where(
        Comment.post_id == post_id, Comment.parent_id.is_(None)
    )
    if cursor is not None:
        stmt = stmt.where(
            tuple_(Comment.created_at, Comment.id) < tuple_(cursor.created_at, cursor.id)
        )
    stmt = stmt.order_by(Comment.created_at.desc(), Comment.id.desc()).limit(limit + 1)
    return db.execute(stmt).all()


def list_comment_replies(
    db: Session,
    parent_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
):
    """Direct replies of a comment, oldest first (forward cursor over created_at, id)."""
    stmt = select(Comment, _reply_count_label()).where(Comment.parent_id == parent_id)
    if cursor is not None:
        stmt = stmt.where(
            tuple_(Comment.created_at, Comment.id) > tuple_(cursor.created_at, cursor.id)
        )
    stmt = stmt.order_by(Comment.created_at.asc(), Comment.id.asc()).limit(limit + 1)
    return db.execute(stmt).all()


def get_comment_reply_count(db: Session, comment_id: uuid.UUID) -> int:
    child = aliased(Comment)
    return int(
        db.scalar(select(func.count()).select_from(child).where(child.parent_id == comment_id)) or 0
    )
