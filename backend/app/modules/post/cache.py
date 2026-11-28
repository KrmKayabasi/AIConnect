"""Redis home-feed key cache and after-commit invalidation hooks (TC-05, WBS-5.4b).

Under `feed:v1:{user_id}`, caches the newest `FEED_CACHE_SIZE` `(created_at, id)` post keys
of a user's home feed with a TTL of `FEED_CACHE_TTL_SECONDS`. Hydration (like counts,
comment counts, `liked_by_me`, `followed_by_me`, and presigned media URLs) always happens
in `service.list_feed` / `_hydrate_posts` and is never cached.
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

from app.core import redis as core_redis
from app.core.config import get_settings
from app.core.pagination import KeysetCursor
from app.core.redis import get_redis

from . import repository

logger = logging.getLogger("app.modules.post")

FEED_CACHE_KEY_PREFIX = "feed:v1:"
_CORE_GET_REDIS = core_redis.get_redis
_PENDING_IDS_KEY = "_feed_cache_invalidate_user_ids"
_HOOK_REGISTERED_KEY = "_feed_cache_hook_registered"
_SESSION_REDIS_KEY = "redis"


def feed_cache_key(user_id: uuid.UUID) -> str:
    """Return the Redis key holding the cached home-feed window for `user_id`."""
    return f"{FEED_CACHE_KEY_PREFIX}{user_id}"


def _resolve_redis(db: Session | None = None, redis: Redis | None = None) -> Redis:
    """Resolve explicit Redis client, monkeypatched get_redis, session test_redis, or default."""
    if redis is not None:
        return redis
    if get_redis is not _CORE_GET_REDIS:
        return get_redis()
    if core_redis.get_redis is not _CORE_GET_REDIS:
        return core_redis.get_redis()
    if db is not None and isinstance(db.info.get(_SESSION_REDIS_KEY), Redis):
        return db.info[_SESSION_REDIS_KEY]
    return get_redis()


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
    *,
    cache_size: int,
) -> tuple[list[tuple[uuid.UUID, datetime]], bool] | None:
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            raw_items = data["items"]
            has_more = bool(data.get("has_more", False))
        elif isinstance(data, list):
            raw_items = data
            has_more = len(raw_items) >= cache_size
        else:
            return None

        items: list[tuple[uuid.UUID, datetime]] = []
        for entry in raw_items:
            if isinstance(entry, dict):
                post_id = uuid.UUID(str(entry["id"]))
                created_at = datetime.fromisoformat(str(entry["created_at"]))
            else:
                post_id = uuid.UUID(str(entry[0]))
                created_at = datetime.fromisoformat(str(entry[1]))
            items.append((post_id, created_at))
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
    redis_client = _resolve_redis(db, redis)
    key = feed_cache_key(viewer_id)

    redis_available = True
    raw: str | None = None
    try:
        raw = redis_client.get(key)
    except RedisError:
        redis_available = False
        logger.warning(
            "Redis unavailable while reading feed cache for user %s; falling back to database.",
            viewer_id,
            exc_info=True,
        )

    if raw is not None:
        parsed = _deserialize_window(raw, cache_size=cache_size)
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
    try:
        redis_client.set(
            key,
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
    """Delete `feed:v1:{user_id}` keys in Redis; log and swallow any Redis error."""
    keys = list(dict.fromkeys(feed_cache_key(uid) for uid in user_ids))
    if not keys:
        return
    try:
        redis_client = _resolve_redis(db, redis)
        redis_client.delete(*keys)
    except Exception:
        logger.warning(
            "Failed to invalidate feed cache keys=%s",
            keys,
            exc_info=True,
        )


def _on_after_commit(session: Session) -> None:
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if not pending:
        return
    user_ids = list(pending)
    pending.clear()
    invalidate_feed_cache(user_ids, db=session)


def _on_after_rollback(session: Session) -> None:
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if pending:
        pending.clear()


def _on_after_soft_rollback(session: Session, _previous_transaction: object) -> None:
    pending: set[uuid.UUID] | None = session.info.get(_PENDING_IDS_KEY)
    if pending:
        pending.clear()


def schedule_feed_invalidation(
    db: Session,
    user_ids: Iterable[uuid.UUID],
    *,
    redis: Redis | None = None,
) -> None:
    """Queue feed cache keys for deletion only after `db` successfully commits."""
    if redis is not None:
        db.info[_SESSION_REDIS_KEY] = redis
    pending: set[uuid.UUID] = db.info.setdefault(_PENDING_IDS_KEY, set())
    pending.update(user_ids)
    if not db.info.get(_HOOK_REGISTERED_KEY):
        event.listen(db, "after_commit", _on_after_commit)
        event.listen(db, "after_rollback", _on_after_rollback)
        event.listen(db, "after_soft_rollback", _on_after_soft_rollback)
        db.info[_HOOK_REGISTERED_KEY] = True
