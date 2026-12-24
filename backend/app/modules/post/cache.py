"""Redis home-feed key cache and after-commit invalidation hooks (TC-05, WBS-5.4b).

Under `feed:v1:{user_id}:{gen}`, caches the newest `FEED_CACHE_SIZE` `(created_at, id)` post keys
of a user's Following feed with a TTL of `FEED_CACHE_TTL_SECONDS`. Invalidation increments the
generation counter at `feed:v1:gen:{user_id}`, guaranteeing that concurrent cache fills write to
obsolete generation keys rather than storing a stale window (race condition prevention). Hydration
(like counts, comment counts, `liked_by_me`, `followed_by_me`, and presigned media URLs) always
happens in `service.list_feed` / `_hydrate_posts` and is never cached.
"""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Iterable
from datetime import datetime

from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.pagination import KeysetCursor
from app.core.redis import get_redis

from . import repository

logger = logging.getLogger("app.modules.post")

FEED_GEN_KEY_PREFIX = "feed:v1:gen:"
FEED_DATA_KEY_PREFIX = "feed:v1:"
_PENDING_IDS_KEY = "_feed_cache_invalidate_user_ids"
_HOOK_REGISTERED_KEY = "_feed_cache_hook_registered"


def feed_gen_key(user_id: uuid.UUID) -> str:
    """Return the Redis key holding the feed generation counter for `user_id`."""
    return f"{FEED_GEN_KEY_PREFIX}{user_id}"


def feed_data_key(user_id: uuid.UUID, gen: int = 0) -> str:
    """Return the Redis key holding the cached feed window for `user_id` at `gen`."""
    return f"{FEED_DATA_KEY_PREFIX}{user_id}:{gen}"


def feed_cache_key(user_id: uuid.UUID, gen: int = 0) -> str:
    """Backward-compatible helper returning the cached feed data key."""
    return feed_data_key(user_id, gen)


def _resolve_redis(redis: Redis | None = None) -> Redis:
    """Return the explicit Redis client if provided, otherwise the process-wide client."""
    return redis if redis is not None else get_redis()


def _serialize_window(
    window: list[tuple[uuid.UUID, datetime]],
    *,
    has_more: bool,
) -> str:
    payload = {
        "items": [[str(post_id), created_at.isoformat()] for post_id, created_at in window],
        "has_more": has_more,
    }
    return json.dumps(payload, separators=(",", ":"))


def _deserialize_window(
    raw: str,
) -> tuple[list[tuple[uuid.UUID, datetime]], bool] | None:
    try:
        data = json.loads(raw)
        if not isinstance(data, dict):
            return None
        raw_items = data.get("items")
        if not isinstance(raw_items, list):
            return None
        has_more = bool(data.get("has_more", False))

        items: list[tuple[uuid.UUID, datetime]] = [
            (uuid.UUID(str(entry[0])), datetime.fromisoformat(str(entry[1]))) for entry in raw_items
        ]
        return items, has_more
    except (ValueError, KeyError, IndexError, TypeError):
        return None


def _slice_cached_window(
    window: list[tuple[uuid.UUID, datetime]],
    *,
    window_has_more: bool,
    cursor: KeysetCursor | None,
    limit: int,
) -> tuple[list[tuple[uuid.UUID, datetime]], bool] | None:
    """Return `(page_keys, has_more)` if the requested page lies inside `window`, else `None`."""
    if cursor is None:
        matching = window
    else:
        cursor_bound = (cursor.created_at, cursor.id)
        matching = [
            (post_id, created_at)
            for post_id, created_at in window
            if (created_at, post_id) < cursor_bound
        ]

    if len(matching) >= limit + 1:
        return matching[:limit], True
    if not window_has_more:
        return matching[:limit], False
    if len(matching) == limit:
        return matching, True
    return None


