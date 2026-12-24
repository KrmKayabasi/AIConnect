"""Business rules and transaction boundaries for the post module."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterable, Iterator
from datetime import UTC, datetime

from redis import Redis
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.config import get_settings
from app.core.errors import (
    AppException,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
    validation_error,
)
from app.core.outbox import record_event
from app.core.pagination import CursorPage, decode_cursor, encode_cursor, iterate_by_id
from app.core.sanitize import clean_plain_text
from app.modules.account import service as account_service
from app.modules.account.authorization import ensure_author
from app.modules.account.schemas import UserResponse

from . import cache, repository, schemas
from .models import Comment, Media, MediaKind, Post

logger = logging.getLogger("app.modules.post")


def _community():
    """Community's public API, imported on use.

    Community's schemas build on Post's, and Post's schemas import Account, which imports
    this module; a module-level import would close that cycle.
    """
    from app.modules import community

    return community


def _ai_service():
    """ai_assistant's public service, imported on use.

    ai_assistant.service imports this module's public API at module load, so a module-level
    import here would close an import cycle; defer it to call time.
    """
    from app.modules.ai_assistant import service as ai_service

    return ai_service


def _to_media_response(media: Media) -> schemas.MediaResponse:
    return schemas.MediaResponse(
        id=media.id,
        kind=media.kind.value,
        content_type=media.content_type,
        size_bytes=media.size_bytes,
        url=storage.presigned_get_url(media.object_key),
    )


def _sanitize_post_body(raw_body: str, max_length: int) -> str | None:
    """Enforce pre/post-sanitization length limits and normalize blank text to None."""
    if len(raw_body) > max_length * 10:
        raise validation_error(
            "body",
            f"Post body must be at most {max_length} characters.",
        )
    sanitized = clean_plain_text(raw_body)
    if len(sanitized) > max_length:
        raise validation_error(
            "body",
            f"Post body must be at most {max_length} characters.",
        )
    return sanitized or None


def follow_stats(
    db: Session,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID | None = None,
) -> schemas.FollowStats:
    """Return follow counts and whether `viewer_id` follows `user_id`."""
    try:
        return schemas.FollowStats(**repository.get_follow_stats(db, user_id, viewer_id))
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def build_user_summaries(
    db: Session, viewer_id: uuid.UUID | None, user_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, schemas.UserSummary]:
    """Bulk, ordered ID-to-summary map; omit deleted users and deduplicate input IDs.

    A signed-out viewer (`None`) follows nobody.
    """
    ids = list(dict.fromkeys(user_ids))
    if not ids:
        return {}
    users = account_service.get_public_users(db, ids)
    try:
        followed = repository.get_followed_ids(db, viewer_id, list(users)) if viewer_id else set()
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None
    return {
        user_id: schemas.UserSummary(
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


def second_degree_follow_counts(
    db: Session,
    *,
    follower_ids: Iterable[uuid.UUID],
    exclude_user_ids: Iterable[uuid.UUID] = (),
) -> dict[uuid.UUID, int]:
    """Return ``{candidate_id: count}`` of users in ``follower_ids`` who follow the candidate."""
    followers = list(dict.fromkeys(follower_ids))
    if not followers:
        return {}
    excluded = list(dict.fromkeys(exclude_user_ids))
    try:
        return repository.count_followed_by_users(db, followers, excluded)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def follower_counts(
    db: Session,
    user_ids: Iterable[uuid.UUID],
) -> dict[uuid.UUID, int]:
    """Return total follower counts keyed by user ID (entries with zero followers omitted)."""
    unique_ids = list(dict.fromkeys(user_ids))
    if not unique_ids:
        return {}
    try:
        return repository.get_follower_counts(db, unique_ids)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def most_followed_user_ids(
    db: Session,
    *,
    exclude_user_ids: Iterable[uuid.UUID] = (),
    limit: int,
) -> list[uuid.UUID]:
    """Return up to ``limit`` user IDs ordered by follower count desc, then user ID asc."""
    if limit <= 0:
        return []
    excluded = list(dict.fromkeys(exclude_user_ids))
    try:
        return repository.list_most_followed_user_ids(db, exclude_user_ids=excluded, limit=limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Follow service is unavailable. Try again later.") from None


def _require_follow_target(db: Session, user_id: uuid.UUID) -> None:
    if user_id not in account_service.get_public_users(db, [user_id]):
        raise NotFoundError("User not found.")


def _post_communities(db: Session, posts: Iterable[Post]) -> dict[uuid.UUID, schemas.PostCommunity]:
    """The approved communities the given posts belong to, by community ID."""
    ids = {post.community_id for post in posts if post.community_id is not None}
    if not ids:
        return {}
    names = _community().approved_names(db, ids)
    return {key: schemas.PostCommunity(id=key, name=name) for key, name in names.items()}


def _hydrate_posts(
    db: Session,
    posts: list[Post],
    *,
    viewer_id: uuid.UUID | None,
) -> list[schemas.PostResponse]:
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

    communities = _post_communities(db, posts)
    responses: list[schemas.PostResponse] = []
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
            schemas.PostResponse(
                id=post.id,
                author=author_summary,
                body=post.body,
                media=media_items,
                created_at=post.created_at,
                edited_at=post.edited_at,
                community_id=post.community_id,
                community=communities.get(post.community_id) if post.community_id else None,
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
    data: schemas.PostCreate,
) -> schemas.PostResponse:
    """Validate text and attachments, attach media atomically, and create a post (FR-11).

    A community post needs an approved community (404) and a member of it (403, FR-48);
    the text and media rules are the same as for a home post.
    """
    community_id = data.community_id
    if community_id is not None:
        if not _community().is_available(db, community_id):
            raise NotFoundError("Community not found.")
        _community().ensure_member(db, community_id, author.id)

    suggestion_id = data.ai_suggestion_id if "ai_suggestion_id" in data.model_fields_set else None
    if suggestion_id is not None:
        # Validate (and lock) the suggestion before any post is written, so an invalid one
        # (422/409) never leaves a dangling post. The lock is held until this write commits.
        _ai_service().use_suggestion(db, user_id=author.id, suggestion_id=suggestion_id)

    settings = get_settings()
    cleaned_body = (
        _sanitize_post_body(data.body, settings.POST_MAX_LENGTH) if data.body is not None else None
    )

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
            f"A post may attach at most {settings.POST_MAX_IMAGES} files.",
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
                if media_row.in_use:
                    raise validation_error(
                        "media_ids",
                        "One or more media attachments are already in use.",
                    )
                ordered_media.append(media_row)

            # Images and a video may share a post (FR-11); only one video per post.
            if sum(item.kind == MediaKind.VIDEO for item in ordered_media) > 1:
                raise validation_error("media_ids", "A post may attach at most one video.")

        post = repository.create_post(
            db, author_id=author.id, body=cleaned_body, community_id=community_id
        )
        for position, media_row in enumerate(ordered_media):
            media_row.post_id = post.id
            media_row.position = position
        if ordered_media:
            db.flush()

        if suggestion_id is not None:
            # The Post write is the only step that turns a suggestion into content (FR-68).
            # The suggestion was already validated and locked above; claim it single-use now
            # that the post exists, so provenance and the post commit together (NFR-26).
            _ai_service().use_suggestion(
                db,
                user_id=author.id,
                suggestion_id=suggestion_id,
                resulting_post_id=post.id,
            )
            post.ai_assisted = True
            db.flush()

        media_responses = [_to_media_response(item) for item in ordered_media]
        _schedule_feeds_showing(db, post)
        record_event(db, event_type="post.created", entity_type="post", entity_id=post.id)
        db.commit()
        db.refresh(post)
    except ServiceUnavailableError:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "pgcode", None) == "23503":
            # The author's account or the community was deleted meanwhile.
            raise NotFoundError(
                "Community not found." if community_id else "User not found."
            ) from None
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    summaries = build_user_summaries(db, author.id, [author.id])
    author_summary = summaries.get(author.id)
    if author_summary is None:
        raise NotFoundError("User not found.")

    return schemas.PostResponse(
        id=post.id,
        author=author_summary,
        body=post.body,
        media=media_responses,
        created_at=post.created_at,
        edited_at=post.edited_at,
        community_id=post.community_id,
        community=_post_communities(db, [post]).get(community_id) if community_id else None,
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
) -> schemas.PostResponse:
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
    data: schemas.PostUpdate,
) -> schemas.PostResponse:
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

    suggestion_id = data.ai_suggestion_id if "ai_suggestion_id" in data.model_fields_set else None
    has_body = "body" in data.model_fields_set

    # Provenance-only edits (FR-68) are allowed; supplying neither is not.
    if not has_body and suggestion_id is None:
        raise validation_error("body", "At least one field must be provided.")

    if suggestion_id is not None:
        # Validate (and lock) the suggestion before mutating the post, so a rejection
        # (422/409) leaves the post unchanged. An edit suggestion bound to a source post may
        # be published only by editing that same post; the AI service enforces the binding.
        _ai_service().use_suggestion(
            db, user_id=editor.id, suggestion_id=suggestion_id, patched_post_id=post.id
        )

    if has_body:
        if data.body is None:
            raise validation_error("body", "Post body cannot be null.")
        new_body = _sanitize_post_body(data.body, get_settings().POST_MAX_LENGTH)
        if new_body is None and not post.media:
            raise validation_error(
                "body",
                "Post body cannot be empty when the post has no media attachments.",
            )
        if new_body != post.body:
            post.body = new_body
            post.edited_at = datetime.now(UTC)

    try:
        if suggestion_id is not None:
            # Claim the (already validated and locked) suggestion single-use now, so the
            # provenance and the edit commit together (NFR-26).
            _ai_service().use_suggestion(
                db,
                user_id=editor.id,
                suggestion_id=suggestion_id,
                resulting_post_id=post.id,
                patched_post_id=post.id,
            )
            post.ai_assisted = True
        record_event(db, event_type="post.updated", entity_type="post", entity_id=post.id)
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
    """Delete a post after checking visibility (404) and permission (403), then remove objects.

    The author may delete their post. A community admin of the post's community may delete
    any post in it (FR-85); a platform administrator gains nothing from the platform role.
    """
    try:
        post = repository.get_visible_post(db, post_id, for_update=True)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")

    if post.community_id is None:
        ensure_author(post.author_id, actor)
    elif post.author_id != actor.id and (
        _community().get_member_role(db, post.community_id, actor.id) != "admin"
    ):
        raise ForbiddenError(
            "Only the author or a community admin of this community may delete this post."
        )

    object_keys = [item.object_key for item in post.media]
    deleted_post_id = post.id
    try:
        _schedule_feeds_showing(db, post)
        repository.delete_post(db, post)
        record_event(db, event_type="post.deleted", entity_type="post", entity_id=deleted_post_id)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    delete_media_objects(object_keys, context=f"deleting post {post_id}")


def _schedule_feeds_showing(db: Session, post: Post) -> None:
    """Refresh, once `db` commits, every cached Following feed that shows `post` (FR-21).

    A community post is in its members' feeds; any other post is in the author's feed and
    their followers'.
    """
    if post.community_id is not None:
        schedule_community_feed_refresh(db, post.community_id)
    else:
        follower_ids = repository.get_follower_ids(db, post.author_id)
        cache.schedule_feed_invalidation(db, [post.author_id, *follower_ids])


def schedule_feed_refresh(db: Session, user_ids: Iterable[uuid.UUID]) -> None:
    """Refresh these users' cached Following feeds once `db` commits (join, leave, removal)."""
    cache.schedule_feed_invalidation(db, user_ids)


