"""Seed deterministic performance data (~200 users, 2,000 follows, 10,000 posts) for WBS-5.4/12.3.

Reused by WBS-5.4a (feed query & EXPLAIN ANALYZE), WBS-5.4b (Redis feed cache), and
WBS-12.3 (load tests). All seeded accounts share the prefix `perf_user_` so they can be
cleaned or inspected without touching real or administrator accounts.

Usage (inside the backend container or local virtualenv):
    python scripts/seed_performance.py
    python scripts/seed_performance.py --clean --benchmark
    PERF_USER_PASSWORD=... python scripts/seed_performance.py --clean

Every seeded member shares one password: `PERF_USER_PASSWORD` when set, otherwise
`DEFAULT_PERF_PASSWORD`. The load test (WBS-12.3, `tests/performance/`) signs in with it.
The password is only set when the users are created, so pass `--clean` to change it.
"""

from __future__ import annotations

import argparse
import math
import os
import random
import statistics
import sys
import time
import uuid
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import (  # noqa: E402
    Uuid,
    any_,
    delete,
    func,
    insert,
    literal,
    select,
    text,
    tuple_,
    union_all,
)
from sqlalchemy.dialects import postgresql  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.modules import load_all_models  # noqa: E402
from app.modules.account import repository as account_repo  # noqa: E402
from app.modules.account import security  # noqa: E402
from app.modules.account.models import User  # noqa: E402
from app.modules.post import cache as post_cache  # noqa: E402
from app.modules.post import service as post_service  # noqa: E402
from app.modules.post.models import Follow, Post  # noqa: E402

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

PERF_USER_PREFIX = "perf_user_"
PERF_EMAIL_DOMAIN = "perf.example.com"  # must pass EmailStr (a .local name does not)
DEFAULT_PERF_PASSWORD = "Perf_test_password_123"
PERF_PASSWORD_ENV = "PERF_USER_PASSWORD"


class PerformanceSeedError(Exception):
    """Raised when performance seeding cannot proceed safely."""


@dataclass(frozen=True)
class PerformanceSeedConfig:
    """Parameters controlling the synthetic performance dataset."""

    users: int = 200
    follows: int = 2000
    posts: int = 10000
    rng_seed: int = 42
    clean: bool = False
    password: str = DEFAULT_PERF_PASSWORD


DEFAULT_SEED_CONFIG = PerformanceSeedConfig()


@dataclass(frozen=True)
class PerformanceBenchmarkResult:
    """EXPLAIN ANALYZE plan and uncached/cached latency distributions over the seeded dataset."""

    explain_first_page: list[str]
    explain_cursor_page: list[str]
    samples_ms: list[float]
    p50_ms: float
    p95_ms: float
    max_ms: float
    cached_samples_ms: list[float] = ()  # type: ignore[assignment]
    cached_p50_ms: float = 0.0
    cached_p95_ms: float = 0.0
    cached_max_ms: float = 0.0


def perf_password_from_env() -> str:
    """Return the shared performance-member password: `PERF_USER_PASSWORD` or the default."""
    password = os.environ.get(PERF_PASSWORD_ENV, "").strip()
    if not password:
        return DEFAULT_PERF_PASSWORD
    if not 8 <= len(password) <= 128:
        raise PerformanceSeedError(f"{PERF_PASSWORD_ENV} must be 8-128 characters long.")
    if password.casefold().startswith(PERF_USER_PREFIX):
        # The password policy refuses a password equal to the username or email.
        raise PerformanceSeedError(f"{PERF_PASSWORD_ENV} must not look like a seeded username.")
    return password


