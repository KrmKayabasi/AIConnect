"""Account profile, avatar, public lookup, and account deletion tests (US-05 – US-07)."""

import io
import threading
import time
import uuid
from datetime import UTC, datetime

import pytest
from fastapi import UploadFile
from fastapi.testclient import TestClient
from minio.error import S3Error
from PIL import Image
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.core import storage, uploads
from app.core.config import get_settings
from app.core.errors import ServiceUnavailableError
from app.modules.account import PublicUser, repository, service
from app.modules.account.models import Role, User, UserInterest
from app.modules.article.models import Article, Tag
from app.modules.community.models import Community, CommunityMembership, CommunityStatus
from app.modules.notification.models import Notification, NotificationType
from app.modules.post.models import Comment, Follow, Media, MediaKind, Post, PostLike
from tests.factories import (
    make_ai_request,
    make_article,
    make_comment,
    make_community,
    make_post,
    make_tag,
)
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
PASSWORD = "SafePassword123!"


def _make_test_image(
    fmt: str,
    *,
    size: tuple[int, int] = (32, 32),
    mode: str = "RGB",
    color: tuple[int, ...] = (12, 120, 210),
    **save_kwargs: object,
) -> bytes:
    img = Image.new(mode, size, color)
    buf = io.BytesIO()
    img.save(buf, format=fmt, **save_kwargs)
    return buf.getvalue()


def _make_rgba_png() -> bytes:
    img = Image.new("RGBA", (64, 32), (0, 120, 255, 255))
    img.paste((255, 0, 0, 64), (0, 0, 32, 32))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_gps_jpeg() -> bytes:
    img = Image.new("RGB", (400, 200), (0, 0, 255))
    img.paste((255, 0, 0), (0, 0, 200, 200))
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    exif[0x0112] = 6
    exif[0x8825] = {
        1: "N",
        2: (41.0, 0.0, 30.0),
        3: "E",
        4: (28.0, 58.0, 40.0),
    }
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif, quality=95)
    return buf.getvalue()


JPEG = _make_test_image("JPEG", size=(64, 32))
PNG = _make_test_image("PNG", size=(32, 64))
PNG_RGBA = _make_rgba_png()
WEBP = _make_test_image("WEBP", size=(48, 48))
CORRUPT_JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
CORRUPT_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
CORRUPT_WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64
MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64
GIF = b"GIF89a" + b"\x00" * 64
TEXT = b"not an image" + b"\x00" * 64


@pytest.fixture(autouse=True)
def _account_setup(session, redis_store):
    """Seeded roles and clean Redis for every test."""


@pytest.fixture
def fake_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, list]:
    """Fake MinIO storage recording put/delete calls and generating signed URLs."""
    calls: dict[str, list] = {"put": [], "deleted": [], "presigned": []}

    def put_object(key: str, stream, length: int, content_type: str) -> None:
        calls["put"].append((key, length, content_type, stream.read()))

    def delete_objects(keys: list[str]) -> None:
        calls["deleted"].append(list(keys))

    def presigned_get_url(key: str) -> str:
        calls["presigned"].append(key)
        return f"https://minio.example/aiconnect-media/{key}?sig=test"

    monkeypatch.setattr(storage, "put_object", put_object)
    monkeypatch.setattr(storage, "delete_objects", delete_objects)
    monkeypatch.setattr(storage, "presigned_get_url", presigned_get_url)
    return calls


def _register_and_login(
    client: TestClient,
    *,
    username: str = "Ali_Mert",
    email: str = "ali@example.com",
    password: str = PASSWORD,
) -> tuple[dict, str, str]:
    reg = client.post(
        f"{BASE}/auth/register",
        json={"username": username, "email": email, "password": password},
    )
    assert reg.status_code == 201, reg.text
    login_resp = client.post(
        f"{BASE}/auth/login",
        json={"identifier": username, "password": password},
    )
    assert login_resp.status_code == 200, login_resp.text
    refresh_cookie = client.cookies.get("refresh_token")
    assert refresh_cookie is not None
    return reg.json(), login_resp.json()["access_token"], refresh_cookie


# --- Shared cross-module lookup (get_public_users) -------------------------------------------


def test_get_public_users_returns_minimal_public_dto_with_presigned_avatars(
    session: Session, make_member, fake_storage: dict[str, list]
) -> None:
    assert service.get_public_users(session, []) == {}

    alice = make_member(username="Alice_One", display_name="Alice One")
    bob = make_member(
        username="Bob_Two",
        display_name="Bob Two",
        avatar_key=f"avatars/{uuid.uuid4()}/avatar.png",
    )
    missing_id = uuid.uuid4()

    result = service.get_public_users(session, [alice.id, bob.id, alice.id, missing_id])
    assert set(result.keys()) == {alice.id, bob.id}
    assert isinstance(result[alice.id], PublicUser)
    assert result[alice.id].model_dump() == {
        "id": alice.id,
        "username": "Alice_One",
        "display_name": "Alice One",
        "avatar_url": None,
    }
    bob_dump = result[bob.id].model_dump()
    assert bob_dump["username"] == "Bob_Two"
    assert bob_dump["avatar_url"].startswith("https://minio.example/")
    assert "email" not in bob_dump
    assert "avatar_key" not in bob_dump


# --- Profile reads (US-05) -------------------------------------------------------------------


def test_profile_routes_require_authentication(client, make_member) -> None:
    target = make_member(username="Target_User")
    assert client.get(f"{BASE}/users/{target.id}").status_code == 401
    assert client.get(f"{BASE}/users/by-username/{target.username}").status_code == 401


def test_profile_view_omits_email_and_username_lookup_ignores_case(
    client, session: Session, make_member, auth_headers, fake_storage: dict[str, list]
) -> None:
    viewer = make_member(username="Viewer_User", email="viewer@example.com")
    tag_b = Tag(name="transformers", slug="transformers")
    tag_a = Tag(name="Fine-Tuning", slug="fine-tuning")
    session.add_all([tag_b, tag_a])
    session.flush()

    target = make_member(
        username="Ali_Mert",
        email="ali.secret@example.com",
        display_name="Ali Mert Kaya",
        bio="Working on distributed ML systems.",
        avatar_key=f"avatars/{uuid.uuid4()}/pic.webp",
    )
    session.add_all(
        [
            UserInterest(user_id=target.id, tag_id=tag_b.id),
            UserInterest(user_id=target.id, tag_id=tag_a.id),
        ]
    )
    session.flush()

    headers = auth_headers(viewer)
    by_id = client.get(f"{BASE}/users/{target.id}", headers=headers)
    assert by_id.status_code == 200
    body = by_id.json()
    assert set(body.keys()) == {
        "id",
        "username",
        "display_name",
        "bio",
        "avatar_url",
        "interest_tags",
        "follower_count",
        "following_count",
        "followed_by_me",
    }
    assert "email" not in body
    assert "ali.secret@example.com" not in by_id.text
    assert "avatar_key" not in by_id.text
    assert body["id"] == str(target.id)
    assert body["username"] == "Ali_Mert"
    assert body["display_name"] == "Ali Mert Kaya"
    assert body["bio"] == "Working on distributed ML systems."
    assert body["avatar_url"].startswith("https://minio.example/")
    assert [t["slug"] for t in body["interest_tags"]] == ["fine-tuning", "transformers"]
    assert body["follower_count"] == 0
    assert body["following_count"] == 0
    assert body["followed_by_me"] is False

    for variant in ("ali_mert", "ALI_MERT", "Ali_Mert"):
        by_name = client.get(f"{BASE}/users/by-username/{variant}", headers=headers)
        assert by_name.status_code == 200
        assert by_name.json() == body


