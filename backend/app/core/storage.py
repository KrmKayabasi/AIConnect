"""MinIO object storage: lazy client, uploads, deletes and presigned GET URLs (TC-06).

The client is built on first use, so the app starts even when MinIO is down. Presigned
URLs are signed for MINIO_PUBLIC_URL (the host the browser reaches), not the in-cluster
endpoint, and the region is set so signing needs no network round-trip. Any connection
failure is raised as ServiceUnavailableError (503), never a bare 500.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import BinaryIO
from urllib.parse import urlparse

from minio import Minio
from minio.error import S3Error
from urllib3.exceptions import HTTPError

from app.core.config import get_settings
from app.core.errors import NotFoundError, ServiceUnavailableError

_client: Minio | None = None
_presign_client: Minio | None = None


def _unavailable() -> ServiceUnavailableError:
    return ServiceUnavailableError("Media storage is unavailable. Try again later.")


def _build(endpoint: str) -> Minio:
    settings = get_settings()
    host = endpoint
    secure = False
    if "://" in host:
        parsed = urlparse(host)
        secure = parsed.scheme == "https"
        host = parsed.netloc
    return Minio(
        host,
        access_key=settings.MINIO_ACCESS_KEY,
        secret_key=settings.MINIO_SECRET_KEY,
        secure=secure,
        region=settings.MINIO_REGION,
    )


def _storage() -> Minio:
    """Client for the in-cluster endpoint, used for put/delete."""
    global _client
    if _client is None:
        _client = _build(get_settings().MINIO_ENDPOINT)
    return _client


def _presigner() -> Minio:
    """Client bound to the public URL, so presigned links open from the browser."""
    global _presign_client
    if _presign_client is None:
        _presign_client = _build(get_settings().MINIO_PUBLIC_URL)
    return _presign_client


def put_object(key: str, stream: BinaryIO, length: int, content_type: str) -> None:
    """Store an object. Raises ServiceUnavailableError when MinIO cannot be reached."""
    settings = get_settings()
    try:
        _storage().put_object(settings.MINIO_BUCKET, key, stream, length, content_type=content_type)
    except (S3Error, HTTPError) as exc:
        raise _unavailable() from exc


def delete_objects(keys: list[str]) -> None:
    """Delete one or more objects by key. Missing objects are ignored by MinIO."""
    if not keys:
        return
    settings = get_settings()
    try:
        for key in keys:
            _storage().remove_object(settings.MINIO_BUCKET, key)
    except (S3Error, HTTPError) as exc:
        raise _unavailable() from exc


def presigned_get_url(key: str) -> str:
    """A time-limited GET URL (MEDIA_URL_TTL_SECONDS), signed for the public host.

    The browser caches a picture by its URL, so signing with the current second would make it
    download the same picture on every response. The signing time is rounded down to half the
    lifetime instead: requests in the same window get the same link, and a link still has at
    least half of its lifetime left when it is handed out.
    """
    settings = get_settings()
    ttl = settings.MEDIA_URL_TTL_SECONDS
    window = max(1, ttl // 2)
    now = int(datetime.now(UTC).timestamp())
    try:
        return _presigner().presigned_get_object(
            settings.MINIO_BUCKET,
            key,
            expires=timedelta(seconds=ttl),
            request_date=datetime.fromtimestamp(now - now % window, UTC),
            # An object never changes under its key, so the browser need not ask again.
            response_headers={"response-cache-control": f"private, max-age={ttl}, immutable"},
        )
    except (S3Error, HTTPError) as exc:
        raise _unavailable() from exc


def get_object(key: str) -> tuple[bytes, str]:
    """Read an object's bytes and content type.

    Raises NotFoundError when the key is missing (e.g. media deleted from storage) and
    ServiceUnavailableError when MinIO cannot be reached.
    """
    settings = get_settings()
    try:
        response = _storage().get_object(settings.MINIO_BUCKET, key)
    except S3Error as exc:
        if exc.code in {"NoSuchKey", "NoSuchObject", "NoSuchBucket"}:
            raise NotFoundError("Media object not found in storage.") from exc
        raise _unavailable() from exc
    except HTTPError as exc:
        raise _unavailable() from exc
    try:
        data = response.read()
        content_type = response.headers.get("Content-Type", "application/octet-stream")
    finally:
        response.close()
        response.release_conn()
    return data, content_type


def storage_ok() -> bool:
    """Informational health probe; never raises (used by /health, like Redis)."""
    try:
        _storage().bucket_exists(get_settings().MINIO_BUCKET)
    except (S3Error, HTTPError, OSError):
        return False
    return True
