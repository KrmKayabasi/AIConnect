"""Business rules and transaction boundaries for the post module."""

import logging
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.config import get_settings
from app.core.errors import NotFoundError, ServiceUnavailableError, validation_error
from app.core.pagination import CursorPage, decode_cursor, encode_cursor
from app.core.sanitize import clean_plain_text
from app.modules.account import service as account_service
from app.modules.account.authorization import ensure_author
from app.modules.account.schemas import UserResponse

from . import repository
from .models import Media, MediaKind, Post
from .schemas import (
    FollowResponse,
    FollowStats,
    MediaResponse,
    PostCreate,
    PostResponse,
    PostUpdate,
    RelationList,
    UserSummary,
)

logger = logging.getLogger("app.modules.post")


def _to_media_response(media: Media) -> MediaResponse:
    return MediaResponse(
        id=media.id,
        kind=media.kind.value,
        content_type=media.content_type,
        size_bytes=media.size_bytes,
        url=storage.presigned_get_url(media.object_key),
    )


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


def _hydrate_posts(
    db: Session,
    posts: list[Post],
    *,
    viewer_id: uuid.UUID,
) -> list[PostResponse]:
    """Build PostResponse objects in batch using public user summaries and engagement counts."""
    if not posts:
        return []
    users = build_user_summaries(db, viewer_id, (post.author_id for post in posts))
    post_ids = [post.id for post in posts]
    try:
        like_counts, comment_counts, liked_ids = repository.get_post_engagement(
            db, post_ids, viewer_id
        )
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    responses: list[PostResponse] = []
    for post in posts:
        author_summary = users.get(post.author_id)
        if author_summary is None:
            continue
        ordered_media = sorted(
            post.media,
            key=lambda item: item.position if item.position is not None else 0,
        )
        media_items = [_to_media_response(item) for item in ordered_media]
        responses.append(
            PostResponse(
                id=post.id,
                author=author_summary,
                body=post.body,
                media=media_items,
                created_at=post.created_at,
                edited_at=post.edited_at,
                community_id=post.community_id,
                ai_assisted=post.ai_assisted,
                like_count=like_counts.get(post.id, 0),
                comment_count=comment_counts.get(post.id, 0),
                liked_by_me=post.id in liked_ids,
            )
        )
    return responses


def create_post(
    db: Session,
    *,
    author: UserResponse,
    data: PostCreate,
) -> PostResponse:
    """Validate text and attachments, attach media atomically, and create a post (FR-11)."""
    # WBS-8.1 will implement community membership checks and community post creation.
    if "community_id" in data.model_fields_set and data.community_id is not None:
        raise validation_error("community_id", "Community posts are not available yet.")

    # WBS-10.3 will implement AI suggestion provenance claiming on post creation.
    if "ai_suggestion_id" in data.model_fields_set and data.ai_suggestion_id is not None:
        raise validation_error("ai_suggestion_id", "AI suggestions are not available yet.")

    settings = get_settings()
    cleaned_body: str | None = None
    if data.body is not None:
        if len(data.body) > settings.POST_MAX_LENGTH * 10:
            raise validation_error(
                "body",
                f"Post body must be at most {settings.POST_MAX_LENGTH} characters.",
            )
        sanitized = clean_plain_text(data.body)
        if len(sanitized) > settings.POST_MAX_LENGTH:
            raise validation_error(
                "body",
                f"Post body must be at most {settings.POST_MAX_LENGTH} characters.",
            )
        if sanitized:
            cleaned_body = sanitized

    media_ids = list(data.media_ids)
    if cleaned_body is None and not media_ids:
        raise validation_error(
            "body",
            "A post must include non-blank text or at least one media attachment.",
        )

    if len(set(media_ids)) != len(media_ids):
        raise validation_error("media_ids", "Duplicate media IDs are not allowed.")

    if len(media_ids) > settings.POST_MAX_IMAGES:
        raise validation_error(
            "media_ids",
            f"A post may attach at most {settings.POST_MAX_IMAGES} images.",
        )

    try:
        ordered_media: list[Media] = []
        if media_ids:
            locked_media = repository.get_media_for_update(db, media_ids)
            for media_id in media_ids:
                media_row = locked_media.get(media_id)
                if media_row is None or media_row.owner_id != author.id:
                    raise validation_error(
                        "media_ids",
                        "Every media attachment must exist and belong to the post author.",
                    )
                if media_row.post_id is not None:
                    raise validation_error(
                        "media_ids",
                        "One or more media attachments are already attached to a post.",
                    )
                ordered_media.append(media_row)

            kinds = {item.kind for item in ordered_media}
            if MediaKind.VIDEO in kinds and len(ordered_media) > 1:
                raise validation_error(
                    "media_ids",
                    "Attachments must be either images or a single video, never mixed.",
                )

        post = repository.create_post(db, author_id=author.id, body=cleaned_body)
        for position, media_row in enumerate(ordered_media):
            media_row.post_id = post.id
            media_row.position = position
        if ordered_media:
            db.flush()

        media_responses = [_to_media_response(item) for item in ordered_media]
        db.commit()
        db.refresh(post)
    except ServiceUnavailableError:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "pgcode", None) == "23503":
            raise NotFoundError("User not found.") from None
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    summaries = build_user_summaries(db, author.id, [author.id])
    author_summary = summaries.get(author.id)
    if author_summary is None:
        raise NotFoundError("User not found.")

    return PostResponse(
        id=post.id,
        author=author_summary,
        body=post.body,
        media=media_responses,
        created_at=post.created_at,
        edited_at=post.edited_at,
        community_id=post.community_id,
        ai_assisted=post.ai_assisted,
        like_count=0,
        comment_count=0,
        liked_by_me=False,
    )