def test_profile_not_found_and_invalid_uuid(client, make_member, auth_headers) -> None:
    viewer = make_member()
    headers = auth_headers(viewer)

    missing_id = client.get(f"{BASE}/users/{uuid.uuid4()}", headers=headers)
    assert missing_id.status_code == 404
    assert missing_id.json()["code"] == "not_found"

    missing_name = client.get(f"{BASE}/users/by-username/no_such_user", headers=headers)
    assert missing_name.status_code == 404
    assert missing_name.json()["code"] == "not_found"

    bad_uuid = client.get(f"{BASE}/users/not-a-uuid", headers=headers)
    assert bad_uuid.status_code == 422
    assert bad_uuid.json()["code"] == "validation_error"


# --- Profile editing (PATCH /users/me, US-06) ------------------------------------------------


def test_patch_me_normalizes_and_clears_fields(
    client, session: Session, make_member, auth_headers, fake_storage: dict[str, list]
) -> None:
    user = make_member(
        username="Edit_User",
        display_name="Old Name",
        bio="Old bio",
        avatar_key=f"avatars/{uuid.uuid4()}/pic.png",
    )
    tag1 = make_tag(session)
    tag2 = make_tag(session)
    tag3 = make_tag(session)
    headers = auth_headers(user)

    # Partial update: only the display name changes, and literal markup counts toward its limit
    res1 = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"display_name": "  <b>" + "A" * 43 + "</b>  "},
    )
    assert res1.status_code == 200, res1.text
    body1 = res1.json()
    assert body1["display_name"] == "<b>" + "A" * 43 + "</b>"
    assert body1["bio"] == "Old bio"
    assert body1["interest_tags"] == []
    assert body1["avatar_url"].startswith("https://minio.example/")
    assert "email" not in body1
    assert "avatar_key" not in res1.text

    # Update bio + interest_tag_ids; verify literal text and the previous display_name
    res2 = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={
            "bio": "  Hello <img src=x onerror=alert(1)>javascript:alert(1)  \nLine 2 ",
            "interest_tag_ids": [str(tag1.id), str(tag2.id)],
        },
    )
    assert res2.status_code == 200, res2.text
    body2 = res2.json()
    assert body2["display_name"] == "<b>" + "A" * 43 + "</b>"
    assert body2["bio"] == "Hello <img src=x onerror=alert(1)>javascript:alert(1)  \nLine 2"
    assert {t["id"] for t in body2["interest_tags"]} == {str(tag1.id), str(tag2.id)}
    assert "email" not in body2
    assert "avatar_key" not in res2.text

    # Overlapping tag replacement ([tag1, tag2] -> [tag2, tag3])
    res_overlap = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"interest_tag_ids": [str(tag2.id), str(tag3.id)]},
    )
    assert res_overlap.status_code == 200, res_overlap.text
    assert {t["id"] for t in res_overlap.json()["interest_tags"]} == {str(tag2.id), str(tag3.id)}

    # Bio at exact 300-char limit succeeds
    res_max = client.patch(f"{BASE}/users/me", headers=headers, json={"bio": "b" * 300})
    assert res_max.status_code == 200
    assert len(res_max.json()["bio"]) == 300

    # Whitespace-only bio clears bio to null
    res_blank_bio = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"bio": "  \t\n  "},
    )
    assert res_blank_bio.status_code == 200
    assert res_blank_bio.json()["bio"] is None

    # Exact 1-char display_name and 10 unique interest tags (max boundary) succeed
    ten_tags = [make_tag(session) for _ in range(10)]
    res_ten = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"display_name": "X", "interest_tag_ids": [str(t.id) for t in ten_tags]},
    )
    assert res_ten.status_code == 200, res_ten.text
    assert res_ten.json()["display_name"] == "X"
    assert len(res_ten.json()["interest_tags"]) == 10

    # Clear bio with null and clear interests with []
    res_restore = client.patch(f"{BASE}/users/me", headers=headers, json={"bio": "Temp"})
    assert res_restore.status_code == 200
    res3 = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"bio": None, "interest_tag_ids": []},
    )
    assert res3.status_code == 200
    assert res3.json()["bio"] is None
    assert res3.json()["interest_tags"] == []


@pytest.mark.parametrize(
    ("payload", "expected_field"),
    [
        ({"username": "new_name"}, "username"),
        ({"email": "new@example.com"}, "email"),
        ({"role": "admin"}, "role"),
        ({"unknown_field": "x"}, "unknown_field"),
        ({"display_name": None}, "display_name"),
        ({"display_name": "   "}, "display_name"),
        ({"display_name": "\x01"}, "display_name"),
        ({"display_name": "x" * 51}, "display_name"),
        ({"bio": "x" * 301}, "bio"),
        ({"interest_tag_ids": None}, "interest_tag_ids"),
        ({"interest_tag_ids": ["not-a-uuid"]}, "interest_tag_ids.0"),
    ],
)
def test_patch_me_rejects_invalid_and_forbidden_fields(
    client, make_member, auth_headers, payload: dict, expected_field: str
) -> None:
    user = make_member(display_name="Original", bio="Original bio")
    response = client.patch(f"{BASE}/users/me", headers=auth_headers(user), json=payload)
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "validation_error"
    assert expected_field in [err["field"] for err in body["errors"]]


def test_patch_me_rejects_empty_body_and_invalid_tag_lists(
    client, session: Session, make_member, auth_headers
) -> None:
    user = make_member(display_name="Unchanged")
    headers = auth_headers(user)
    tags = [make_tag(session) for _ in range(11)]

    empty = client.patch(f"{BASE}/users/me", headers=headers, json={})
    assert empty.status_code == 422
    assert empty.json()["code"] == "validation_error"

    dup = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"interest_tag_ids": [str(tags[0].id), str(tags[0].id)]},
    )
    assert dup.status_code == 422
    assert "interest_tag_ids" in [e["field"] for e in dup.json()["errors"]]

    too_many = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"interest_tag_ids": [str(t.id) for t in tags]},
    )
    assert too_many.status_code == 422
    assert "interest_tag_ids" in [e["field"] for e in too_many.json()["errors"]]

    unknown = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={
            "display_name": "Should Not Save",
            "interest_tag_ids": [str(tags[0].id), str(uuid.uuid4())],
        },
    )
    assert unknown.status_code == 422
    assert unknown.json()["code"] == "validation_error"
    assert "interest_tag_ids" in [e["field"] for e in unknown.json()["errors"]]

    session.refresh(user)
    assert user.display_name == "Unchanged"
    assert repository.get_interest_tag_ids(session, user.id) == []


