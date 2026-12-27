"""Integration and unit tests for WBS-5.1a post endpoints, validation, and pagination."""

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.config import get_settings
from app.core.database import get_db
from app.core.errors import ServiceUnavailableError
from app.core.pagination import encode_cursor
from app.core.redis import get_redis
from app.main import create_app
from app.modules.account.models import Role, User
from app.modules.community.models import CommunityStatus
from app.modules.post import repository, service
from app.modules.post.models import Comment, Follow, Media, MediaKind, Post, PostLike
from tests.factories import make_comment, make_community, make_post, make_user, seed_roles
from tests.postgres import requires_postgres

pytestmark = requires_postgres

BASE = "/api/v1"


@pytest.fixture
def fake_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, list]:
    """Replace MinIO storage helpers with in-memory fakes and record calls."""
    calls: dict[str, list] = {"put": [], "deleted": []}

    def put_object(key, stream, length, content_type):
        calls["put"].append((key, length, content_type, stream.read()))

    def delete_objects(keys):
        calls["deleted"].extend(keys)

    def presigned_get_url(key):
        return f"https://minio.example/aiconnect-media/{key}?sig=test"

    monkeypatch.setattr(storage, "put_object", put_object)
    monkeypatch.setattr(storage, "delete_objects", delete_objects)
    monkeypatch.setattr(storage, "presigned_get_url", presigned_get_url)
    return calls


def _make_unattached_media(
    session: Session,
    owner: User,
    *,
    kind: MediaKind = MediaKind.IMAGE,
    ext: str = "png",
    content_type: str = "image/png",
    size_bytes: int = 1024,
) -> Media:
    media = Media(
        owner_id=owner.id,
        kind=kind,
        object_key=f"media/{owner.id}/{uuid.uuid4().hex}.{ext}",
        content_type=content_type,
        size_bytes=size_bytes,
    )
    session.add(media)
    session.flush()
    return media


def test_create_post_variants_text_images_video_and_combined(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
) -> None:
    author = make_member(username="Post_Author", display_name="Post Author")
    headers = auth_headers(author)

    # 1. Text-only post
    resp_text = client.post(
        f"{BASE}/posts",
        json={"body": "  Exploring open weights\r\nand quantized inference.  "},
        headers=headers,
    )
    assert resp_text.status_code == 201, resp_text.text
    text_data = resp_text.json()
    assert text_data["body"] == "Exploring open weights\nand quantized inference."
    assert text_data["media"] == []
    assert text_data["edited_at"] is None
    assert text_data["community_id"] is None
    assert text_data["ai_assisted"] is False
    assert text_data["like_count"] == 0
    assert text_data["comment_count"] == 0
    assert text_data["liked_by_me"] is False
    assert text_data["author"]["id"] == str(author.id)
    assert text_data["author"]["followed_by_me"] is False

    # 2. Images-only post (up to POST_MAX_IMAGES, preserving media_ids order)
    imgs = [_make_unattached_media(session, author, kind=MediaKind.IMAGE) for _ in range(4)]
    ordered_ids = [imgs[2].id, imgs[0].id, imgs[3].id, imgs[1].id]
    resp_imgs = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(mid) for mid in ordered_ids]},
        headers=headers,
    )
    assert resp_imgs.status_code == 201, resp_imgs.text
    imgs_data = resp_imgs.json()
    assert imgs_data["body"] is None
    assert [m["id"] for m in imgs_data["media"]] == [str(mid) for mid in ordered_ids]
    assert all(m["url"].startswith("https://minio.example/") for m in imgs_data["media"])

    # 3. Single video-only post
    video = _make_unattached_media(
        session,
        author,
        kind=MediaKind.VIDEO,
        ext="mp4",
        content_type="video/mp4",
        size_bytes=4096,
    )
    resp_video = client.post(
        f"{BASE}/posts",
        json={"body": "   ", "media_ids": [str(video.id)]},
        headers=headers,
    )
    assert resp_video.status_code == 201, resp_video.text
    video_data = resp_video.json()
    assert video_data["body"] is None
    assert len(video_data["media"]) == 1
    assert video_data["media"][0]["id"] == str(video.id)
    assert video_data["media"][0]["kind"] == "video"

    # 4. Text with attachments
    combo_img = _make_unattached_media(session, author, kind=MediaKind.IMAGE)
    resp_combo = client.post(
        f"{BASE}/posts",
        json={"body": "Benchmark chart attached.", "media_ids": [str(combo_img.id)]},
        headers=headers,
    )
    assert resp_combo.status_code == 201, resp_combo.text
    combo_data = resp_combo.json()
    assert combo_data["body"] == "Benchmark chart attached."
    assert [m["id"] for m in combo_data["media"]] == [str(combo_img.id)]


