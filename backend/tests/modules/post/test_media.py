"""Service tests for media upload and deletion, with storage faked (no MinIO needed).

Place at backend/tests/modules/post/test_media.py. The integration test against a real
MinIO container lives in tests/integration/ (see the issue's CI item).
"""

import io
import uuid

import pytest
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import ConflictError, ForbiddenError, NotFoundError
from app.modules.post import media as media_mod
from app.modules.post.models import Media, MediaKind
from tests.factories import make_post, make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64
MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64
TEXT = b"not an image, just text pretending to be one" + b"\x00" * 64


class _Upload:
    """Minimal stand-in for FastAPI's UploadFile: the service only reads `.file`."""

    def __init__(self, data: bytes) -> None:
        self.file = io.BytesIO(data)


@pytest.fixture
def fake_storage(monkeypatch: pytest.MonkeyPatch) -> dict[str, list]:
    """Replace the MinIO calls with in-memory fakes and record what was asked of them."""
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


def test_upload_stores_object_and_records_unattached_media(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)

    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))

    assert media.kind == MediaKind.IMAGE
    assert media.content_type == "image/jpeg"
    assert media.size_bytes == len(JPEG)
    assert media.post_id is None
    assert media.object_key.startswith(f"media/{owner.id}/") and media.object_key.endswith(".jpg")
    key, length, content_type, body = fake_storage["put"][0]
    assert (key, length, content_type, body) == (
        media.object_key,
        len(JPEG),
        "image/jpeg",
        JPEG,
    )


def test_response_exposes_a_url_but_never_the_key(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(PNG))

    body = media_mod._to_response(media).model_dump()

    assert "url" in body and body["url"].startswith("https://")
    assert "object_key" not in body
    assert media.object_key not in body["url"].split("?")[0].rsplit("/", 1)[0]


@pytest.mark.parametrize("data", [TEXT, b"GIF89a" + b"\x00" * 64], ids=["text-as-file", "gif"])
def test_disallowed_type_is_rejected_with_422(
    session: Session, fake_storage: dict[str, list], data: bytes
) -> None:
    owner = make_user(session)
    with pytest.raises(Exception) as exc:
        media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(data))
    assert getattr(exc.value, "status_code", None) == 422
    assert fake_storage["put"] == []  # nothing stored


def test_oversize_file_is_rejected_with_422(
    session: Session, fake_storage: dict[str, list], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings

    settings = get_settings()
    monkeypatch.setattr(settings, "MEDIA_IMAGE_MAX_BYTES", 16, raising=False)
    owner = make_user(session)
    with pytest.raises(Exception) as exc:
        media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))
    assert getattr(exc.value, "status_code", None) == 422
    assert fake_storage["put"] == []


def test_owner_deletes_unattached_media(session: Session, fake_storage: dict[str, list]) -> None:
    owner = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))
    key = media.object_key

    media_mod.delete_media(session, media_id=media.id, requester_id=owner.id)

    assert session.get(Media, media.id) is None
    assert fake_storage["deleted"] == [key]


def test_non_owner_cannot_delete(session: Session, fake_storage: dict[str, list]) -> None:
    owner = make_user(session)
    other = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))

    with pytest.raises(ForbiddenError):
        media_mod.delete_media(session, media_id=media.id, requester_id=other.id)
    assert session.get(Media, media.id) is not None


def test_attached_media_cannot_be_deleted(session: Session, fake_storage: dict[str, list]) -> None:
    owner = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))
    post = make_post(session, owner)
    media.post_id = post.id
    media.position = 0
    session.flush()

    with pytest.raises(ConflictError):
        media_mod.delete_media(session, media_id=media.id, requester_id=owner.id)
    assert fake_storage["deleted"] == []


def test_deleting_missing_media_is_not_found(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)
    with pytest.raises(NotFoundError):
        media_mod.delete_media(session, media_id=uuid.uuid4(), requester_id=owner.id)


def test_webp_image_is_sniffed_and_accepted(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)

    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(WEBP))

    assert media.kind == MediaKind.IMAGE
    assert media.content_type == "image/webp"
    assert media.object_key.endswith(".webp")