# --- Avatar upload and removal (FR-07) -------------------------------------------------------


@pytest.mark.parametrize(
    ("raw_bytes", "spoofed_header", "expect_rgba"),
    [
        (JPEG, "application/octet-stream", False),
        (PNG_RGBA, "text/plain", True),
        (WEBP, "application/octet-stream", False),
    ],
)
def test_avatar_upload_accepts_jpeg_png_webp_by_magic_bytes(
    client,
    session: Session,
    fake_storage: dict[str, list],
    raw_bytes: bytes,
    spoofed_header: str,
    expect_rgba: bool,
) -> None:
    user_data, access, _ = _register_and_login(client)
    user_id = user_data["id"]
    assert user_data["avatar_url"] is None
    headers = {"Authorization": f"Bearer {access}"}

    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("avatar.bin", raw_bytes, spoofed_header)},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert set(body.keys()) == {"avatar_url"}
    assert body["avatar_url"].startswith("https://minio.example/")

    key, put_size, put_content_type, stored_bytes = fake_storage["put"][0]
    assert key.startswith(f"avatars/{user_id}/") and key.endswith(".webp")
    assert put_content_type == "image/webp"
    assert put_size == len(stored_bytes)

    with Image.open(io.BytesIO(stored_bytes)) as stored:
        assert stored.format == "WEBP"
        assert stored.size == (256, 256)
        assert "exif" not in stored.info
        assert len(stored.getexif()) == 0
        if expect_rgba:
            assert stored.mode == "RGBA"

    # GET /users/me, POST /auth/login, and POST /auth/refresh return presigned avatar_url
    me_resp = client.get(f"{BASE}/users/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.json()["avatar_url"].startswith("https://minio.example/")

    login_resp = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "Ali_Mert", "password": PASSWORD},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["avatar_url"].startswith("https://minio.example/")

    refresh_resp = client.post(f"{BASE}/auth/refresh")
    assert refresh_resp.status_code == 200
    assert refresh_resp.json()["user"]["avatar_url"].startswith("https://minio.example/")


def test_avatar_upload_strips_gps_exif_and_applies_orientation(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
) -> None:
    gps_jpeg = _make_gps_jpeg()
    assert b"SecretCamera" in gps_jpeg
    with Image.open(io.BytesIO(gps_jpeg)) as probe:
        assert probe.getexif().get_ifd(0x8825), "Expected GPS EXIF in test fixture"

    user = make_member()
    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=auth_headers(user),
        files={"file": ("photo.jpg", gps_jpeg, "image/jpeg")},
    )
    assert resp.status_code == 201, resp.text

    key, _size, content_type, stored_bytes = fake_storage["put"][0]
    assert key.endswith(".webp")
    assert content_type == "image/webp"
    assert b"SecretCamera" not in stored_bytes

    with Image.open(io.BytesIO(stored_bytes)) as stored:
        assert stored.format == "WEBP"
        assert stored.size == (256, 256)
        assert "exif" not in stored.info
        assert len(stored.getexif()) == 0
        assert stored.getexif().get_ifd(0x8825) == {}
        top_r, _top_g, top_b = stored.getpixel((128, 32))
        bot_r, _bot_g, bot_b = stored.getpixel((128, 224))
        assert top_r > 180 and top_b < 75
        assert bot_b > 180 and bot_r < 75


@pytest.mark.parametrize(
    ("bad_bytes", "filename", "content_type"),
    [
        (CORRUPT_JPEG, "corrupt.jpg", "image/jpeg"),
        (CORRUPT_PNG, "corrupt.png", "image/png"),
        (CORRUPT_WEBP, "corrupt.webp", "image/webp"),
        (JPEG[: len(JPEG) // 2], "truncated.jpg", "image/jpeg"),
    ],
    ids=["corrupt-jpeg", "corrupt-png", "corrupt-webp", "truncated-jpeg"],
)
def test_undecodable_avatar_with_valid_magic_bytes_is_rejected_and_keeps_previous_avatar(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    bad_bytes: bytes,
    filename: str,
    content_type: str,
) -> None:
    user = make_member(avatar_key="avatars/existing/keep.webp")
    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=auth_headers(user),
        files={"file": (filename, bad_bytes, content_type)},
    )
    assert resp.status_code == 422, resp.text
    body = resp.json()
    assert body["code"] == "validation_error"
    assert "file" in [e["field"] for e in body["errors"]]
    assert fake_storage["put"] == []
    assert fake_storage["deleted"] == []
    session.refresh(user)
    assert user.avatar_key == "avatars/existing/keep.webp"


def test_avatar_decompression_bomb_is_rejected_and_keeps_previous_avatar(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert Image.MAX_IMAGE_PIXELS is not None
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    user = make_member(avatar_key="avatars/existing/keep.webp")

    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=auth_headers(user),
        files={"file": ("bomb.png", PNG, "image/png")},
    )
    assert resp.status_code == 422, resp.text
    body = resp.json()
    assert body["code"] == "validation_error"
    assert "file" in [e["field"] for e in body["errors"]]
    assert fake_storage["put"] == []
    assert fake_storage["deleted"] == []
    session.refresh(user)
    assert user.avatar_key == "avatars/existing/keep.webp"


def test_avatar_replacement_returns_200_and_deletes_old_after_commit(
    client, session: Session, make_member, auth_headers, fake_storage: dict[str, list]
) -> None:
    user = make_member()
    headers = auth_headers(user)

    first = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("first.png", PNG, "image/png")},
    )
    assert first.status_code == 201
    first_key = fake_storage["put"][0][0]
    assert fake_storage["deleted"] == []

    second = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("second.webp", WEBP, "image/webp")},
    )
    assert second.status_code == 200
    second_key = fake_storage["put"][1][0]
    assert second_key != first_key
    assert fake_storage["deleted"] == [[first_key]]

    session.refresh(user)
    assert user.avatar_key == second_key


@pytest.mark.parametrize("bad_bytes", [TEXT, GIF, MP4, b""], ids=["text", "gif", "mp4", "empty"])
def test_disallowed_avatar_type_is_rejected_and_keeps_previous_avatar(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    bad_bytes: bytes,
) -> None:
    user = make_member(avatar_key="avatars/existing/keep.png")
    headers = auth_headers(user)

    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("evil.png", bad_bytes, "image/png")},
    )
    assert resp.status_code == 422
    body = resp.json()
    assert body["code"] == "validation_error"
    assert "file" in [e["field"] for e in body["errors"]]
    assert "JPEG, PNG, or WebP" in body["detail"]
    assert "5 MiB" in body["detail"]
    assert fake_storage["put"] == []
    assert fake_storage["deleted"] == []
    session.refresh(user)
    assert user.avatar_key == "avatars/existing/keep.png"


