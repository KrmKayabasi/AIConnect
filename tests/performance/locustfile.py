"""100-user load test for NFR-09 and NFR-10 (WBS-12.3b, TS-73 and TS-74).

Each simulated user signs in once as a member of the performance seed
(`perf_user_0001` ... `perf_user_0200`, see `backend/scripts/seed_performance.py`) and
then runs the request mix of Test Spec §4.2:

    reads 60%   home feed, a profile, a post, an article, an issue, a community feed
    writes 25%  a text post, a comment, a like, a follow
    search 15%  a keyword search, a filtered search

Every measured request is named "<bucket>: <operation>", so the Locust report shows one
row per operation and this file adds one row per bucket (p50, p95, errors) at the end of
the run. Sign-in, token refresh and the discovery of the IDs to request are not counted.

Run it with `make load-test` (see README.md); the settings below come from the
environment so the same file works against a local stack.
"""

from __future__ import annotations

import csv
import itertools
import json
import logging
import math
import os
import random
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import gevent
import requests
from locust import HttpUser, between, events, task
from locust.env import Environment
from locust.exception import StopUser

API = "/api/v1"
PAGE_SIZE = 20  # Test Spec §4.2: page size 20

USER_PREFIX = os.environ.get("PERF_USER_PREFIX", "perf_user_")
PASSWORD = os.environ.get("PERF_USER_PASSWORD", "") or "Perf_test_password_123"
SEED_USERS = int(os.environ.get("PERF_SEED_USERS", "200"))
OUTPUT_DIR = Path(os.environ.get("LOAD_TEST_OUTPUT_DIR", "reports"))
WAIT_MIN = float(os.environ.get("LOAD_TEST_WAIT_MIN", "1"))
WAIT_MAX = float(os.environ.get("LOAD_TEST_WAIT_MAX", "3"))
# A bucket meets its target only with this error rate or less: fast failures (a 503 from a
# service that is down) must not pass for fast answers.
MAX_ERROR_PCT = float(os.environ.get("LOAD_TEST_MAX_ERROR_PCT", "1"))
# Set to 0 to keep the exit code at Locust's own (1 on any failed request).
ENFORCE_TARGETS = os.environ.get("LOAD_TEST_ENFORCE_TARGETS", "1") != "0"

# p95 targets in milliseconds: NFR-09 (reads and non-media writes) and NFR-10 (search).
BUCKETS: dict[str, tuple[str, float]] = {
    "reads": ("NFR-09", 300.0),
    "writes": ("NFR-09", 300.0),
    "search": ("NFR-10", 500.0),
}

# Words that occur in the performance seed ("Performance benchmark post #N ...") and in
# the demo dataset, so the keyword search returns hits instead of empty pages.
SEARCH_TERMS = [
    "performance",
    "benchmark",
    "post",
    "author",
    "python",
    "docker",
    "database",
    "api",
    "search",
    "kafka",
]

log = logging.getLogger("load-test")


# ------------------------------------------------------------------ shared test data


@dataclass
class Pools:
    """IDs the users request, discovered once before the users start."""

    user_ids: list[str] = field(default_factory=list)
    post_ids: list[str] = field(default_factory=list)
    article_ids: list[str] = field(default_factory=list)
    issue_ids: list[str] = field(default_factory=list)
    community_ids: list[str] = field(default_factory=list)
    tag_ids: list[str] = field(default_factory=list)


POOLS = Pools()
_user_numbers = itertools.count()


def _seed_username(number: int) -> str:
    return f"{USER_PREFIX}{number:04d}"


def _sign_in(session: requests.Session, base: str, username: str) -> dict[str, Any]:
    response = session.post(
        f"{base}{API}/auth/login",
        json={"identifier": username, "password": PASSWORD},
        timeout=30,
    )
    if response.status_code != 200:
        raise RuntimeError(
            f"sign-in as {username} returned {response.status_code}: {response.text[:200]}"
        )
    return response.json()


def _collect(
    session: requests.Session, url: str, *, limit: int = 50, max_items: int = 500
) -> list[dict[str, Any]]:
    """Follow a cursor-paginated collection and return up to `max_items` items."""
    items: list[dict[str, Any]] = []
    cursor: str | None = None
    while len(items) < max_items:
        params: dict[str, Any] = {"limit": limit}
        if cursor:
            params["cursor"] = cursor
        response = session.get(url, params=params, timeout=30)
        response.raise_for_status()
        page = response.json()
        items.extend(page.get("items", []))
        cursor = page.get("next_cursor")
        if not cursor:
            break
    return items[:max_items]


