"""Integration and unit tests for WBS-5.4a/5.4b home feed query, pagination, and Redis cache."""

from __future__ import annotations

import logging
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import event, func, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.config import get_settings
from app.core.errors import AppException
from app.core.pagination import decode_cursor, encode_cursor
from app.core.redis import get_redis
from app.modules.account.models import User
from app.modules.community.models import (
    Community,
    CommunityMembership,
    CommunityRole,
    CommunityStatus,
)
from app.modules.post import cache, repository, service
from app.modules.post.models import Comment, Follow, Media, MediaKind, Post, PostLike
from scripts import seed_performance
from tests.factories import make_comment, make_community, make_post
from tests.postgres import requires_postgres

pytestmark = requires_postgres

BASE = "/api/v1"


@pytest.fixture(autouse=True)
def _flush_feed_redis(monkeypatch: pytest.MonkeyPatch, redis_store: Redis) -> None:
    """Ensure every feed test starts and finishes with an empty test Redis database."""
    monkeypatch.setattr("app.modules.post.cache.get_redis", lambda: redis_store)


@pytest.fixture
def fake_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, int]:
    """Stub presigned URL generation and track how many times URLs are minted."""
    state = {"presign_calls": 0}

    def presigned_get_url(key: str) -> str:
        state["presign_calls"] += 1
        return f"https://minio.example/media/{key}?call={state['presign_calls']}"

    monkeypatch.setattr(storage, "presigned_get_url", presigned_get_url)
    monkeypatch.setattr(storage, "delete_objects", lambda _keys: None)
    return state


def _seed_follow(session: Session, follower: User, followee: User) -> Follow:
    relation = Follow(follower_id=follower.id, followee_id=followee.id)
    session.add(relation)
    session.flush()
    return relation


def _make_approved_community(session: Session, admin: User):
    community = make_community(
        session,
        name=f"Feed Comm {uuid.uuid4().hex[:8]}",
        status=CommunityStatus.APPROVED,
        requested_by=admin.id,
        reviewed_at=datetime.now(UTC),
    )
    session.add(
        CommunityMembership(
            community_id=community.id,
            user_id=admin.id,
            role=CommunityRole.ADMIN,
        )
    )
    session.flush()
    return community


def _join(session: Session, community: Community, user: User) -> None:
    session.add(CommunityMembership(community_id=community.id, user_id=user.id))
    session.flush()


def test_empty_feed_returns_empty_cursor_page_for_new_member(
    client: TestClient,
    make_member,
    auth_headers,
) -> None:
    member = make_member()
    response = client.get(f"{BASE}/feed", headers=auth_headers(member))
    assert response.status_code == 200, response.text
    assert response.json() == {"items": [], "next_cursor": None}


def test_feed_requires_bearer_authentication(client: TestClient) -> None:
    response = client.get(f"{BASE}/feed")
    assert response.status_code == 401
    assert response.json()["code"] == "token_invalid"


@pytest.mark.parametrize(
    ("params", "expected_field"),
    [
        ({"limit": 0}, "limit"),
        ({"limit": 51}, "limit"),
        ({"limit": -1}, "limit"),
        ({"cursor": ""}, "cursor"),
        ({"cursor": "not-a-valid-cursor"}, "cursor"),
        ({"cursor": "%%%"}, "cursor"),
        ({"cursor": "a" * 1025}, "cursor"),
    ],
)
def test_feed_rejects_invalid_limit_and_malformed_cursors(
    params: dict[str, object],
    expected_field: str,
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
) -> None:
    viewer = make_member()
    response = client.get(f"{BASE}/feed", params=params, headers=auth_headers(viewer))
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error"
    assert any(err["field"] == expected_field for err in body["errors"])

    if expected_field == "limit":
        with pytest.raises(AppException) as exc_info:
            service.list_feed(session, viewer_id=viewer.id, limit=int(params["limit"]))
        assert exc_info.value.status_code == 422
        assert exc_info.value.errors[0].field == "limit"


def test_feed_rejects_foreign_or_other_viewer_cursors(
    client: TestClient,
    make_member,
    auth_headers,
) -> None:
    viewer = make_member()
    other = make_member()
    now = datetime.now(UTC)
    headers = auth_headers(viewer)

    for foreign_scope in (
        f"feed:{other.id}",
        f"user_posts:{viewer.id}",
        f"followers:{viewer.id}",
        f"community_posts:{uuid.uuid4()}",
    ):
        foreign_cursor = encode_cursor(foreign_scope, now, uuid.uuid4())
        resp = client.get(f"{BASE}/feed", params={"cursor": foreign_cursor}, headers=headers)
        assert resp.status_code == 422
        assert resp.json()["code"] == "validation_error"
        assert resp.json()["errors"][0]["field"] == "cursor"