def schedule_community_feed_refresh(db: Session, community_id: uuid.UUID) -> None:
    """Refresh the cached Following feed of every member once `db` commits.

    Call it before the memberships are deleted. Database errors reach the caller.
    """
    cache.schedule_feed_invalidation(db, repository.get_community_member_ids(db, community_id))


def list_feed(
    db: Session,
    *,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
    redis: Redis | None = None,
) -> CursorPage[schemas.PostResponse]:
    """List the caller's Following feed newest first with keyset cursor pagination (FR-21).

    It holds the caller's and their followees' posts outside communities, and all posts of
    the communities the caller has joined.

    Reads ordered `(id, created_at)` keys from the Redis feed cache (`feed:v1:{viewer_id}`)
    when the page lies inside `FEED_CACHE_SIZE`, falling back to `repository.list_feed_post_ids`
    otherwise, then loads posts via `repository.get_posts_by_ids` and hydrates them through
    `_hydrate_posts` so counts, `liked_by_me`, and presigned URLs stay fresh on every request.
    """
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = f"feed:{viewer_id}"
    marker = decode_cursor(cursor, scope)
    try:
        page_keys, has_more = cache.get_feed_page_keys(
            db,
            viewer_id,
            marker,
            limit,
            redis=redis,
        )
        posts = repository.get_posts_by_ids(db, [post_id for post_id, _ in page_keys])
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    next_cursor = (
        encode_cursor(scope, page_keys[-1][1], page_keys[-1][0]) if has_more and page_keys else None
    )
    items = _hydrate_posts(db, posts, viewer_id=viewer_id)
    return CursorPage(items=items, next_cursor=next_cursor)