def test_oversized_avatar_is_rejected_with_limits_and_keeps_previous_avatar(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tiny_webp = _make_test_image("WEBP", size=(8, 8))
    limit = len(tiny_webp)
    monkeypatch.setattr(get_settings(), "AVATAR_MAX_BYTES", limit, raising=False)
    user = make_member(avatar_key="avatars/existing/keep.jpg")
    headers = auth_headers(user)

    # Exact limit succeeds
    exact_resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("exact.webp", tiny_webp, "image/webp")},
    )
    assert exact_resp.status_code == 200, exact_resp.text
    exact_key = fake_storage["put"][0][0]
    assert fake_storage["deleted"] == [["avatars/existing/keep.jpg"]]

    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("big.webp", tiny_webp + b"\x00", "image/webp")},
    )
    assert resp.status_code == 422
    body = resp.json()
    assert body["code"] == "validation_error"
    assert "file" in [e["field"] for e in body["errors"]]
    assert f"{limit} bytes" in body["detail"]
    assert "JPEG, PNG, or WebP" in body["detail"]
    assert len(fake_storage["put"]) == 1
    assert fake_storage["deleted"] == [["avatars/existing/keep.jpg"]]
    session.refresh(user)
    assert user.avatar_key == exact_key


def test_avatar_upload_storage_or_db_failure_preserves_old_avatar(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = make_member(avatar_key="avatars/existing/keep.png")
    session.commit()
    headers = auth_headers(user)

    # Storage outage during put_object
    def fail_put(*_args, **_kwargs):
        raise ServiceUnavailableError("MinIO down")

    monkeypatch.setattr(storage, "put_object", fail_put)
    resp = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("new.png", PNG, "image/png")},
    )
    assert resp.status_code == 503
    session.refresh(user)
    assert user.avatar_key == "avatars/existing/keep.png"
    assert fake_storage["deleted"] == []

    # DB failure after put_object succeeds -> cleans up newly put object, preserves old key
    uploaded: list[str] = []

    def ok_put(key: str, stream, length: int, content_type: str) -> None:
        uploaded.append(key)

    monkeypatch.setattr(storage, "put_object", ok_put)
    monkeypatch.setattr(
        session,
        "commit",
        lambda: (_ for _ in ()).throw(OperationalError("COMMIT", {}, RuntimeError("db err"))),
    )
    resp2 = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("new.png", PNG, "image/png")},
    )
    assert resp2.status_code == 503
    assert len(uploaded) == 1
    assert fake_storage["deleted"] == [uploaded]
    session.refresh(user)
    assert user.avatar_key == "avatars/existing/keep.png"


def test_delete_avatar_removes_object_and_is_idempotent(
    client, session: Session, make_member, auth_headers, fake_storage: dict[str, list]
) -> None:
    user = make_member()
    headers = auth_headers(user)

    # Idempotent when no avatar is set
    empty_del = client.delete(f"{BASE}/users/me/avatar", headers=headers)
    assert empty_del.status_code == 204
    assert empty_del.content == b""
    assert fake_storage["deleted"] == []

    # Upload then delete
    assert (
        client.put(
            f"{BASE}/users/me/avatar",
            headers=headers,
            files={"file": ("a.png", PNG, "image/png")},
        ).status_code
        == 201
    )
    key = fake_storage["put"][0][0]

    deleted = client.delete(f"{BASE}/users/me/avatar", headers=headers)
    assert deleted.status_code == 204
    assert fake_storage["deleted"] == [[key]]
    session.refresh(user)
    assert user.avatar_key is None
    assert client.get(f"{BASE}/users/me", headers=headers).json()["avatar_url"] is None

    login_after = client.post(
        f"{BASE}/auth/login",
        json={"identifier": user.username, "password": "Test_password_123"},
    )
    assert login_after.status_code == 200
    assert login_after.json()["user"]["avatar_url"] is None

    refresh_after = client.post(f"{BASE}/auth/refresh")
    assert refresh_after.status_code == 200
    assert refresh_after.json()["user"]["avatar_url"] is None


def test_avatar_cleanup_failures_after_commit_are_logged_without_failing(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user = make_member(avatar_key="avatars/existing/old.png")
    session.commit()
    headers = auth_headers(user)

    # Failed delete_objects during replacement still returns 200 and updates avatar_key
    def fail_delete(_keys: list[str]) -> None:
        raise ServiceUnavailableError("MinIO delete failed")

    with monkeypatch.context() as mp:
        mp.setattr(storage, "delete_objects", fail_delete)
        replace_resp = client.put(
            f"{BASE}/users/me/avatar",
            headers=headers,
            files={"file": ("new.webp", WEBP, "image/webp")},
        )
    assert replace_resp.status_code == 200
    assert len(fake_storage["put"]) == 1
    assert "avatars/existing/old.png" in caplog.text
    session.refresh(user)
    new_key = user.avatar_key
    assert new_key is not None and new_key.endswith(".webp")

    # DB failure during DELETE /users/me/avatar returns 503 and preserves key
    with monkeypatch.context() as mp:
        mp.setattr(
            session,
            "commit",
            lambda: (_ for _ in ()).throw(OperationalError("COMMIT", {}, RuntimeError("db err"))),
        )
        del_fail = client.delete(f"{BASE}/users/me/avatar", headers=headers)
    assert del_fail.status_code == 503
    session.refresh(user)
    assert user.avatar_key == new_key

    # Post-commit delete_objects failure during DELETE /users/me/avatar still returns 204
    caplog.clear()
    with monkeypatch.context() as mp:
        mp.setattr(storage, "delete_objects", fail_delete)
        del_ok = client.delete(f"{BASE}/users/me/avatar", headers=headers)
    assert del_ok.status_code == 204
    assert new_key in caplog.text
    session.refresh(user)
    assert user.avatar_key is None


# --- Account deletion (FR-10, UC-05, US-07) --------------------------------------------------


def test_account_deletion_wrong_password_and_rate_limit(
    client, session: Session, redis_store, fake_storage: dict[str, list]
) -> None:
    user_data, access, _ = _register_and_login(client)
    headers = {"Authorization": f"Bearer {access}"}

    for _ in range(5):
        wrong = client.post(
            f"{BASE}/users/me/deletion",
            headers=headers,
            json={"password": "WrongPassword123!"},
        )
        assert wrong.status_code == 403
        assert wrong.json()["error"] == "Forbidden"
        assert wrong.json()["code"] == "invalid_credentials"
        assert "www-authenticate" not in wrong.headers
        assert "set-cookie" not in wrong.headers

    # Sixth attempt is rate-limited even with the correct password
    limited = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": PASSWORD},
    )
    assert limited.status_code == 429
    assert limited.json()["code"] == "rate_limited"
    assert int(limited.headers["retry-after"]) > 0

    # User and session remain intact
    assert session.get(User, uuid.UUID(user_data["id"])) is not None
    assert client.get(f"{BASE}/users/me", headers=headers).status_code == 200

    # After the window expires, the correct password succeeds (NFR-07).
    keys = redis_store.keys("rate:account_deletion:*")
    assert len(keys) == 2
    for key in keys:
        redis_store.pexpire(key, 1)
    time.sleep(0.05)
    assert redis_store.exists(*keys) == 0
    recovered = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": PASSWORD},
    )
    assert recovered.status_code == 204


