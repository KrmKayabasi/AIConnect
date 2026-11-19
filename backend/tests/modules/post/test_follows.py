"""FR-15/16, US-10 and profile counts: real PostgreSQL, HTTP and concurrent PUTs."""

import base64
import json
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.database import get_db
from app.core.errors import ServiceUnavailableError
from app.core.redis import get_redis
from app.main import create_app
from app.modules.account import service as account_service
from app.modules.account.models import Role, User
from app.modules.post import build_user_summaries, follow_stats, following_ids, repository, service
from app.modules.post.follow_cursor import decode_cursor, encode_cursor
from app.modules.post.models import Follow
from tests.factories import make_user, seed_roles
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1/users"


def relation(user_id):
    return f"{BASE}/{user_id}/followers/me"


def seed_follow(session, follower, followee, created_at=None):
    row = Follow(follower_id=follower.id, followee_id=followee.id)
    if created_at is not None:
        row.created_at = created_at
    session.add(row)
    session.flush()
    return row


def test_follow_and_unfollow_are_idempotent_with_exact_resulting_counts(
    client, session, make_member, auth_headers
):
    actor, target, other = [make_member() for _ in range(3)]
    seed_follow(session, actor, other)
    seed_follow(session, other, target)
    seed_follow(session, target, actor)
    headers = auth_headers(actor)
    for expected_status in (201, 200):
        response = client.put(relation(target.id), headers=headers)
        assert response.status_code == expected_status
        assert response.json() == {
            "follower_id": str(actor.id),
            "followee_id": str(target.id),
            "followed_by_me": True,
            "follower_following_count": 2,
            "followee_follower_count": 2,
        }
        stored = session.get(Follow, (actor.id, target.id))
        if expected_status == 201:
            first_created_at = stored.created_at
        assert stored.created_at == first_created_at
        profile = client.get(f"{BASE}/{target.id}", headers=headers).json()
        assert (
            profile["follower_count"],
            profile["following_count"],
            profile["followed_by_me"],
        ) == (
            2,
            1,
            True,
        )
    own_profile = client.get(f"{BASE}/{actor.id}", headers=headers).json()
    assert (
        own_profile["follower_count"],
        own_profile["following_count"],
        own_profile["followed_by_me"],
    ) == (1, 2, False)
    for _ in range(2):
        response = client.delete(relation(target.id), headers=headers)
        assert response.status_code == 200
        assert response.json() == {
            "follower_id": str(actor.id),
            "followee_id": str(target.id),
            "followed_by_me": False,
            "follower_following_count": 1,
            "followee_follower_count": 1,
        }
        profile = client.get(f"{BASE}/{target.id}", headers=headers).json()
        assert profile["follower_count"] == 1 and profile["followed_by_me"] is False
    assert session.get(Follow, (actor.id, target.id)) is None


def test_self_follow_has_field_error_and_self_unfollow_is_a_noop(
    client, session, make_member, auth_headers
):
    user = make_member()
    headers = auth_headers(user)
    response = client.put(relation(user.id), headers=headers)
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert response.json()["errors"][0]["field"] == "user_id"
    response = client.delete(relation(user.id), headers=headers)
    assert response.status_code == 200 and response.json()["followed_by_me"] is False
    assert session.scalar(select(func.count()).select_from(Follow)) == 0


@pytest.mark.parametrize(
    "method,suffix",
    [
        ("PUT", "followers/me"),
        ("DELETE", "followers/me"),
        ("GET", "followers"),
        ("GET", "following"),
    ],
)
def test_missing_target_is_not_found(method, suffix, client, make_member, auth_headers):
    response = client.request(
        method, f"{BASE}/{uuid.uuid4()}/{suffix}", headers=auth_headers(make_member())
    )
    assert response.status_code == 404 and response.json()["code"] == "not_found"


