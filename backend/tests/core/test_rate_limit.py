"""Reusable Redis rate limiter (app/core/rate_limit.py) against a real Redis."""

import pytest
from redis import Redis

from app.core import rate_limit
from app.core.errors import RateLimitedError, ServiceUnavailableError
from app.core.rate_limit import RateLimit

RULE = RateLimit(name="test", limit=2, window_seconds=60)


def test_hits_up_to_the_limit_pass_then_429_with_retry_after(redis_store: Redis) -> None:
    rate_limit.enforce(redis_store, RULE, ["a"])
    rate_limit.enforce(redis_store, RULE, ["a"])
    with pytest.raises(RateLimitedError) as caught:
        rate_limit.enforce(redis_store, RULE, ["a"], detail="Slow down.")
    assert caught.value.detail == "Slow down."
    assert 0 < caught.value.retry_after <= 60
    assert caught.value.headers == {"Retry-After": str(caught.value.retry_after)}
    rate_limit.enforce(redis_store, RULE, ["b"])  # other keys keep their own count


def test_any_key_over_the_limit_rejects_the_hit(redis_store: Redis) -> None:
    rate_limit.enforce(redis_store, RULE, ["shared"])
    rate_limit.enforce(redis_store, RULE, ["shared"])
    with pytest.raises(RateLimitedError):
        rate_limit.enforce(redis_store, RULE, ["fresh", "shared"])


def test_window_expiry_and_reset_allow_hits_again(redis_store: Redis) -> None:
    for _ in range(2):
        rate_limit.enforce(redis_store, RULE, ["k"])
    keys = redis_store.keys("rate:test:*")
    assert len(keys) == 1 and redis_store.ttl(keys[0]) > 0
    redis_store.delete(keys[0])  # the window ran out
    rate_limit.enforce(redis_store, RULE, ["k"])
    rate_limit.enforce(redis_store, RULE, ["k"])
    rate_limit.reset(redis_store, RULE, ["k"])
    rate_limit.enforce(redis_store, RULE, ["k"])


def test_rules_with_the_same_key_count_separately(redis_store: Redis) -> None:
    other = RateLimit(name="other", limit=1, window_seconds=60)
    rate_limit.enforce(redis_store, RULE, ["k"])
    rate_limit.enforce(redis_store, other, ["k"])
    with pytest.raises(RateLimitedError):
        rate_limit.enforce(redis_store, other, ["k"])
    rate_limit.enforce(redis_store, RULE, ["k"])


def test_redis_outage_is_a_503_not_a_skipped_limit(unreachable_redis: Redis) -> None:
    with pytest.raises(ServiceUnavailableError):
        rate_limit.enforce(unreachable_redis, RULE, ["k"])


def test_no_keys_is_a_no_op(unreachable_redis: Redis) -> None:
    rate_limit.enforce(unreachable_redis, RULE, [])
