"""API and worker tests for AI request intake, cancellation and the notice (WBS-10.2a).

Covers the issue's acceptance criteria: notice gate, pending admission, one payload-free
Kafka message, Kafka-down failure with quota refund, the per-member limit, media/model
validation, cancellation state machine, the NFR-28 provider payload, and the worker finishing
a media-inference request.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import NotFoundError
from app.modules.ai_assistant import repository, service
from app.modules.ai_assistant.models import (
    AIRequestKind,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)
from app.modules.ai_assistant.queue import (
    FakeAIRequestQueue,
    QueueUnavailableError,
    reset_request_queue,
    set_request_queue,
)
from app.modules.ai_assistant.worker import process_request, register_input_builder
from app.modules.post.models import Media, MediaKind
from tests.postgres import requires_postgres

pytestmark = requires_postgres

API = get_settings().API_V1_PREFIX


@pytest.fixture(autouse=True)
def fake_queue() -> Generator[FakeAIRequestQueue, None, None]:
    """Replace the module-level AI queue with an in-memory fake for every test."""
    queue = FakeAIRequestQueue()
    set_request_queue(queue)
    try:
        yield queue
    finally:
        reset_request_queue()


def _media(
    session: Session,
    owner,
    kind: MediaKind = MediaKind.IMAGE,
    *,
    size_bytes: int = 16,
) -> Media:
    content_type = "image/png" if kind == MediaKind.IMAGE else "video/mp4"
    media = Media(
        owner_id=owner.id,
        kind=kind,
        object_key=f"media/{uuid.uuid4().hex}",
        content_type=content_type,
        size_bytes=size_bytes,
    )
    session.add(media)
    session.flush()
    return media


def _ack(session: Session, user) -> None:
    user.ai_notice_acknowledged_at = datetime.now(UTC)
    session.flush()


@contextmanager
def _same_session(db: Session) -> Generator[Session, None, None]:
    """Session factory for the worker that reuses the test's rolled-back session."""
    yield db


def _media_body(media: Media, **extra: object) -> dict:
    return {"kind": "media_inference", "media_ids": [str(media.id)], **extra}


# --------------------------------------------------------------------------- notice + admission


