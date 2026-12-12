"""Measure write-to-searchable latency of the search index (NFR-12, WBS-9.1).

Needs the `full` profile running (event-relay, search-indexer, Elasticsearch, Kafka). The
script registers a throwaway account, then for each of N posts measures the time from the
committed write to the moment a search sees the change: creation, edit and deletion. At the
end it deletes the account, which removes everything it wrote.

Usage (inside a backend image, for example):
    docker compose --profile full run --rm search-indexer python scripts/search_latency.py
    docker compose --profile full run --rm search-indexer python scripts/search_latency.py -n 50
"""

from __future__ import annotations

import argparse
import math
import random
import statistics
import sys
import time
import uuid
from collections.abc import Callable
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.redis import get_redis  # noqa: E402
from app.modules.account import schemas as account_schemas  # noqa: E402
from app.modules.account import service as account_service  # noqa: E402
from app.modules.post import schemas as post_schemas  # noqa: E402
from app.modules.post import service as post_service  # noqa: E402
from app.modules.search.repository import SearchRepository, build_client  # noqa: E402

POLL_SECONDS = 0.02


def _wait_until(condition: Callable[[], bool], timeout_seconds: float) -> float:
    """Seconds until `condition()` holds; raises TimeoutError after `timeout_seconds`."""
    start = time.perf_counter()
    while True:
        if condition():
            return time.perf_counter() - start
        if time.perf_counter() - start > timeout_seconds:
            raise TimeoutError
        time.sleep(POLL_SECONDS)


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    return ordered[max(0, math.ceil(pct / 100 * len(ordered)) - 1)]


def _report(name: str, values: list[float]) -> str:
    return (
        f"{name:<7} n={len(values)}  p50={statistics.median(values) * 1000:.0f} ms  "
        f"p95={_percentile(values, 95) * 1000:.0f} ms  max={max(values) * 1000:.0f} ms"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("-n", "--writes", type=int, default=50)
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument(
        "--jitter",
        type=float,
        default=1.0,
        help="Random pause (0..s) before each write. Without it every write starts right "
        "after a refresh and waits a full refresh interval (default: 1.0).",
    )
    args = parser.parse_args()

    settings = get_settings()
    repository = SearchRepository(build_client(settings), prefix=settings.SEARCH_INDEX_PREFIX)
    posts_index = repository.index_name("post")
    client = repository.client

    def pause() -> None:
        time.sleep(random.uniform(0.0, args.jitter))

    def search(query: dict) -> int:
        return client.search(index=posts_index, query=query, size=0)["hits"]["total"]["value"]

    suffix = uuid.uuid4().hex[:8]
    password = f"Latency-{uuid.uuid4().hex}"
    with SessionLocal() as db:
        author = account_service.register(
            db,
            account_schemas.RegisterRequest(
                username=f"latency_{suffix}",
                email=f"latency_{suffix}@example.com",
                password=password,
            ),
        )

    created: list[float] = []
    edited: list[float] = []
    deleted: list[float] = []
    try:
        for n in range(args.writes):
            token = f"latency{suffix}x{n}"
            pause()
            with SessionLocal() as db:
                post = post_service.create_post(
                    db, author=author, data=post_schemas.PostCreate(body=f"Post {token}")
                )
            by_id = {"ids": {"values": [str(post.id)]}}
            created.append(_wait_until(lambda q=by_id: search(q) == 1, args.timeout))

            edit_token = f"{token}edited"
            pause()
            with SessionLocal() as db:
                post_service.update_post(
                    db,
                    post_id=post.id,
                    editor=author,
                    data=post_schemas.PostUpdate(body=f"Post {edit_token}"),
                )
            by_text = {"match": {"body": edit_token}}
            edited.append(_wait_until(lambda q=by_text: search(q) == 1, args.timeout))

            pause()
            with SessionLocal() as db:
                post_service.delete_post(db, post_id=post.id, actor=author)
            deleted.append(_wait_until(lambda q=by_id: search(q) == 0, args.timeout))
    finally:
        with SessionLocal() as db:
            account_service.delete_account(
                db,
                get_redis(),
                author.id,
                account_schemas.DeleteAccountRequest(password=password),
                client_ip=None,
            )

    print(f"Write-to-searchable latency over {args.writes} posts ({posts_index}):")
    for name, values in (("create", created), ("edit", edited), ("delete", deleted)):
        print(_report(name, values))
    worst = max(_percentile(v, 95) for v in (created, edited, deleted))
    print(f"NFR-12 (p95 <= 5 s): {'met' if worst <= 5.0 else 'NOT met'}")
    return 0 if worst <= 5.0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