def test_account_deletion_removes_account_content_sessions_and_preserves_comment_replies(
    client, session: Session, make_member, auth_headers, fake_storage: dict[str, list]
) -> None:
    user_data, access_1, refresh_1 = _register_and_login(
        client, username="Doomed_User", email="doomed@example.com"
    )
    user_id = uuid.UUID(user_data["id"])

    # Second session on another device
    login_2 = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "doomed@example.com", "password": PASSWORD},
    )
    assert login_2.status_code == 200
    access_2 = login_2.json()["access_token"]
    refresh_2 = client.cookies.get("refresh_token")
    assert refresh_2 is not None and refresh_2 != refresh_1

    other = make_member(username="Survivor_User", email="survivor@example.com")
    other_headers = auth_headers(other)

    # Upload an avatar
    avatar_resp = client.put(
        f"{BASE}/users/me/avatar",
        headers={"Authorization": f"Bearer {access_1}"},
        files={"file": ("av.png", PNG, "image/png")},
    )
    assert avatar_resp.status_code == 201
    avatar_key = fake_storage["put"][0][0]

    # Interest tag
    tag = make_tag(session)
    session.add(UserInterest(user_id=user_id, tag_id=tag.id))

    # Doomed user's post with attached media + unattached media + like
    doomed_user = session.get(User, user_id)
    assert doomed_user is not None
    own_post = make_post(session, doomed_user)
    attached_media = Media(
        owner_id=user_id,
        post_id=own_post.id,
        position=0,
        kind=MediaKind.IMAGE,
        object_key=f"media/{user_id}/attached.png",
        content_type="image/png",
        size_bytes=64,
    )
    unattached_media = Media(
        owner_id=user_id,
        kind=MediaKind.IMAGE,
        object_key=f"media/{user_id}/unattached.jpg",
        content_type="image/jpeg",
        size_bytes=64,
    )
    session.add_all(
        [
            attached_media,
            unattached_media,
            PostLike(post_id=own_post.id, user_id=other.id),
        ]
    )

    # Other user's post with:
    # 1) a leaf comment by doomed user (must be removed)
    # 2) a comment + self-reply by doomed user with no external replies (both must be removed)
    # 3) a comment by doomed user -> reply by `other` -> leaf reply by doomed user
    #    (root becomes [deleted], other's reply stays, doomed leaf is removed)
    # 4) an edited comment by doomed user with a reply by `other`
    other_post = make_post(session, other)
    leaf_comment = make_comment(session, other_post, doomed_user)
    self_parent = make_comment(session, other_post, doomed_user)
    self_child = make_comment(session, other_post, doomed_user, parent=self_parent)
    thread_parent = make_comment(session, other_post, doomed_user)
    survivor_reply = make_comment(session, other_post, other, parent=thread_parent)
    nested_doomed_leaf = make_comment(session, other_post, doomed_user, parent=survivor_reply)
    edited_parent = make_comment(session, other_post, doomed_user)
    edited_parent.edited_at = datetime.now(UTC)
    edited_parent_reply = make_comment(session, other_post, other, parent=edited_parent)

    # Community requested by doomed user must remain
    community = make_community(
        session,
        name="ML Systems",
        status=CommunityStatus.APPROVED,
        requested_by=user_id,
        reviewed_by=other.id,
        reviewed_at=datetime.now(UTC),
    )
    session.flush()
    other_id = other.id
    own_post_id = own_post.id
    attached_media_id = attached_media.id
    attached_media_key = attached_media.object_key
    unattached_media_id = unattached_media.id
    unattached_media_key = unattached_media.object_key
    leaf_comment_id = leaf_comment.id
    self_parent_id = self_parent.id
    self_child_id = self_child.id
    thread_parent_id = thread_parent.id
    survivor_reply_id = survivor_reply.id
    nested_doomed_leaf_id = nested_doomed_leaf.id
    edited_parent_id = edited_parent.id
    edited_parent_reply_id = edited_parent_reply.id
    community_id = community.id

    # Delete account
    client.cookies.clear()
    client.cookies.set("refresh_token", refresh_1, domain="testserver.local", path="/api/v1/auth")
    deletion = client.post(
        f"{BASE}/users/me/deletion",
        headers={"Authorization": f"Bearer {access_1}"},
        json={"password": PASSWORD},
    )
    assert deletion.status_code == 204
    assert deletion.content == b""
    cleared = deletion.headers["set-cookie"]
    assert cleared.startswith('refresh_token=""') and "Max-Age=0" in cleared
    assert "Path=/api/v1/auth" in cleared and "HttpOnly" in cleared

    # Sign-in fails
    login_after_delete = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "doomed@example.com", "password": PASSWORD},
    )
    assert login_after_delete.status_code == 401
    assert login_after_delete.json()["code"] == "invalid_credentials"

    # Every session (access & refresh) is rejected
    for tok in (access_1, access_2):
        res = client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {tok}"})
        assert res.status_code == 401
        assert res.json()["code"] == "token_invalid"

    for ref in (refresh_1, refresh_2):
        client.cookies.clear()
        client.cookies.set("refresh_token", ref, domain="testserver.local", path="/api/v1/auth")
        assert client.post(f"{BASE}/auth/refresh").status_code == 401

    # Profile lookups return 404 for another user
    assert client.get(f"{BASE}/users/{user_id}", headers=other_headers).status_code == 404
    by_name_missing = client.get(f"{BASE}/users/by-username/doomed_user", headers=other_headers)
    assert by_name_missing.status_code == 404

    # Other user's session still works
    assert client.get(f"{BASE}/users/me", headers=other_headers).status_code == 200

    # Verify database state
    session.expire_all()
    assert session.get(User, user_id) is None
    assert session.get(Post, own_post_id) is None
    assert session.get(Media, attached_media_id) is None
    assert session.get(Media, unattached_media_id) is None
    interest_count = session.scalar(
        select(func.count()).select_from(UserInterest).where(UserInterest.user_id == user_id)
    )
    assert interest_count == 0

    # Leaf and self-only reply chain are deleted
    assert session.get(Comment, leaf_comment_id) is None
    assert session.get(Comment, self_parent_id) is None
    assert session.get(Comment, self_child_id) is None
    assert session.get(Comment, nested_doomed_leaf_id) is None

    # Comment with external reply is now a [deleted] placeholder; reply stays
    placeholder = session.get(Comment, thread_parent_id)
    assert placeholder is not None
    assert placeholder.author_id is None
    assert placeholder.body is None
    assert placeholder.deleted_at is not None
    assert placeholder.edited_at is None
    kept_reply = session.get(Comment, survivor_reply_id)
    assert kept_reply is not None
    assert kept_reply.parent_id == placeholder.id
    assert kept_reply.author_id == other_id

    edited_placeholder = session.get(Comment, edited_parent_id)
    assert edited_placeholder is not None
    assert edited_placeholder.author_id is None
    assert edited_placeholder.body is None
    assert edited_placeholder.deleted_at is not None
    assert edited_placeholder.edited_at is not None
    kept_edited_reply = session.get(Comment, edited_parent_reply_id)
    assert kept_edited_reply is not None
    assert kept_edited_reply.parent_id == edited_placeholder.id

    # Requested community remains with requested_by = None
    kept_community = session.get(Community, community_id)
    assert kept_community is not None
    assert kept_community.requested_by is None

    # Storage objects (avatar + attached + unattached media) were deleted
    assert len(fake_storage["deleted"]) == 1
    assert set(fake_storage["deleted"][0]) == {
        avatar_key,
        attached_media_key,
        unattached_media_key,
    }


