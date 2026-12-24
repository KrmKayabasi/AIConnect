"""Media slice of the post module (WBS-5.1): upload, presigned URL, delete.

Kept in one file to minimise merge conflicts with the post endpoints (WBS-5.1a); it can be
split into schemas/repository/service/router later. The media table is owned by the post
module, so only this module reads or writes it (module-boundary rule).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, File, UploadFile, status
from sqlalchemy import select

from app.core import storage, uploads
from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import AppException, ConflictError, ForbiddenError, NotFoundError
from app.modules.account.dependencies import CurrentUser

from . import repository
from .models import DocumentKind, Media, MediaKind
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
    if media.article_id is not None:
        raise ConflictError("This image is used in an article and cannot be deleted.")
    if media.issue_id is not None:
        raise ConflictError("This image is used in an issue and cannot be deleted.")
    if media.community_id is not None:
        raise ConflictError("This image is a community's cover and cannot be deleted.")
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


_DOCUMENT_FIELD: dict[DocumentKind, str] = {"article": "article_id", "issue": "issue_id"}


class MediaNotUsable(Exception):
    """An article, an issue or a community names an upload it can't show.

    The message is safe to return.
    """


def attach_document_media(
    db: DbSession,
    kind: DocumentKind,
    document_id: uuid.UUID,
    *,
    owner_id: uuid.UUID,
    media_ids: Sequence[uuid.UUID],
) -> list[str]:
    """Make `media_ids` exactly the images of the article or issue, in the caller's transaction.

    Images the text no longer uses lose their row. Returns their object keys, which the
    caller deletes from storage after its commit.
    """
    rows = repository.get_media_for_update(db, list(media_ids))
    current = {media.id: media for media in repository.get_document_media(db, kind, [document_id])}
    for media_id in media_ids:
        media = rows.get(media_id)
        if media is None or media.owner_id != owner_id:
            raise MediaNotUsable("An image in the text is not one of your uploads. Add it again.")
        if media.kind != MediaKind.IMAGE:
            raise MediaNotUsable(f"Only images can be added to an {kind}.")
        if media.in_use and media.id not in current:
            raise MediaNotUsable("An image in the text is already used elsewhere. Upload it again.")
    unused = [media for media_id, media in current.items() if media_id not in rows]
    for media in rows.values():
        setattr(media, _DOCUMENT_FIELD[kind], document_id)
    for media in unused:
        db.delete(media)
    db.flush()
    return [media.object_key for media in unused]


def document_media(
    db: DbSession, kind: DocumentKind, document_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[MediaResponse]]:
    """Uploaded images of each article or issue with fresh time-limited URLs; no entry if none."""
    found: dict[uuid.UUID, list[MediaResponse]] = {}
    for media in repository.get_document_media(db, kind, document_ids):
        found.setdefault(getattr(media, _DOCUMENT_FIELD[kind]), []).append(_to_response(media))
    return found


def document_media_keys(db: DbSession, kind: DocumentKind, document_id: uuid.UUID) -> list[str]:
    """Object keys of an article's or issue's images, read before it is deleted."""
    return [media.object_key for media in repository.get_document_media(db, kind, [document_id])]


def set_community_cover(
    db: DbSession, *, owner_id: uuid.UUID, community_id: uuid.UUID, media_id: uuid.UUID | None
) -> list[str]:
    """Make the upload the community's cover, or remove the cover when `media_id` is None.

    Runs inside the caller's transaction, which holds the community row's lock. The replaced
    cover loses its row; returns its object key, which the caller deletes after its commit.
    """
    current = repository.get_community_covers(db, [community_id])
    if media_id is not None and any(media.id == media_id for media in current):
        return []
    cover: Media | None = None
    if media_id is not None:
        cover = repository.get_media_for_update(db, [media_id]).get(media_id)
        if cover is None or cover.owner_id != owner_id:
            raise MediaNotUsable("The cover is not one of your uploads. Add it again.")
        if cover.kind != MediaKind.IMAGE:
            raise MediaNotUsable("Only an image can be a cover.")
        if cover.in_use:
            raise MediaNotUsable("This image is already used elsewhere. Upload it again.")
    for media in current:
        db.delete(media)
    db.flush()  # the old cover leaves first: a community has only one
    if cover is not None:
        cover.community_id = community_id
        db.flush()
    return [media.object_key for media in current]


def community_cover_urls(db: DbSession, community_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, str]:
    """A fresh time-limited URL per community (NFR-05); no entry for one without a cover."""
    return {
        media.community_id: storage.presigned_get_url(media.object_key)
        for media in repository.get_community_covers(db, community_ids)
        if media.community_id is not None
    }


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