def discover_pools(base: str) -> Pools:
    """Sign in as the first seeded member and collect the IDs the mix requests."""
    pools = Pools()
    with requests.Session() as session:
        token = _sign_in(session, base, _seed_username(1))["access_token"]
        session.headers["Authorization"] = f"Bearer {token}"

        for number in range(1, SEED_USERS + 1):
            response = session.get(
                f"{base}{API}/users/by-username/{_seed_username(number)}", timeout=30
            )
            if response.status_code == 200:
                pools.user_ids.append(response.json()["id"])

        pools.post_ids = [p["id"] for p in _collect(session, f"{base}{API}/feed", limit=PAGE_SIZE)]
        pools.article_ids = [a["id"] for a in _collect(session, f"{base}{API}/articles")]
        pools.issue_ids = [i["id"] for i in _collect(session, f"{base}{API}/issues")]
        pools.community_ids = [
            c["id"]
            for c in _collect(session, f"{base}{API}/communities")
            if c.get("status") == "approved"
        ]
        response = session.get(f"{base}{API}/tags", timeout=30)
        response.raise_for_status()
        pools.tag_ids = [t["id"] for t in response.json().get("items", [])]

        session.post(f"{base}{API}/auth/logout", timeout=30)
    return pools


def _missing_pools(pools: Pools) -> list[str]:
    needed = {
        "performance-seed members": pools.user_ids,
        "posts in the home feed": pools.post_ids,
        "articles": pools.article_ids,
        "issues": pools.issue_ids,
        "approved communities": pools.community_ids,
    }
    return [name for name, values in needed.items() if not values]


# ------------------------------------------------------------------ per-bucket statistics


@dataclass
class BucketStats:
    samples_ms: list[float] = field(default_factory=list)
    errors: int = 0

    @property
    def count(self) -> int:
        return len(self.samples_ms)


STATS: dict[str, BucketStats] = {bucket: BucketStats() for bucket in BUCKETS}


def percentile(values: list[float], pct: float) -> float:
    """Nearest-rank percentile, the method `seed_performance.py` uses."""
    if not values:
        return 0.0
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, math.ceil(pct / 100.0 * len(ordered)) - 1))
    return ordered[index]


def bucket_rows() -> list[dict[str, Any]]:
    rows = []
    for bucket, (nfr, target) in BUCKETS.items():
        stats = STATS[bucket]
        p95 = percentile(stats.samples_ms, 95)
        error_pct = 100.0 * stats.errors / stats.count if stats.count else 0.0
        rows.append(
            {
                "bucket": bucket,
                "nfr": nfr,
                "requests": stats.count,
                "errors": stats.errors,
                "error_rate_pct": round(error_pct, 2),
                "p50_ms": round(percentile(stats.samples_ms, 50), 1),
                "p95_ms": round(p95, 1),
                "max_ms": round(max(stats.samples_ms), 1) if stats.samples_ms else 0.0,
                "target_p95_ms": target,
                "met": stats.count > 0 and p95 <= target and error_pct <= MAX_ERROR_PCT,
            }
        )
    return rows