def list_latest(
    db: Session,
    *,
    viewer_id: uuid.UUID | None,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.PostResponse]:
    """List everyone's visible posts newest first, community posts included (FR-88).

    Open to signed-out visitors: with no viewer, `liked_by_me` and `followed_by_me` are false.
    """
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = "latest"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_latest_posts(db, cursor=marker, limit=limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    return CursorPage(items=_hydrate_posts(db, page, viewer_id=viewer_id), next_cursor=next_cursor)


def list_user_posts(
    db: Session,
    *,
    user_id: uuid.UUID,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.PostResponse]:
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


def list_community_posts(
    db: Session,
    *,
    community_id: uuid.UUID,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.PostResponse]:
    """An approved community's posts newest first, for every signed-in member (FR-46)."""
    if not _community().is_available(db, community_id):
        raise NotFoundError("Community not found.")
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = f"community_posts:{community_id}"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_community_posts(
            db, community_id=community_id, cursor=marker, limit=limit
        )
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    return CursorPage(items=_hydrate_posts(db, page, viewer_id=viewer_id), next_cursor=next_cursor)


def community_media_keys(db: Session, community_id: uuid.UUID) -> list[str]:
    """MinIO keys of a community's cover and its posts' media, read before it is deleted.

    Never commits; the caller deletes the objects after its own commit (FR-87).
    """
    try:
        return repository.get_community_media_object_keys(db, community_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None


def delete_media_objects(object_keys: list[str], *, context: str) -> None:
    """Best-effort removal of stored objects after a commit; a failure is only logged."""
    if not object_keys:
        return
    try:
        storage.delete_objects(object_keys)
    except Exception:
        logger.warning(
            "Failed to delete media objects from storage after %s; keys=%s",
            context,
            object_keys,
            exc_info=True,
        )


def set_follow(
    db: Session, *, follower_id: uuid.UUID, followee_id: uuid.UUID, follow: bool
) -> tuple[schemas.FollowResponse, bool]:
    """Change only the caller's relation; service owns the transaction and idempotency."""
    _require_follow_target(db, followee_id)
    if follow and follower_id == followee_id:
        raise validation_error("user_id", "You cannot follow yourself.")
    try:
        inserted = repository.insert_follow(db, follower_id, followee_id) if follow else False
        if not follow:
            repository.delete_follow(db, follower_id, followee_id)
        result = schemas.FollowResponse(
            follower_id=follower_id,
            followee_id=followee_id,
            **repository.get_follow_state(db, follower_id, followee_id),
        )
        cache.schedule_feed_invalidation(db, [follower_id])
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
    kind: schemas.RelationList,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.UserSummary]:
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

    Deletes the user's media rows, except community covers, which stay with the community.
    Applies the `[deleted]` placeholder rule to comments with replies and deletes leaf
    comments before the caller deletes the `users` row (preserving `live_has_author`).
    Schedules after-commit feed cache invalidation for everyone whose feed shows the user's
    posts: the user, their followers and the members of the communities they posted in.
    Does not commit; the caller owns the enclosing database transaction.
    """
    db.flush()
    follower_ids = repository.get_follower_ids(db, user_id)
    co_member_ids = repository.get_co_member_ids(db, user_id)
    cache.schedule_feed_invalidation(db, [user_id, *follower_ids, *co_member_ids])
    object_keys = repository.delete_user_media(db, user_id)
    repository.delete_user_leaf_comments(db, user_id)
    repository.anonymize_user_comments(db, user_id, datetime.now(UTC))
    return object_keys


# --- Search documents (WBS-9.1) ----------------------------------------------


def _search_document(post: Post) -> schemas.PostSearchDocument:
    return schemas.PostSearchDocument(
        id=post.id,
        author_id=post.author_id,
        community_id=post.community_id,
        body=post.body,
        created_at=post.created_at,
    )


def get_search_document(db: Session, post_id: uuid.UUID) -> schemas.PostSearchDocument | None:
    """The search document of a visible post; None when it is missing or hidden.

    A post outside communities and a post of an approved community are visible; a post of
    an archived community is hidden (FR-50). Database errors reach the caller unchanged,
    so the search indexer can retry them.
    """
    post = repository.get_visible_post(db, post_id)
    return None if post is None else _search_document(post)


def get_search_documents(
    db: Session, post_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, schemas.PostSearchDocument]:
    """Search documents of the visible posts among `post_ids` in one query (search results).

    A missing or hidden post is left out of the map. Database errors reach the caller.
    """
    posts = repository.visible_posts_by_ids(db, list(dict.fromkeys(post_ids)))
    return {post.id: _search_document(post) for post in posts}


def iter_search_documents(
    db: Session, *, batch_size: int = 500
) -> Iterator[schemas.PostSearchDocument]:
    """Every visible post as a search document, read in id-ordered batches (reindex)."""
    for post in iterate_by_id(
        lambda after, limit: repository.visible_posts_after(db, after, limit),
        id_of=lambda row: row.id,
        batch_size=batch_size,
    ):
        yield _search_document(post)


# --- Likes (FR-17) ------------------------------------------------------------


def set_like(
    db: Session, *, post_id: uuid.UUID, user_id: uuid.UUID, like: bool
) -> tuple[schemas.LikeResponse, bool]:
    """Change only the caller's like; visibility (404) is checked before the write."""
    try:
        post = repository.get_visible_post(db, post_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")
    try:
        inserted = repository.insert_like(db, post_id, user_id) if like else False
        if not like:
            repository.delete_like(db, post_id, user_id)
        result = schemas.LikeResponse(
            post_id=post_id, **repository.get_like_state(db, post_id, user_id)
        )
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    return result, inserted


# --- Comments (FR-18, FR-19, FR-20) -------------------------------------------


def _require_visible_post(db: Session, post_id: uuid.UUID) -> Post:
    """Resolve post visibility first: missing or archived-community posts are 404."""
    try:
        post = repository.get_visible_post(db, post_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if post is None:
        raise NotFoundError("Post not found.")
    return post


def _sanitize_comment_body(raw_body: str) -> str:
    """Sanitize a comment and require 1 - COMMENT_MAX_LENGTH characters afterwards."""
    max_length = get_settings().COMMENT_MAX_LENGTH
    message = f"A comment must be between 1 and {max_length} characters after sanitization."
    if len(raw_body) > max_length * 10:
        raise validation_error("body", message)
    cleaned = clean_plain_text(raw_body)
    if not 1 <= len(cleaned) <= max_length:
        raise validation_error("body", message)
    return cleaned


def _comment_response(
    comment: Comment,
    author: schemas.UserSummary | None,
    reply_count: int,
) -> schemas.CommentResponse:
    return schemas.CommentResponse(
        id=comment.id,
        parent_id=comment.parent_id,
        author=author,
        body=comment.body,
        created_at=comment.created_at,
        edited_at=comment.edited_at,
        deleted_at=comment.deleted_at,
        reply_count=reply_count,
    )


def _hydrate_comments(db: Session, viewer_id: uuid.UUID, rows) -> list[schemas.CommentResponse]:
    comments = [row[0] for row in rows]
    author_ids = [c.author_id for c in comments if c.author_id is not None]
    users = build_user_summaries(db, viewer_id, author_ids)
    return [
        _comment_response(
            c,
            users.get(c.author_id) if c.author_id is not None else None,
            int(row.reply_count),
        )
        for row, c in zip(rows, comments, strict=True)
    ]


def list_comments(
    db: Session,
    *,
    post_id: uuid.UUID,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.CommentResponse]:
    """Root comments of a post, newest first, keyset-paginated (FR-18)."""
    _require_visible_post(db, post_id)
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    scope = f"post_comments:{post_id}"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_root_comments(db, post_id, marker, limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1][0].created_at, page[-1][0].id) if len(rows) > limit else None
    )
    return CursorPage(items=_hydrate_comments(db, viewer_id, page), next_cursor=next_cursor)


def list_replies(
    db: Session,
    *,
    comment_id: uuid.UUID,
    viewer_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[schemas.CommentResponse]:
    """Direct replies of a comment, oldest first, forward keyset cursor (FR-18)."""
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")
    try:
        comment = repository.get_comment(db, comment_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if comment is None:
        raise NotFoundError("Comment not found.")
    _require_visible_post(db, comment.post_id)
    scope = f"comment_replies:{comment_id}"
    marker = decode_cursor(cursor, scope)
    try:
        rows = repository.list_comment_replies(db, comment_id, marker, limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1][0].created_at, page[-1][0].id) if len(rows) > limit else None
    )
    return CursorPage(items=_hydrate_comments(db, viewer_id, page), next_cursor=next_cursor)


def create_comment(
    db: Session,
    *,
    post_id: uuid.UUID,
    author: UserResponse,
    data: schemas.CommentCreate,
) -> schemas.CommentResponse:
    """Add a comment or a threaded reply after visibility and parent checks (FR-18)."""
    _require_visible_post(db, post_id)
    cleaned = _sanitize_comment_body(data.body)
    try:
        parent_id: uuid.UUID | None = None
        if data.parent_id is not None:
            parent = repository.lock_comment(db, data.parent_id)
            if parent is None or parent.post_id != post_id:
                raise validation_error("parent_id", "The parent comment must belong to this post.")
            if parent.deleted_at is not None:
                raise ConflictError("Cannot reply to a deleted comment.")
            parent_id = parent.id
        comment = repository.create_comment(
            db, post_id=post_id, author_id=author.id, parent_id=parent_id, body=cleaned
        )
        db.commit()
        db.refresh(comment)
    except AppException:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "pgcode", None) == "23503":
            raise NotFoundError("Post not found.") from None
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    author_summary = build_user_summaries(db, author.id, [author.id]).get(author.id)
    if author_summary is None:
        raise NotFoundError("User not found.")
    return _comment_response(comment, author_summary, 0)