def test_create_requires_notice_then_accepts_pending(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    image = _media(session, member)
    headers = auth_headers(member)
    body = _media_body(image, prompt="Describe this chart")

    unauth = client.post(f"{API}/ai/requests", json=body, headers=headers)
    assert unauth.status_code == 403
    assert client.get(f"{API}/ai/requests", headers=headers).json()["items"] == []

    _ack(session, member)
    created = client.post(f"{API}/ai/requests", json=body, headers=headers)
    assert created.status_code == 201, created.text
    data = created.json()
    assert data["status"] == "pending"
    assert data["kind"] == "media_inference"
    assert data["error_code"] is None

    # Exactly one message, referencing the id, with no prompt/text/media in the envelope (NFR-28).
    assert fake_queue.request_ids == [uuid.UUID(data["id"])]
    serialized = fake_queue.messages[-1][2].model_dump_json()
    assert data["id"] in serialized
    assert "Describe this chart" not in serialized


def test_kafka_unavailable_fails_request_and_refunds_quota(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    image = _media(session, member)
    _ack(session, member)
    headers = auth_headers(member)
    body = _media_body(image)

    fake_queue.fail_with = QueueUnavailableError()
    refused = client.post(f"{API}/ai/requests", json=body, headers=headers)
    assert refused.status_code == 503, refused.text

    items = client.get(f"{API}/ai/requests", headers=headers).json()["items"]
    assert len(items) == 1
    assert items[0]["status"] == "failed"
    assert items[0]["error_code"] == "queue_unavailable"

    # Unrelated features keep working while the queue is down.
    assert client.get(f"{API}/users/me/ai-notice", headers=headers).status_code == 200

    # The refused request did not consume the member's quota.
    fake_queue.fail_with = None
    assert client.post(f"{API}/ai/requests", json=body, headers=headers).status_code == 201


def test_per_member_limit_returns_429_then_recovers_after_window(
    client, session, make_member, auth_headers, redis_store
) -> None:
    member = make_member()
    image = _media(session, member)
    _ack(session, member)
    headers = auth_headers(member)
    body = _media_body(image)

    limit = get_settings().AI_USER_REQUEST_LIMIT
    for _ in range(limit):
        assert client.post(f"{API}/ai/requests", json=body, headers=headers).status_code == 201
    limited = client.post(f"{API}/ai/requests", json=body, headers=headers)
    assert limited.status_code == 429
    assert limited.json()["code"] == "rate_limited"
    assert "try again later" in limited.json()["detail"].lower()
    retry_after = int(limited.headers["retry-after"])
    assert 0 < retry_after <= get_settings().AI_USER_REQUEST_WINDOW_SECONDS

    # Expire the Redis window and verify requests succeed again (NFR-07).
    keys = redis_store.keys(f"rate:ai_request:*{member.id}*")
    if not keys:
        keys = redis_store.keys("rate:ai_request:*")
    assert len(keys) == 1
    redis_store.pexpire(keys[0], 1)
    time.sleep(0.05)
    assert redis_store.exists(*keys) == 0
    assert client.post(f"{API}/ai/requests", json=body, headers=headers).status_code == 201


# --------------------------------------------------------------------------- validation


def test_media_validation_rejects_others_media_and_unknown_model(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    _ack(session, member)
    headers = auth_headers(member)

    other = make_member()
    others_image = _media(session, other)
    assert (
        client.post(
            f"{API}/ai/requests", json=_media_body(others_image), headers=headers
        ).status_code
        == 404
    )

    others_video = _media(session, other, MediaKind.VIDEO)
    assert (
        client.post(
            f"{API}/ai/requests", json=_media_body(others_video), headers=headers
        ).status_code
        == 404
    )

    image = _media(session, member)
    bad_model = client.post(
        f"{API}/ai/requests",
        json=_media_body(image, model_id="no-such-model-xyz"),
        headers=headers,
    )
    assert bad_model.status_code == 422
    assert bad_model.json()["errors"][0]["field"] == "model_id"


def test_create_video_inference_accepts_single_video_and_valid_video_model(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    video = _media(session, member, MediaKind.VIDEO, size_bytes=2048)
    _ack(session, member)
    headers = auth_headers(member)

    default_resp = client.post(
        f"{API}/ai/requests",
        json=_media_body(video, prompt="Summarize the clip."),
        headers=headers,
    )
    assert default_resp.status_code == 201, default_resp.text
    default_data = default_resp.json()
    assert default_data["status"] == "pending"
    assert default_data["kind"] == "media_inference"
    assert default_data["error_code"] is None

    explicit_resp = client.post(
        f"{API}/ai/requests",
        json=_media_body(
            video,
            prompt="Analyze keyframes.",
            model_id="gemini-omni-1.2-flash",
            provider="google",
        ),
        headers=headers,
    )
    assert explicit_resp.status_code == 201, explicit_resp.text
    explicit_id = uuid.UUID(explicit_resp.json()["id"])
    stored = repository.get_request(session, explicit_id)
    assert stored is not None
    assert stored.model == "gemini-omni-1.2-flash"
    assert stored.provider == "google"

    # Only request IDs are queued; no prompt or video payload leaves over Kafka (NFR-28).
    assert fake_queue.request_ids == [uuid.UUID(default_data["id"]), explicit_id]
    serialized = fake_queue.messages[-1][2].model_dump_json()
    assert "Analyze keyframes." not in serialized


def test_video_validation_rejects_mixed_multiple_oversized_and_incompatible_models(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    _ack(session, member)
    headers = auth_headers(member)

    image = _media(session, member, MediaKind.IMAGE)
    video_one = _media(session, member, MediaKind.VIDEO, size_bytes=1024)
    video_two = _media(session, member, MediaKind.VIDEO, size_bytes=1024)

    # 1. Mixing image and video
    mixed = client.post(
        f"{API}/ai/requests",
        json={"kind": "media_inference", "media_ids": [str(image.id), str(video_one.id)]},
        headers=headers,
    )
    assert mixed.status_code == 422, mixed.text
    assert mixed.json()["errors"][0]["field"] == "media_ids"

    # 2. More than one video
    two_videos = client.post(
        f"{API}/ai/requests",
        json={"kind": "media_inference", "media_ids": [str(video_one.id), str(video_two.id)]},
        headers=headers,
    )
    assert two_videos.status_code == 422, two_videos.text
    assert two_videos.json()["errors"][0]["field"] == "media_ids"

    # 3. Video exceeding AI_VIDEO_MAX_BYTES reports the limit in the error message
    video_limit = get_settings().AI_VIDEO_MAX_BYTES
    oversized = _media(session, member, MediaKind.VIDEO, size_bytes=video_limit + 1)
    too_large = client.post(
        f"{API}/ai/requests",
        json=_media_body(oversized),
        headers=headers,
    )
    assert too_large.status_code == 422, too_large.text
    assert too_large.json()["errors"][0]["field"] == "media_ids"
    limit_mib = video_limit // (1024 * 1024)
    assert (
        f"{limit_mib} MiB" in too_large.text or str(video_limit) in too_large.text
    ), too_large.text

    # 4. Unknown, text-only, or image-only models fail on model_id
    for bad_model_id in ("no-such-video-model", "gpt-6-luna", "gemini-3.1-flash-lite-image"):
        bad_model = client.post(
            f"{API}/ai/requests",
            json=_media_body(video_one, model_id=bad_model_id),
            headers=headers,
        )
        assert bad_model.status_code == 422, bad_model.text
        assert bad_model.json()["errors"][0]["field"] == "model_id"

    # 5. Mismatched provider for a valid video model
    bad_provider = client.post(
        f"{API}/ai/requests",
        json=_media_body(video_one, model_id="gemini-omni-1.2-flash", provider="openai"),
        headers=headers,
    )
    assert bad_provider.status_code == 422, bad_provider.text
    assert bad_provider.json()["errors"][0]["field"] == "provider"

    # None of the invalid requests were admitted or queued.
    assert client.get(f"{API}/ai/requests", headers=headers).json()["items"] == []
    assert fake_queue.request_ids == []


def test_media_ids_rejected_for_draft_and_edit(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    image = _media(session, member)
    _ack(session, member)
    headers = auth_headers(member)

    for kind, extra in (
        ("post_draft", {}),
        ("post_edit", {"source_text": "original composer text"}),
    ):
        body = {
            "kind": kind,
            "prompt": "Write about retrieval-augmented generation.",
            "media_ids": [str(image.id)],
            **extra,
        }
        resp = client.post(f"{API}/ai/requests", json=body, headers=headers)
        assert resp.status_code == 422, resp.text
        assert resp.json()["errors"][0]["field"] == "media_ids"

    # Nothing was admitted: no row stored and no message queued.
    assert client.get(f"{API}/ai/requests", headers=headers).json()["items"] == []
    assert fake_queue.request_ids == []


# --------------------------------------------------------------------------- read + cancel


def test_detail_is_scoped_to_owner(client, session, make_member, auth_headers, fake_queue) -> None:
    member = make_member()
    image = _media(session, member)
    _ack(session, member)
    headers = auth_headers(member)
    request_id = client.post(f"{API}/ai/requests", json=_media_body(image), headers=headers).json()[
        "id"
    ]

    assert client.get(f"{API}/ai/requests/{request_id}", headers=headers).json()["id"] == request_id
    other_headers = auth_headers(make_member())
    assert client.get(f"{API}/ai/requests/{request_id}", headers=other_headers).status_code == 404


def test_cancel_pending_then_noop_then_conflict(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    image = _media(session, member)
    _ack(session, member)
    headers = auth_headers(member)
    body = _media_body(image)

    request_id = client.post(f"{API}/ai/requests", json=body, headers=headers).json()["id"]
    cancelled = client.put(
        f"{API}/ai/requests/{request_id}/status", json={"status": "cancelled"}, headers=headers
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    # Cancelling an already-cancelled request is a no-op.
    again = client.put(
        f"{API}/ai/requests/{request_id}/status", json={"status": "cancelled"}, headers=headers
    )
    assert again.status_code == 200
    assert again.json()["status"] == "cancelled"

    # A finished request cannot be cancelled.
    finished_id = client.post(f"{API}/ai/requests", json=body, headers=headers).json()["id"]
    row = repository.get_request(session, uuid.UUID(finished_id))
    assert row is not None
    row.status = AIRequestStatus.COMPLETED
    row.completed_at = datetime.now(UTC)
    session.commit()
    conflict = client.put(
        f"{API}/ai/requests/{finished_id}/status", json={"status": "cancelled"}, headers=headers
    )
    assert conflict.status_code == 409


# --------------------------------------------------------------------------- notice endpoint


def test_ai_notice_acknowledge_is_idempotent(
    client, session, make_member, auth_headers, fake_queue
) -> None:
    member = make_member()
    headers = auth_headers(member)

    initial = client.get(f"{API}/users/me/ai-notice", headers=headers)
    assert initial.status_code == 200
    assert initial.json()["acknowledged_at"] is None
    assert initial.json()["text"]

    first = client.put(f"{API}/users/me/ai-notice", json={"acknowledged": True}, headers=headers)
    assert first.status_code == 200
    first_at = first.json()["acknowledged_at"]
    assert first_at is not None

    second = client.put(f"{API}/users/me/ai-notice", json={"acknowledged": True}, headers=headers)
    assert second.json()["acknowledged_at"] == first_at

    rejected = client.put(
        f"{API}/users/me/ai-notice", json={"acknowledged": False}, headers=headers
    )
    assert rejected.status_code == 422


# --- provider payload (NFR-28)


def test_build_provider_request_carries_only_prompt_and_image_bytes(
    session, make_member, monkeypatch
) -> None:
    member = make_member()
    image = _media(session, member)
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        prompt="Describe",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[image.id],
    )
    session.commit()

    monkeypatch.setattr(
        service,
        "load_media_bytes",
        lambda db, *, owner_id, media_id: (b"PNGBYTES", "image/png"),
    )
    provider_request = service.build_provider_request(session, row)

    assert provider_request.prompt == "Describe"
    assert len(provider_request.media) == 1
    assert provider_request.media[0].data == b"PNGBYTES"
    assert provider_request.media[0].content_type == "image/png"
    assert provider_request.media[0].filename is None
    # No identifiers for the member or media leak into the provider payload (NFR-28).
    assert str(member.id) not in repr(provider_request)
    assert str(image.id) not in repr(provider_request)


def test_build_provider_request_carries_only_prompt_and_video_bytes(
    session, make_member, monkeypatch
) -> None:
    member = make_member()
    video = _media(session, member, MediaKind.VIDEO, size_bytes=2048)
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        prompt="Summarize video",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[video.id],
    )
    session.commit()

    mp4_bytes = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 32
    monkeypatch.setattr(
        service,
        "load_media_bytes",
        lambda db, *, owner_id, media_id: (mp4_bytes, "video/mp4"),
    )
    provider_request = service.build_provider_request(session, row)

    assert provider_request.prompt == "Summarize video"
    assert provider_request.has_video is True
    assert len(provider_request.media) == 1
    assert provider_request.media[0].data == mp4_bytes
    assert provider_request.media[0].content_type == "video/mp4"
    assert provider_request.media[0].filename is None
    assert str(member.id) not in repr(provider_request)
    assert str(video.id) not in repr(provider_request)
    assert str(row.id) not in repr(provider_request)


# --------------------------------------------------------------------------- worker end-to-end


def test_worker_completes_video_inference_with_one_pending_suggestion(
    session, make_member, monkeypatch, tmp_path
) -> None:
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    member = make_member()
    video = _media(session, member, MediaKind.VIDEO, size_bytes=2048)
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        prompt="Caption the demo clip",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[video.id],
    )
    session.commit()

    mp4_bytes = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 32
    monkeypatch.setattr("app.core.storage.get_object", lambda key: (mp4_bytes, "video/mp4"))
    settings = Settings(
        _env_file=None,
        AI_PROVIDER="mock",
        AI_MOCK_MODE="succeed",
        AI_TIMEOUT_SECONDS=5.0,
        AI_WORKER_HEARTBEAT_PATH=str(tmp_path / "heartbeat"),
    )
    outcome = process_request(
        row.id, session_factory=lambda: _same_session(session), settings=settings
    )

    assert outcome == "completed"
    session.refresh(row)
    assert row.status == AIRequestStatus.COMPLETED
    suggestions = list(
        session.scalars(select(AISuggestion).where(AISuggestion.request_id == row.id))
    )
    assert len(suggestions) == 1
    assert suggestions[0].status == AISuggestionStatus.PENDING
    assert "Mock video caption" in suggestions[0].content


def test_worker_completes_media_inference_with_one_suggestion(
    session, make_member, monkeypatch, tmp_path
) -> None:
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    member = make_member()
    image = _media(session, member)
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        prompt="Describe",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[image.id],
    )
    session.commit()

    monkeypatch.setattr("app.core.storage.get_object", lambda key: (b"PNGBYTES", "image/png"))
    settings = Settings(
        _env_file=None,
        AI_PROVIDER="mock",
        AI_MOCK_MODE="succeed",
        AI_TIMEOUT_SECONDS=5.0,
        AI_WORKER_HEARTBEAT_PATH=str(tmp_path / "heartbeat"),
    )
    outcome = process_request(
        row.id, session_factory=lambda: _same_session(session), settings=settings
    )

    assert outcome == "completed"
    session.refresh(row)
    assert row.status == AIRequestStatus.COMPLETED
    suggestions = list(
        session.scalars(select(AISuggestion).where(AISuggestion.request_id == row.id))
    )
    assert len(suggestions) == 1
    assert suggestions[0].status == AISuggestionStatus.PENDING


def test_worker_marks_input_unavailable_when_media_missing(
    session, make_member, monkeypatch, tmp_path
) -> None:
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    member = make_member()
    image = _media(session, member)
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        prompt="Describe",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[image.id],
    )
    session.commit()

    def _missing(key: str):
        raise NotFoundError("Media object not found in storage.")

    monkeypatch.setattr("app.core.storage.get_object", _missing)
    settings = Settings(
        _env_file=None,
        AI_PROVIDER="mock",
        AI_WORKER_HEARTBEAT_PATH=str(tmp_path / "heartbeat"),
    )
    outcome = process_request(
        row.id, session_factory=lambda: _same_session(session), settings=settings
    )

    assert outcome == "failed"
    session.refresh(row)
    assert row.status == AIRequestStatus.FAILED
    assert row.error_code == "input_unavailable"
