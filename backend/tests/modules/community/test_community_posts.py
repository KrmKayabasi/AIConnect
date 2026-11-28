"""Community posts, the community feed, moderation and deletion (WBS-8.1b)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import storage
from app.modules.account.models import User
from app.modules.community.models import (
    Community,
    CommunityMembership,
    CommunityRole,
    CommunityStatus,
)
from app.modules.post.models import Comment, Media, MediaKind, Post, PostLike
from tests.factories import make_comment, make_community, make_post, make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres

BASE = "/api/v1"


@pytest.fixture
def fake_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, list]:
    calls: dict[str, list] = {"deleted": []}

    def delete_objects(keys):
        calls["deleted"].extend(keys)

    monkeypatch.setattr(storage, "delete_objects", delete_objects)
    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"https://minio.test/{key}")
    return calls


def _community(session: Session, status: CommunityStatus = CommunityStatus.APPROVED) -> Community:
    now = datetime.now(UTC)
    fields: dict[str, object] = {"status": status}
    if status != CommunityStatus.PENDING:
        fields["reviewed_at"] = now
    if status == CommunityStatus.ARCHIVED:
        fields["archived_at"] = now
    if status == CommunityStatus.REJECTED:
        fields["rejection_reason"] = "Out of scope"
    return make_community(session, name=f"Lab {uuid.uuid4().hex[:8]}", **fields)


def _join(
    session: Session,
    community: Community,
    user: User,
    role: CommunityRole = CommunityRole.MEMBER,
    *,
    joined_at: datetime | None = None,
) -> None:
    membership = CommunityMembership(community_id=community.id, user_id=user.id, role=role)
    if joined_at is not None:
        membership.created_at = joined_at
    session.add(membership)
    session.flush()


def _attach_media(session: Session, post: Post, owner: User) -> Media:
    media = Media(
        owner_id=owner.id,
        kind=MediaKind.IMAGE,
        object_key=f"media/{owner.id}/{uuid.uuid4().hex}.png",
        content_type="image/png",
        size_bytes=128,
        post_id=post.id,
        position=0,
    )
    session.add(media)
    session.flush()
    return media


def _count(session: Session, model, *conditions) -> int:
    return session.scalar(select(func.count()).select_from(model).where(*conditions)) or 0


def _role(session: Session, community: Community, user: User) -> CommunityRole | None:
    return session.scalar(
        select(CommunityMembership.role)
        .where(
            CommunityMembership.community_id == community.id,
            CommunityMembership.user_id == user.id,
        )
        .execution_options(populate_existing=True)
    )


# --- Community posts (FR-48) ----------------------------------------------------------------


def test_member_creates_a_community_post_shown_in_feed_and_on_profile(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    member = make_member()
    community = _community(session)
    _join(session, community, member)
    headers = auth_headers(member)

    created = client.post(
        f"{BASE}/posts",
        json={"body": "Hello community", "community_id": str(community.id)},
        headers=headers,
    )

    assert created.status_code == 201, created.text
    post_id = created.json()["id"]
    assert created.json()["community_id"] == str(community.id)
    feed = client.get(f"{BASE}/communities/{community.id}/posts", headers=headers).json()
    assert [item["id"] for item in feed["items"]] == [post_id]
    profile = client.get(f"{BASE}/users/{member.id}/posts", headers=headers).json()
    assert post_id in {item["id"] for item in profile["items"]}


def test_community_post_needs_an_available_community_then_membership(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    member = make_member()
    community = _community(session)
    _join(session, community, member)

    def create(user: User, community_id: uuid.UUID, body: str = "Hello"):
        return client.post(
            f"{BASE}/posts",
            json={"body": body, "community_id": str(community_id)},
            headers=auth_headers(user),
        )

    assert create(make_member(), community.id).status_code == 403
    assert create(make_admin(), community.id).status_code == 403
    assert create(make_member(), community.id, body="   ").status_code == 403
    for status in (CommunityStatus.PENDING, CommunityStatus.REJECTED, CommunityStatus.ARCHIVED):
        hidden = _community(session, status)
        _join(session, hidden, member)
        assert create(member, hidden.id).status_code == 404, status
    assert create(member, uuid.uuid4()).status_code == 404
    # The FR-11 rules apply after the community checks.
    blank = create(member, community.id, body="   ")
    assert blank.status_code == 422
    assert blank.json()["errors"][0]["field"] == "body"
    assert _count(session, Post, Post.community_id == community.id) == 0


# --- Community feed (FR-46, FR-50) ---------------------------------------------------------


def test_community_feed_is_newest_first_for_non_members_without_duplicates(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    author, reader = make_member(), make_member()
    community, other = _community(session), _community(session)
    start = datetime.now(UTC) - timedelta(hours=1)
    posts = [
        make_post(
            session,
            author,
            body=f"Post {index}",
            community_id=community.id,
            created_at=start + timedelta(minutes=index),
        )
        for index in range(5)
    ]
    make_post(session, author, body="Home post")
    make_post(session, author, body="Elsewhere", community_id=other.id)
    headers = auth_headers(reader)
    path = f"{BASE}/communities/{community.id}/posts"

    seen: list[str] = []
    cursor = None
    while True:
        params = {"limit": 2, **({"cursor": cursor} if cursor else {})}
        page = client.get(path, params=params, headers=headers)
        assert page.status_code == 200, page.text
        seen.extend(item["id"] for item in page.json()["items"])
        cursor = page.json()["next_cursor"]
        if cursor is None:
            break

    assert seen == [str(post.id) for post in reversed(posts)]
    assert client.get(f"{path}?cursor=abc", headers=headers).status_code == 422
    foreign = client.get(f"{BASE}/communities/{other.id}/posts?limit=1", headers=headers).json()
    assert foreign["next_cursor"] is None


@pytest.mark.parametrize(
    "status", [CommunityStatus.PENDING, CommunityStatus.REJECTED, CommunityStatus.ARCHIVED]
)
def test_community_feed_of_an_unavailable_community_is_not_found(
    client: TestClient, session: Session, make_member, auth_headers, status
) -> None:
    member = make_member()
    community = _community(session, status)
    _join(session, community, member)

    response = client.get(f"{BASE}/communities/{community.id}/posts", headers=auth_headers(member))

    assert response.status_code == 404
    missing = client.get(f"{BASE}/communities/{uuid.uuid4()}/posts", headers=auth_headers(member))
    assert missing.status_code == 404


# --- Moderation by a community admin (FR-85) ----------------------------------------------


def test_community_admin_deletes_a_members_post_with_comments_and_media(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    admin, author, commenter = make_member(), make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, author)
    post = make_post(session, author, community_id=community.id)
    parent = make_comment(session, post, commenter)
    make_comment(session, post, author, parent=parent)
    session.add(PostLike(post_id=post.id, user_id=commenter.id))
    media = _attach_media(session, post, author)
    session.flush()

    response = client.delete(f"{BASE}/posts/{post.id}", headers=auth_headers(admin))

    assert response.status_code == 204, response.text
    assert _count(session, Post, Post.id == post.id) == 0
    assert _count(session, Comment, Comment.post_id == post.id) == 0
    assert _count(session, PostLike, PostLike.post_id == post.id) == 0
    assert _count(session, Media, Media.id == media.id) == 0
    assert fake_storage["deleted"] == [media.object_key]


def test_post_deletion_denies_other_admins_platform_admins_and_members(
    client: TestClient, session: Session, make_member, make_admin, auth_headers, fake_storage
) -> None:
    author = make_member()
    community, other = _community(session), _community(session)
    _join(session, community, author)
    post = make_post(session, author, community_id=community.id)
    home_post = make_post(session, author)
    other_admin, platform_admin, plain = make_member(), make_admin(), make_member()
    _join(session, other, other_admin, CommunityRole.ADMIN)
    _join(session, community, plain)
    community_admin = make_member()
    _join(session, community, community_admin, CommunityRole.ADMIN)

    for actor in (other_admin, platform_admin, plain):
        response = client.delete(f"{BASE}/posts/{post.id}", headers=auth_headers(actor))
        assert response.status_code == 403, response.text
    # A community admin has no right over posts outside the community.
    home = client.delete(f"{BASE}/posts/{home_post.id}", headers=auth_headers(community_admin))
    assert home.status_code == 403
    assert (
        client.delete(f"{BASE}/posts/{home_post.id}", headers=auth_headers(author)).status_code
        == 204
    )
    assert _count(session, Post, Post.id == post.id) == 1


# --- Community deletion (FR-87) ------------------------------------------------------------


def test_platform_admin_deletes_a_community_with_posts_memberships_and_media(
    client: TestClient, session: Session, make_member, make_admin, auth_headers, fake_storage
) -> None:
    admin, member = make_member(), make_member()
    community, kept = _community(session), _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, member)
    _join(session, kept, member)
    post = make_post(session, member, community_id=community.id)
    make_comment(session, post, admin)
    session.add(PostLike(post_id=post.id, user_id=admin.id))
    media = _attach_media(session, post, member)
    home_post = make_post(session, member)
    kept_post = make_post(session, member, community_id=kept.id)
    path = f"{BASE}/communities/{community.id}"
    community_id, post_id, media_id, media_key = community.id, post.id, media.id, media.object_key
    kept_ids = [home_post.id, kept_post.id]

    assert client.delete(path, headers=auth_headers(member)).status_code == 403
    assert client.delete(path, headers=auth_headers(admin)).status_code == 403
    response = client.delete(path, headers=auth_headers(make_admin()))

    assert response.status_code == 204, response.text
    session.expire_all()
    assert session.get(Community, community_id) is None
    assert (
        _count(session, CommunityMembership, CommunityMembership.community_id == community_id) == 0
    )
    assert _count(session, Post, Post.community_id == community_id) == 0
    assert _count(session, Comment, Comment.post_id == post_id) == 0
    assert _count(session, PostLike, PostLike.post_id == post_id) == 0
    assert _count(session, Media, Media.id == media_id) == 0
    assert fake_storage["deleted"] == [media_key]
    assert _count(session, Post, Post.id.in_(kept_ids)) == 2
    assert _role(session, kept, member) == CommunityRole.MEMBER
    after = client.get(path, headers=auth_headers(member))
    assert after.status_code == 404
    assert client.get(f"{BASE}/posts/{post_id}", headers=auth_headers(member)).status_code == 404


def test_community_deletion_of_any_status_and_missing_community(
    client: TestClient, session: Session, make_admin, auth_headers, fake_storage
) -> None:
    headers = auth_headers(make_admin())
    for status in CommunityStatus:
        community = _community(session, status)
        response = client.delete(f"{BASE}/communities/{community.id}", headers=headers)
        assert response.status_code == 204, (status, response.text)
    assert fake_storage["deleted"] == []
    missing = client.delete(f"{BASE}/communities/{uuid.uuid4()}", headers=headers)
    assert missing.status_code == 404


def test_community_deletion_survives_a_storage_failure(
    client: TestClient,
    session: Session,
    make_member,
    make_admin,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    member = make_member()
    community = _community(session)
    post = make_post(session, member, community_id=community.id)
    media = _attach_media(session, post, member)

    def broken(_keys):
        raise RuntimeError("MinIO is down")

    monkeypatch.setattr(storage, "delete_objects", broken)

    response = client.delete(
        f"{BASE}/communities/{community.id}", headers=auth_headers(make_admin())
    )

    assert response.status_code == 204
    assert f"deleting community {community.id}" in caplog.text
    assert media.object_key in caplog.text


# --- Last community admin on account deletion (FR-86) ------------------------------------


def _delete_account(client: TestClient, user: User, headers: dict[str, str]):
    return client.post(
        f"{BASE}/users/me/deletion", json={"password": "Test_password_123"}, headers=headers
    )


def test_deleting_the_last_admin_promotes_the_earliest_joined_member(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    admin = make_member()
    community = _community(session)
    start = datetime.now(UTC) - timedelta(days=3)
    _join(session, community, admin, CommunityRole.ADMIN, joined_at=start)
    later, earliest = make_user(session), make_user(session)
    _join(session, community, later, joined_at=start + timedelta(days=2))
    _join(session, community, earliest, joined_at=start + timedelta(days=1))

    response = _delete_account(client, admin, auth_headers(admin))

    assert response.status_code == 204, response.text
    assert _role(session, community, earliest) == CommunityRole.ADMIN
    assert _role(session, community, later) == CommunityRole.MEMBER
    session.refresh(community)
    assert community.status == CommunityStatus.APPROVED


def test_deleting_the_last_admin_of_an_empty_community_archives_it(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    admin = make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)

    response = _delete_account(client, admin, auth_headers(admin))

    assert response.status_code == 204, response.text
    session.refresh(community)
    assert community.status == CommunityStatus.ARCHIVED
    assert community.archived_at is not None


def test_deleting_an_admin_with_a_co_admin_changes_nothing_else(
    client: TestClient, session: Session, make_member, auth_headers, fake_storage
) -> None:
    admin, co_admin = make_member(), make_member()
    member = make_user(session)
    community = _community(session)
    archived = _community(session, CommunityStatus.ARCHIVED)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, co_admin, CommunityRole.ADMIN)
    _join(session, community, member)
    _join(session, archived, admin, CommunityRole.ADMIN)
    _join(session, archived, member)

    response = _delete_account(client, admin, auth_headers(admin))

    assert response.status_code == 204, response.text
    assert _role(session, community, member) == CommunityRole.MEMBER
    assert _role(session, community, co_admin) == CommunityRole.ADMIN
    assert _role(session, archived, member) == CommunityRole.MEMBER
    session.refresh(community)
    assert community.status == CommunityStatus.APPROVED