def test_feed_contains_own_followed_and_joined_community_posts_newest_first(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member(username="feed_viewer", display_name="Feed Viewer")
    followed_a = make_member(username="followed_a", display_name="Followed A")
    followed_b = make_member(username="followed_b", display_name="Followed B")
    stranger = make_member(username="stranger_user", display_name="Stranger")

    _seed_follow(session, viewer, followed_a)
    _seed_follow(session, viewer, followed_b)

    approved_comm = _make_approved_community(session, viewer)
    _join(session, approved_comm, stranger)
    other_comm = _make_approved_community(session, followed_a)

    base_time = datetime(2026, 11, 20, 12, 0, 0, tzinfo=UTC)
    own_old = make_post(
        session,
        viewer,
        body="Viewer old home post",
        created_at=base_time,
    )
    followed_a_post = make_post(
        session,
        followed_a,
        body="Followed A home post",
        created_at=base_time + timedelta(minutes=1),
    )
    followed_b_post = make_post(
        session,
        followed_b,
        body="Followed B home post",
        created_at=base_time + timedelta(minutes=2),
    )
    own_new = make_post(
        session,
        viewer,
        body="Viewer newest home post",
        created_at=base_time + timedelta(minutes=3),
    )

    # Any member's post in a community the viewer has joined is included.
    joined_post = make_post(
        session,
        stranger,
        body="Unfollowed member's post in a joined community",
        community_id=approved_comm.id,
        created_at=base_time + timedelta(minutes=5),
    )

    # Posts that MUST be excluded from GET /feed (FR-21):
    make_post(
        session,
        stranger,
        body="Unfollowed user post",
        created_at=base_time + timedelta(minutes=4),
    )
    make_post(
        session,
        followed_a,
        body="Followed A post in a community the viewer has not joined",
        community_id=other_comm.id,
        created_at=base_time + timedelta(minutes=6),
    )

    response = client.get(f"{BASE}/feed", headers=auth_headers(viewer))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["next_cursor"] is None
    items = payload["items"]
    assert [item["id"] for item in items] == [
        str(joined_post.id),
        str(own_new.id),
        str(followed_b_post.id),
        str(followed_a_post.id),
        str(own_old.id),
    ]
    assert items[0]["community"] == {"id": str(approved_comm.id), "name": approved_comm.name}
    items = items[1:]
    assert all(item["community_id"] is None and item["community"] is None for item in items)
    assert items[0]["author"]["id"] == str(viewer.id)
    assert items[0]["author"]["followed_by_me"] is False
    assert items[1]["author"]["id"] == str(followed_b.id)
    assert items[1]["author"]["followed_by_me"] is True
    assert items[2]["author"]["id"] == str(followed_a.id)
    assert items[2]["author"]["followed_by_me"] is True


def test_feed_cursor_pagination_has_no_duplicates_or_gaps_even_when_posts_arrive_mid_walk(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
) -> None:
    viewer = make_member()
    followee_1 = make_member()
    followee_2 = make_member()
    _seed_follow(session, viewer, followee_1)
    _seed_follow(session, viewer, followee_2)

    base_time = datetime(2026, 11, 21, 9, 0, 0, tzinfo=UTC)
    authors = (viewer, followee_1, followee_2)
    seeded_posts: list[Post] = []
    # Include deliberate created_at ties (index // 2) to verify (created_at DESC, id DESC).
    for idx in range(7):
        post = make_post(
            session,
            authors[idx % len(authors)],
            body=f"Feed post {idx}",
            created_at=base_time + timedelta(seconds=idx // 2),
        )
        seeded_posts.append(post)

    expected_order = [
        str(p.id)
        for p in sorted(seeded_posts, key=lambda row: (row.created_at, row.id), reverse=True)
    ]

    headers = auth_headers(viewer)
    first_resp = client.get(f"{BASE}/feed", params={"limit": 2}, headers=headers)
    assert first_resp.status_code == 200
    page = first_resp.json()
    assert len(page["items"]) == 2
    assert page["next_cursor"] is not None

    # Insert brand-new posts by both viewer and followee_1 between page 1 and page 2 requests,
    # and invalidate the cache as a real post creation does.
    newer_followee_post = make_post(
        session,
        followee_1,
        body="Arrived between page 1 and page 2",
        created_at=base_time + timedelta(minutes=10),
    )
    newer_viewer_post = make_post(
        session,
        viewer,
        body="Viewer post arrived mid-pagination",
        created_at=base_time + timedelta(minutes=11),
    )
    cache.invalidate_feed_cache([viewer.id, followee_1.id], db=session)

    collected_ids = [item["id"] for item in page["items"]]
    seen_cursors: set[str] = set()
    while page["next_cursor"] is not None:
        cursor = page["next_cursor"]
        assert cursor not in seen_cursors
        seen_cursors.add(cursor)
        next_resp = client.get(
            f"{BASE}/feed",
            params={"limit": 2, "cursor": cursor},
            headers=headers,
        )
        assert next_resp.status_code == 200
        page = next_resp.json()
        collected_ids.extend(item["id"] for item in page["items"])

    # No duplicates and no gaps from the initial snapshot; newer posts did not shift pages.
    assert len(collected_ids) == len(set(collected_ids))
    assert collected_ids == expected_order

    # A fresh first-page request includes the newly created posts at the very top.
    refreshed = client.get(f"{BASE}/feed", params={"limit": 3}, headers=headers).json()
    assert [item["id"] for item in refreshed["items"][:2]] == [
        str(newer_viewer_post.id),
        str(newer_followee_post.id),
    ]


def test_feed_reflects_follow_and_unfollow_on_the_next_request(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    target = make_member()
    community = _make_approved_community(session, target)

    base_time = datetime(2026, 11, 22, 10, 0, 0, tzinfo=UTC)
    viewer_post = make_post(session, viewer, body="Viewer post", created_at=base_time)
    target_home_post = make_post(
        session,
        target,
        body="Target home post",
        created_at=base_time + timedelta(minutes=1),
    )
    make_post(
        session,
        target,
        body="Target community post",
        community_id=community.id,
        created_at=base_time + timedelta(minutes=2),
    )

    headers = auth_headers(viewer)

    # Before following target: only viewer's own post appears.
    initial = client.get(f"{BASE}/feed", headers=headers).json()
    assert [item["id"] for item in initial["items"]] == [str(viewer_post.id)]

    # Follow target via HTTP endpoint -> target's home post appears on the next request.
    follow_resp = client.put(f"{BASE}/users/{target.id}/followers/me", headers=headers)
    assert follow_resp.status_code == 201
    after_follow = client.get(f"{BASE}/feed", headers=headers).json()
    assert [item["id"] for item in after_follow["items"]] == [
        str(target_home_post.id),
        str(viewer_post.id),
    ]

    # Unfollow target via HTTP endpoint -> target's home post disappears on the next request.
    unfollow_resp = client.delete(f"{BASE}/users/{target.id}/followers/me", headers=headers)
    assert unfollow_resp.status_code == 200
    after_unfollow = client.get(f"{BASE}/feed", headers=headers).json()
    assert [item["id"] for item in after_unfollow["items"]] == [str(viewer_post.id)]


def test_deleted_post_never_appears_in_feed_and_deleted_cursor_anchor_still_advances(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)

    base_time = datetime(2026, 11, 22, 15, 0, 0, tzinfo=UTC)
    p1 = make_post(session, viewer, body="Post 1", created_at=base_time)
    p2 = make_post(session, followee, body="Post 2", created_at=base_time + timedelta(minutes=1))
    p3 = make_post(session, viewer, body="Post 3", created_at=base_time + timedelta(minutes=2))
    p4 = make_post(session, followee, body="Post 4", created_at=base_time + timedelta(minutes=3))

    headers = auth_headers(viewer)
    first_page = client.get(f"{BASE}/feed", params={"limit": 2}, headers=headers).json()
    assert [item["id"] for item in first_page["items"]] == [str(p4.id), str(p3.id)]
    cursor = first_page["next_cursor"]
    assert cursor is not None

    # Delete p3 (the cursor anchor itself) and p2 (which would have been on page 2).
    assert client.delete(f"{BASE}/posts/{p3.id}", headers=headers).status_code == 204
    assert client.delete(f"{BASE}/posts/{p2.id}", headers=auth_headers(followee)).status_code == 204

    # Continuing from the cursor still works without looking up p3 and skips deleted p2 (FR-14).
    second_page = client.get(
        f"{BASE}/feed",
        params={"limit": 2, "cursor": cursor},
        headers=headers,
    ).json()
    assert [item["id"] for item in second_page["items"]] == [str(p1.id)]
    assert second_page["next_cursor"] is None

    # Fresh feed fetch contains only live posts [p4, p1].
    fresh = client.get(f"{BASE}/feed", headers=headers).json()
    assert [item["id"] for item in fresh["items"]] == [str(p4.id), str(p1.id)]


def test_cache_seam_list_feed_post_ids_and_fresh_hydration(
    session: Session,
    make_member,
    monkeypatch: pytest.MonkeyPatch,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)

    base_time = datetime(2026, 11, 23, 8, 0, 0, tzinfo=UTC)
    older_post = make_post(session, viewer, body="Older post", created_at=base_time)
    newer_post = make_post(
        session,
        followee,
        body="Newer post with media",
        created_at=base_time + timedelta(minutes=1),
    )
    media = Media(
        owner_id=followee.id,
        post_id=newer_post.id,
        position=0,
        kind=MediaKind.IMAGE,
        object_key=f"media/{followee.id}/chart.png",
        content_type="image/png",
        size_bytes=2048,
    )
    session.add(media)
    session.flush()

    # 1. repository.list_feed_post_ids returns ordered (id, created_at) pairs (up to limit + 1).
    keys_page_1 = repository.list_feed_post_ids(session, viewer.id, None, 1)
    assert keys_page_1 == [
        (newer_post.id, newer_post.created_at),
        (older_post.id, older_post.created_at),
    ]

    cursor_marker = decode_cursor(
        encode_cursor(f"feed:{viewer.id}", newer_post.created_at, newer_post.id),
        f"feed:{viewer.id}",
    )
    keys_page_2 = repository.list_feed_post_ids(session, viewer.id, cursor_marker, 1)
    assert keys_page_2 == [(older_post.id, older_post.created_at)]
    assert repository.get_posts_by_ids(session, []) == []

    # 2. Simulate WBS-5.4b caching list_feed_post_ids while likes, comments, and URLs change.
    cached_keys = [
        (newer_post.id, newer_post.created_at),
        (older_post.id, older_post.created_at),
    ]
    monkeypatch.setattr(
        repository,
        "list_feed_post_ids",
        lambda _db, _viewer_id, _cursor, _limit: cached_keys,
    )

    page_before = service.list_feed(session, viewer_id=viewer.id, limit=2)
    assert page_before.items[0].like_count == 0
    assert page_before.items[0].comment_count == 0
    assert page_before.items[0].liked_by_me is False
    first_url = page_before.items[0].media[0].url

    # Add a like from viewer, one live comment, and one soft-deleted placeholder comment.
    session.add(PostLike(post_id=newer_post.id, user_id=viewer.id))
    make_comment(session, newer_post, viewer)
    placeholder = Comment(
        post_id=newer_post.id,
        author_id=None,
        body=None,
        deleted_at=datetime.now(UTC),
    )
    session.add(placeholder)
    session.flush()

    page_after = service.list_feed(session, viewer_id=viewer.id, limit=2)
    assert page_after.items[0].like_count == 1
    assert page_after.items[0].comment_count == 1
    assert page_after.items[0].liked_by_me is True
    # Presigned URL is freshly generated on each hydration call.
    assert page_after.items[0].media[0].url != first_url

    # 3. If a cached page's posts are deleted before hydration, next_cursor is still built from
    # the last (id, created_at) pair returned by list_feed_post_ids so paging does not stop early.
    cache.invalidate_feed_cache([viewer.id], db=session)
    ghost_id = uuid.uuid4()
    ghost_created_at = base_time + timedelta(minutes=5)
    stale_page_keys = [
        (ghost_id, ghost_created_at),
        (newer_post.id, newer_post.created_at),
    ]
    monkeypatch.setattr(
        repository,
        "list_feed_post_ids",
        lambda _db, _viewer_id, _cursor, _limit: stale_page_keys,
    )
    dropped_page = service.list_feed(session, viewer_id=viewer.id, limit=1)
    assert dropped_page.items == []
    assert dropped_page.next_cursor == encode_cursor(
        f"feed:{viewer.id}",
        ghost_created_at,
        ghost_id,
    )


@pytest.mark.parametrize(
    "failing_target",
    ["list_feed_post_ids", "get_posts_by_ids", "get_post_engagement"],
)
def test_feed_maps_database_errors_to_503_service_unavailable(
    failing_target: str,
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    viewer = make_member()
    make_post(session, viewer, body="DB error probe")

    def db_down(*_args, **_kwargs):
        raise OperationalError("SELECT", {}, RuntimeError("secret pg connection failure"))

    monkeypatch.setattr(repository, failing_target, db_down)
    response = client.get(f"{BASE}/feed", headers=auth_headers(viewer))
    assert response.status_code == 503
    assert response.json()["code"] == "service_unavailable"
    assert "secret pg connection failure" not in response.text


def test_seed_performance_script_and_explain_analyze_use_ix_posts_author_feed(
    session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    @contextmanager
    def session_factory():
        yield session

    # Validation guards
    with pytest.raises(seed_performance.PerformanceSeedError, match="at least 2"):
        seed_performance.seed_performance_data(
            session,
            seed_performance.PerformanceSeedConfig(users=1, follows=0, posts=0),
        )
    with pytest.raises(seed_performance.PerformanceSeedError, match="between 0 and"):
        seed_performance.seed_performance_data(
            session,
            seed_performance.PerformanceSeedConfig(users=3, follows=99, posts=0),
        )
    with pytest.raises(seed_performance.PerformanceSeedError, match="non-negative"):
        seed_performance.seed_performance_data(
            session,
            seed_performance.PerformanceSeedConfig(users=3, follows=2, posts=-1),
        )

    assert (
        seed_performance.main(
            ["--users", "1"],
            session_factory=session_factory,
        )
        == 1
    )

    # Seed performance dataset via CLI main() with --benchmark
    exit_code = seed_performance.main(
        [
            "--users",
            "60",
            "--follows",
            "180",
            "--posts",
            "1800",
            "--clean",
            "--benchmark",
            "--benchmark-requests",
            "10",
        ],
        session_factory=session_factory,
    )
    assert exit_code == 0

    # Idempotent re-run without --clean creates nothing new
    summary_repeat = seed_performance.seed_performance_data(
        session,
        seed_performance.PerformanceSeedConfig(users=60, follows=180, posts=1800, clean=False),
    )
    assert summary_repeat["status"] == "exists"
    assert summary_repeat["users_created"] == 0

    bench = seed_performance.run_feed_benchmark(session, requests_count=6, page_limit=5)
    plan_text = "\n".join(bench.explain_first_page + bench.explain_cursor_page)
    assert "ix_posts_author_feed" in plan_text
    assert bench.p95_ms <= 300.0
    assert bench.cached_p95_ms <= 300.0

    # Clean-only removes all seeded perf_user_* rows
    assert seed_performance.main(["--clean-only"], session_factory=session_factory) == 0
    remaining = session.scalars(
        repository.select(User.id).where(
            User.username.like(f"{seed_performance.PERF_USER_PREFIX}%")
        )
    ).all()
    assert remaining == []

    # Production environment guard
    monkeypatch.setattr(seed_performance.get_settings(), "ENVIRONMENT", "production")
    with pytest.raises(seed_performance.PerformanceSeedError, match="production"):
        seed_performance.seed_performance_data(session)


def test_seeded_performance_member_can_sign_in(
    session: Session, client: TestClient, redis_store: Redis
) -> None:
    """The load test (WBS-12.3b) signs in as the seeded members, so their e-mail must pass
    the response schema: a reserved name such as `.local` made the login answer 500."""
    seed_performance.seed_performance_data(
        session,
        seed_performance.PerformanceSeedConfig(users=3, follows=2, posts=3, password="perf-pass-1"),
    )
    response = client.post(
        f"{BASE}/auth/login",
        json={"identifier": f"{seed_performance.PERF_USER_PREFIX}0001", "password": "perf-pass-1"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["user"]["email"].endswith(f"@{seed_performance.PERF_EMAIL_DOMAIN}")

    # Members left by an older seed with another e-mail domain are replaced, not kept.
    session.execute(
        update(User)
        .where(User.username.like(f"{seed_performance.PERF_USER_PREFIX}%"))
        .values(email=func.replace(User.email, "@perf.example.com", "@perf.aiconnect.local"))
    )
    summary = seed_performance.seed_performance_data(
        session,
        seed_performance.PerformanceSeedConfig(users=3, follows=2, posts=3, password="perf-pass-1"),
    )
    assert summary["status"] == "created"
    assert summary["users_deleted"] == 3


def test_seed_performance_password_comes_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(seed_performance.PERF_PASSWORD_ENV, raising=False)
    assert seed_performance.perf_password_from_env() == seed_performance.DEFAULT_PERF_PASSWORD

    monkeypatch.setenv(seed_performance.PERF_PASSWORD_ENV, "  load-test-pass-42  ")
    assert seed_performance.perf_password_from_env() == "load-test-pass-42"

    monkeypatch.setenv(seed_performance.PERF_PASSWORD_ENV, "short")
    with pytest.raises(seed_performance.PerformanceSeedError, match="8-128"):
        seed_performance.perf_password_from_env()

    monkeypatch.setenv(seed_performance.PERF_PASSWORD_ENV, "perf_user_0001")
    with pytest.raises(seed_performance.PerformanceSeedError, match="username"):
        seed_performance.perf_password_from_env()

    @contextmanager
    def no_database():
        yield None  # the password is checked before the database is touched

    assert seed_performance.main([], session_factory=no_database) == 1


@contextmanager
def _capture_sql_statements(session: Session):
    """Record every SQL statement executed on `session`'s connection inside the block."""
    statements: list[str] = []
    target = session.bind

    def _before_cursor_execute(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement)

    event.listen(target, "before_cursor_execute", _before_cursor_execute)
    try:
        yield statements
    finally:
        event.remove(target, "before_cursor_execute", _before_cursor_execute)


def test_feed_cache_hit_runs_no_id_query_and_matches_uncached_response(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)

    base_time = datetime(2026, 11, 25, 10, 0, 0, tzinfo=UTC)
    make_post(session, viewer, body="Own post", created_at=base_time)
    make_post(
        session,
        followee,
        body="Followee post",
        created_at=base_time + timedelta(minutes=1),
    )

    headers = auth_headers(viewer)
    key = cache.feed_data_key(viewer.id, 0)
    assert key == f"feed:v1:{viewer.id}:0"
    assert not redis_store.exists(key)

    with (
        patch.object(
            repository,
            "list_feed_post_ids",
            wraps=repository.list_feed_post_ids,
        ) as spy_id_query,
        _capture_sql_statements(session) as miss_sql,
    ):
        miss_resp = client.get(f"{BASE}/feed", headers=headers)

    assert miss_resp.status_code == 200
    assert spy_id_query.call_count == 1
    assert redis_store.exists(key) == 1
    ttl = redis_store.ttl(key)
    assert 0 < ttl <= get_settings().FEED_CACHE_TTL_SECONDS
    assert any("UNION ALL" in sql for sql in miss_sql)

    with (
        patch.object(
            repository,
            "list_feed_post_ids",
            wraps=repository.list_feed_post_ids,
        ) as spy_id_query_hit,
        _capture_sql_statements(session) as hit_sql,
    ):
        hit_resp = client.get(f"{BASE}/feed", headers=headers)

    assert hit_resp.status_code == 200
    assert hit_resp.json() == miss_resp.json()
    assert spy_id_query_hit.call_count == 0
    assert not any("UNION ALL" in sql for sql in hit_sql)
    assert len(hit_sql) == len(miss_sql) - 1

    # An empty feed cached in Redis runs 0 SQL queries on a cache hit in service.list_feed.
    newcomer = make_member()
    assert service.list_feed(session, viewer_id=newcomer.id).items == []
    with _capture_sql_statements(session) as empty_hit_sql:
        cached_empty = service.list_feed(session, viewer_id=newcomer.id)
    assert cached_empty.items == []
    assert cached_empty.next_cursor is None
    assert empty_hit_sql == []


def test_feed_cache_serves_pages_inside_window_and_queries_db_beyond_window(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "FEED_CACHE_SIZE", 4)
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)

    base_time = datetime(2026, 11, 25, 12, 0, 0, tzinfo=UTC)
    posts = [
        make_post(
            session,
            followee if idx % 2 else viewer,
            body=f"Window post {idx}",
            created_at=base_time + timedelta(minutes=idx),
        )
        for idx in range(6)
    ]
    expected_ids = [str(p.id) for p in reversed(posts)]
    headers = auth_headers(viewer)

    # First collect the uncached 3-page walk (by invalidating before each page).
    uncached_pages: list[dict] = []
    cursor: str | None = None
    for _ in range(3):
        cache.invalidate_feed_cache([viewer.id], redis=redis_store)
        params: dict[str, object] = {"limit": 2}
        if cursor is not None:
            params["cursor"] = cursor
        resp = client.get(f"{BASE}/feed", params=params, headers=headers)
        assert resp.status_code == 200
        page_data = resp.json()
        uncached_pages.append(page_data)
        cursor = page_data["next_cursor"]

    cache.invalidate_feed_cache([viewer.id], redis=redis_store)

    with patch.object(
        repository,
        "list_feed_post_ids",
        wraps=repository.list_feed_post_ids,
    ) as spy_id_query:
        # Page 1 (items 0..1): cache miss -> 1 ID query populates the 4-item window.
        p1 = client.get(f"{BASE}/feed", params={"limit": 2}, headers=headers).json()
        assert spy_id_query.call_count == 1
        assert p1 == uncached_pages[0]

        # Repeat Page 1: cache hit -> 0 ID queries.
        p1_repeat = client.get(f"{BASE}/feed", params={"limit": 2}, headers=headers).json()
        assert spy_id_query.call_count == 1
        assert p1_repeat == uncached_pages[0]

        # Page 2 (items 2..3): still inside the 4-item window -> 0 ID queries!
        p2 = client.get(
            f"{BASE}/feed",
            params={"limit": 2, "cursor": p1["next_cursor"]},
            headers=headers,
        ).json()
        assert spy_id_query.call_count == 1
        assert p2 == uncached_pages[1]

        # Page 3 (items 4..5): outside the 4-item window -> falls back to database (1 ID query).
        p3 = client.get(
            f"{BASE}/feed",
            params={"limit": 2, "cursor": p2["next_cursor"]},
            headers=headers,
        ).json()
        assert spy_id_query.call_count == 2
        assert p3 == uncached_pages[2]

    all_ids = [item["id"] for page in (p1, p2, p3) for item in page["items"]]
    assert all_ids == expected_ids


def test_feed_cache_invalidates_on_post_create_delete_and_not_on_text_edit(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    followee = make_member()
    unfollowed = make_member()
    _seed_follow(session, viewer, followee)

    viewer_headers = auth_headers(viewer)
    followee_headers = auth_headers(followee)
    unfollowed_headers = auth_headers(unfollowed)

    viewer_gen = cache.feed_gen_key(viewer.id)
    followee_gen = cache.feed_gen_key(followee.id)
    unfollowed_gen = cache.feed_gen_key(unfollowed.id)

    # Warm all three users' caches (generation 0).
    for hdrs in (viewer_headers, followee_headers, unfollowed_headers):
        assert client.get(f"{BASE}/feed", headers=hdrs).status_code == 200
    assert (
        redis_store.exists(
            cache.feed_data_key(viewer.id, 0),
            cache.feed_data_key(followee.id, 0),
            cache.feed_data_key(unfollowed.id, 0),
        )
        == 3
    )
    assert redis_store.get(viewer_gen) is None
    assert redis_store.get(followee_gen) is None
    assert redis_store.get(unfollowed_gen) is None

    # 1. Followee creates a post -> invalidates followee and viewer (follower), not unfollowed.
    create_resp = client.post(
        f"{BASE}/posts",
        json={"body": "Fresh post from followee"},
        headers=followee_headers,
    )
    assert create_resp.status_code == 201
    post_id = create_resp.json()["id"]
    assert int(redis_store.get(followee_gen)) == 1
    assert int(redis_store.get(viewer_gen)) == 1
    assert redis_store.get(unfollowed_gen) is None

    # Next feed request for viewer and followee repopulates cache at generation 1 with the new post.
    viewer_feed = client.get(f"{BASE}/feed", headers=viewer_headers).json()
    assert [item["id"] for item in viewer_feed["items"]] == [post_id]
    assert client.get(f"{BASE}/feed", headers=followee_headers).status_code == 200
    assert (
        redis_store.exists(cache.feed_data_key(viewer.id, 1), cache.feed_data_key(followee.id, 1))
        == 2
    )

    # 2. Editing a post's text changes no order -> NO invalidation, and hydration serves new text.
    edit_resp = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "Updated post text while cached"},
        headers=followee_headers,
    )
    assert edit_resp.status_code == 200
    assert int(redis_store.get(followee_gen)) == 1
    assert int(redis_store.get(viewer_gen)) == 1
    assert (
        redis_store.exists(cache.feed_data_key(viewer.id, 1), cache.feed_data_key(followee.id, 1))
        == 2
    )

    with patch.object(
        repository,
        "list_feed_post_ids",
        wraps=repository.list_feed_post_ids,
    ) as spy_id_query:
        after_edit = client.get(f"{BASE}/feed", headers=viewer_headers).json()
        assert spy_id_query.call_count == 0
    assert after_edit["items"][0]["body"] == "Updated post text while cached"
    assert after_edit["items"][0]["edited_at"] is not None

    # 3. Deleting the post invalidates followee and viewer caches; post disappears on next read.
    del_resp = client.delete(f"{BASE}/posts/{post_id}", headers=followee_headers)
    assert del_resp.status_code == 204
    assert int(redis_store.get(followee_gen)) == 2
    assert int(redis_store.get(viewer_gen)) == 2
    assert client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"] == []


def test_feed_cache_invalidates_on_follow_unfollow_and_account_deletion(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    target = make_member()
    target_post = make_post(session, target, body="Target post")

    viewer_headers = auth_headers(viewer)
    target_headers = auth_headers(target)
    viewer_gen = cache.feed_gen_key(viewer.id)
    target_gen = cache.feed_gen_key(target.id)

    # Warm both caches before following (generation 0).
    assert client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"] == []
    assert len(client.get(f"{BASE}/feed", headers=target_headers).json()["items"]) == 1
    assert (
        redis_store.exists(cache.feed_data_key(viewer.id, 0), cache.feed_data_key(target.id, 0))
        == 2
    )
    assert redis_store.get(viewer_gen) is None
    assert redis_store.get(target_gen) is None

    # 1. Follow target -> increments follower's generation counter, leaves target intact.
    assert (
        client.put(f"{BASE}/users/{target.id}/followers/me", headers=viewer_headers).status_code
        == 201
    )
    assert int(redis_store.get(viewer_gen)) == 1
    assert redis_store.get(target_gen) is None
    assert [
        item["id"] for item in client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"]
    ] == [str(target_post.id)]
    assert redis_store.exists(cache.feed_data_key(viewer.id, 1)) == 1

    # 2. Unfollow target -> increments follower's generation counter.
    assert (
        client.delete(f"{BASE}/users/{target.id}/followers/me", headers=viewer_headers).status_code
        == 200
    )
    assert int(redis_store.get(viewer_gen)) == 2
    assert client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"] == []

    # 3. Follow target again, warm both caches, then target deletes account -> both incremented.
    assert (
        client.put(f"{BASE}/users/{target.id}/followers/me", headers=viewer_headers).status_code
        == 201
    )
    assert len(client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"]) == 1
    assert len(client.get(f"{BASE}/feed", headers=target_headers).json()["items"]) == 1
    assert int(redis_store.get(viewer_gen)) == 3
    assert redis_store.get(target_gen) is None

    del_account_resp = client.post(
        f"{BASE}/users/me/deletion",
        json={"password": "Test_password_123"},
        headers=target_headers,
    )
    assert del_account_resp.status_code == 204
    assert int(redis_store.get(target_gen)) == 1
    assert int(redis_store.get(viewer_gen)) == 4
    assert client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"] == []


def test_rolled_back_writes_do_not_invalidate_cache_and_failed_invalidation_is_logged(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    viewer = make_member()
    author = make_member()
    _seed_follow(session, viewer, author)
    existing_post = make_post(session, author, body="Existing post")
    session.commit()

    viewer_headers = auth_headers(viewer)
    author_headers = auth_headers(author)
    viewer_gen = cache.feed_gen_key(viewer.id)
    author_gen = cache.feed_gen_key(author.id)

    # Warm both caches.
    assert len(client.get(f"{BASE}/feed", headers=viewer_headers).json()["items"]) == 1
    assert len(client.get(f"{BASE}/feed", headers=author_headers).json()["items"]) == 1
    assert redis_store.get(viewer_gen) is None
    assert redis_store.get(author_gen) is None

    # 1. Rolled-back post deletion (simulated DB failure on delete_post) leaves Redis keys intact.
    def fail_delete(*_args, **_kwargs):
        raise OperationalError("DELETE", {}, RuntimeError("delete failed"))

    with patch.object(repository, "delete_post", side_effect=fail_delete):
        resp = client.delete(f"{BASE}/posts/{existing_post.id}", headers=author_headers)
        assert resp.status_code == 503
    assert redis_store.get(viewer_gen) is None
    assert redis_store.get(author_gen) is None

    # 2. Rolled-back delete_user_content inside a nested transaction invalidates nothing.
    with session.begin_nested() as nested:
        service.delete_user_content(session, author.id)
        nested.rollback()
    assert redis_store.get(viewer_gen) is None
    assert redis_store.get(author_gen) is None

    # 3. Failed Redis invalidation during after-commit is logged and never fails the write.
    def broken_pipe(*_args, **_kwargs):
        raise RedisError("redis pipeline failed")

    monkeypatch.setattr(redis_store, "pipeline", broken_pipe)
    with caplog.at_level(logging.WARNING, logger="app.modules.post"):
        create_resp = client.post(
            f"{BASE}/posts",
            json={"body": "Succeeds despite Redis pipeline failure"},
            headers=author_headers,
        )
    assert create_resp.status_code == 201
    assert "Failed to invalidate feed cache" in caplog.text


def test_with_redis_stopped_or_corrupt_feed_falls_back_to_db_and_logs_warning(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    unreachable_redis: Redis,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    fake_storage: dict[str, int],
) -> None:
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)

    base_time = datetime(2026, 11, 26, 9, 0, 0, tzinfo=UTC)
    make_post(session, viewer, body="Viewer post", created_at=base_time)
    make_post(
        session,
        followee,
        body="Followee post",
        created_at=base_time + timedelta(minutes=1),
    )

    headers = auth_headers(viewer)
    cached_resp = client.get(f"{BASE}/feed", headers=headers)
    assert cached_resp.status_code == 200
    expected_payload = cached_resp.json()

    # 1. With Redis stopped (unreachable_redis), GET /feed logs a warning and returns same page.
    # Override CurrentUser so authentication succeeds and the feed route receives unreachable_redis.
    from app.modules.account.dependencies import get_current_user

    viewer_user = service.account_service.get_public_users(session, [viewer.id])[viewer.id]
    client.app.dependency_overrides[get_current_user] = lambda: viewer_user
    client.app.dependency_overrides[get_redis] = lambda: unreachable_redis
    with caplog.at_level(logging.WARNING, logger="app.modules.post"):
        fallback_resp = client.get(f"{BASE}/feed", headers=headers)
    assert fallback_resp.status_code == 200
    assert fallback_resp.json() == expected_payload
    assert "Redis unavailable while reading feed cache" in caplog.text

    # Restore overrides and verify corrupt JSON payload + failed Redis write fallback
    client.app.dependency_overrides.pop(get_current_user, None)
    client.app.dependency_overrides[get_redis] = lambda: redis_store
    redis_store.set(cache.feed_data_key(viewer.id, 0), "{not-valid-json")

    def fail_set(*_args, **_kwargs):
        raise RedisError("redis set failed")

    monkeypatch.setattr(redis_store, "set", fail_set)
    caplog.clear()
    with caplog.at_level(logging.WARNING, logger="app.modules.post"):
        corrupt_resp = client.get(f"{BASE}/feed", headers=headers)
    assert corrupt_resp.status_code == 200
    assert corrupt_resp.json() == expected_payload
    assert "Corrupt feed cache payload" in caplog.text
    assert "Redis unavailable while writing feed cache" in caplog.text


def test_feed_cache_generation_counter_prevents_stale_window_race_condition(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
) -> None:
    """Verify concurrent invalidation during cache miss writes to obsolete key."""
    viewer = make_member()
    followee = make_member()
    _seed_follow(session, viewer, followee)
    p1 = make_post(session, viewer, body="Initial post")
    session.commit()

    headers = auth_headers(viewer)
    followee_headers = auth_headers(followee)

    # 1. Viewer starts feed request at gen 0; before writing window to Redis, followee posts.
    original_set = redis_store.set

    def delayed_cache_fill_with_concurrent_post(name, value, **kwargs):
        resp = client.post(
            f"{BASE}/posts",
            json={"body": "Concurrent post while viewer fills cache"},
            headers=followee_headers,
        )
        assert resp.status_code == 201
        return original_set(name, value, **kwargs)

    with patch.object(redis_store, "set", side_effect=delayed_cache_fill_with_concurrent_post):
        miss_resp = client.get(f"{BASE}/feed", headers=headers)
        assert miss_resp.status_code == 200

    # Viewer's generation counter was incremented to 1 by the followee post commit.
    assert int(redis_store.get(cache.feed_gen_key(viewer.id))) == 1
    # The stale window was written to gen 0 (key ending in :0).
    assert redis_store.exists(cache.feed_data_key(viewer.id, 0)) == 1

    # 2. Viewer's subsequent feed request reads generation 1, misses gen 0, and gets fresh post!
    next_feed = client.get(f"{BASE}/feed", headers=headers).json()
    items = next_feed["items"]
    assert len(items) == 2
    assert items[0]["body"] == "Concurrent post while viewer fills cache"
    assert items[1]["id"] == str(p1.id)
    # The new window is cached at gen 1.
    assert redis_store.exists(cache.feed_data_key(viewer.id, 1)) == 1


def test_community_post_create_and_delete_refresh_the_feeds_of_members_only(
    client: TestClient,
    session: Session,
    redis_store: Redis,
    make_member,
    auth_headers,
) -> None:
    """A community post is in its members' feeds, not in those of the author's followers."""
    admin = make_member()
    member = make_member()
    follower = make_member()
    _seed_follow(session, follower, admin)
    community = _make_approved_community(session, admin)
    _join(session, community, member)
    session.commit()

    def feed_ids(user: User) -> list[str]:
        response = client.get(f"{BASE}/feed", headers=auth_headers(user))
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()["items"]]

    # Warm every cache, so a missing invalidation would show an old window.
    assert [feed_ids(user) for user in (admin, member, follower)] == [[], [], []]

    created = client.post(
        f"{BASE}/posts",
        json={"body": "Community announcement", "community_id": str(community.id)},
        headers=auth_headers(admin),
    )
    assert created.status_code == 201
    assert created.json()["community"] == {"id": str(community.id), "name": community.name}
    post_id = created.json()["id"]
    assert [feed_ids(user) for user in (admin, member, follower)] == [[post_id], [post_id], []]
    assert redis_store.get(cache.feed_gen_key(follower.id)) is None

    deleted = client.delete(f"{BASE}/posts/{post_id}", headers=auth_headers(admin))
    assert deleted.status_code == 204
    assert [feed_ids(user) for user in (admin, member, follower)] == [[], [], []]
    assert redis_store.get(cache.feed_gen_key(follower.id)) is None


def test_feed_follows_joining_leaving_and_being_removed(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin = make_member()
    member = make_member()
    community = _make_approved_community(session, admin)
    post = make_post(session, admin, body="For members", community_id=community.id)
    session.commit()
    headers = auth_headers(member)
    membership = f"{BASE}/communities/{community.id}/members"

    def feed_ids() -> list[str]:
        return [item["id"] for item in client.get(f"{BASE}/feed", headers=headers).json()["items"]]

    assert feed_ids() == []
    assert client.put(f"{membership}/me", headers=headers).status_code == 201
    assert feed_ids() == [str(post.id)]
    assert client.delete(f"{membership}/me", headers=headers).status_code == 204
    assert feed_ids() == []
    assert client.put(f"{membership}/me", headers=headers).status_code == 201
    assert feed_ids() == [str(post.id)]
    removed = client.delete(f"{membership}/{member.id}", headers=auth_headers(admin))
    assert removed.status_code == 204
    assert feed_ids() == []


@pytest.mark.parametrize("action", ["archive", "delete"])
def test_archiving_or_deleting_a_community_clears_its_posts_from_both_feeds(
    action: str, client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    owner = make_member()
    platform_admin = make_admin()
    community = _make_approved_community(session, owner)
    home = make_post(session, owner, body="Outside")
    inside = make_post(session, owner, body="Inside", community_id=community.id)
    session.commit()
    headers = auth_headers(owner)

    def ids(path: str) -> set[str]:
        return {item["id"] for item in client.get(f"{BASE}{path}", headers=headers).json()["items"]}

    assert ids("/feed") == ids("/feed/latest") == {str(home.id), str(inside.id)}
    path = f"{BASE}/communities/{community.id}"
    admin_headers = auth_headers(platform_admin)
    if action == "archive":
        response = client.put(f"{path}/status", json={"status": "archived"}, headers=admin_headers)
        assert response.status_code == 200, response.text
    else:
        assert client.delete(path, headers=admin_headers).status_code == 204
    assert ids("/feed") == ids("/feed/latest") == {str(home.id)}


def test_a_cached_window_never_shows_a_post_of_an_archived_community(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    """Even when the invalidation was lost, e.g. because Redis was down for a moment."""
    owner = make_member()
    community = _make_approved_community(session, owner)
    make_post(session, owner, body="Inside", community_id=community.id)
    session.commit()
    headers = auth_headers(owner)
    assert len(client.get(f"{BASE}/feed", headers=headers).json()["items"]) == 1

    community.status = CommunityStatus.ARCHIVED
    community.archived_at = datetime.now(UTC)
    session.commit()
    assert client.get(f"{BASE}/feed", headers=headers).json()["items"] == []


# --- Latest (FR-88) ------------------------------------------------------------------------


def test_latest_lists_every_visible_post_newest_first_for_guests_and_members(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    author = make_member()
    viewer = make_member()
    _seed_follow(session, viewer, author)
    community = _make_approved_community(session, author)
    archived = _make_approved_community(session, author)
    archived.status = CommunityStatus.ARCHIVED
    archived.archived_at = datetime.now(UTC)
    base_time = datetime(2026, 11, 20, 12, 0, 0, tzinfo=UTC)
    posts = [
        make_post(
            session,
            author,
            body=f"Post {index}",
            community_id=community.id if index % 2 else None,
            created_at=base_time + timedelta(minutes=index // 2),
        )
        for index in range(5)
    ]
    make_post(
        session,
        author,
        body="Hidden",
        community_id=archived.id,
        created_at=base_time + timedelta(hours=1),
    )
    session.add(PostLike(post_id=posts[0].id, user_id=viewer.id))
    session.commit()
    expected = [
        str(post.id)
        for post in sorted(posts, key=lambda row: (row.created_at, row.id), reverse=True)
    ]

    def walk(headers: dict[str, str]) -> list[dict]:
        items: list[dict] = []
        cursor = None
        while True:
            params = {"limit": 2, **({"cursor": cursor} if cursor else {})}
            response = client.get(f"{BASE}/feed/latest", params=params, headers=headers)
            assert response.status_code == 200, response.text
            items += response.json()["items"]
            cursor = response.json()["next_cursor"]
            if cursor is None:
                return items

    as_guest = walk({})
    as_member = walk(auth_headers(viewer))
    assert [item["id"] for item in as_guest] == expected
    assert [item["id"] for item in as_member] == expected
    assert not any(item["liked_by_me"] or item["author"]["followed_by_me"] for item in as_guest)
    assert all(item["author"]["followed_by_me"] for item in as_member)
    assert [item["id"] for item in as_member if item["liked_by_me"]] == [str(posts[0].id)]
    assert [item["like_count"] for item in as_guest if item["id"] == str(posts[0].id)] == [1]
    for item in as_guest:
        named = {"id": str(community.id), "name": community.name} if item["community_id"] else None
        assert item["community"] == named


def test_latest_rejects_a_bad_token_a_bad_limit_and_a_foreign_cursor(
    client: TestClient, session: Session
) -> None:
    path = f"{BASE}/feed/latest"
    # A stale token must fail, so that the client refreshes it instead of reading as a guest.
    assert client.get(path, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get(path, params={"limit": 51}).status_code == 422
    foreign = encode_cursor(f"feed:{uuid.uuid4()}", datetime.now(UTC), uuid.uuid4())
    assert client.get(path, params={"cursor": foreign}).status_code == 422
    with pytest.raises(AppException) as exc_info:
        service.list_latest(session, viewer_id=None, limit=0)
    assert exc_info.value.status_code == 422


def test_latest_maps_database_errors_to_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(*_args, **_kwargs):
        raise OperationalError("SELECT", {}, Exception("secret"))

    monkeypatch.setattr(repository, "list_latest_posts", fail)
    response = client.get(f"{BASE}/feed/latest")
    assert response.status_code == 503
    assert "secret" not in response.text


def test_nested_transaction_soft_rollback_preserves_outer_pending_invalidation(
    session: Session,
    redis_store: Redis,
    make_member,
) -> None:
    """A soft rollback from a savepoint must not discard invalidations queued by outer tx."""
    user = make_member()
    session.commit()

    # Outer transaction queues an invalidation for user.
    cache.schedule_feed_invalidation(session, [user.id])
    assert redis_store.get(cache.feed_gen_key(user.id)) is None

    # Nested savepoint begins and rolls back (e.g. handled inner exception).
    with session.begin_nested() as nested:
        nested.rollback()

    # The pending invalidation should still be present in session.info.
    assert user.id in session.info[cache._PENDING_IDS_KEY]

    # Outer transaction commits -> invalidation runs and increments generation counter!
    session.commit()
    assert int(redis_store.get(cache.feed_gen_key(user.id))) == 1
