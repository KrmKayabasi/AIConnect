"""Service tests for media upload and deletion, with storage faked (no MinIO needed).

Place at backend/tests/modules/post/test_media.py. The integration test against a real
MinIO container lives in tests/integration/ (see the issue's CI item).
"""

import io
import uuid

import pytest
from PIL import Image
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import (
    AppException,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
)
from app.modules.post import media as media_mod
from app.modules.post.models import Media, MediaKind
from tests.factories import make_post, make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _picture(image_format: str, size: tuple[int, int] = (64, 48)) -> bytes:
    """A real picture; a large one is noisy enough to be worth a smaller copy."""
    out = io.BytesIO()
    Image.effect_noise(size, 40).convert("RGB").save(out, format=image_format)
    return out.getvalue()


JPEG = _picture("JPEG")
PNG = _picture("PNG")
WEBP = _picture("WEBP")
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


def _size(data: bytes) -> tuple[int, int]:
    with Image.open(io.BytesIO(data)) as image:
        assert image.format == "WEBP"
        return image.size


def test_upload_stores_object_and_records_unattached_media(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)

    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(JPEG))

    assert media.kind == MediaKind.IMAGE
    assert media.content_type == "image/webp"
    assert media.post_id is None
    assert media.object_key.startswith(f"media/{owner.id}/") and media.object_key.endswith(".webp")
    ((key, length, content_type, body),) = fake_storage["put"]
    assert (key, length, content_type) == (media.object_key, len(body), "image/webp")
    assert media.size_bytes == length
    assert _size(body) == (64, 48)
    assert media.preview_key is None  # already small: the card uses the same file


def test_large_image_is_capped_and_gets_a_preview_that_is_deleted_with_it(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)

    media = media_mod.upload_media(
        session, owner_id=owner.id, upload=_Upload(_picture("PNG", (3000, 1500)))
    )

    stored = {key: body for key, _length, _type, body in fake_storage["put"]}
    assert set(stored) == {media.object_key, media.preview_key}
    assert _size(stored[media.object_key]) == (2560, 1280)
    assert _size(stored[media.preview_key]) == (1280, 640)
    response = media_mod.to_response(media)
    assert media.object_key in response.url and media.preview_key in response.preview_url

    keys = media.object_keys
    media_mod.delete_media(session, media_id=media.id, requester_id=owner.id)
    assert fake_storage["deleted"] == keys and len(keys) == 2


def test_failed_preview_leaves_no_object_behind(
    session: Session, fake_storage: dict[str, list], monkeypatch: pytest.MonkeyPatch
) -> None:
    put = storage.put_object

    def fail_second(key, stream, length, content_type):
        if fake_storage["put"]:
            raise ServiceUnavailableError("down")
        put(key, stream, length, content_type)

    monkeypatch.setattr(storage, "put_object", fail_second)
    owner = make_user(session)
    with pytest.raises(ServiceUnavailableError):
        media_mod.upload_media(
            session, owner_id=owner.id, upload=_Upload(_picture("PNG", (1600, 900)))
        )
    assert fake_storage["deleted"] == [fake_storage["put"][0][0]]


def test_file_that_only_looks_like_an_image_is_rejected(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)
    with pytest.raises(AppException) as exc:
        media_mod.upload_media(
            session, owner_id=owner.id, upload=_Upload(b"\xff\xd8\xff\xe0" + b"\x00" * 64)
        )
    assert exc.value.status_code == 422
    assert fake_storage["put"] == []


def test_video_is_stored_as_it_came(session: Session, fake_storage: dict[str, list]) -> None:
    owner = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(MP4))
    assert fake_storage["put"] == [(media.object_key, len(MP4), "video/mp4", MP4)]
    assert media.preview_key is None


def test_older_upload_is_converted_once(
    session: Session, fake_storage: dict[str, list], monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = make_user(session)
    original = _picture("PNG", (1600, 900))
    old_key = f"media/{owner.id}/old.png"
    media = Media(
        owner_id=owner.id,
        kind=MediaKind.IMAGE,
        object_key=old_key,
        content_type="image/png",
        size_bytes=len(original),
    )
    session.add(media)
    session.flush()
    monkeypatch.setattr(storage, "get_object", lambda _key: (original, "image/png"))

    assert media.id in media_mod.unconverted_image_ids(session)
    before, after = media_mod.convert_stored_image(session, media.id)

    assert before == len(original) and after == media.size_bytes < before
    assert media.content_type == "image/webp" and media.preview_key
    assert [put[0] for put in fake_storage["put"]] == media.object_keys
    assert fake_storage["deleted"] == [old_key]
    assert media.id not in media_mod.unconverted_image_ids(session)
    assert media_mod.convert_stored_image(session, media.id) is None


def test_response_exposes_a_url_but_never_the_key(
    session: Session, fake_storage: dict[str, list]
) -> None:
    owner = make_user(session)
    media = media_mod.upload_media(session, owner_id=owner.id, upload=_Upload(PNG))

    body = media_mod.to_response(media).model_dump()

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