@pytest.mark.parametrize(
    ("payload", "expected_field"),
    [
        ({}, "password"),
        ({"password": ""}, "password"),
        ({"password": PASSWORD, "confirm": True}, "confirm"),
    ],
)
def test_account_deletion_rejects_invalid_payloads(
    client, make_member, auth_headers, payload: dict, expected_field: str
) -> None:
    user = make_member()
    res = client.post(f"{BASE}/users/me/deletion", headers=auth_headers(user), json=payload)
    assert res.status_code == 422
    assert res.json()["code"] == "validation_error"
    assert expected_field in [e["field"] for e in res.json()["errors"]]


def test_profile_and_deletion_map_database_outages_to_503(
    client, session: Session, make_member, auth_headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    user = make_member()
    session.commit()
    headers = auth_headers(user)

    def db_down(*_args, **_kwargs):
        raise OperationalError("SELECT", {}, RuntimeError("db unavailable"))

    with monkeypatch.context() as mp:
        mp.setattr(repository, "get_by_ids", db_down)
        with pytest.raises(ServiceUnavailableError):
            service.get_public_users(session, [user.id])

    with monkeypatch.context() as mp:
        mp.setattr(repository, "get_by_username", db_down)
        res = client.get(f"{BASE}/users/by-username/{user.username}", headers=headers)
        assert res.status_code == 503
        assert res.json()["code"] == "service_unavailable"

    with monkeypatch.context() as mp:
        mp.setattr(repository, "replace_user_interests", db_down)
        res = client.patch(f"{BASE}/users/me", headers=headers, json={"interest_tag_ids": []})
        assert res.status_code == 503
        assert res.json()["code"] == "service_unavailable"

    with monkeypatch.context() as mp:
        mp.setattr(repository, "delete_user", db_down)
        res = client.post(
            f"{BASE}/users/me/deletion",
            headers=headers,
            json={"password": "Test_password_123"},
        )
        assert res.status_code == 503
        assert res.json()["code"] == "service_unavailable"

    assert session.get(User, user.id) is not None
    assert client.get(f"{BASE}/users/me", headers=headers).status_code == 200


def test_account_deletion_logs_failed_storage_cleanup_without_undoing_deletion(
    client,
    session: Session,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user_data, access, _ = _register_and_login(
        client, username="Cleanup_Fail", email="cleanup@example.com"
    )
    user_id = uuid.UUID(user_data["id"])
    headers = {"Authorization": f"Bearer {access}"}

    assert (
        client.put(
            f"{BASE}/users/me/avatar",
            headers=headers,
            files={"file": ("av.png", PNG, "image/png")},
        ).status_code
        == 201
    )
    avatar_key = fake_storage["put"][0][0]

    def fail_delete(_keys: list[str]) -> None:
        raise ServiceUnavailableError("MinIO down")

    monkeypatch.setattr(storage, "delete_objects", fail_delete)

    res = client.post(f"{BASE}/users/me/deletion", headers=headers, json={"password": PASSWORD})
    assert res.status_code == 204
    session.expire_all()
    assert session.get(User, user_id) is None
    assert avatar_key in caplog.text


def test_live_has_author_rejects_user_delete_if_comments_were_not_cleaned_first(
    session: Session, make_member
) -> None:
    author = make_member()
    commenter = make_member()
    post = make_post(session, author)
    make_comment(session, post, commenter)
    session.flush()

    with pytest.raises(IntegrityError) as exc_info:
        with session.begin_nested():
            session.execute(delete(User).where(User.id == commenter.id))
            session.flush()
    diag = getattr(exc_info.value.orig, "diag", None)
    assert diag is not None and diag.constraint_name == "ck_comments_live_has_author"


def test_get_by_id_for_update_locks_user_row_and_refreshes_session_state(
    session: Session, make_member
) -> None:
    user = make_member(avatar_key="avatars/u/old.png")
    session.flush()

    session.execute(
        update(User)
        .where(User.id == user.id)
        .values(avatar_key="avatars/u/new.png")
        .execution_options(synchronize_session=False)
    )
    assert user.avatar_key == "avatars/u/old.png"

    locked = repository.get_by_id(session, user.id, for_update=True)
    assert locked is user
    assert locked.avatar_key == "avatars/u/new.png"


def test_avatar_and_deletion_lock_user_row_and_check_upload_requires_video_max_bytes(
    client,
    session: Session,
    make_member,
    auth_headers,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = make_member()
    headers = auth_headers(user)
    orig_get_by_id = repository.get_by_id
    lock_calls: list[tuple[uuid.UUID, bool]] = []

    def tracked_get_by_id(
        db: Session, user_id: uuid.UUID, *, for_update: bool = False
    ) -> User | None:
        lock_calls.append((user_id, for_update))
        return orig_get_by_id(db, user_id, for_update=for_update)

    monkeypatch.setattr(repository, "get_by_id", tracked_get_by_id)

    assert (
        client.put(
            f"{BASE}/users/me/avatar",
            headers=headers,
            files={"file": ("a.png", PNG, "image/png")},
        ).status_code
        == 201
    )
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 1

    assert client.delete(f"{BASE}/users/me/avatar", headers=headers).status_code == 204
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 2

    wrong = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": "WrongPassword123!"},
    )
    assert wrong.status_code == 403
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 2

    ok = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": "Test_password_123"},
    )
    assert ok.status_code == 204
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 3

    with pytest.raises(TypeError, match="video_max_bytes"):
        uploads.check_upload(  # type: ignore[call-arg]
            io.BytesIO(PNG),
            allowed_kinds=frozenset({"image"}),
            image_max_bytes=1024,
        )


def test_update_profile_locks_user_row_only_after_tag_validation(
    client,
    session: Session,
    make_member,
    auth_headers,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    user = make_member()
    tag = make_tag(session)
    headers = auth_headers(user)
    orig_get_by_id = repository.get_by_id
    lock_calls: list[tuple[uuid.UUID, bool]] = []

    def tracked_get_by_id(
        db: Session, user_id: uuid.UUID, *, for_update: bool = False
    ) -> User | None:
        lock_calls.append((user_id, for_update))
        return orig_get_by_id(db, user_id, for_update=for_update)

    monkeypatch.setattr(repository, "get_by_id", tracked_get_by_id)

    bad_tag = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"interest_tag_ids": [str(uuid.uuid4())]},
    )
    assert bad_tag.status_code == 422
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 0

    ok = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"display_name": "Locked Update", "interest_tag_ids": [str(tag.id)]},
    )
    assert ok.status_code == 200
    assert sum(1 for uid, locked in lock_calls if uid == user.id and locked) == 1