def test_create_post_rejects_invalid_inputs_with_named_fields(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
) -> None:
    author = make_member()
    other = make_member()
    headers = auth_headers(author)
    max_len = get_settings().POST_MAX_LENGTH

    # Empty post (neither text nor attachments, or whitespace/stripped HTML only)
    for empty_payload in ({}, {"body": "   "}, {"body": "\r\n\t"}):
        resp = client.post(f"{BASE}/posts", json=empty_payload, headers=headers)
        assert resp.status_code == 422
        assert resp.json()["code"] == "validation_error"
        assert resp.json()["errors"][0]["field"] == "body"

    # Text over POST_MAX_LENGTH (both post-sanitization and pre-sanitization size cap)
    for bad_body in ("x" * (max_len + 1), "x" * (max_len * 10 + 1)):
        resp_long = client.post(
            f"{BASE}/posts",
            json={"body": bad_body},
            headers=headers,
        )
        assert resp_long.status_code == 422
        assert resp_long.json()["errors"][0]["field"] == "body"

    # Images mixed with a video are allowed, in the order given (FR-11)
    img = _make_unattached_media(session, author, kind=MediaKind.IMAGE)
    mixed_vid = _make_unattached_media(
        session,
        author,
        kind=MediaKind.VIDEO,
        ext="mp4",
        content_type="video/mp4",
    )
    resp_mixed = client.post(
        f"{BASE}/posts",
        json={"body": "Mixed", "media_ids": [str(mixed_vid.id), str(img.id)]},
        headers=headers,
    )
    assert resp_mixed.status_code == 201
    assert [m["kind"] for m in resp_mixed.json()["media"]] == ["video", "image"]

    # More than one video
    vid = _make_unattached_media(
        session,
        author,
        kind=MediaKind.VIDEO,
        ext="mp4",
        content_type="video/mp4",
    )
    vid2 = _make_unattached_media(
        session,
        author,
        kind=MediaKind.VIDEO,
        ext="mp4",
        content_type="video/mp4",
    )
    resp_two_vids = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(vid.id), str(vid2.id)]},
        headers=headers,
    )
    assert resp_two_vids.status_code == 422
    assert resp_two_vids.json()["errors"][0]["field"] == "media_ids"

    # More than POST_MAX_IMAGES images
    five_imgs = [_make_unattached_media(session, author) for _ in range(5)]
    resp_too_many = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(m.id) for m in five_imgs]},
        headers=headers,
    )
    assert resp_too_many.status_code == 422
    assert resp_too_many.json()["errors"][0]["field"] == "media_ids"

    # Duplicate media_ids
    resp_dup = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(img.id), str(img.id)]},
        headers=headers,
    )
    assert resp_dup.status_code == 422
    assert resp_dup.json()["errors"][0]["field"] == "media_ids"

    # Another member's media
    other_img = _make_unattached_media(session, other)
    resp_foreign = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(other_img.id)]},
        headers=headers,
    )
    assert resp_foreign.status_code == 422
    assert resp_foreign.json()["errors"][0]["field"] == "media_ids"

    # Unknown media_id
    resp_missing_media = client.post(
        f"{BASE}/posts",
        json={"media_ids": [str(uuid.uuid4())]},
        headers=headers,
    )
    assert resp_missing_media.status_code == 422
    assert resp_missing_media.json()["errors"][0]["field"] == "media_ids"

    # Already attached media
    owned_img = _make_unattached_media(session, author, kind=MediaKind.IMAGE)
    attached_resp = client.post(
        f"{BASE}/posts",
        json={"body": "First owner post", "media_ids": [str(owned_img.id)]},
        headers=headers,
    )
    assert attached_resp.status_code == 201
    resp_reuse = client.post(
        f"{BASE}/posts",
        json={"body": "Second post trying reuse", "media_ids": [str(owned_img.id)]},
        headers=headers,
    )
    assert resp_reuse.status_code == 422
    assert resp_reuse.json()["errors"][0]["field"] == "media_ids"

    # An unknown community is 404 (WBS-8.1b).
    resp_comm = client.post(
        f"{BASE}/posts",
        json={"body": "Hello", "community_id": str(uuid.uuid4())},
        headers=headers,
    )
    assert resp_comm.status_code == 404

    # An unknown/unowned AI suggestion is rejected by the publication guard (WBS-10.2b).
    resp_ai = client.post(
        f"{BASE}/posts",
        json={"body": "Hello", "ai_suggestion_id": str(uuid.uuid4())},
        headers=headers,
    )
    assert resp_ai.status_code == 422
    assert resp_ai.json()["errors"][0]["field"] == "ai_suggestion_id"
    assert "unavailable" in resp_ai.json()["errors"][0]["message"].lower()