def get_post(
    db: Session,
    *,
    post_id: uuid.UUID,
    viewer_id: uuid.UUID,
) -> PostResponse:
    """Return a single visible post by ID (FR-12)."""
    try:
        post = repository.get_visible_post(db, post_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")
    hydrated = _hydrate_posts(db, [post], viewer_id=viewer_id)
    if not hydrated:
        raise NotFoundError("Post not found.")
    return hydrated[0]


def update_post(
    db: Session,
    *,
    post_id: uuid.UUID,
    editor: UserResponse,
    data: PostUpdate,
) -> PostResponse:
    """Update a post's text after checking visibility and authorship (FR-08, FR-13)."""
    try:
        post = repository.get_visible_post(db, post_id, for_update=True)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")

    ensure_author(post.author_id, editor)

    if not data.model_fields_set:
        raise validation_error("body", "At least one field must be provided.")

    # WBS-10.3 will implement AI suggestion provenance claiming on post edit.
    if "ai_suggestion_id" in data.model_fields_set and data.ai_suggestion_id is not None:
        raise validation_error("ai_suggestion_id", "AI suggestions are not available yet.")

    if "body" in data.model_fields_set:
        if data.body is None:
            raise validation_error("body", "Post body cannot be null.")
        settings = get_settings()
        if len(data.body) > settings.POST_MAX_LENGTH * 10:
            raise validation_error(
                "body",
                f"Post body must be at most {settings.POST_MAX_LENGTH} characters.",
            )
        sanitized = clean_plain_text(data.body)
        if len(sanitized) > settings.POST_MAX_LENGTH:
            raise validation_error(
                "body",
                f"Post body must be at most {settings.POST_MAX_LENGTH} characters.",
            )
        new_body: str | None = sanitized if sanitized else None
        if new_body is None and not post.media:
            raise validation_error(
                "body",
                "Post body cannot be empty when the post has no media attachments.",
            )
        if new_body != post.body:
            post.body = new_body
            post.edited_at = datetime.now(UTC)

    try:
        db.commit()
        db.refresh(post)
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    hydrated = _hydrate_posts(db, [post], viewer_id=editor.id)
    if not hydrated:
        raise NotFoundError("Post not found.")
    return hydrated[0]


def delete_post(
    db: Session,
    *,
    post_id: uuid.UUID,
    actor: UserResponse,
) -> None:
    """Delete a post after checking visibility (404) and authorship (403), then remove objects."""
    try:
        post = repository.get_visible_post(db, post_id, for_update=True)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")

    ensure_author(post.author_id, actor)

    object_keys = [item.object_key for item in post.media]
    try:
        repository.delete_post(db, post)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    if object_keys:
        try:
            storage.delete_objects(object_keys)
        except Exception:
            logger.warning(
                "Failed to delete media objects from storage after deleting post %s; keys=%s",
                post_id,
                object_keys,
                exc_info=True,
            )


def list_user_posts(
    db: Session,
    *,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[PostResponse]:
    """List a user's visible posts newest first with keyset cursor pagination (FR-05, FR-12)."""
    _require_follow_target(db, user_id)
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = f"user_posts:{user_id}"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_user_posts(
            db,
            author_id=user_id,
            cursor=marker,
            limit=limit,
        )
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    items = _hydrate_posts(db, page, viewer_id=viewer_id)
    return CursorPage(items=items, next_cursor=next_cursor)


def set_follow(
    db: Session, *, follower_id: uuid.UUID, followee_id: uuid.UUID, follow: bool
) -> tuple[FollowResponse, bool]:
    """Change only the caller's relation; service owns the transaction and idempotency."""
    _require_follow_target(db, followee_id)
    if follow and follower_id == followee_id:
        raise validation_error("user_id", "You cannot follow yourself.")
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
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = f"{kind}:{user_id}"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_follow_relations(db, user_id, kind, marker, limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    page = rows[:limit]
    users = build_user_summaries(db, viewer_id, (row.user_id for row in page))
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].user_id) if len(rows) > limit else None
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