def test_username_lookup_and_login_with_nul_byte_do_not_500(
    client, make_member, auth_headers
) -> None:
    viewer = make_member()
    headers = auth_headers(viewer)

    by_name = client.get(f"{BASE}/users/by-username/bad%00name", headers=headers)
    assert by_name.status_code == 404
    assert by_name.json()["code"] == "not_found"

    bad_login = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "bad\x00user", "password": PASSWORD},
    )
    assert bad_login.status_code == 401
    assert bad_login.json()["code"] == "invalid_credentials"


def test_password_with_nul_byte_works_without_500(client) -> None:
    nul_password = "Safe\x00Password123!"
    reg = client.post(
        f"{BASE}/auth/register",
        json={"username": "Nul_Pass_User", "email": "nul@example.com", "password": nul_password},
    )
    assert reg.status_code == 201, reg.text

    wrong_login = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "Nul_Pass_User", "password": "wrong\x00password"},
    )
    assert wrong_login.status_code == 401
    assert wrong_login.json()["code"] == "invalid_credentials"

    ok_login = client.post(
        f"{BASE}/auth/login",
        json={"identifier": "Nul_Pass_User", "password": nul_password},
    )
    assert ok_login.status_code == 200
    headers = {"Authorization": f"Bearer {ok_login.json()['access_token']}"}

    wrong_del = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": "wrong\x00password"},
    )
    assert wrong_del.status_code == 403
    assert wrong_del.json()["code"] == "invalid_credentials"
    assert "www-authenticate" not in wrong_del.headers

    ok_del = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": nul_password},
    )
    assert ok_del.status_code == 204


def test_wrong_password_on_deletion_preserves_session_and_allows_retry(
    client, fake_storage: dict[str, list]
) -> None:
    _, access, refresh = _register_and_login(client)
    headers = {"Authorization": f"Bearer {access}"}

    wrong = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": "WrongPassword123!"},
    )
    assert wrong.status_code == 403
    assert wrong.json()["code"] == "invalid_credentials"
    assert "www-authenticate" not in wrong.headers

    assert client.get(f"{BASE}/users/me", headers=headers).status_code == 200

    client.cookies.clear()
    client.cookies.set("refresh_token", refresh, domain="testserver.local", path="/api/v1/auth")
    refreshed = client.post(f"{BASE}/auth/refresh")
    assert refreshed.status_code == 200
    new_access = refreshed.json()["access_token"]

    ok = client.post(
        f"{BASE}/users/me/deletion",
        headers={"Authorization": f"Bearer {new_access}"},
        json={"password": PASSWORD},
    )
    assert ok.status_code == 204


def test_patch_me_partial_update_preserves_tags_and_rejects_non_string_fields(
    client, session: Session, make_member, auth_headers
) -> None:
    user = make_member(display_name="Before", bio="Initial bio")
    tag_b = Tag(name="VectorDB", slug="vectordb")
    tag_a = Tag(name="Agents", slug="agents")
    session.add_all([tag_b, tag_a])
    session.flush()
    headers = auth_headers(user)

    seeded = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"interest_tag_ids": [str(tag_b.id), str(tag_a.id)]},
    )
    assert seeded.status_code == 200
    assert [t["slug"] for t in seeded.json()["interest_tags"]] == ["agents", "vectordb"]

    partial = client.patch(
        f"{BASE}/users/me",
        headers=headers,
        json={"display_name": "After"},
    )
    assert partial.status_code == 200
    assert partial.json()["display_name"] == "After"
    assert partial.json()["bio"] == "Initial bio"
    assert [t["slug"] for t in partial.json()["interest_tags"]] == ["agents", "vectordb"]

    for bad_payload, bad_field in (({"display_name": 123}, "display_name"), ({"bio": 456}, "bio")):
        resp = client.patch(f"{BASE}/users/me", headers=headers, json=bad_payload)
        assert resp.status_code == 422
        assert bad_field in [e["field"] for e in resp.json()["errors"]]


def test_oversized_avatar_aborts_streaming_early_without_full_read(
    session: Session, make_member, fake_storage: dict[str, list]
) -> None:
    user = make_member()
    max_bytes = get_settings().AVATAR_MAX_BYTES
    chunk_size = 64 * 1024

    class _BoundedStream:
        def __init__(self) -> None:
            self.bytes_read = 0
            self.head_sent = False

        def read(self, size: int = -1) -> bytes:
            if not self.head_sent:
                self.head_sent = True
                data = PNG[:12]
                self.bytes_read += len(data)
                return data
            if self.bytes_read > max_bytes + 2 * chunk_size:
                raise AssertionError("check_upload kept reading past the avatar limit")
            step = chunk_size if size < 0 else min(size, chunk_size)
            self.bytes_read += step
            return b"\x00" * step

    stream = _BoundedStream()
    with pytest.raises(Exception) as exc_info:
        service.upload_avatar(
            session,
            user.id,
            UploadFile(file=stream, filename="huge.png"),  # type: ignore[arg-type]
        )
    assert getattr(exc_info.value, "status_code", None) == 422
    assert "5 MiB" in str(exc_info.value)
    assert stream.bytes_read <= max_bytes + 2 * chunk_size
    assert fake_storage["put"] == []


