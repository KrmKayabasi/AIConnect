"""Redis session store (TC-03): which sign-in sessions are live and their current refresh jti.

Keys:
- `auth:session:<sid>`: hash with `user_id` and `refresh_jti`, expiring with the refresh token.
- `auth:user_sessions:<user_id>`: set of the user's session ids, used to end them all.

A session exists from sign-in until sign-out, refresh-token reuse, `revoke_all` or expiry.
Every function raises `ServiceUnavailableError` when Redis is down (NFR-23); none of them
treats an unreachable store as a live session. The scripts run atomically on a single
Redis node (the deployment in TC-03); they are not written for Redis Cluster.
"""

import uuid
from enum import Enum

from redis import Redis

from app.core.redis import redis_required

SESSION_PREFIX = "auth:session:"
USER_SESSIONS_PREFIX = "auth:user_sessions:"


class RotateResult(Enum):
    ROTATED = "rotated"
    MISSING = "missing"
    REUSED = "reused"


def session_key(session_id: uuid.UUID | str) -> str:
    return f"{SESSION_PREFIX}{session_id}"


def user_sessions_key(user_id: uuid.UUID | str) -> str:
    return f"{USER_SESSIONS_PREFIX}{user_id}"


# KEYS: session, user set. ARGV: sid, user_id, refresh_jti, ttl, session key prefix.
# Also drops ids of sessions that already expired, so the set does not grow forever.
_CREATE_SCRIPT = """
redis.call('HSET', KEYS[1], 'user_id', ARGV[2], 'refresh_jti', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
for _, sid in ipairs(redis.call('SMEMBERS', KEYS[2])) do
  if redis.call('EXISTS', ARGV[5] .. sid) == 0 then
    redis.call('SREM', KEYS[2], sid)
  end
end
redis.call('SADD', KEYS[2], ARGV[1])
local ttl = redis.call('TTL', KEYS[2])
if ttl < tonumber(ARGV[4]) then
  redis.call('EXPIRE', KEYS[2], ARGV[4])
end
return 1
"""

# KEYS: session, user set. ARGV: sid, user_id, presented jti, new jti, ttl.
# Returns 1 rotated, 0 no such session, -1 reused (the session is ended).
_ROTATE_SCRIPT = """
local stored = redis.call('HMGET', KEYS[1], 'user_id', 'refresh_jti')
if not stored[1] or stored[1] ~= ARGV[2] then
  return 0
end
if stored[2] ~= ARGV[3] then
  redis.call('DEL', KEYS[1])
  redis.call('SREM', KEYS[2], ARGV[1])
  return -1
end
redis.call('HSET', KEYS[1], 'refresh_jti', ARGV[4])
redis.call('EXPIRE', KEYS[1], ARGV[5])
local ttl = redis.call('TTL', KEYS[2])
if ttl < tonumber(ARGV[5]) then
  redis.call('EXPIRE', KEYS[2], ARGV[5])
end
return 1
"""

# KEYS: session, user set. ARGV: sid, user_id. Ends the session only if it is the user's.
_DELETE_SCRIPT = """
if redis.call('HGET', KEYS[1], 'user_id') ~= ARGV[2] then
  return 0
end
redis.call('DEL', KEYS[1])
redis.call('SREM', KEYS[2], ARGV[1])
return 1
"""

# KEYS: user set. ARGV: session key prefix. Ends every session of the user.
_REVOKE_ALL_SCRIPT = """
local sids = redis.call('SMEMBERS', KEYS[1])
for _, sid in ipairs(sids) do
  redis.call('DEL', ARGV[1] .. sid)
end
redis.call('DEL', KEYS[1])
return #sids
"""


def create(
    redis: Redis, session_id: uuid.UUID, user_id: uuid.UUID, refresh_jti: str, ttl_seconds: int
) -> None:
    """Register a new sign-in session with its first refresh token."""
    with redis_required():
        redis.eval(
            _CREATE_SCRIPT,
            2,
            session_key(session_id),
            user_sessions_key(user_id),
            str(session_id),
            str(user_id),
            refresh_jti,
            ttl_seconds,
            SESSION_PREFIX,
        )


def is_active(redis: Redis, session_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """Return True when the session exists and belongs to this user."""
    with redis_required():
        return redis.hget(session_key(session_id), "user_id") == str(user_id)


def rotate(
    redis: Redis,
    session_id: uuid.UUID,
    user_id: uuid.UUID,
    presented_jti: str,
    new_jti: str,
    ttl_seconds: int,
) -> RotateResult:
    """Swap the stored refresh jti; a jti that is not the current one ends the session."""
    with redis_required():
        outcome = int(
            redis.eval(
                _ROTATE_SCRIPT,
                2,
                session_key(session_id),
                user_sessions_key(user_id),
                str(session_id),
                str(user_id),
                presented_jti,
                new_jti,
                ttl_seconds,
            )
        )
    if outcome == 1:
        return RotateResult.ROTATED
    if outcome == -1:
        return RotateResult.REUSED
    return RotateResult.MISSING


def delete(redis: Redis, session_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """End one session; return False if it did not exist (or belongs to another user)."""
    with redis_required():
        return bool(
            redis.eval(
                _DELETE_SCRIPT,
                2,
                session_key(session_id),
                user_sessions_key(user_id),
                str(session_id),
                str(user_id),
            )
        )


def revoke_all(redis: Redis, user_id: uuid.UUID) -> int:
    """End every session of the user and return how many were registered."""
    with redis_required():
        return int(redis.eval(_REVOKE_ALL_SCRIPT, 1, user_sessions_key(user_id), SESSION_PREFIX))