def test_post_body_preserves_literal_markup_on_create_and_edit(
    client: TestClient,
    make_member,
    auth_headers,
) -> None:
    author = make_member()
    headers = auth_headers(author)

    malicious = (
        "  <script>alert('xss')</script>"
        "<img src=x onerror=alert(1)>"
        '<a href="javascript:alert(2)">Read paper</a> '
        "and check javascript:evil() for 2 < 3\r\nLine 2  "
    )
    created = client.post(f"{BASE}/posts", json={"body": malicious}, headers=headers)
    assert created.status_code == 201
    post_id = created.json()["id"]
    stored_body = created.json()["body"]
    assert stored_body == malicious.strip().replace("\r\n", "\n")

    updated = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "<b>Updated</b> <svg/onload=alert(1)>javascript:run()"},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["body"] == "<b>Updated</b> <svg/onload=alert(1)>javascript:run()"


def test_get_and_edit_post_fields_engagement_counts_and_edited_at(
    client: TestClient,
    session: Session,
    make_member,
    make_admin,
    auth_headers,
    fake_storage: dict[str, list],
) -> None:
    author = make_member()
    viewer = make_member()
    admin = make_admin()
    author_headers = auth_headers(author)
    viewer_headers = auth_headers(viewer)

    img = _make_unattached_media(session, author)
    create_resp = client.post(
        f"{BASE}/posts",
        json={"body": "Initial post body", "media_ids": [str(img.id)]},
        headers=author_headers,
    )
    assert create_resp.status_code == 201
    post_id = uuid.UUID(create_resp.json()["id"])

    # Seed follow, like, live comment, and deleted placeholder comment
    session.add(Follow(follower_id=viewer.id, followee_id=author.id))
    session.add(PostLike(post_id=post_id, user_id=viewer.id))
    post_obj = session.get(Post, post_id)
    assert post_obj is not None
    live_comment = make_comment(session, post_obj, viewer)
    placeholder_comment = make_comment(session, post_obj, author)
    placeholder_comment.author_id = None
    placeholder_comment.body = None
    placeholder_comment.deleted_at = datetime.now(UTC)
    make_comment(session, post_obj, viewer, parent=placeholder_comment)
    session.flush()

    get_resp = client.get(f"{BASE}/posts/{post_id}", headers=viewer_headers)
    assert get_resp.status_code == 200
    fetched = get_resp.json()
    assert fetched["id"] == str(post_id)
    assert fetched["author"]["id"] == str(author.id)
    assert fetched["author"]["followed_by_me"] is True
    assert fetched["body"] == "Initial post body"
    assert len(fetched["media"]) == 1
    assert fetched["like_count"] == 1
    assert fetched["comment_count"] == 2  # skips the [deleted] placeholder
    assert fetched["liked_by_me"] is True
    assert fetched["edited_at"] is None
    assert live_comment.id is not None

    # No-op edit (identical text after sanitization) leaves edited_at as None
    noop_resp = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "  Initial post body  "},
        headers=author_headers,
    )
    assert noop_resp.status_code == 200
    assert noop_resp.json()["edited_at"] is None

    # Real text edit sets edited_at
    edit_resp = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "Revised post body"},
        headers=author_headers,
    )
    assert edit_resp.status_code == 200
    edited_at_first = edit_resp.json()["edited_at"]
    assert edit_resp.json()["body"] == "Revised post body"
    assert edited_at_first is not None

    # Clearing text on a post with media is allowed
    clear_resp = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "   "},
        headers=author_headers,
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["body"] is None
    assert clear_resp.json()["edited_at"] is not None

    # Invalid PATCH payloads: empty object, null body, ai_suggestion_id, or clearing text-only post
    text_only = client.post(
        f"{BASE}/posts",
        json={"body": "Text only"},
        headers=author_headers,
    ).json()
    text_only_id = text_only["id"]

    for bad_patch, expected_field in (
        ({}, "body"),
        ({"ai_suggestion_id": None}, "body"),
        ({"body": None}, "body"),
        ({"body": "   "}, "body"),
        ({"body": "x" * (get_settings().POST_MAX_LENGTH + 1)}, "body"),
        ({"ai_suggestion_id": str(uuid.uuid4())}, "ai_suggestion_id"),
    ):
        resp = client.patch(
            f"{BASE}/posts/{text_only_id}",
            json=bad_patch,
            headers=author_headers,
        )
        assert resp.status_code == 422, resp.text
        assert resp.json()["errors"][0]["field"] == expected_field

    # Explicit ai_suggestion_id: None is accepted when updating body
    patch_with_none_resp = client.patch(
        f"{BASE}/posts/{text_only_id}",
        json={"body": "Updated with none suggestion", "ai_suggestion_id": None},
        headers=author_headers,
    )
    assert patch_with_none_resp.status_code == 200
    assert patch_with_none_resp.json()["body"] == "Updated with none suggestion"

    # 404 precedes 403/422 on unknown post; non-author and admin get 403
    missing_id = uuid.uuid4()
    assert client.get(f"{BASE}/posts/{missing_id}", headers=viewer_headers).status_code == 404
    resp_missing_patch = client.patch(
        f"{BASE}/posts/{missing_id}",
        json={"body": "Not found"},
        headers=viewer_headers,
    )
    assert resp_missing_patch.status_code == 404
    resp_unauth = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "Unauthorized edit"},
        headers=viewer_headers,
    )
    assert resp_unauth.status_code == 403
    resp_admin_patch = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "Admin cannot edit member post"},
        headers=auth_headers(admin),
    )
    assert resp_admin_patch.status_code == 403


