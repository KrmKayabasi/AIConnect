"""Measure single-user keyword search latency over HTTP (NFR-10, WBS-9.2a).

Needs the `full` profile running with the performance seed loaded and indexed:

    docker compose exec backend python scripts/seed_performance.py
    make search-reindex
    docker compose exec backend python scripts/search_query_latency.py

The script opens a session for an existing member (in Redis, as sign-in does, and ended
at the end; hits do not depend on the caller), sends N searches one after the other
(default 200) with rotating keywords, types and pages, and prints p50, p95 and max. It
writes nothing else. The 100-user load test is WBS-12.3.
"""

from __future__ import annotations

import argparse
import math
import statistics
import sys
import time
import uuid
from itertools import cycle
from pathlib import Path

import httpx
from sqlalchemy import select

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal  # noqa: E402
from app.core.redis import get_redis  # noqa: E402
from app.modules import load_all_models  # noqa: E402
from app.modules.account import repository as account_repository  # noqa: E402
from app.modules.account import sessions  # noqa: E402
from app.modules.account.models import User  # noqa: E402
from app.modules.account.security import (  # noqa: E402
    create_access_token,
    refresh_lifetime_seconds,
)

TARGET_P95_MS = 500.0

# (q, type, page): broad matches over all 10 000 posts, narrow ones, other types and a miss.
QUERIES: tuple[tuple[str, str | None, int], ...] = (
    ("performance benchmark", None, 1),
    ("benchmark", "post", 1),
    ("post", None, 3),
    ("perf member", "user", 1),
    ("synthetic profile", None, 1),
    ("performance", None, 10),
    ("benchmark post 4242", None, 1),
    ("no-such-keyword-anywhere", None, 1),
)


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    return ordered[max(0, math.ceil(pct / 100 * len(ordered)) - 1)]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("-n", "--requests", type=int, default=200)
    parser.add_argument(
        "--username",
        default=None,
        help="Member to search as (default: the oldest member outside the performance seed, "
        "whose reserved .local emails fail the account response).",
    )
    parser.add_argument("--size", type=int, default=20)
    args = parser.parse_args()

    load_all_models()
    with SessionLocal() as db:
        if args.username is not None:
            user = account_repository.get_by_username(db, args.username)
        else:
            user = db.scalars(
                select(User)
                .where(User.username.not_like("perf_user_%"))
                .order_by(User.created_at, User.id)
                .limit(1)
            ).first()
        if user is None:
            print("No member to search as; run `make seed` or pass --username.")
            return 2
        user_id, role = user.id, user.role.name
    redis = get_redis()
    session_id = uuid.uuid4()
    sessions.create(redis, session_id, user_id, str(uuid.uuid4()), refresh_lifetime_seconds())
    try:
        return _measure(
            args, {"Authorization": f"Bearer {create_access_token(user_id, session_id, role)}"}
        )
    finally:
        sessions.revoke_all(redis, user_id)


def _measure(args: argparse.Namespace, headers: dict[str, str]) -> int:
    with httpx.Client(base_url=args.base_url, timeout=10.0) as client:
        # One untimed request warms the connection pools and the node's caches.
        client.get("/api/v1/search", params={"q": "warmup"}, headers=headers)

        samples: list[float] = []
        totals: dict[str, int] = {}
        for _, (q, entity_type, page) in zip(range(args.requests), cycle(QUERIES), strict=False):
            params: dict[str, str | int] = {"q": q, "page": page, "size": args.size}
            if entity_type:
                params["type"] = entity_type
            start = time.perf_counter()
            response = client.get("/api/v1/search", params=params, headers=headers)
            samples.append((time.perf_counter() - start) * 1000)
            if response.status_code != 200:
                print(f"Search failed ({response.status_code}): {response.text}")
                return 2
            totals[q] = response.json()["total"]

    p95 = _percentile(samples, 95)
    print(f"Single-user search latency over {len(samples)} requests (size={args.size}):")
    print(
        f"p50={statistics.median(samples):.1f} ms  p95={p95:.1f} ms  "
        f"max={max(samples):.1f} ms  (NFR-10 target p95 <= {TARGET_P95_MS:.0f} ms)"
    )
    for q, total in totals.items():
        print(f"  {q!r}: {total} matches")
    return 0 if p95 <= TARGET_P95_MS else 1


if __name__ == "__main__":
    sys.exit(main())
