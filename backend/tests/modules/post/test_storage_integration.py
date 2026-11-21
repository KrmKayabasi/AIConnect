"""Integration test for object storage against a real MinIO (WBS-5.1).

It fetches a presigned URL over HTTP, so it only runs where MINIO_PUBLIC_URL is reachable
from the test process: CI's backend-test job (pytest on the runner, MinIO on localhost).
Run inside the backend container, the public host (localhost:9000) is not the container, so
these skip — use the manual browser check locally instead. Place at
backend/tests/modules/post/test_storage_integration.py.
"""

import io
import time
import uuid

import httpx
import pytest

from app.core import storage
from app.core.config import get_settings


def _runnable() -> bool:
    """True only when object storage works and its public URL is reachable from here."""
    if not storage.storage_ok():
        return False
    base = get_settings().MINIO_PUBLIC_URL
    try:
        httpx.get(f"{base}/minio/health/live", timeout=2.0)
    except httpx.HTTPError:
        return False
    return True


pytestmark = pytest.mark.skipif(
    not _runnable(),
    reason="MinIO public URL not reachable from the test host; runs in CI (use the manual "
    "upload check locally).",
)


def _put(data: bytes, content_type: str = "image/png") -> str:
    key = f"media/itest/{uuid.uuid4().hex}.bin"
    storage.put_object(key, io.BytesIO(data), len(data), content_type)
    return key


def test_object_round_trips_through_a_presigned_url() -> None:
    data = b"\x89PNG\r\n\x1a\n integration payload"
    key = _put(data)
    try:
        url = storage.presigned_get_url(key)
        assert url.startswith(get_settings().MINIO_PUBLIC_URL)
        resp = httpx.get(url)
        assert resp.status_code == 200
        assert resp.content == data
    finally:
        storage.delete_objects([key])


def test_deleted_object_is_gone() -> None:
    key = _put(b"to be deleted")
    url = storage.presigned_get_url(key)
    storage.delete_objects([key])
    resp = httpx.get(url)
    assert resp.status_code in (403, 404)  # object no longer served


def test_presigned_url_expires(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "MEDIA_URL_TTL_SECONDS", 1, raising=False)
    key = _put(b"short lived")
    try:
        url = storage.presigned_get_url(key)
        assert httpx.get(url).status_code == 200
        time.sleep(2)
        assert httpx.get(url).status_code == 403  # signature expired
    finally:
        storage.delete_objects([key])
