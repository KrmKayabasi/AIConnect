"""Uploaded images in issues: ownership, time-limited links and cleanup (FR-30, NFR-05)."""

import uuid

import pytest

from app.core import storage
from app.core.config import get_settings
from app.modules.post.models import Media, MediaKind
from tests.factories import make_tag
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
ISSUES = BASE + "/issues"


@pytest.fixture
def deleted(monkeypatch):
    keys: list[str] = []
    monkeypatch.setattr(storage, "delete_objects", keys.extend)
    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"https://signed.test/{key}")
    return keys


@pytest.fixture
def upload(session):
    def _upload(owner, kind=MediaKind.IMAGE):
        media = Media(
            owner_id=owner.id,
            kind=kind,
            object_key=f"media/{uuid.uuid4().hex}",
            content_type="image/png",
            size_bytes=10,
        )
        session.add(media)
        session.commit()
        return media

    return _upload


@pytest.fixture
def write(client, session, auth_headers):
    refs = {"tag_ids": [str(make_tag(session).id)]}

    def _write(author, *images, issue=None):
        body = "Intro\n\n" + "\n\n".join(f"![Chart](media:{image.id})" for image in images)
        headers = auth_headers(author)
        if issue:
            return client.patch(f"{ISSUES}/{issue}", headers=headers, json={"body_md": body})
        return client.post(ISSUES, headers=headers, json={"title": "T", "body_md": body, **refs})

    return _write


def test_uploaded_image_is_served_by_expiring_link(
    client, make_member, auth_headers, upload, write, deleted
):
    author, reader = make_member(), make_member()
    image = upload(author)
    url = f"https://signed.test/{image.object_key}"
    created = write(author, image)
    assert created.status_code == 201, created.text
    issue = client.get(f"{ISSUES}/{created.json()['id']}", headers=auth_headers(reader)).json()
    # The text keeps the reference; the link that expires travels beside it.
    assert f"(media:{image.id})" in issue["body_md"] and url not in issue["body_md"]
    assert [(item["id"], item["url"]) for item in issue["media"]] == [(str(image.id), url)]
    assert deleted == []


def test_images_that_are_not_free_uploads_of_the_author_are_refused(
    client, session, make_member, auth_headers, upload, write, deleted, monkeypatch
):
    author, other = make_member(), make_member()
    used = upload(author)
    assert write(author, used).status_code == 201
    in_post = upload(author)
    post = client.post(
        BASE + "/posts", headers=auth_headers(author), json={"media_ids": [str(in_post.id)]}
    )
    assert post.status_code == 201
    missing = Media(id=uuid.uuid4())
    for image in (upload(other), upload(author, MediaKind.VIDEO), used, in_post, missing):
        response = write(author, image)
        assert response.status_code == 422
        assert [error["field"] for error in response.json()["errors"]] == ["body_md"]
    monkeypatch.setattr(get_settings(), "ISSUE_MAX_IMAGES", 1)
    assert write(author, upload(author), upload(author)).status_code == 422
    # Neither a post nor the upload endpoint can take an issue's image away.
    headers = auth_headers(author)
    response = client.post(BASE + "/posts", headers=headers, json={"media_ids": [str(used.id)]})
    assert response.status_code == 422
    assert client.delete(f"{BASE}/media/{used.id}", headers=headers).status_code == 409
    assert len(client.get(ISSUES, headers=headers).json()["items"]) == 1


def test_edit_and_delete_remove_images_no_longer_shown(
    client, session, make_member, auth_headers, upload, write, deleted
):
    author = make_member()
    headers = auth_headers(author)
    first, second = upload(author), upload(author)
    keys = first.object_key, second.object_key
    issue = write(author, first).json()["id"]

    edited = write(author, second, issue=issue).json()
    assert [item["id"] for item in edited["media"]] == [str(second.id)]
    assert deleted == [keys[0]]

    title = client.patch(f"{ISSUES}/{issue}", headers=headers, json={"title": "New"})
    assert [item["id"] for item in title.json()["media"]] == [str(second.id)]

    # A refused edit changes nothing, not even the images.
    assert write(author, upload(make_member()), issue=issue).status_code == 422
    current = client.get(f"{ISSUES}/{issue}", headers=headers).json()
    assert [item["id"] for item in current["media"]] == [str(second.id)]

    assert client.delete(f"{ISSUES}/{issue}", headers=headers).status_code == 204
    assert deleted == list(keys)
    session.expire_all()
    assert session.query(Media).filter(Media.owner_id == author.id).count() == 0