def test_account_deletion_cascades_cross_module_rows_and_survives_redis_failure(
    client,
    session: Session,
    make_member,
    fake_storage: dict[str, list],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user_data, access, _ = _register_and_login(
        client, username="Cross_Mod", email="cross@example.com"
    )
    user_id = uuid.UUID(user_data["id"])
    doomed = session.get(User, user_id)
    assert doomed is not None
    other = make_member(username="Other_Follow", email="otherfollow@example.com")

    community = make_community(
        session,
        name="Cross Mod Community",
        status=CommunityStatus.APPROVED,
        requested_by=other.id,
        reviewed_by=user_id,
        reviewed_at=datetime.now(UTC),
    )
    session.add_all(
        [
            Follow(follower_id=user_id, followee_id=other.id),
            Follow(follower_id=other.id, followee_id=user_id),
            CommunityMembership(community_id=community.id, user_id=user_id),
            Notification(
                event_id=uuid.uuid4(),
                recipient_id=user_id,
                actor_id=other.id,
                type=NotificationType.FOLLOW,
                entity_type="user",
                entity_id=user_id,
            ),
            Notification(
                event_id=uuid.uuid4(),
                recipient_id=other.id,
                actor_id=user_id,
                type=NotificationType.FOLLOW,
                entity_type="user",
                entity_id=other.id,
            ),
        ]
    )
    article_id = make_article(session, doomed).id
    make_ai_request(session, doomed)
    session.flush()

    monkeypatch.setattr(
        service,
        "revoke_all_sessions",
        lambda *_args: (_ for _ in ()).throw(ServiceUnavailableError("Redis down")),
    )
    res = client.post(
        f"{BASE}/users/me/deletion",
        headers={"Authorization": f"Bearer {access}"},
        json={"password": PASSWORD},
    )
    assert res.status_code == 204
    session.expire_all()
    assert session.get(User, user_id) is None
    assert session.get(Article, article_id) is None
    kept_community = session.get(Community, community.id)
    assert kept_community is not None and kept_community.reviewed_by is None
    assert "Failed to revoke sessions" in caplog.text


def test_concurrent_upload_avatar_serializes_via_for_update_without_orphan(
    test_engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two real PostgreSQL sessions racing on upload_avatar must serialize cleanly."""
    role_id = 99
    user_id = uuid.uuid4()
    with Session(test_engine) as setup_db:
        if setup_db.get(Role, role_id) is None:
            setup_db.add(Role(id=role_id, name=f"lock_role_{uuid.uuid4().hex[:6]}"))
            setup_db.flush()
        setup_db.add(
            User(
                id=user_id,
                role_id=role_id,
                username=f"lock_{uuid.uuid4().hex[:8]}",
                email=f"lock_{uuid.uuid4().hex[:8]}@example.com",
                password_hash="argon2-hash",
                display_name="Lock Test",
            )
        )
        setup_db.commit()

    put_keys: list[str] = []
    deleted_batches: list[list[str]] = []
    state_lock = threading.Lock()
    first_entered_put = threading.Event()
    allow_first_commit = threading.Event()
    second_started_upload = threading.Event()

    def fake_put(key: str, stream, length: int, content_type: str) -> None:
        stream.read()
        with state_lock:
            is_first = len(put_keys) == 0
            put_keys.append(key)
        if is_first:
            first_entered_put.set()
            assert allow_first_commit.wait(timeout=5.0)

    def fake_delete(keys: list[str]) -> None:
        with state_lock:
            deleted_batches.append(list(keys))

    monkeypatch.setattr(storage, "put_object", fake_put)
    monkeypatch.setattr(storage, "delete_objects", fake_delete)
    monkeypatch.setattr(
        storage,
        "presigned_get_url",
        lambda key: f"https://minio.example/aiconnect-media/{key}?sig=test",
    )

    results: list[tuple[int, service.AvatarResult]] = []
    errors: list[BaseException] = []

    def worker(slot: int) -> None:
        try:
            with Session(test_engine, expire_on_commit=False) as db:
                # Simulate CurrentUser having read avatar_key=None in the same session
                # before acquiring the FOR UPDATE lock inside upload_avatar.
                pre_loaded = repository.get_by_id(db, user_id)
                assert pre_loaded is not None and pre_loaded.avatar_key is None
                if slot == 2:
                    second_started_upload.set()
                raw = PNG if slot == 1 else WEBP
                res = service.upload_avatar(
                    db,
                    user_id,
                    UploadFile(file=io.BytesIO(raw), filename=f"av{slot}.bin"),
                )
                with state_lock:
                    results.append((slot, res))
        except BaseException as exc:  # pragma: no cover - surfaced by assertion below
            with state_lock:
                errors.append(exc)

    try:
        t1 = threading.Thread(target=worker, args=(1,))
        t1.start()
        assert first_entered_put.wait(timeout=5.0)

        t2 = threading.Thread(target=worker, args=(2,))
        t2.start()
        assert second_started_upload.wait(timeout=5.0)
        # Give thread 2 time to hit SELECT ... FOR UPDATE and block on thread 1's row lock.
        threading.Event().wait(0.15)
        assert len(put_keys) == 1, "Second upload entered storage.put_object before first committed"

        allow_first_commit.set()
        t1.join(timeout=5.0)
        t2.join(timeout=5.0)
        assert not errors, errors
        assert len(results) == 2

        by_slot = dict(results)
        assert by_slot[1].created is True
        assert by_slot[2].created is False
        assert len(put_keys) == 2
        assert deleted_batches == [[put_keys[0]]]

        with Session(test_engine) as verify_db:
            final_user = verify_db.get(User, user_id)
            assert final_user is not None
            assert final_user.avatar_key == put_keys[1]
    finally:
        with Session(test_engine) as cleanup_db:
            cleanup_db.execute(delete(User).where(User.id == user_id))
            cleanup_db.execute(delete(Role).where(Role.id == role_id))
            cleanup_db.commit()


def test_avatar_real_minio_upload_replace_and_deletion_cleanup(client, session: Session) -> None:
    """Exercise real MinIO object put/stat/delete inside the backend container."""
    if not storage.storage_ok():
        pytest.skip("MinIO service is not reachable from the test process.")

    user_data, access, _ = _register_and_login(
        client, username="Minio_Real", email="minioreal@example.com"
    )
    user_id = uuid.UUID(user_data["id"])
    headers = {"Authorization": f"Bearer {access}"}
    minio_client = storage._storage()
    bucket = get_settings().MINIO_BUCKET

    first = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("first.png", PNG, "image/png")},
    )
    assert first.status_code == 201, first.text
    first_url = first.json()["avatar_url"]
    assert first_url.startswith(f"{get_settings().MINIO_PUBLIC_URL}/{bucket}/avatars/{user_id}/")
    session.expire_all()
    first_user = session.get(User, user_id)
    assert first_user is not None and first_user.avatar_key is not None
    first_key = first_user.avatar_key
    assert first_key.endswith(".webp")
    stat1 = minio_client.stat_object(bucket, first_key)
    assert stat1.size is not None and stat1.size > 0
    assert stat1.content_type == "image/webp"
    obj1 = minio_client.get_object(bucket, first_key)
    try:
        raw1 = obj1.read()
    finally:
        obj1.close()
        obj1.release_conn()
    with Image.open(io.BytesIO(raw1)) as img1:
        assert img1.format == "WEBP"
        assert img1.size == (256, 256)
        assert len(img1.getexif()) == 0

    second = client.put(
        f"{BASE}/users/me/avatar",
        headers=headers,
        files={"file": ("second.webp", WEBP, "image/webp")},
    )
    assert second.status_code == 200, second.text
    session.expire_all()
    second_user = session.get(User, user_id)
    assert second_user is not None and second_user.avatar_key is not None
    second_key = second_user.avatar_key
    assert second_key != first_key
    assert second_key.endswith(".webp")
    with pytest.raises(S3Error):
        minio_client.stat_object(bucket, first_key)
    stat2 = minio_client.stat_object(bucket, second_key)
    assert stat2.size is not None and stat2.size > 0
    assert stat2.content_type == "image/webp"

    deleted = client.post(
        f"{BASE}/users/me/deletion",
        headers=headers,
        json={"password": PASSWORD},
    )
    assert deleted.status_code == 204
    with pytest.raises(S3Error):
        minio_client.stat_object(bucket, second_key)


def test_openapi_wbs_4_3_routes_match_pm_contract(client) -> None:
    spec = client.get("/openapi.json").json()
    deletion_op = spec["paths"][f"{BASE}/users/me/deletion"]["post"]
    assert set(deletion_op["responses"]) >= {"204", "401", "403", "422", "429", "503"}
    assert spec["components"]["schemas"]["DeleteAccountRequest"]["additionalProperties"] is False

    avatar_put = spec["paths"][f"{BASE}/users/me/avatar"]["put"]
    assert set(avatar_put["responses"]) >= {"200", "201", "401", "422", "503"}
    assert "WebP" in avatar_put["description"]
    assert "EXIF" in avatar_put["description"]

    assert f"{BASE}/tags" in spec["paths"]
