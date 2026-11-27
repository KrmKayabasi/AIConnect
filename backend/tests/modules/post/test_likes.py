"""FR-17 likes: idempotent counts, archived-community 404, auth, and concurrency."""

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.redis import get_redis
from app.main import create_app
from app.modules.account.models import Role, User
from app.modules.community.models import CommunityStatus
from app.modules.post import repository
from app.modules.post.models import Post, PostLike
from tests.factories import make_community, make_post, make_user, seed_roles
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"


def likes_url(post_id) -> str:
    return f"{BASE}/posts/{post_id}/likes/me"


def test_like_and_unlike_change_count_by_one_and_are_idempotent(
    client, session, make_member, auth_headers
):
    author, liker, other = make_member(), make_member(), make_member()
    post = make_post(session, author)
    headers = auth_headers(liker)

    for expected_status in (201, 200):
        response = client.put(likes_url(post.id), headers=headers)
        assert response.status_code == expected_status
        assert response.json() == {
            "post_id": str(post.id),
            "liked_by_me": True,
            "like_count": 1,
        }
    assert (
        session.scalar(
            select(func.count()).select_from(PostLike).where(PostLike.post_id == post.id)
        )
        == 1
    )

    liker_view = client.get(f"{BASE}/posts/{post.id}", headers=headers).json()
    assert liker_view["like_count"] == 1 and liker_view["liked_by_me"] is True
    other_view = client.get(f"{BASE}/posts/{post.id}", headers=auth_headers(other)).json()
    assert other_view["like_count"] == 1 and other_view["liked_by_me"] is False

    for _ in range(2):
        response = client.delete(likes_url(post.id), headers=headers)
        assert response.status_code == 200
        assert response.json() == {
            "post_id": str(post.id),
            "liked_by_me": False,
            "like_count": 0,
        }
    assert (
        session.scalar(
            select(func.count()).select_from(PostLike).where(PostLike.post_id == post.id)
        )
        == 0
    )


def test_like_on_missing_post_is_not_found(client, make_member, auth_headers):
    response = client.put(likes_url(uuid.uuid4()), headers=auth_headers(make_member()))
    assert response.status_code == 404 and response.json()["code"] == "not_found"


def test_like_and_unlike_on_archived_community_post_are_404_even_for_author(
    client, session, make_member, auth_headers
):
    author = make_member()
    now = datetime.now(UTC)
    archived = make_community(
        session,
        name="Archived Likes",
        status=CommunityStatus.ARCHIVED,
        reviewed_at=now,
        archived_at=now,
    )
    post = make_post(session, author, body="hidden", community_id=archived.id)
    headers = auth_headers(author)
    assert client.put(likes_url(post.id), headers=headers).status_code == 404
    assert client.delete(likes_url(post.id), headers=headers).status_code == 404


def test_like_routes_require_bearer_auth(client, session, make_member):
    post = make_post(session, make_member())
    assert client.put(likes_url(post.id)).status_code == 401
    assert client.delete(likes_url(post.id)).status_code == 401


def test_parallel_likes_create_one_row_and_only_one_201(
    test_engine, test_redis, auth_headers, monkeypatch
):
    """Independent HTTP requests, sessions and transactions; ON CONFLICT keeps one row."""
    created_roles = False
    ids: list[uuid.UUID] = []
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                created_roles = True
            author, liker = make_user(db), make_user(db)
            post = make_post(db, author)
            db.commit()
            ids = [author.id, liker.id, post.id]
            headers = auth_headers(liker)
        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis
        barrier = threading.Barrier(2)
        original = repository.insert_like

        def simultaneous(db, post_id, user_id):
            barrier.wait(timeout=15)
            return original(db, post_id, user_id)

        monkeypatch.setattr(repository, "insert_like", simultaneous)

        def like():
            with TestClient(application) as client:
                return client.put(likes_url(ids[2]), headers=headers)

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(like) for _ in range(2)]
            responses = [future.result(timeout=30) for future in futures]
        assert sorted(r.status_code for r in responses) == [200, 201]
        for response in responses:
            assert response.json() == {
                "post_id": str(ids[2]),
                "liked_by_me": True,
                "like_count": 1,
            }
        with Session(test_engine) as db:
            assert (
                db.scalar(
                    select(func.count()).select_from(PostLike).where(PostLike.post_id == ids[2])
                )
                == 1
            )
    finally:
        with Session(test_engine) as db:
            if ids:
                db.execute(delete(Post).where(Post.id == ids[2]))
                db.execute(delete(User).where(User.id.in_(ids[:2])))
            if created_roles:
                db.execute(delete(Role))
            db.commit()