def update_comment(
    db: Session,
    *,
    comment_id: uuid.UUID,
    editor: UserResponse,
    data: schemas.CommentUpdate,
) -> schemas.CommentResponse:
    """Edit a comment's text; `edited_at` is set only when the text really changes (FR-19)."""
    try:
        comment = repository.lock_comment(db, comment_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if comment is None:
        raise NotFoundError("Comment not found.")
    _require_visible_post(db, comment.post_id)
    if comment.deleted_at is not None:
        raise ConflictError("A deleted comment cannot be edited.")
    ensure_author(comment.author_id, editor)

    cleaned = _sanitize_comment_body(data.body)
    try:
        if cleaned != comment.body:
            comment.body = cleaned
            comment.edited_at = datetime.now(UTC)
        db.commit()
        db.refresh(comment)
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None

    reply_count = repository.get_comment_reply_count(db, comment.id)
    author_summary = build_user_summaries(db, editor.id, [comment.author_id]).get(comment.author_id)
    return _comment_response(comment, author_summary, reply_count)


def delete_comment(
    db: Session,
    *,
    comment_id: uuid.UUID,
    actor: UserResponse,
) -> None:
    """Delete a leaf comment or convert one with replies to `[deleted]` (FR-20)."""
    try:
        comment = repository.lock_comment(db, comment_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None
    if comment is None:
        raise NotFoundError("Comment not found.")
    _require_visible_post(db, comment.post_id)
    if comment.deleted_at is not None:
        raise ConflictError("This comment is already deleted.")
    ensure_author(comment.author_id, actor)
    try:
        repository.delete_or_anonymize_comment(db, comment, datetime.now(UTC))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Post service is unavailable. Try again later.") from None


def post_belongs_to(db: Session, post_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """True if `post_id` exists and is authored by `user_id` (public API for the AI module)."""
    return (
        db.scalar(select(Post.id).where(Post.id == post_id, Post.author_id == user_id)) is not None
    )
