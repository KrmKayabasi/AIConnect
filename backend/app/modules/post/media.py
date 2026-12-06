"""Media slice of the post module (WBS-5.1): upload, presigned URL, delete.

Kept in one file to minimise merge conflicts with the post endpoints (WBS-5.1a); it can be
split into schemas/repository/service/router later. The media table is owned by the post
module, so only this module reads or writes it (module-boundary rule).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, File, UploadFile, status
from sqlalchemy import select

from app.core import storage, uploads
from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import AppException, ConflictError, ForbiddenError, NotFoundError
from app.modules.account.dependencies import CurrentUser

from .models import Media, MediaKind
from .schemas import MediaResponse

# ---------------------------------------------------------------- schema


def _to_response(media: Media) -> MediaResponse:
    return MediaResponse(
        id=media.id,
        kind=media.kind.value,
        content_type=media.content_type,
        size_bytes=media.size_bytes,
        url=storage.presigned_get_url(media.object_key),
    )


# ---------------------------------------------------------------- repository


def _create_media(
    db: DbSession,
    *,
    owner_id: uuid.UUID,
    kind: MediaKind,
    object_key: str,
    content_type: str,
    size_bytes: int,
) -> Media:
    media = Media(
        owner_id=owner_id,
        kind=kind,
        object_key=object_key,
        content_type=content_type,
        size_bytes=size_bytes,
    )
    db.add(media)
    db.flush()
    return media


def _get_media(db: DbSession, media_id: uuid.UUID) -> Media | None:
    return db.scalar(select(Media).where(Media.id == media_id))


# ---------------------------------------------------------------- service


def _rejected(detail: str) -> AppException:
    """A 422 for an upload that fails a content or size rule (R-05, NFR-05)."""
    return AppException(
        detail,
        code="validation_error",
        error="Validation Error",
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
    )


def upload_media(db: DbSession, *, owner_id: uuid.UUID, upload: UploadFile) -> Media:
    """Validate the file by its content, store it, and record an unattached media row."""
    settings = get_settings()
    try:
        detected, buffer, size = uploads.check_upload(
            upload.file,
            allowed_kinds=settings.MEDIA_ALLOWED_KINDS,
            image_max_bytes=settings.MEDIA_IMAGE_MAX_BYTES,
            video_max_bytes=settings.MEDIA_VIDEO_MAX_BYTES,
        )
    except uploads.UploadRejected as exc:
        raise _rejected(str(exc)) from None

    key = uploads.media_object_key(owner_id, detected.extension)
    try:
        storage.put_object(key, buffer, size, detected.content_type)
    finally:
        buffer.close()

    media = _create_media(
        db,
        owner_id=owner_id,
        kind=MediaKind(detected.kind),
        object_key=key,
        content_type=detected.content_type,
        size_bytes=size,
    )
    db.commit()
    return media


def delete_media(db: DbSession, *, media_id: uuid.UUID, requester_id: uuid.UUID) -> None:
    """Delete an unattached object, owner only. 403 for non-owners, 409 if attached."""
    media = _get_media(db, media_id)
    if media is None:
        raise NotFoundError("Media not found.")
    if media.owner_id != requester_id:
        raise ForbiddenError("You can only delete your own uploads.")
    if media.post_id is not None:
        raise ConflictError("This media is attached to a post and cannot be deleted.")
    storage.delete_objects([media.object_key])
    db.delete(media)
    db.commit()


# ---------------------------------------------------------------- public read API


@dataclass(frozen=True)
class OwnedMediaRef:
    """Lightweight media metadata for other modules (no ORM object crosses the boundary)."""

    id: uuid.UUID
    kind: str  # "image" or "video"
    content_type: str
    size_bytes: int = 0


def get_owned_media(
    db: DbSession, *, owner_id: uuid.UUID, media_ids: list[uuid.UUID]
) -> list[OwnedMediaRef]:
    """Return metadata for each media id, in the given order, that `owner_id` owns.

    Raises NotFoundError if any id is unknown or owned by someone else (so callers never
    learn another member's media exists).
    """
    if not media_ids:
        return []
    rows = {m.id: m for m in db.scalars(select(Media).where(Media.id.in_(set(media_ids)))).all()}
    refs: list[OwnedMediaRef] = []
    for media_id in media_ids:
        media = rows.get(media_id)
        if media is None or media.owner_id != owner_id:
            raise NotFoundError("Media not found.")
        refs.append(
            OwnedMediaRef(
                id=media.id,
                kind=media.kind.value,
                content_type=media.content_type,
                size_bytes=media.size_bytes,
            )
        )
    return refs


def load_media_bytes(
    db: DbSession, *, owner_id: uuid.UUID, media_id: uuid.UUID
) -> tuple[bytes, str]:
    """Return (bytes, content_type) for one owned media, loaded from object storage.

    Raises NotFoundError when the row is unknown/not owned or its object is gone from
    storage; ServiceUnavailableError when storage cannot be reached.
    """
    media = _get_media(db, media_id)
    if media is None or media.owner_id != owner_id:
        raise NotFoundError("Media not found.")
    data, _content_type = storage.get_object(media.object_key)
    return data, media.content_type


# ---------------------------------------------------------------- router

# No tags here: the module registry includes this router under the "post" tag.
media_router = APIRouter()


@media_router.post("/media", response_model=MediaResponse, status_code=status.HTTP_201_CREATED)
def create_media_endpoint(
    db: DbSession,
    current_user: CurrentUser,
    file: Annotated[UploadFile, File()],
) -> MediaResponse:
    """Upload one image or video. Any signed-in member may upload (auth matrix: member)."""
    media = upload_media(db, owner_id=current_user.id, upload=file)
    return _to_response(media)


@media_router.delete("/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_media_endpoint(db: DbSession, current_user: CurrentUser, media_id: uuid.UUID) -> None:
    """Delete an unattached upload. Owner only (auth matrix: author)."""
    delete_media(db, media_id=media_id, requester_id=current_user.id)
