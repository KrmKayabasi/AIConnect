"""Fixed-window rate limits stored in Redis (NFR-07), reusable by any module.

A rule allows `limit` hits per `window_seconds` for each key. One call checks several keys
at once (for example the client IP and the account identifier), counts the hit against
all of them atomically and rejects it when any key is over its limit.

    LOGIN = RateLimit(name="login", limit=5, window_seconds=900)
    enforce(redis, LOGIN, ["ip:203.0.113.7", "id:alperen@example.com"])

Keys are hashed before they reach Redis, so identifiers such as email addresses are not
stored in plain text. Redis failures surface as 503 `service_unavailable`: the limit is
never skipped because Redis is down.
"""

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass

from redis import Redis

from app.core.errors import RateLimitedError
from app.core.redis import redis_required

KEY_PREFIX = "rate"

# Increments every key, starts its window on the first hit and returns, per key, the
# count and the seconds left in its window.
_HIT_SCRIPT = """
local result = {}
for i, key in ipairs(KEYS) do
  local count = redis.call('INCR', key)
  local ttl = redis.call('TTL', key)
  if ttl < 0 then
    redis.call('EXPIRE', key, ARGV[1])
    ttl = tonumber(ARGV[1])
  end
  result[#result + 1] = count
  result[#result + 1] = ttl
end
return result
"""


@dataclass(frozen=True, slots=True)
class RateLimit:
    """A named limit of `limit` hits per `window_seconds` for each key."""

    name: str
    limit: int
    window_seconds: int


def _redis_key(rule: RateLimit, key: str) -> str:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
    return f"{KEY_PREFIX}:{rule.name}:{digest}"


def enforce(
    redis: Redis,
    rule: RateLimit,
    keys: Sequence[str],
    *,
    detail: str = "Too many requests. Try again later.",
) -> None:
    """Count one hit for each key; raise 429 with `Retry-After` when any key is over."""
    if not keys:
        return
    with redis_required():
        raw = redis.eval(
            _HIT_SCRIPT,
            len(keys),
            *(_redis_key(rule, key) for key in keys),
            rule.window_seconds,
        )
    pairs = [(int(raw[i]), int(raw[i + 1])) for i in range(0, len(raw), 2)]
    retry_after = max((ttl for count, ttl in pairs if count > rule.limit), default=None)
    if retry_after is not None:
        raise RateLimitedError(detail, retry_after=max(retry_after, 1))


_PEEK_SCRIPT = """
local result = {}
for i, key in ipairs(KEYS) do
  result[#result + 1] = tonumber(redis.call('GET', key) or '0')
  result[#result + 1] = redis.call('TTL', key)
end
return result
"""


def check(
    redis: Redis,
    rule: RateLimit,
    keys: Sequence[str],
    *,
    detail: str = "Too many requests. Try again later.",
) -> None:
    """Raise 429 with `Retry-After` when any key has used up its limit, without counting a hit.

    For actions that must be refused while a key is locked out by another action's limit
    (for example registration while the client IP is locked out of sign-in).
    """
    if not keys:
        return
    with redis_required():
        raw = redis.eval(_PEEK_SCRIPT, len(keys), *(_redis_key(rule, key) for key in keys))
    pairs = [(int(raw[i]), int(raw[i + 1])) for i in range(0, len(raw), 2)]
    retry_after = max((ttl for count, ttl in pairs if count >= rule.limit), default=None)
    if retry_after is not None:
        raise RateLimitedError(detail, retry_after=max(retry_after, 1))


_REFUND_SCRIPT = """
for i, key in ipairs(KEYS) do
  local v = redis.call('GET', key)
  if v and tonumber(v) > 0 then
    redis.call('DECR', key)
  end
end
return 1
"""


def refund(redis: Redis, rule: RateLimit, keys: Sequence[str]) -> None:
    """Give back one counted hit per key, for an action admitted here but refused later.

    Never drops a counter below zero, so it is safe after the window has already reset.
    """
    if not keys:
        return
    with redis_required():
        redis.eval(_REFUND_SCRIPT, len(keys), *(_redis_key(rule, key) for key in keys))


def reset(redis: Redis, rule: RateLimit, keys: Sequence[str]) -> None:
    """Clear the counters of the given keys (for tests and administrative unlocks)."""
    if keys:
        with redis_required():
            redis.delete(*(_redis_key(rule, key) for key in keys))
