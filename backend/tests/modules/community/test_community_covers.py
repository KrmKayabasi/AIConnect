"""Cover image of a community: who sets it, which uploads count, and cleanup (FR-49, NFR-05)."""

import uuid
from datetime import UTC, datetime

import pytest

from app.core import storage
from app.modules.community.models import CommunityMembership, CommunityRole, CommunityStatus
from app.modules.post.models import Media, MediaKind
from tests.factories import make_community, make_post
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
APPROVED = {"status": CommunityStatus.APPROVED, "reviewed_at": datetime.now(UTC)}


@pytest.fixture
def deleted(monkeypatch):
    keys: list[str] = []
    monkeypatch.setattr(storage, "delete_objects", keys.extend)
    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"https://signed.test/{key}")
    return keys


@pytest.fixture
def upload(session):
    def _upload(owner, kind=MediaKind.IMAGE, **use):
        media = Media(
            owner_id=owner.id,
            kind=kind,
            object_key=f"media/{uuid.uuid4().hex}",
            content_type="image/png",
            size_bytes=10,
            **use,
        )
        session.add(media)
        session.commit()
        return media

    return _upload


@pytest.fixture
def room(session, make_member):
    """An approved community and its community admin."""
    admin = make_member()
    community = make_community(session, name=f"Lab {uuid.uuid4().hex[:8]}", **APPROVED)
    session.add(
        CommunityMembership(community_id=community.id, user_id=admin.id, role=CommunityRole.ADMIN)
    )
    session.commit()
    return community, admin


@pytest.fixture
def set_cover(client, auth_headers):
    def _set(community, user, media_id, **fields):
        return client.patch(
            f"{BASE}/communities/{community.id}",
            headers=auth_headers(user),
            json={"cover_media_id": media_id and str(media_id), **fields},
        )

    return _set


def test_cover_is_shown_replaced_and_removed(
    client, session, make_member, auth_headers, room, upload, set_cover, deleted
):
    community, admin = room
    reader = auth_headers(make_member())
    first, second = upload(admin), upload(admin)
    keys = [first.object_key, second.object_key]

    def shown():
        (item,) = client.get(f"{BASE}/communities", headers=reader).json()["items"]
        detail = client.get(f"{BASE}/communities/{community.id}", headers=reader).json()
        assert item["cover_image_url"] == detail["cover_image_url"]
        return detail["cover_image_url"]

    assert shown() is None
    response = set_cover(community, admin, first.id)
    assert response.status_code == 200, response.text
    assert response.json()["cover_image_url"] == shown() == f"https://signed.test/{keys[0]}"

    # Sending the same cover, or an edit that doesn't mention it, changes nothing.
    assert set_cover(community, admin, first.id).status_code == 200
    path = f"{BASE}/communities/{community.id}"
    client.patch(path, headers=auth_headers(admin), json={"description": "New"})
    assert shown() == f"https://signed.test/{keys[0]}" and deleted == []

    assert set_cover(community, admin, second.id, name="Renamed lab").status_code == 200
    assert shown() == f"https://signed.test/{keys[1]}" and deleted == keys[:1]

    assert set_cover(community, admin, None).json()["cover_image_url"] is None
    assert shown() is None and deleted == keys
    session.expire_all()
    assert session.query(Media).filter(Media.owner_id == admin.id).count() == 0


def test_only_admins_set_the_cover(make_member, make_admin, room, upload, set_cover, deleted):
    community, _ = room
    member, platform_admin = make_member(), make_admin()
    assert set_cover(community, member, upload(member).id).status_code == 403
    assert set_cover(community, platform_admin, upload(platform_admin).id).status_code == 200


def test_only_a_free_image_of_the_caller_can_be_the_cover(
    client, session, make_member, auth_headers, room, upload, set_cover, deleted
):
    community, admin = room
    other_community = make_community(session, name="Other lab", **APPROVED)
    post = make_post(session, author=admin)
    refused = [
        uuid.uuid4(),
        upload(make_member()).id,
        upload(admin, MediaKind.VIDEO).id,
        upload(admin, post_id=post.id, position=0).id,
        upload(admin, community_id=other_community.id).id,
    ]
    cover = upload(admin)
    assert set_cover(community, admin, cover.id).status_code == 200
    for media_id in refused:
        response = set_cover(community, admin, media_id, name="Must not stick")
        assert response.status_code == 422, response.text
        assert [error["field"] for error in response.json()["errors"]] == ["cover_media_id"]
    headers = auth_headers(admin)
    current = client.get(f"{BASE}/communities/{community.id}", headers=headers).json()
    assert current["cover_image_url"].endswith(cover.object_key)
    assert current["name"] != "Must not stick" and deleted == []

    # A post, or the upload endpoint, can't take the cover away.
    response = client.post(f"{BASE}/posts", headers=headers, json={"media_ids": [str(cover.id)]})
    assert response.status_code == 422
    assert client.delete(f"{BASE}/media/{cover.id}", headers=headers).status_code == 409


def test_deleting_the_community_deletes_its_cover(
    client, session, make_admin, auth_headers, room, upload, set_cover, deleted
):
    community, admin = room
    cover = upload(admin)
    key = cover.object_key
    assert set_cover(community, admin, cover.id).status_code == 200
    response = client.delete(
        f"{BASE}/communities/{community.id}", headers=auth_headers(make_admin())
    )
    assert response.status_code == 204
    assert deleted == [key]
    session.expire_all()
    assert session.query(Media).filter(Media.object_key == key).count() == 0


def test_cover_survives_its_uploader(
    client, session, make_member, auth_headers, room, upload, set_cover, deleted
):
    """Deleting the uploader's account keeps the cover, but removes their other uploads."""
    community, admin = room
    heir = make_member()
    session.add(CommunityMembership(community_id=community.id, user_id=heir.id))
    cover, unused = upload(admin), upload(admin)
    attached = upload(admin, post_id=make_post(session, author=admin).id, position=0)
    cover_key, gone = cover.object_key, {unused.object_key, attached.object_key}
    assert set_cover(community, admin, cover.id).status_code == 200

    response = client.post(
        f"{BASE}/users/me/deletion",
        headers=auth_headers(admin),
        json={"password": "Test_password_123"},
    )
    assert response.status_code == 204, response.text
    assert set(deleted) == gone
    session.expire_all()
    assert session.query(Media).filter(Media.object_key.in_(gone)).count() == 0
    left = session.query(Media).filter(Media.object_key == cover_key).one()
    assert (left.object_key, left.owner_id, left.community_id) == (cover_key, None, community.id)
    detail = client.get(f"{BASE}/communities/{community.id}", headers=auth_headers(heir)).json()
    assert detail["cover_image_url"] == f"https://signed.test/{cover_key}"

    # The new community admin can still replace it.
    deleted.clear()
    assert set_cover(community, heir, upload(heir).id).status_code == 200
    assert deleted == [cover_key]