def get_feed_page_keys(
    db: Session,
    viewer_id: uuid.UUID,
    cursor: KeysetCursor | None = None,
    limit: int = 20,
    *,
    redis: Redis | None = None,
) -> tuple[list[tuple[uuid.UUID, datetime]], bool]:
    """Return `(page_keys, has_more)` from Redis inside `FEED_CACHE_SIZE`, else from Postgres."""
    settings = get_settings()
    cache_size = settings.FEED_CACHE_SIZE
    ttl = settings.FEED_CACHE_TTL_SECONDS
    redis_client = _resolve_redis(redis)
    gen_key = feed_gen_key(viewer_id)

    redis_available = True
    gen = 0
    raw: str | None = None
    try:
        gen_raw = redis_client.get(gen_key)
        if gen_raw is not None:
            gen = int(gen_raw)
        data_key = feed_data_key(viewer_id, gen)
        raw = redis_client.get(data_key)
    except RedisError:
        redis_available = False
        logger.warning(
            "Redis unavailable while reading feed cache for user %s; falling back to database.",
            viewer_id,
            exc_info=True,
        )

    if raw is not None:
        parsed = _deserialize_window(raw)
        if parsed is not None:
            window, window_has_more = parsed
            sliced = _slice_cached_window(
                window,
                window_has_more=window_has_more,
                cursor=cursor,
                limit=limit,
            )
            if sliced is not None:
                return sliced
            db_rows = repository.list_feed_post_ids(db, viewer_id, cursor, limit)
            return db_rows[:limit], len(db_rows) > limit
        logger.warning(
            "Corrupt feed cache payload for user %s; falling back to database.",
            viewer_id,
        )

    if not redis_available:
        db_rows = repository.list_feed_post_ids(db, viewer_id, cursor, limit)
        return db_rows[:limit], len(db_rows) > limit

    # Cache miss while Redis is reachable: load and cache the newest FEED_CACHE_SIZE keys.
    db_window_rows = repository.list_feed_post_ids(db, viewer_id, None, cache_size)
    window = db_window_rows[:cache_size]
    window_has_more = len(db_window_rows) > cache_size
    data_key = feed_data_key(viewer_id, gen)
    try:
        redis_client.set(
            data_key,
            _serialize_window(window, has_more=window_has_more),
            ex=ttl,
        )
    except RedisError:
        logger.warning(
            "Redis unavailable while writing feed cache for user %s.",
            viewer_id,
            exc_info=True,
        )

    sliced = _slice_cached_window(
        window,
        window_has_more=window_has_more,
        cursor=cursor,
        limit=limit,
    )
    if sliced is not None:
        return sliced

    db_rows = repository.list_feed_post_ids(db, viewer_id, cursor, limit)
    return db_rows[:limit], len(db_rows) > limit


def invalidate_feed_cache(
    user_ids: Iterable[uuid.UUID],
    *,
    db: Session | None = None,
    redis: Redis | None = None,
) -> None:
    """Increment `feed:v1:gen:{user_id}` counters; log and swallow any Redis error."""
    del db  # unused compatibility argument
    unique_ids = list(dict.fromkeys(user_ids))
    if not unique_ids:
        return
    try:
        redis_client = _resolve_redis(redis)
        pipe = redis_client.pipeline(transaction=False)
        for uid in unique_ids:
            pipe.incr(feed_gen_key(uid))
        pipe.execute()
    except Exception:
        logger.warning(
            "Failed to invalidate feed cache for users=%s",
            unique_ids,
            exc_info=True,
        )


def _on_after_commit(session: Session) -> None:
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if not pending:
        return
    user_ids = list(pending)
    pending.clear()
    invalidate_feed_cache(user_ids)


def _on_after_rollback(session: Session) -> None:
    if session.in_nested_transaction():
        return
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if pending:
        pending.clear()


def _on_after_soft_rollback(session: Session, previous_transaction: object) -> None:
    if getattr(previous_transaction, "nested", False) or session.in_nested_transaction():
        return
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if pending:
        pending.clear()


def schedule_feed_invalidation(
    db: Session,
    user_ids: Iterable[uuid.UUID],
    *,
    redis: Redis | None = None,
) -> None:
    """Queue feed cache keys for invalidation only after `db` successfully commits."""
    del redis  # unused compatibility argument
    pending: set[uuid.UUID] = db.info.setdefault(_PENDING_IDS_KEY, set())
    pending.update(user_ids)
    if not db.info.get(_HOOK_REGISTERED_KEY):
        event.listen(db, "after_commit", _on_after_commit)
        event.listen(db, "after_rollback", _on_after_rollback)
        event.listen(db, "after_soft_rollback", _on_after_soft_rollback)
        db.info[_HOOK_REGISTERED_KEY] = True