def write_bucket_report(rows: list[dict[str, Any]]) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with (OUTPUT_DIR / "buckets.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    (OUTPUT_DIR / "buckets.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    lines = [
        "| Bucket | NFR | Requests | Errors | p50 (ms) | p95 (ms) | Target p95 (ms) | Met |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for row in rows:
        lines.append(
            f"| {row['bucket']} | {row['nfr']} | {row['requests']} | "
            f"{row['errors']} ({row['error_rate_pct']}%) | {row['p50_ms']} | {row['p95_ms']} | "
            f"≤ {row['target_p95_ms']:.0f} | {'yes' if row['met'] else '**no**'} |"
        )
    table = "\n".join(lines) + "\n"
    (OUTPUT_DIR / "buckets.md").write_text(table, encoding="utf-8")
    print("\nPer-bucket results (Test Spec §4.2):\n" + table)


@events.request.add_listener
def _record(name: str, response_time: float, exception: BaseException | None, **_: Any) -> None:
    bucket = name.split(":", 1)[0]
    stats = STATS.get(bucket)
    if stats is None:  # sign-in and refresh are not part of the mix
        return
    stats.samples_ms.append(response_time)
    if exception is not None:
        stats.errors += 1


@events.reset_stats.add_listener
def _reset(**_: Any) -> None:
    """`--reset-stats` drops the ramp-up; drop the bucket samples with it."""
    for bucket in STATS:
        STATS[bucket] = BucketStats()


@events.test_start.add_listener
def _prepare(environment: Environment, **_: Any) -> None:
    if not environment.host:
        raise RuntimeError("Set the target with --host, e.g. --host http://backend:8000")
    try:
        pools = discover_pools(environment.host.rstrip("/"))
    except Exception as exc:  # noqa: BLE001 - reported and the run is stopped
        log.error("Could not prepare the load test: %s", exc)
        log.error(
            "Seed the performance members with the same PERF_USER_PASSWORD "
            "(scripts/seed_performance.py --clean) and make sure the sign-in limit allows "
            "the run (make load-test raises it for the load-test stack)."
        )
        _abort(environment)
        return
    missing = _missing_pools(pools)
    if missing:
        log.error(
            "The stack has no %s: load the demo dataset (make seed-demo) and the "
            "performance seed before the run.",
            ", ".join(missing),
        )
        _abort(environment)
        return
    POOLS.__dict__.update(pools.__dict__)
    log.info(
        "Discovered %d members, %d posts, %d articles, %d issues, %d communities, %d tags.",
        len(pools.user_ids),
        len(pools.post_ids),
        len(pools.article_ids),
        len(pools.issue_ids),
        len(pools.community_ids),
        len(pools.tag_ids),
    )


def _abort(environment: Environment) -> None:
    environment.process_exit_code = 2
    if environment.runner is not None:
        # Quit from a new greenlet: the runner is still inside start() while test_start runs.
        gevent.spawn(environment.runner.quit)


@events.quitting.add_listener
def _report(environment: Environment, **_: Any) -> None:
    if not POOLS.user_ids:  # the run never started
        return
    rows = bucket_rows()
    write_bucket_report(rows)
    if ENFORCE_TARGETS and not all(row["met"] for row in rows):
        environment.process_exit_code = 1


# ------------------------------------------------------------------ the simulated member


class Member(HttpUser):
    """One member of the performance seed running the Test Spec §4.2 mix."""

    wait_time = between(WAIT_MIN, WAIT_MAX)

    def on_start(self) -> None:
        while not POOLS.user_ids:  # preparation failed: idle until the runner quits
            gevent.sleep(1)
        number = next(_user_numbers) % SEED_USERS + 1
        self.username = _seed_username(number)
        self.user_id: str | None = None
        self._sign_in()

    # ---- authentication (not measured)

    def _use_token(self, body: dict[str, Any]) -> None:
        self.client.headers["Authorization"] = f"Bearer {body['access_token']}"
        lifetime = float(body.get("expires_in", 900))
        self.token_renew_at = time.monotonic() + max(30.0, lifetime - 60.0)
        user = body.get("user") or {}
        self.user_id = user.get("id", self.user_id)

    def _sign_in(self) -> None:
        with self.client.post(
            f"{API}/auth/login",
            json={"identifier": self.username, "password": PASSWORD},
            name="auth: sign in",
            catch_response=True,
        ) as response:
            if response.status_code != 200:
                response.failure(f"sign-in as {self.username}: {response.status_code}")
                raise StopUser()
            self._use_token(response.json())

    def _fresh_token(self) -> None:
        """Renew the 15-minute access token with the refresh cookie before it expires."""
        if time.monotonic() < self.token_renew_at:
            return
        with self.client.post(
            f"{API}/auth/refresh", name="auth: refresh", catch_response=True
        ) as response:
            if response.status_code == 200:
                self._use_token(response.json())
                return
            response.success()  # fall back to signing in again
        self._sign_in()

    def _other_user(self) -> str:
        while True:
            candidate = random.choice(POOLS.user_ids)
            if candidate != self.user_id or len(POOLS.user_ids) == 1:
                return candidate

    def _get(self, path: str, name: str, **params: Any) -> None:
        self._fresh_token()
        self.client.get(f"{API}{path}", params=params or None, name=name)

    # ---- reads: 60%

    @task(10)
    def home_feed(self) -> None:
        self._get("/feed", "reads: home feed", limit=PAGE_SIZE)

    @task(10)
    def profile(self) -> None:
        self._get(f"/users/{self._other_user()}", "reads: profile")

    @task(10)
    def post_detail(self) -> None:
        self._get(f"/posts/{random.choice(POOLS.post_ids)}", "reads: post")

    @task(10)
    def article_detail(self) -> None:
        self._get(f"/articles/{random.choice(POOLS.article_ids)}", "reads: article")

    @task(10)
    def issue_detail(self) -> None:
        self._get(f"/issues/{random.choice(POOLS.issue_ids)}", "reads: issue")

    @task(10)
    def community_feed(self) -> None:
        community = random.choice(POOLS.community_ids)
        self._get(f"/communities/{community}/posts", "reads: community feed", limit=PAGE_SIZE)

    # ---- non-media writes: 25%

    @task(7)
    def text_post(self) -> None:
        self._fresh_token()
        self.client.post(
            f"{API}/posts",
            json={"body": f"Load test post from {self.username} at {time.time():.3f}."},
            name="writes: text post",
        )

    @task(6)
    def comment(self) -> None:
        self._fresh_token()
        self.client.post(
            f"{API}/posts/{random.choice(POOLS.post_ids)}/comments",
            json={"body": f"Load test comment from {self.username}."},
            name="writes: comment",
        )

    @task(6)
    def like(self) -> None:
        self._fresh_token()
        self.client.put(
            f"{API}/posts/{random.choice(POOLS.post_ids)}/likes/me", name="writes: like"
        )

    @task(6)
    def follow(self) -> None:
        self._fresh_token()
        self.client.put(f"{API}/users/{self._other_user()}/followers/me", name="writes: follow")

    # ---- search: 15%

    @task(8)
    def keyword_search(self) -> None:
        self._get("/search", "search: keyword", q=random.choice(SEARCH_TERMS), size=PAGE_SIZE)

    @task(7)
    def filtered_search(self) -> None:
        params: dict[str, Any] = {"q": random.choice(SEARCH_TERMS), "size": PAGE_SIZE}
        if POOLS.tag_ids and random.random() < 0.5:
            params["type"] = random.choice(["article", "issue"])
            params["tag_id"] = random.choice(POOLS.tag_ids)
        else:
            params["type"] = random.choice(["post", "article", "issue", "community", "user"])
        self._get("/search", "search: filtered", **params)
