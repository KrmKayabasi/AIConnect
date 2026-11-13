"""Lazily created Redis client (TC-03) shared by the session store and rate limits.

Creating the client opens no connection, so the API starts and serves routes that do not
need Redis while it is down. Callers turn `RedisError` into `ServiceUnavailableError` and
never fall back to trusting a token on its own (NFR-23).
"""

from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from redis import Redis
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

from app.core.config import get_settings
from app.core.errors import ServiceUnavailableError

# A sign-in or an authenticated request waits at most this long for Redis before the
# caller gets a 503, instead of hanging on a dead socket.
REDIS_TIMEOUT_SECONDS = 2.0


def build_redis(host: str, port: int, db: int) -> Redis:
    """Create a client with short timeouts and no retries; no connection is made yet."""
    return Redis(
        host=host,
        port=port,
        db=db,
        socket_connect_timeout=REDIS_TIMEOUT_SECONDS,
        socket_timeout=REDIS_TIMEOUT_SECONDS,
        retry=Retry(NoBackoff(), 0),
        decode_responses=True,
        health_check_interval=30,
    )


@lru_cache
def get_redis() -> Redis:
    """Return the process-wide client, created on first use from the settings."""
    settings = get_settings()
    return build_redis(settings.REDIS_HOST, settings.REDIS_PORT, settings.REDIS_DB)


def close_redis() -> None:
    """Close the client's connection pool if the client was ever created."""
    if get_redis.cache_info().currsize:
        get_redis().close()
        get_redis.cache_clear()


def is_redis_up(client: Redis) -> bool:
    """Return True when Redis answers PING; used by /health."""
    try:
        return bool(client.ping())
    except RedisError:
        return False


@contextmanager
def redis_required(
    detail: str = "Session service is unavailable. Try again later.",
) -> Iterator[None]:
    """Translate any Redis failure inside the block into HTTP 503 `service_unavailable`."""
    try:
        yield
    except RedisError:
        raise ServiceUnavailableError(detail) from None


RedisClient = Annotated[Redis, Depends(get_redis)]
