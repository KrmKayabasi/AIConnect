"""Integration and unit tests for WBS-5.4a home feed query, cursor pagination, and GET /feed."""

from __future__ import annotations

import uuid
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import AppException
from app.core.pagination import decode_cursor, encode_cursor
from app.modules.account.models import User
from app.modules.community.models import CommunityMembership, CommunityRole, CommunityStatus
from app.modules.post import repository, service
from app.modules.post.models import Comment, Follow, Media, MediaKind, Post, PostLike
from scripts import seed_performance
from tests.factories import make_comment, make_community, make_post
from tests.postgres import requires_postgres

pytestmark = requires_postgres

BASE = "/api/v1"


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


def test_feed_contains_exact_caller_and_followee_non_community_posts_newest_first(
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
    session.add(
        CommunityMembership(
            community_id=approved_comm.id,
            user_id=followed_a.id,
            role=CommunityRole.MEMBER,
        )
    )
    session.flush()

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

    # Posts that MUST be excluded from GET /feed (FR-21):
    make_post(
        session,
        stranger,
        body="Unfollowed user post",
        created_at=base_time + timedelta(minutes=4),
    )
    make_post(
        session,
        viewer,
        body="Viewer post in approved community",
        community_id=approved_comm.id,
        created_at=base_time + timedelta(minutes=5),
    )
    make_post(
        session,
        followed_a,
        body="Followed A post in approved community",
        community_id=approved_comm.id,
        created_at=base_time + timedelta(minutes=6),
    )

    response = client.get(f"{BASE}/feed", headers=auth_headers(viewer))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["next_cursor"] is None
    items = payload["items"]
    assert [item["id"] for item in items] == [
        str(own_new.id),
        str(followed_b_post.id),
        str(followed_a_post.id),
        str(own_old.id),
    ]
    assert all(item["community_id"] is None for item in items)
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

    # Insert brand-new posts by both viewer and followee_1 between page 1 and page 2 requests.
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