def test_delete_post_cascades_removes_minio_objects_and_tolerates_storage_cleanup_error(
    client: TestClient,
    session: Session,
    make_member,
    make_admin,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    author = make_member()
    other = make_member()
    admin = make_admin()
    headers = auth_headers(author)

    media1 = _make_unattached_media(session, author)
    media2 = _make_unattached_media(session, author)
    expected_keys = [media1.object_key, media2.object_key]

    created = client.post(
        f"{BASE}/posts",
        json={"body": "To be deleted", "media_ids": [str(media1.id), str(media2.id)]},
        headers=headers,
    )
    assert created.status_code == 201
    post_id = uuid.UUID(created.json()["id"])

    # 404 first for unknown post, 403 for non-author and platform admin
    resp_missing_del = client.delete(f"{BASE}/posts/{uuid.uuid4()}", headers=auth_headers(other))
    assert resp_missing_del.status_code == 404
    resp_other_del = client.delete(f"{BASE}/posts/{post_id}", headers=auth_headers(other))
    assert resp_other_del.status_code == 403
    resp_admin_del = client.delete(f"{BASE}/posts/{post_id}", headers=auth_headers(admin))
    assert resp_admin_del.status_code == 403

    del_resp = client.delete(f"{BASE}/posts/{post_id}", headers=headers)
    assert del_resp.status_code == 204
    assert fake_storage["deleted"] == expected_keys

    # Gone from GET /posts/{id} and author's post list
    assert client.get(f"{BASE}/posts/{post_id}", headers=headers).status_code == 404
    list_resp = client.get(f"{BASE}/users/{author.id}/posts", headers=headers)
    assert list_resp.status_code == 200
    assert list_resp.json()["items"] == []

    # If MinIO delete_objects fails after commit, the error is logged and post stays deleted
    media3 = _make_unattached_media(session, author)
    created2 = client.post(
        f"{BASE}/posts",
        json={"body": "Delete while storage fails", "media_ids": [str(media3.id)]},
        headers=headers,
    )
    post2_id = created2.json()["id"]

    def fail_delete(_keys):
        raise ServiceUnavailableError("MinIO down during cleanup")

    monkeypatch.setattr(storage, "delete_objects", fail_delete)
    del2_resp = client.delete(f"{BASE}/posts/{post2_id}", headers=headers)
    assert del2_resp.status_code == 204
    assert client.get(f"{BASE}/posts/{post2_id}", headers=headers).status_code == 404


def test_user_post_list_keyset_pagination_newest_first_without_duplicates_or_gaps(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
) -> None:
    author = make_member()
    viewer = make_member()
    headers = auth_headers(viewer)

    base_time = datetime.now(UTC) - timedelta(hours=2)
    posts: list[Post] = []
    for index in range(5):
        # Posts 1 and 2 share the exact same timestamp to exercise UUID tie-breaking
        ts = base_time + timedelta(minutes=index // 2)
        post = make_post(session, author, body=f"Post #{index}")
        post.created_at = ts
        posts.append(post)
    session.flush()

    expected_order = [
        p.id for p in sorted(posts, key=lambda item: (item.created_at, item.id), reverse=True)
    ]

    url = f"{BASE}/users/{author.id}/posts"
    first_page = client.get(url, params={"limit": 2}, headers=headers)
    assert first_page.status_code == 200
    page_data = first_page.json()
    assert len(page_data["items"]) == 2
    assert page_data["next_cursor"] is not None

    # Insert a brand-new post between page 1 and page 2; subsequent pages must not duplicate or skip
    newest_post = make_post(session, author, body="Inserted mid-pagination")
    newest_post.created_at = datetime.now(UTC)
    session.flush()

    collected_ids = [uuid.UUID(item["id"]) for item in page_data["items"]]
    cursor = page_data["next_cursor"]
    while cursor is not None:
        resp = client.get(url, params={"limit": 2, "cursor": cursor}, headers=headers)
        assert resp.status_code == 200
        data = resp.json()
        collected_ids.extend(uuid.UUID(item["id"]) for item in data["items"])
        cursor = data["next_cursor"]

    assert collected_ids == expected_order

    # Fetching from the start now includes the newly inserted post first
    fresh = client.get(url, params={"limit": 1}, headers=headers).json()
    assert fresh["items"][0]["id"] == str(newest_post.id)

    # Unknown user returns 404; invalid cursor or limit returns field-specific 422
    assert client.get(f"{BASE}/users/{uuid.uuid4()}/posts", headers=headers).status_code == 404
    bad_cursor = encode_cursor(f"user_posts:{viewer.id}", datetime.now(UTC), viewer.id)
    foreign_resp = client.get(url, params={"cursor": bad_cursor}, headers=headers)
    assert foreign_resp.status_code == 422
    assert foreign_resp.json()["errors"][0]["field"] == "cursor"


def test_archived_community_posts_are_hidden_from_reads_lists_and_writes(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
) -> None:
    author = make_member()
    headers = auth_headers(author)
    now = datetime.now(UTC)

    approved_comm = make_community(
        session,
        name="Approved Lab",
        status=CommunityStatus.APPROVED,
        reviewed_at=now,
    )
    archived_comm = make_community(
        session,
        name="Archived Lab",
        status=CommunityStatus.ARCHIVED,
        reviewed_at=now,
        archived_at=now,
    )
    visible_post = make_post(
        session,
        author,
        body="In approved community",
        community_id=approved_comm.id,
    )
    hidden_post = make_post(
        session,
        author,
        body="In archived community",
        community_id=archived_comm.id,
    )

    assert client.get(f"{BASE}/posts/{visible_post.id}", headers=headers).status_code == 200
    assert client.get(f"{BASE}/posts/{hidden_post.id}", headers=headers).status_code == 404
    resp_archived_patch = client.patch(
        f"{BASE}/posts/{hidden_post.id}",
        json={"body": "Cannot edit archived"},
        headers=headers,
    )
    assert resp_archived_patch.status_code == 404
    assert client.delete(f"{BASE}/posts/{hidden_post.id}", headers=headers).status_code == 404

    listed = client.get(f"{BASE}/users/{author.id}/posts", headers=headers).json()["items"]
    assert [item["id"] for item in listed] == [str(visible_post.id)]


def test_with_minio_stopped_text_only_post_works_and_post_with_media_fails_with_503(
    client: TestClient,
    session: Session,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    author = make_member()
    headers = auth_headers(author)
    media = _make_unattached_media(session, author)

    def storage_down(*_args, **_kwargs):
        raise ServiceUnavailableError("Media storage is unavailable. Try again later.")

    monkeypatch.setattr(storage, "put_object", storage_down)
    monkeypatch.setattr(storage, "delete_objects", storage_down)
    monkeypatch.setattr(storage, "presigned_get_url", storage_down)

    # Text-only post create, read, list, edit, and delete all succeed while MinIO is stopped
    create_resp = client.post(
        f"{BASE}/posts",
        json={"body": "Text post works without MinIO"},
        headers=headers,
    )
    assert create_resp.status_code == 201
    post_id = create_resp.json()["id"]

    assert client.get(f"{BASE}/posts/{post_id}", headers=headers).status_code == 200
    assert client.get(f"{BASE}/users/{author.id}/posts", headers=headers).status_code == 200
    patch_resp = client.patch(
        f"{BASE}/posts/{post_id}",
        json={"body": "Edited without MinIO"},
        headers=headers,
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["body"] == "Edited without MinIO"
    assert client.delete(f"{BASE}/posts/{post_id}", headers=headers).status_code == 204

    # Creating a post with media fails with 503 and rolls back without attaching the media
    media_post_resp = client.post(
        f"{BASE}/posts",
        json={"body": "Needs presigned URL", "media_ids": [str(media.id)]},
        headers=headers,
    )
    assert media_post_resp.status_code == 503
    assert media_post_resp.json()["code"] == "service_unavailable"
    session.refresh(media)
    assert media.post_id is None


def test_delete_or_anonymize_comment_and_database_error_handling(
    session: Session,
    make_member,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    author = make_member()
    replier = make_member()
    post = make_post(session, author)

    leaf = make_comment(session, post, author)
    root_with_reply = make_comment(session, post, author)
    reply = make_comment(session, post, replier, parent=root_with_reply)

    assert repository.delete_or_anonymize_comment(session, leaf, datetime.now(UTC)) is True
    assert session.get(Comment, leaf.id) is None

    root_result = repository.delete_or_anonymize_comment(
        session,
        root_with_reply,
        datetime.now(UTC),
    )
    assert root_result is False
    assert root_with_reply.author_id is None
    assert root_with_reply.body is None
    assert root_with_reply.deleted_at is not None
    assert session.get(Comment, reply.id) is not None

    # Database OperationalError maps to ServiceUnavailableError (503)
    def db_down(*_args, **_kwargs):
        raise OperationalError("SELECT", {}, RuntimeError("sensitive pg error"))

    monkeypatch.setattr(repository, "get_visible_post", db_down)
    with pytest.raises(ServiceUnavailableError):
        service.get_post(session, post_id=post.id, viewer_id=author.id)


def test_concurrent_requests_cannot_attach_the_same_media(
    test_engine,
    test_redis,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two simultaneous POST /posts requests for the same media_id serialize via FOR UPDATE."""
    created_roles = False
    user_id: uuid.UUID | None = None
    media_id: uuid.UUID | None = None
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                created_roles = True
            author = make_user(db)
            media = _make_unattached_media(db, author)
            db.commit()
            user_id = author.id
            media_id = media.id
            headers = auth_headers(author)

        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis

        barrier = threading.Barrier(2)
        original_lock = repository.get_media_for_update

        def synchronized_lock(db: Session, media_ids: list[uuid.UUID]):
            barrier.wait(timeout=15)
            return original_lock(db, media_ids)

        monkeypatch.setattr(repository, "get_media_for_update", synchronized_lock)

        def submit_post():
            with TestClient(application) as local_client:
                return local_client.post(
                    f"{BASE}/posts",
                    json={"body": "Concurrent attach", "media_ids": [str(media_id)]},
                    headers=headers,
                )

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(submit_post) for _ in range(2)]
            responses = [future.result(timeout=30) for future in futures]

        assert sorted(r.status_code for r in responses) == [201, 422]
        failed = next(r for r in responses if r.status_code == 422)
        assert failed.json()["errors"][0]["field"] == "media_ids"

        with Session(test_engine) as db:
            post_count = db.scalar(
                select(func.count()).select_from(Post).where(Post.author_id == user_id),
            )
            assert post_count == 1
    finally:
        with Session(test_engine) as db:
            if user_id is not None:
                db.execute(delete(User).where(User.id == user_id))
            if created_roles:
                db.execute(delete(Role))
            db.commit()