def _percentile(sorted_values: Sequence[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    idx = max(0, min(len(sorted_values) - 1, math.ceil((pct / 100.0) * len(sorted_values)) - 1))
    return sorted_values[idx]


def clean_performance_data(db: Session) -> int:
    """Remove all `perf_user_*` accounts (cascading their posts and follow relations)."""
    result = db.execute(delete(User).where(User.username.like(f"{PERF_USER_PREFIX}%")))
    db.flush()
    return result.rowcount or 0


def seed_performance_data(
    db: Session,
    config: PerformanceSeedConfig = DEFAULT_SEED_CONFIG,
) -> dict[str, int | str]:
    """Insert deterministic performance users, follows, and posts in bulk."""
    load_all_models()
    if get_settings().ENVIRONMENT == "production":
        raise PerformanceSeedError("Refusing to seed synthetic performance data in production.")
    if config.users < 2:
        raise PerformanceSeedError("users must be at least 2.")
    max_possible_follows = config.users * (config.users - 1)
    if not 0 <= config.follows <= max_possible_follows:
        raise PerformanceSeedError(
            f"follows must be between 0 and {max_possible_follows} for {config.users} users."
        )
    if config.posts < 0:
        raise PerformanceSeedError("posts must be non-negative.")

    role = account_repo.get_role(db, "member")
    if role is None:
        raise PerformanceSeedError("The 'member' role is missing. Run `alembic upgrade head`.")

    cleaned = clean_performance_data(db) if config.clean else 0

    # Members seeded with an older e-mail domain cannot sign in, so they do not count.
    current_ids = list(
        db.scalars(
            select(User.id)
            .where(
                User.username.like(f"{PERF_USER_PREFIX}%"),
                User.email.like(f"%@{PERF_EMAIL_DOMAIN}"),
            )
            .order_by(User.username)
        ).all()
    )
    if len(current_ids) >= config.users and not config.clean:
        return {
            "status": "exists",
            "users_deleted": 0,
            "users_created": 0,
            "follows_created": 0,
            "posts_created": 0,
        }
    if not config.clean:  # partial or stale data: start again
        cleaned = clean_performance_data(db)

    rng = random.Random(config.rng_seed)
    shared_hash = security.hash_password(config.password)
    base_time = datetime(2026, 11, 1, 0, 0, 0, tzinfo=UTC)

    user_rows: list[dict[str, object]] = []
    user_ids: list[uuid.UUID] = []
    for index in range(1, config.users + 1):
        user_id = uuid.UUID(int=rng.getrandbits(128), version=4)
        username = f"{PERF_USER_PREFIX}{index:04d}"
        user_ids.append(user_id)
        user_rows.append(
            {
                "id": user_id,
                "role_id": role.id,
                "username": username,
                "email": f"{username}@{PERF_EMAIL_DOMAIN}",
                "password_hash": shared_hash,
                "display_name": f"Perf Member {index:04d}",
                "bio": f"Synthetic performance profile {index:04d}.",
                "created_at": base_time,
                "updated_at": base_time,
            }
        )
    db.execute(insert(User), user_rows)

    follow_pairs: set[tuple[uuid.UUID, uuid.UUID]] = set()
    follow_rows: list[dict[str, object]] = []
    # Guarantee each user follows a baseline slice before filling remaining edges randomly.
    per_user_target = min(config.users - 1, config.follows // config.users)
    for idx, follower_id in enumerate(user_ids):
        for offset in range(1, per_user_target + 1):
            followee_id = user_ids[(idx + offset) % config.users]
            pair = (follower_id, followee_id)
            if pair not in follow_pairs and len(follow_pairs) < config.follows:
                follow_pairs.add(pair)
                created = base_time + timedelta(seconds=len(follow_pairs))
                follow_rows.append(
                    {
                        "follower_id": follower_id,
                        "followee_id": followee_id,
                        "created_at": created,
                    }
                )

    while len(follow_pairs) < config.follows:
        follower_id, followee_id = rng.sample(user_ids, 2)
        pair = (follower_id, followee_id)
        if pair not in follow_pairs:
            follow_pairs.add(pair)
            created = base_time + timedelta(seconds=len(follow_pairs))
            follow_rows.append(
                {
                    "follower_id": follower_id,
                    "followee_id": followee_id,
                    "created_at": created,
                }
            )
    if follow_rows:
        db.execute(insert(Follow), follow_rows)

    post_rows: list[dict[str, object]] = []
    for index in range(config.posts):
        post_id = uuid.UUID(int=rng.getrandbits(128), version=4)
        author_id = user_ids[index % config.users]
        created = base_time + timedelta(seconds=(index + 1) * 15)
        post_rows.append(
            {
                "id": post_id,
                "author_id": author_id,
                "community_id": None,
                "body": f"Performance benchmark post #{index + 1} from author {author_id}.",
                "ai_assisted": False,
                "edited_at": None,
                "created_at": created,
                "updated_at": created,
            }
        )
    if post_rows:
        for start in range(0, len(post_rows), 2000):
            db.execute(insert(Post), post_rows[start : start + 2000])

    db.flush()
    return {
        "status": "created",
        "users_deleted": cleaned,
        "users_created": len(user_rows),
        "follows_created": len(follow_rows),
        "posts_created": len(post_rows),
    }


def run_feed_benchmark(
    db: Session,
    *,
    requests_count: int = 100,
    page_limit: int = 20,
) -> PerformanceBenchmarkResult:
    """Run EXPLAIN (ANALYZE, BUFFERS) on the feed ID query and measure list_feed p50/p95."""
    db.execute(text("ANALYZE users, follows, posts"))
    user_ids = list(
        db.scalars(
            select(User.id)
            .where(User.username.like(f"{PERF_USER_PREFIX}%"))
            .order_by(User.username)
        ).all()
    )
    if not user_ids:
        raise PerformanceSeedError("No performance users found; run seed_performance_data first.")

    viewer_id = user_ids[0]
    author_ids = union_all(
        select(literal(viewer_id, type_=Uuid)),
        select(Follow.followee_id).where(Follow.follower_id == viewer_id),
    )
    first_stmt = (
        select(Post.id, Post.created_at)
        .where(
            Post.community_id.is_(None),
            Post.author_id == any_(func.array(author_ids.scalar_subquery())),
        )
        .order_by(Post.created_at.desc(), Post.id.desc())
        .limit(page_limit + 1)
    )
    compiled_first = first_stmt.compile(
        dialect=postgresql.dialect(),
        compile_kwargs={"literal_binds": True},
    )
    explain_first = [
        row[0] for row in db.execute(text(f"EXPLAIN (ANALYZE, BUFFERS) {compiled_first}"))
    ]

    first_page = post_service.list_feed(db, viewer_id=viewer_id, limit=page_limit)
    if first_page.items:
        anchor = first_page.items[-1]
        cursor_stmt = (
            select(Post.id, Post.created_at)
            .where(
                Post.community_id.is_(None),
                Post.author_id == any_(func.array(author_ids.scalar_subquery())),
                tuple_(Post.created_at, Post.id) < tuple_(anchor.created_at, anchor.id),
            )
            .order_by(Post.created_at.desc(), Post.id.desc())
            .limit(page_limit + 1)
        )
        compiled_cursor = cursor_stmt.compile(
            dialect=postgresql.dialect(),
            compile_kwargs={"literal_binds": True},
        )
        explain_cursor = [
            row[0] for row in db.execute(text(f"EXPLAIN (ANALYZE, BUFFERS) {compiled_cursor}"))
        ]
    else:
        explain_cursor = []

    # 1. Uncached pass: invalidate the sampled users' Redis feed keys first so every user
    # starts with a cold cache miss that executes the PostgreSQL ID query.
    sampled_user_ids = [user_ids[idx % len(user_ids)] for idx in range(requests_count)]
    post_cache.invalidate_feed_cache(sampled_user_ids, db=db)

    samples_ms: list[float] = []
    for idx in range(requests_count):
        uid = user_ids[idx % len(user_ids)]
        post_cache.invalidate_feed_cache([uid], db=db)
        t0 = time.perf_counter()
        page1 = post_service.list_feed(db, viewer_id=uid, limit=page_limit)
        samples_ms.append((time.perf_counter() - t0) * 1000.0)
        if page1.next_cursor is not None and len(samples_ms) < requests_count:
            post_cache.invalidate_feed_cache([uid], db=db)
            t1 = time.perf_counter()
            post_service.list_feed(
                db,
                viewer_id=uid,
                cursor=page1.next_cursor,
                limit=page_limit,
            )
            samples_ms.append((time.perf_counter() - t1) * 1000.0)
        if len(samples_ms) >= requests_count:
            break

    # 2. Cached pass: warm each sampled user's feed cache, then time cache-hit requests.
    for uid in dict.fromkeys(sampled_user_ids):
        post_service.list_feed(db, viewer_id=uid, limit=page_limit)

    cached_samples_ms: list[float] = []
    for idx in range(requests_count):
        uid = user_ids[idx % len(user_ids)]
        t0 = time.perf_counter()
        page1 = post_service.list_feed(db, viewer_id=uid, limit=page_limit)
        cached_samples_ms.append((time.perf_counter() - t0) * 1000.0)
        if page1.next_cursor is not None and len(cached_samples_ms) < requests_count:
            t1 = time.perf_counter()
            post_service.list_feed(
                db,
                viewer_id=uid,
                cursor=page1.next_cursor,
                limit=page_limit,
            )
            cached_samples_ms.append((time.perf_counter() - t1) * 1000.0)
        if len(cached_samples_ms) >= requests_count:
            break

    ordered = sorted(samples_ms)
    ordered_cached = sorted(cached_samples_ms)
    return PerformanceBenchmarkResult(
        explain_first_page=explain_first,
        explain_cursor_page=explain_cursor,
        samples_ms=samples_ms,
        p50_ms=statistics.median(ordered) if ordered else 0.0,
        p95_ms=_percentile(ordered, 95.0),
        max_ms=ordered[-1] if ordered else 0.0,
        cached_samples_ms=cached_samples_ms,
        cached_p50_ms=statistics.median(ordered_cached) if ordered_cached else 0.0,
        cached_p95_ms=_percentile(ordered_cached, 95.0),
        cached_max_ms=ordered_cached[-1] if ordered_cached else 0.0,
    )


def main(
    argv: Sequence[str] | None = None,
    *,
    session_factory: Callable[[], AbstractContextManager[Session]] | None = None,
) -> int:
    """CLI entrypoint for `python scripts/seed_performance.py`."""
    parser = argparse.ArgumentParser(
        description="Seed deterministic performance data (~200 users, 2,000 follows, 10,000 posts)."
    )
    parser.add_argument("--users", type=int, default=200, help="Number of users (default: 200).")
    parser.add_argument(
        "--follows", type=int, default=2000, help="Number of follow edges (default: 2000)."
    )
    parser.add_argument(
        "--posts", type=int, default=10000, help="Number of posts (default: 10000)."
    )
    parser.add_argument("--seed", type=int, default=42, help="Random seed (default: 42).")
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Delete existing perf_user_* rows before seeding.",
    )
    parser.add_argument(
        "--clean-only",
        action="store_true",
        help="Delete existing perf_user_* rows and exit without seeding.",
    )
    parser.add_argument(
        "--benchmark",
        action="store_true",
        help="Run EXPLAIN (ANALYZE, BUFFERS) and measure p50/p95 feed latency after seeding.",
    )
    parser.add_argument(
        "--benchmark-requests",
        type=int,
        default=100,
        help="Number of feed page requests to time when --benchmark is set (default: 100).",
    )
    args = parser.parse_args(argv)

    if session_factory is None:
        from app.core.database import SessionLocal

        session_factory = SessionLocal

    try:
        with session_factory() as db:
            if args.clean_only:
                deleted = clean_performance_data(db)
                db.commit()
                print(f"seed_performance: removed {deleted} performance users.")
                return 0

            config = PerformanceSeedConfig(
                users=args.users,
                follows=args.follows,
                posts=args.posts,
                rng_seed=args.seed,
                clean=args.clean,
                password=perf_password_from_env(),
            )
            summary = seed_performance_data(db, config)
            db.commit()
            print(
                "seed_performance: status={status}, users={users_created} "
                "(deleted={users_deleted}), follows={follows_created}, "
                "posts={posts_created}.".format(**summary)
            )

            if args.benchmark:
                bench = run_feed_benchmark(db, requests_count=args.benchmark_requests)
                print("\n--- EXPLAIN (ANALYZE, BUFFERS): First Page ---")
                print("\n".join(bench.explain_first_page))
                if bench.explain_cursor_page:
                    print("\n--- EXPLAIN (ANALYZE, BUFFERS): Cursor Page ---")
                    print("\n".join(bench.explain_cursor_page))
                uncached_n = len(bench.samples_ms)
                cached_n = len(bench.cached_samples_ms)
                print(
                    f"\n--- Feed Timing: Uncached ({uncached_n} requests, limit=20) ---\n"
                    f"p50: {bench.p50_ms:.2f} ms | p95: {bench.p95_ms:.2f} ms | "
                    f"max: {bench.max_ms:.2f} ms (target p95 <= 300.00 ms)"
                )
                print(
                    f"\n--- Feed Timing: Cached in Redis ({cached_n} requests, limit=20) ---\n"
                    f"p50: {bench.cached_p50_ms:.2f} ms | p95: {bench.cached_p95_ms:.2f} ms | "
                    f"max: {bench.cached_max_ms:.2f} ms (target p95 <= 300.00 ms)"
                )
    except PerformanceSeedError as exc:
        print(f"seed_performance: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