@pytest.mark.parametrize(
    "method,suffix",
    [
        ("PUT", "followers/me"),
        ("DELETE", "followers/me"),
        ("GET", "followers"),
        ("GET", "following"),
    ],
)
def test_all_follow_routes_require_bearer_auth(method, suffix, client, make_member):
    response = client.request(method, f"{BASE}/{make_member().id}/{suffix}")
    assert response.status_code == 401 and response.json()["code"] == "token_invalid"


def test_administrators_can_only_change_their_own_follow_relation(
    client, session, make_member, make_admin, auth_headers
):
    admin, member, target = make_admin(), make_member(), make_member()
    seed_follow(session, member, target)
    response = client.put(relation(target.id), headers=auth_headers(admin))
    assert response.status_code == 201 and response.json()["follower_id"] == str(admin.id)
    assert client.delete(relation(target.id), headers=auth_headers(admin)).status_code == 200
    assert session.get(Follow, (member.id, target.id)) is not None


@pytest.mark.parametrize("kind", ["followers", "following"])
def test_cursor_lists_have_stable_tie_breakers_flags_and_no_gaps(
    kind, client, session, make_member, auth_headers
):
    target = make_member()
    viewer = make_member(username="Alperen_KARA", display_name="Alperen KARA")
    members = [viewer] + [make_member() for _ in range(5)]
    base = datetime.now(UTC) - timedelta(days=1)
    times = {}
    for index, member in enumerate(members):
        created = base + timedelta(seconds=index // 3)
        times[member.id] = created
        if kind == "followers":
            seed_follow(session, member, target, created)
        else:
            seed_follow(session, target, member, created)
    seed_follow(session, viewer, members[2])
    expected = sorted((u.id for u in members), key=lambda i: (times[i], i), reverse=True)
    headers = auth_headers(viewer)
    url = f"{BASE}/{target.id}/{kind}"
    page = client.get(url, params={"limit": 2}, headers=headers).json()
    assert page["next_cursor"] is not None
    # A newer relation added while walking must not shift older keyset pages.
    newcomer = make_member()
    if kind == "followers":
        seed_follow(session, newcomer, target)
    else:
        seed_follow(session, target, newcomer)
    items = list(page["items"])
    seen_cursors = set()
    while page["next_cursor"] is not None:
        cursor = page["next_cursor"]
        assert cursor not in seen_cursors
        seen_cursors.add(cursor)
        response = client.get(url, params={"limit": 2, "cursor": cursor}, headers=headers)
        assert response.status_code == 200
        page = response.json()
        items.extend(page["items"])
    assert [uuid.UUID(u["id"]) for u in items] == expected
    for user in items:
        assert set(user) == {"id", "username", "display_name", "avatar_url", "followed_by_me"}
        assert user["followed_by_me"] == (user["id"] == str(members[2].id))
    fresh = client.get(url, params={"limit": 1}, headers=headers).json()
    assert fresh["items"][0]["id"] == str(newcomer.id)


@pytest.mark.parametrize("kind", ["followers", "following"])
def test_empty_list_is_successful_but_unknown_parent_is_not(
    kind, client, make_member, auth_headers
):
    user = make_member()
    response = client.get(f"{BASE}/{user.id}/{kind}", headers=auth_headers(user))
    assert response.status_code == 200 and response.json() == {"items": [], "next_cursor": None}


@pytest.mark.parametrize("kind", ["followers", "following"])
def test_account_deletion_cascades_and_deleted_cursor_anchor_still_advances(
    kind, client, session, make_member, auth_headers
):
    target, viewer = make_member(), make_member()
    members = [make_member() for _ in range(4)]
    for member in members:
        if kind == "followers":
            seed_follow(session, member, target)
        else:
            seed_follow(session, target, member)
    headers = auth_headers(viewer)
    url = f"{BASE}/{target.id}/{kind}"
    first = client.get(url, params={"limit": 2}, headers=headers).json()
    deleted_id = uuid.UUID(first["items"][-1]["id"])
    victim = next(u for u in members if u.id == deleted_id)
    response = client.post(
        f"{BASE}/me/deletion", json={"password": "Test_password_123"}, headers=auth_headers(victim)
    )
    assert response.status_code == 204
    remaining = client.get(
        url, params={"limit": 50, "cursor": first["next_cursor"]}, headers=headers
    ).json()
    assert len(remaining["items"]) == 2
    assert remaining["next_cursor"] is None
    full = client.get(url, headers=headers).json()["items"]
    assert {u["id"] for u in full} == {str(u.id) for u in members if u.id != deleted_id}
    stats = follow_stats(session, target.id, viewer.id)
    assert (stats.follower_count if kind == "followers" else stats.following_count) == 3


@pytest.mark.parametrize(
    "query,field",
    [
        ({"limit": 0}, "limit"),
        ({"limit": 51}, "limit"),
        ({"limit": -1}, "limit"),
        ({"cursor": ""}, "cursor"),
        ({"cursor": "not-a-cursor"}, "cursor"),
        ({"cursor": "%%%"}, "cursor"),
        ({"cursor": "a" * 1025}, "cursor"),
    ],
)
def test_invalid_pagination_is_field_specific(query, field, client, make_member, auth_headers):
    user = make_member()
    response = client.get(f"{BASE}/{user.id}/followers", params=query, headers=auth_headers(user))
    assert response.status_code == 422 and response.json()["code"] == "validation_error"
    assert any(e["field"] == field for e in response.json()["errors"])


def test_cursors_are_scoped_and_typed(client, make_member, auth_headers):
    user, other = make_member(), make_member()
    cursor = encode_cursor("followers", user.id, datetime.now(UTC), other.id)
    headers = auth_headers(user)
    for path in (f"{BASE}/{user.id}/following", f"{BASE}/{other.id}/followers"):
        response = client.get(path, params={"cursor": cursor}, headers=headers)
        assert response.status_code == 422
    payload = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
    for change in (
        {"version": 2},
        {"created_at": "2026-01-01T12:00:00"},
        {"user_id": "bad-uuid"},
        {"unexpected": True},
    ):
        value = base64.urlsafe_b64encode(json.dumps({**payload, **change}).encode()).decode()
        response = client.get(
            f"{BASE}/{user.id}/followers", params={"cursor": value}, headers=headers
        )
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "cursor"
    assert decode_cursor(None, "followers", user.id) is None


def test_public_apis_bulk_public_identity_order_flags_and_read_only_transactions(
    session, make_member, monkeypatch
):
    viewer, target, other = [make_member() for _ in range(3)]
    target.avatar_key = "avatars/private-object.webp"
    monkeypatch.setattr(
        storage, "presigned_get_url", lambda key: "https://example.com/signed?expires=60"
    )
    old = datetime.now(UTC) - timedelta(days=1)
    seed_follow(session, viewer, target, old)
    seed_follow(session, viewer, other)
    missing = uuid.uuid4()
    with patch.object(
        account_service, "get_public_users", wraps=account_service.get_public_users
    ) as lookup:
        with patch.object(session, "commit", wraps=session.commit) as commit:
            users = build_user_summaries(
                session, viewer.id, iter([target.id, viewer.id, other.id, target.id, missing])
            )
            assert list(users) == [target.id, viewer.id, other.id]
            assert users[target.id].followed_by_me and users[other.id].followed_by_me
            assert users[viewer.id].followed_by_me is False
            assert users[target.id].avatar_url == "https://example.com/signed?expires=60"
            assert set(users[target.id].model_dump()) == {
                "id",
                "username",
                "display_name",
                "avatar_url",
                "followed_by_me",
            }
            assert following_ids(session, viewer.id) == [other.id, target.id]
            assert follow_stats(session, target.id, viewer.id).follower_count == 1
            assert follow_stats(session, viewer.id, viewer.id).followed_by_me is False
            assert follow_stats(session, target.id).followed_by_me is False
            assert not commit.called
        assert lookup.call_count == 1
        lookup.reset_mock()
        assert build_user_summaries(session, viewer.id, []) == {}
        lookup.assert_not_called()
    assert following_ids(session, missing) == []
    assert build_user_summaries(session, viewer.id, [missing]) == {}
    assert follow_stats(session, missing, viewer.id).model_dump() == {
        "follower_count": 0,
        "following_count": 0,
        "followed_by_me": False,
    }


def test_target_deleted_after_public_lookup_returns_404(
    client, session, make_member, auth_headers, monkeypatch
):
    actor, target = make_member(), make_member()
    target_id = target.id
    headers = auth_headers(actor)
    original = account_service.get_public_users

    def deleted_after_lookup(db, ids):
        users = original(db, ids)
        db.execute(delete(User).where(User.id == target_id))
        db.flush()
        return users

    monkeypatch.setattr(account_service, "get_public_users", deleted_after_lookup)
    response = client.put(relation(target_id), headers=headers)
    assert response.status_code == 404 and response.json()["code"] == "not_found"


def test_database_failures_are_safe_503s(client, make_member, auth_headers, monkeypatch):
    actor, target = make_member(), make_member()
    headers = auth_headers(actor)
    error = OperationalError("SELECT", {}, RuntimeError("database detail must not leak"))

    def unavailable(*args, **kwargs):
        raise error

    monkeypatch.setattr(repository, "insert_follow", unavailable)
    response = client.put(relation(target.id), headers=headers)
    assert response.status_code == 503 and response.json()["code"] == "service_unavailable"
    assert "database detail" not in response.text


@pytest.mark.parametrize("operation", ["stats", "summaries", "following", "list"])
def test_public_reads_map_database_failures_to_503(operation, session, make_member, monkeypatch):
    actor, target = make_member(), make_member()
    method = {
        "stats": "get_follow_stats",
        "summaries": "get_followed_ids",
        "following": "get_following_ids",
        "list": "list_follow_relations",
    }[operation]

    def unavailable(*args, **kwargs):
        raise OperationalError("SELECT", {}, RuntimeError("private"))

    monkeypatch.setattr(repository, method, unavailable)
    with pytest.raises(ServiceUnavailableError):
        if operation == "stats":
            follow_stats(session, target.id, actor.id)
        elif operation == "summaries":
            build_user_summaries(session, actor.id, [target.id])
        elif operation == "following":
            following_ids(session, actor.id)
        else:
            service.list_follows(session, user_id=target.id, viewer_id=actor.id, kind="followers")


def test_parallel_puts_create_one_relation_and_only_one_201(
    test_engine, test_redis, auth_headers, monkeypatch
):
    """Independent HTTP requests, sessions and transactions; no shared savepoint simulation."""
    created_roles = False
    ids = []
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                created_roles = True
            actor, target = make_user(db), make_user(db)
            db.commit()
            ids = [actor.id, target.id]
            headers = auth_headers(actor)
        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis
        barrier = threading.Barrier(2)
        original = repository.insert_follow

        def simultaneous(db, follower_id, followee_id):
            barrier.wait(timeout=15)
            return original(db, follower_id, followee_id)

        monkeypatch.setattr(repository, "insert_follow", simultaneous)

        def put():
            with TestClient(application) as client:
                return client.put(relation(ids[1]), headers=headers)

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(put) for _ in range(2)]
            responses = [future.result(timeout=30) for future in futures]
        assert sorted(r.status_code for r in responses) == [200, 201]
        for response in responses:
            assert response.json()["followed_by_me"] is True
            assert response.json()["follower_following_count"] == 1
            assert response.json()["followee_follower_count"] == 1
        with Session(test_engine) as db:
            assert (
                db.scalar(
                    select(func.count())
                    .select_from(Follow)
                    .where(
                        Follow.follower_id == ids[0],
                        Follow.followee_id == ids[1],
                    )
                )
                == 1
            )
    finally:
        with Session(test_engine) as db:
            if ids:
                db.execute(delete(User).where(User.id.in_(ids)))
            if created_roles:
                db.execute(delete(Role))
            db.commit()
