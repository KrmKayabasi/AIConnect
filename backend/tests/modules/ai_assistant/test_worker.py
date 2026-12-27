"""Unit and PostgreSQL tests for the AI background worker and recovery sweep (WBS-10.2b)."""

from __future__ import annotations

import asyncio
import json
import logging
import statistics
import time
import uuid
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.kafka import ConsumedMessage, KafkaConsumeError, build_event_envelope
from app.core.logging import JsonLogFormatter
from app.modules.account.models import Role, User
from app.modules.ai_assistant import service
from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AIRequestMedia,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)
from app.modules.ai_assistant.prompts import render_prompt
from app.modules.ai_assistant.providers import (
    ModelProvider,
    ProviderBadResponse,
    ProviderRateLimited,
    ProviderRequest,
    ProviderResult,
    ProviderUnavailable,
    reset_shared_throttle,
)
from app.modules.ai_assistant.queue import FakeAIRequestQueue
from app.modules.ai_assistant.service import get_usage_summary, public_error_detail
from app.modules.ai_assistant.worker import (
    AIWorker,
    InputUnavailableError,
    clear_input_builders,
    process_kafka_message,
    process_request,
    register_default_input_builders,
    register_input_builder,
    run_recovery_sweep,
)
from app.modules.post.models import Media, MediaKind
from tests.factories import make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres


@pytest.fixture(autouse=True)
def _isolated_builders_and_throttle() -> Generator[None, None, None]:
    clear_input_builders()
    reset_shared_throttle()
    yield
    clear_input_builders()
    reset_shared_throttle()


@pytest.fixture
def worker_db(test_engine: Engine) -> Generator[tuple[Any, list[uuid.UUID]], None, None]:
    """Yield an independent Session factory on `test_engine` with automatic cleanup.

    Because the AI worker executes independent transactions (claim -> provider -> finish)
    and tests simulate concurrent cancellations and worker races across transactions,
    using independent committed sessions exercises real PostgreSQL locking and atomic
    conditional updates.
    """
    created_user_ids: list[uuid.UUID] = []
    created_role = False

    @contextmanager
    def session_factory() -> Generator[Session, None, None]:
        db = Session(bind=test_engine, autocommit=False, autoflush=False, expire_on_commit=False)
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    with session_factory() as init_db:
        if init_db.get(Role, 1) is None:
            init_db.add(Role(id=1, name="member"))
            init_db.commit()
            created_role = True

    try:
        yield session_factory, created_user_ids
    finally:
        if created_user_ids or created_role:
            with session_factory() as cleanup:
                if created_user_ids:
                    # Deleting the user would only clear owner_id and leave the row behind.
                    cleanup.execute(delete(Media).where(Media.owner_id.in_(created_user_ids)))
                    users = cleanup.scalars(select(User).where(User.id.in_(created_user_ids))).all()
                    for user in users:
                        cleanup.delete(user)
                    cleanup.flush()
                if created_role:
                    role = cleanup.get(Role, 1)
                    if role is not None:
                        cleanup.delete(role)
                cleanup.commit()


def _create_committed_user_and_request(
    worker_db: tuple[Any, list[uuid.UUID]],
    *,
    kind: AIRequestKind = AIRequestKind.POST_DRAFT,
    status: AIRequestStatus = AIRequestStatus.PENDING,
    prompt: str = "Write a concise summary of FlashAttention-3",
    source_text: str | None = None,
    created_at: datetime | None = None,
    started_at: datetime | None = None,
    completed_at: datetime | None = None,
) -> tuple[uuid.UUID, uuid.UUID]:
    session_factory, created_user_ids = worker_db
    with session_factory() as db:
        user = make_user(db)
        created_user_ids.append(user.id)
        req_kwargs: dict[str, Any] = {
            "user_id": user.id,
            "kind": kind,
            "status": status,
            "prompt": prompt,
            "source_text": source_text,
            "provider": "mock",
        }
        if created_at is not None:
            req_kwargs["created_at"] = created_at
            req_kwargs["updated_at"] = created_at
        if started_at is not None:
            req_kwargs["started_at"] = started_at
        if completed_at is not None:
            req_kwargs["completed_at"] = completed_at
        req = AIRequest(**req_kwargs)
        db.add(req)
        db.commit()
        return user.id, req.id


def _load_request(
    session_factory: Any, request_id: uuid.UUID
) -> tuple[AIRequest, list[AISuggestion]]:
    with session_factory() as db:
        req = db.get(AIRequest, request_id)
        assert req is not None
        suggestions = list(
            db.scalars(select(AISuggestion).where(AISuggestion.request_id == request_id)).all()
        )
        return req, suggestions


def _settings(tmp_path: Path, **overrides: object) -> Settings:
    values: dict[str, object] = {
        "_env_file": None,
        "AI_PROVIDER": "mock",
        "AI_MOCK_MODE": "succeed",
        "AI_TIMEOUT_SECONDS": 5.0,
        "AI_REQUESTS_PER_MINUTE": 200,
        "AI_PRICE_PER_1K_INPUT_TOKENS": Decimal("0.5"),
        "AI_PRICE_PER_1K_OUTPUT_TOKENS": Decimal("1.5"),
        "AI_WORKER_HEARTBEAT_PATH": str(tmp_path / "heartbeat"),
        **overrides,
    }
    return Settings(**values)  # type: ignore[arg-type]


def _default_test_builder(req: AIRequest) -> ProviderRequest:
    return ProviderRequest(kind=req.kind, prompt=req.prompt, source_text=req.source_text)


def test_worker_succeeds_creates_pending_suggestion_and_records_usage(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, request_id = _create_committed_user_and_request(
        worker_db,
        prompt="Secret prompt: explain LoRA rank selection",
    )

    queue = FakeAIRequestQueue()
    envelope = queue.enqueue(request_id)
    msg = ConsumedMessage(
        topic="ai.requests",
        partition=0,
        offset=0,
        key=str(request_id),
        value=envelope.model_dump_json().encode("utf-8"),
        raw=None,
    )

    with caplog.at_level(logging.INFO, logger="app.modules.ai_assistant"):
        outcome = process_kafka_message(
            msg,
            session_factory=session_factory,
            settings=_settings(tmp_path, AI_MOCK_MODE="succeed"),
        )

    assert outcome == "completed"
    req, suggestions = _load_request(session_factory, request_id)
    assert req.status == AIRequestStatus.COMPLETED
    assert req.started_at is not None
    assert req.completed_at is not None
    assert req.error_code is None
    assert req.provider == "mock"
    assert req.input_tokens == 80
    assert req.output_tokens == 60
    assert req.cost_usd == Decimal("0.130000")
    assert req.latency_ms is not None and req.latency_ms >= 0
    assert len(suggestions) == 1
    assert suggestions[0].status == AISuggestionStatus.PENDING
    assert suggestions[0].decided_at is None
    assert "Mock post draft" in suggestions[0].content

    with session_factory() as db:
        summary = get_usage_summary(db, days=1)
        assert any(row.provider == "mock" and row.calls >= 1 for row in summary)

    transitions = [
        json.loads(JsonLogFormatter().format(rec))
        for rec in caplog.records
        if rec.name == "app.modules.ai_assistant.worker"
        and rec.getMessage().startswith("ai_request_transition")
    ]
    assert [t["status"] for t in transitions] == ["running", "completed"]
    assert all(t["ai_request_id"] == str(request_id) for t in transitions)
    assert transitions[-1]["kind"] == "post_draft"
    assert transitions[-1]["modality"] == "text"
    assert isinstance(transitions[-1]["total_latency_ms"], int)
    assert transitions[-1]["total_latency_ms"] >= 0
    assert all("LoRA rank selection" not in json.dumps(t) for t in transitions)


def test_worker_handles_fail_and_slow_timeout_without_leaking_raw_errors(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)

    # 1. Mock failure -> provider_unavailable + failure recorded in ai-usage
    _, fail_id = _create_committed_user_and_request(worker_db)
    outcome_fail = process_request(
        fail_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_MOCK_MODE="fail"),
    )
    assert outcome_fail == "failed"
    req_fail, sug_fail = _load_request(session_factory, fail_id)
    assert req_fail.status == AIRequestStatus.FAILED
    assert req_fail.completed_at is not None
    assert req_fail.error_code == "provider_unavailable"
    assert sug_fail == []
    assert "AI_MOCK_MODE" not in (public_error_detail(req_fail.error_code) or "")

    # 2. Mock slow past timeout -> timeout
    _, slow_id = _create_committed_user_and_request(worker_db)
    outcome_slow = process_request(
        slow_id,
        session_factory=session_factory,
        settings=_settings(
            tmp_path,
            AI_MOCK_MODE="slow",
            AI_MOCK_DELAY_SECONDS=65.0,
            AI_TIMEOUT_SECONDS=60.0,
        ),
    )
    assert outcome_slow == "failed"
    req_slow, sug_slow = _load_request(session_factory, slow_id)
    assert req_slow.status == AIRequestStatus.FAILED
    assert req_slow.error_code == "timeout"
    assert sug_slow == []

    # 3. Real asyncio timeout enforcement even if provider sleeps without raising ProviderTimeout
    class _HangingProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            del request
            await asyncio.sleep(0.5)
            return ProviderResult(text="too late", model="hang", input_tokens=1, output_tokens=1)

    _, hang_id = _create_committed_user_and_request(worker_db)
    outcome_hang = process_request(
        hang_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_TIMEOUT_SECONDS=0.05),
        provider_factory=lambda _cfg: _HangingProvider(timeout_seconds=10.0),
    )
    assert outcome_hang == "failed"
    req_hang, sug_hang = _load_request(session_factory, hang_id)
    assert req_hang.status == AIRequestStatus.FAILED
    assert req_hang.error_code == "timeout"
    assert sug_hang == []


@pytest.mark.parametrize(
    ("exc", "expected_code"),
    [
        (ProviderRateLimited("raw upstream 429 echo"), "rate_limited"),
        (ProviderBadResponse("raw schema dump with secret prompt"), "invalid_response"),
        (ProviderUnavailable("raw 503 internal host"), "provider_unavailable"),
    ],
)
def test_worker_maps_provider_errors_to_safe_public_codes(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    exc: Exception,
    expected_code: str,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, req_id = _create_committed_user_and_request(worker_db)

    class _ErrorProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            del request
            raise exc

    outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=_settings(tmp_path),
        provider_factory=lambda _cfg: _ErrorProvider(),
    )
    assert outcome == "failed"
    req, suggestions = _load_request(session_factory, req_id)
    assert req.status == AIRequestStatus.FAILED
    assert req.error_code == expected_code
    assert suggestions == []
    detail = public_error_detail(req.error_code)
    assert detail is not None
    assert "raw " not in detail


def test_worker_unconfigured_provider_fails_fast_with_provider_unavailable(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, req_id = _create_committed_user_and_request(worker_db)

    outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_PROVIDER="openai", AI_API_KEY="", AI_OPENAI_API_KEY=""),
    )
    assert outcome == "failed"
    req, _ = _load_request(session_factory, req_id)
    assert req.status == AIRequestStatus.FAILED
    assert req.error_code == "provider_unavailable"


def test_worker_input_unavailable_and_unsupported_kind_do_not_call_provider(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    provider_calls = 0

    class _SpyProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            nonlocal provider_calls
            provider_calls += 1
            return ProviderResult(text=request.prompt, model="spy", input_tokens=1, output_tokens=1)

    # 1. Kind without a registered builder -> unsupported_kind
    _, unsupported_id = _create_committed_user_and_request(
        worker_db, kind=AIRequestKind.MEDIA_INFERENCE
    )
    outcome_unsup = process_request(
        unsupported_id,
        session_factory=session_factory,
        settings=_settings(tmp_path),
        provider_factory=lambda _cfg: _SpyProvider(),
    )
    assert outcome_unsup == "failed"
    req_unsup, _ = _load_request(session_factory, unsupported_id)
    assert req_unsup.status == AIRequestStatus.FAILED
    assert req_unsup.error_code == "unsupported_kind"
    assert provider_calls == 0

    # 2. Builder raises InputUnavailableError -> input_unavailable
    def _missing_media_builder(req: AIRequest) -> ProviderRequest:
        del req
        raise InputUnavailableError("Media object missing in storage.")

    register_input_builder(AIRequestKind.MEDIA_INFERENCE, _missing_media_builder)
    _, missing_id = _create_committed_user_and_request(
        worker_db, kind=AIRequestKind.MEDIA_INFERENCE
    )
    outcome_missing = process_request(
        missing_id,
        session_factory=session_factory,
        settings=_settings(tmp_path),
        provider_factory=lambda _cfg: _SpyProvider(),
    )
    assert outcome_missing == "failed"
    req_missing, _ = _load_request(session_factory, missing_id)
    assert req_missing.status == AIRequestStatus.FAILED
    assert req_missing.error_code == "input_unavailable"
    assert provider_calls == 0


def test_worker_discards_late_result_when_cancelled_while_running(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, req_id = _create_committed_user_and_request(worker_db)

    class _CancellingDuringCallProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            del request
            # Simulate member clicking Cancel while the provider call is in flight
            with session_factory() as cancel_db:
                row = cancel_db.get(AIRequest, req_id)
                assert row is not None
                assert row.status == AIRequestStatus.RUNNING
                row.status = AIRequestStatus.CANCELLED
                row.completed_at = datetime.now(UTC)
                cancel_db.commit()
            return ProviderResult(
                text="Late AI draft that must be discarded",
                model="mock-late",
                input_tokens=150,
                output_tokens=70,
                latency_ms=42,
            )

    outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=_settings(tmp_path),
        provider_factory=lambda _cfg: _CancellingDuringCallProvider(),
    )
    assert outcome == "cancelled"
    req, suggestions = _load_request(session_factory, req_id)
    assert req.status == AIRequestStatus.CANCELLED
    assert req.completed_at is not None
    # Usage record IS kept (FR-63), while zero suggestions are created
    assert req.input_tokens == 150
    assert req.output_tokens == 70
    assert suggestions == []


def test_worker_duplicate_delivery_and_concurrent_workers_call_provider_once(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, req_id = _create_committed_user_and_request(worker_db)

    provider_calls = 0

    class _CountingProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            nonlocal provider_calls
            provider_calls += 1
            await asyncio.sleep(0.03)
            return ProviderResult(
                text=f"Generated for {request.prompt}",
                model="counting-mock",
                input_tokens=40,
                output_tokens=20,
            )

    cfg = _settings(tmp_path)

    # 1. Two workers racing concurrently on the same pending request
    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(
            process_request,
            req_id,
            session_factory=session_factory,
            settings=cfg,
            provider_factory=lambda _c: _CountingProvider(),
        )
        f2 = pool.submit(
            process_request,
            req_id,
            session_factory=session_factory,
            settings=cfg,
            provider_factory=lambda _c: _CountingProvider(),
        )
        outcomes = sorted([f1.result(), f2.result()])

    assert outcomes == ["completed", "skipped"]
    assert provider_calls == 1

    # 2. Same message delivered again later -> skipped, still 1 provider call
    third_outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=cfg,
        provider_factory=lambda _c: _CountingProvider(),
    )
    assert third_outcome == "skipped"
    assert provider_calls == 1
    _, suggestions = _load_request(session_factory, req_id)
    assert len(suggestions) == 1


def test_worker_reclaims_stale_running_request_after_crash(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    old_start = datetime.now(UTC) - timedelta(seconds=180)
    _, req_id = _create_committed_user_and_request(
        worker_db,
        status=AIRequestStatus.RUNNING,
        started_at=old_start,
    )

    outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_WORKER_STALE_SECONDS=120),
    )
    assert outcome == "completed"
    req, suggestions = _load_request(session_factory, req_id)
    assert req.status == AIRequestStatus.COMPLETED
    assert req.started_at is not None and req.started_at > old_start
    assert len(suggestions) == 1


def test_recovery_sweep_fails_stale_running_and_pending_rows_and_keeps_fresh(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    session_factory, _ = worker_db
    now = datetime.now(UTC)

    _, stale_running_id = _create_committed_user_and_request(
        worker_db,
        status=AIRequestStatus.RUNNING,
        started_at=now - timedelta(seconds=150),
    )
    _, fresh_running_id = _create_committed_user_and_request(
        worker_db,
        status=AIRequestStatus.RUNNING,
        started_at=now - timedelta(seconds=20),
    )
    _, stale_pending_id = _create_committed_user_and_request(
        worker_db,
        status=AIRequestStatus.PENDING,
        created_at=now - timedelta(seconds=400),
    )
    _, fresh_pending_id = _create_committed_user_and_request(
        worker_db,
        status=AIRequestStatus.PENDING,
        created_at=now - timedelta(seconds=30),
    )

    result = run_recovery_sweep(
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_WORKER_STALE_SECONDS=120, AI_QUEUE_STALE_SECONDS=300),
        now=now,
    )
    assert result.worker_lost == 1
    assert result.queue_lost == 1

    r1, _ = _load_request(session_factory, stale_running_id)
    assert r1.status == AIRequestStatus.FAILED
    assert r1.error_code == "worker_lost"
    assert r1.completed_at is not None

    r2, _ = _load_request(session_factory, fresh_running_id)
    assert r2.status == AIRequestStatus.RUNNING
    assert r2.completed_at is None

    r3, _ = _load_request(session_factory, stale_pending_id)
    assert r3.status == AIRequestStatus.FAILED
    assert r3.error_code == "queue_lost"
    assert r3.completed_at is not None

    r4, _ = _load_request(session_factory, fresh_pending_id)
    assert r4.status == AIRequestStatus.PENDING
    assert r4.completed_at is None


def test_worker_loop_survives_kafka_outage_and_processing_exceptions_and_writes_heartbeat(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    _, good_req_id = _create_committed_user_and_request(worker_db)

    bad_msg = ConsumedMessage(
        topic="ai.requests",
        partition=0,
        offset=1,
        key="bad",
        value=b"{corrupt-json",
        raw="bad",
    )
    good_env = build_event_envelope(
        event_type="ai_request.created",
        entity_type="ai_request",
        entity_id=good_req_id,
    )
    good_msg = ConsumedMessage(
        topic="ai.requests",
        partition=0,
        offset=2,
        key=str(good_req_id),
        value=good_env.model_dump_json().encode("utf-8"),
        raw="good",
    )

    class _FlakyConsumer:
        def __init__(self, steps: list[Any]) -> None:
            self.steps = steps
            self.committed: list[Any] = []
            self.closed = False

        def poll(self, timeout_seconds: float = 1.0) -> ConsumedMessage | None:
            del timeout_seconds
            nxt = self.steps.pop(0)
            if isinstance(nxt, Exception):
                raise nxt
            return nxt

        def commit(self, msg: ConsumedMessage | None = None, *, asynchronous: bool = False) -> None:
            del asynchronous
            self.committed.append(msg.raw if msg else None)

        def close(self) -> None:
            self.closed = True

    c1 = _FlakyConsumer([KafkaConsumeError("broker temporarily unreachable")])
    c2 = _FlakyConsumer([bad_msg, good_msg])
    consumers = [c1, c2]

    cfg = _settings(tmp_path)
    worker = AIWorker(
        settings=cfg,
        session_factory=session_factory,
        consumer_factory=lambda: consumers.pop(0),  # type: ignore[arg-type,return-value]
        reconnect_delay_seconds=0.0,
        poll_timeout_seconds=0.01,
    )

    with caplog.at_level(logging.WARNING, logger="app.modules.ai_assistant.worker"):
        # Iteration 1: Kafka error -> logs warning, closes c1, stays alive
        assert worker.run_once() == "kafka_error"
        assert c1.closed is True
        # Iteration 2: malformed message -> committed & skipped without crashing
        assert worker.run_once() == "malformed"
        # Iteration 3: reconnects on c2 and completes valid request + commits offset
        assert worker.run_once() == "completed"

    assert c2.committed == ["bad", "good"]
    assert Path(cfg.AI_WORKER_HEARTBEAT_PATH).exists()
    req, _ = _load_request(session_factory, good_req_id)
    assert req.status == AIRequestStatus.COMPLETED


def test_mock_worker_p95_latency_on_50_requests_meets_nfr13(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
) -> None:
    """Measure admission-to-completed latency across 50 mock requests (NFR-13 <= 10s)."""
    register_input_builder(AIRequestKind.POST_DRAFT, _default_test_builder)
    session_factory, _ = worker_db
    cfg = _settings(tmp_path, AI_MOCK_MODE="succeed", AI_REQUESTS_PER_MINUTE=500)
    queue = FakeAIRequestQueue()

    latencies_ms: list[float] = []
    for i in range(50):
        t0 = time.perf_counter()
        _, req_id = _create_committed_user_and_request(
            worker_db,
            prompt=f"Benchmark request {i}",
        )
        env = queue.enqueue(req_id)
        msg = ConsumedMessage(
            topic="ai.requests",
            partition=i % 3,
            offset=i,
            key=str(req_id),
            value=env.model_dump_json().encode("utf-8"),
            raw=None,
        )
        outcome = process_kafka_message(
            msg,
            session_factory=session_factory,
            settings=cfg,
        )
        assert outcome == "completed"
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    ordered = sorted(latencies_ms)
    p95_idx = min(len(ordered) - 1, int(0.95 * len(ordered)))
    p50_ms = statistics.median(ordered)
    p95_ms = ordered[p95_idx]
    assert p95_ms <= 10_000.0, f"Mock p95={p95_ms:.2f}ms exceeded 10s target (p50={p50_ms:.2f}ms)"


def _create_committed_video_request(
    worker_db: tuple[Any, list[uuid.UUID]],
    *,
    prompt: str = "Describe the demo video clip",
    provider: str = "mock",
    model: str | None = None,
) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    session_factory, created_user_ids = worker_db
    with session_factory() as db:
        user = make_user(db)
        created_user_ids.append(user.id)
        video = Media(
            owner_id=user.id,
            kind=MediaKind.VIDEO,
            object_key=f"media/{user.id}/{uuid.uuid4().hex}.mp4",
            content_type="video/mp4",
            size_bytes=2048,
        )
        db.add(video)
        db.flush()
        req = AIRequest(
            user_id=user.id,
            kind=AIRequestKind.MEDIA_INFERENCE,
            status=AIRequestStatus.PENDING,
            prompt=prompt,
            provider=provider,
            model=model,
        )
        db.add(req)
        db.flush()
        db.add(AIRequestMedia(request_id=req.id, media_id=video.id))
        db.commit()
        return user.id, video.id, req.id


@pytest.mark.parametrize(
    ("ai_provider", "model_id", "key_overrides"),
    [
        ("openai", None, {"AI_OPENAI_API_KEY": "sk-test-openai"}),
        ("anthropic", None, {"AI_ANTHROPIC_API_KEY": "sk-ant-test"}),
        ("google", "gemini-3.1-flash-lite-image", {"AI_GOOGLE_API_KEY": "aiza-test-google"}),
    ],
)
def test_worker_video_unsupported_provider_or_model_fails_with_public_code(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    ai_provider: str,
    model_id: str | None,
    key_overrides: dict[str, object],
) -> None:
    """Video requests routed to providers/models without video support fail safely (FR-62)."""
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    monkeypatch.setattr(
        "app.core.storage.get_object",
        lambda key: (b"\x00\x00\x00\x18ftypisom" + b"\x00" * 32, "video/mp4"),
    )
    _, _, req_id = _create_committed_video_request(
        worker_db,
        provider=ai_provider,
        model=model_id,
    )

    outcome = process_request(
        req_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_PROVIDER=ai_provider, **key_overrides),
    )
    assert outcome == "failed"
    req, suggestions = _load_request(session_factory, req_id)
    assert req.status == AIRequestStatus.FAILED
    assert req.error_code == "unsupported_media"
    assert suggestions == []
    detail = public_error_detail(req.error_code)
    assert detail is not None
    assert "not support this media type" in detail


def test_worker_video_mock_slow_mode_succeeds_and_times_out(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """MockProvider slow mode works for video within timeout and fails on timeout."""
    session_factory, _ = worker_db
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    monkeypatch.setattr(
        "app.core.storage.get_object",
        lambda key: (b"\x00\x00\x00\x18ftypisom" + b"\x00" * 32, "video/mp4"),
    )

    _, _, ok_id = _create_committed_video_request(worker_db, prompt="Slow video ok")
    ok_outcome = process_request(
        ok_id,
        session_factory=session_factory,
        settings=_settings(tmp_path, AI_MOCK_MODE="slow", AI_MOCK_DELAY_SECONDS=0.01),
    )
    assert ok_outcome == "completed"
    req_ok, sug_ok = _load_request(session_factory, ok_id)
    assert req_ok.status == AIRequestStatus.COMPLETED
    assert len(sug_ok) == 1
    assert sug_ok[0].status == AISuggestionStatus.PENDING
    assert "Mock video caption" in sug_ok[0].content

    _, _, timeout_id = _create_committed_video_request(worker_db, prompt="Slow video timeout")
    timeout_outcome = process_request(
        timeout_id,
        session_factory=session_factory,
        settings=_settings(
            tmp_path,
            AI_MOCK_MODE="slow",
            AI_MOCK_DELAY_SECONDS=65.0,
            AI_TIMEOUT_SECONDS=60.0,
        ),
    )
    assert timeout_outcome == "failed"
    req_to, sug_to = _load_request(session_factory, timeout_id)
    assert req_to.status == AIRequestStatus.FAILED
    assert req_to.error_code == "timeout"
    assert sug_to == []


def test_mock_worker_video_p95_latency_on_20_requests_meets_nfr13(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Measure admission-to-completed latency across 20 mock video requests (NFR-13 <= 30s)."""
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    monkeypatch.setattr(
        "app.core.storage.get_object",
        lambda key: (b"\x00\x00\x00\x18ftypisom" + b"\x00" * 32, "video/mp4"),
    )
    session_factory, _ = worker_db
    cfg = _settings(tmp_path, AI_MOCK_MODE="succeed", AI_REQUESTS_PER_MINUTE=500)
    queue = FakeAIRequestQueue()

    latencies_ms: list[float] = []
    with caplog.at_level(logging.INFO, logger="app.modules.ai_assistant"):
        for i in range(20):
            t0 = time.perf_counter()
            _, _, req_id = _create_committed_video_request(
                worker_db,
                prompt=f"Video benchmark {i}",
            )
            env = queue.enqueue(req_id)
            msg = ConsumedMessage(
                topic="ai.requests",
                partition=i % 3,
                offset=i,
                key=str(req_id),
                value=env.model_dump_json().encode("utf-8"),
                raw=None,
            )
            outcome = process_kafka_message(
                msg,
                session_factory=session_factory,
                settings=cfg,
            )
            assert outcome == "completed"
            latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    completed_logs = [
        json.loads(JsonLogFormatter().format(rec))
        for rec in caplog.records
        if rec.name == "app.modules.ai_assistant.worker"
        and rec.getMessage().startswith("ai_request_transition")
    ]
    completed_video_logs = [entry for entry in completed_logs if entry["status"] == "completed"]
    assert len(completed_video_logs) == 20
    assert all(entry["kind"] == "media_inference" for entry in completed_video_logs)
    assert all(entry["modality"] == "video" for entry in completed_video_logs)
    assert all(
        isinstance(entry["total_latency_ms"], int) and entry["total_latency_ms"] >= 0
        for entry in completed_video_logs
    )

    ordered = sorted(latencies_ms)
    p95_idx = min(len(ordered) - 1, int(0.95 * len(ordered)))
    p50_ms = statistics.median(ordered)
    p95_ms = ordered[p95_idx]
    assert (
        p95_ms <= 30_000.0
    ), f"Mock video p95={p95_ms:.2f}ms exceeded 30s target (p50={p50_ms:.2f}ms)"


def test_worker_provider_payloads_match_nfr28_for_all_request_kinds(
    worker_db: tuple[Any, list[uuid.UUID]],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify provider requests send only prompt, request text, and media (NFR-28)."""
    session_factory, created_user_ids = worker_db
    register_default_input_builders()

    image_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
    monkeypatch.setattr(
        "app.core.storage.get_object",
        lambda _key: (image_bytes, "image/png"),
    )

    with session_factory() as db:
        owner = make_user(
            db,
            username="nfr28_secret_user",
            email="nfr28-private@example.com",
        )
        owner.display_name = "Private Display Name"
        db.flush()
        created_user_ids.append(owner.id)

        media = Media(
            owner_id=owner.id,
            kind=MediaKind.IMAGE,
            object_key=f"media/{owner.id}/nfr28-secret-filename.png",
            content_type="image/png",
            size_bytes=len(image_bytes),
        )
        db.add(media)
        db.flush()

        bound_post = uuid.uuid4()
        media_req = AIRequest(
            user_id=owner.id,
            kind=AIRequestKind.MEDIA_INFERENCE,
            status=AIRequestStatus.PENDING,
            prompt="Describe the architecture diagram.",
            source_text=None,
            provider="mock",
        )
        draft_req = AIRequest(
            user_id=owner.id,
            kind=AIRequestKind.POST_DRAFT,
            status=AIRequestStatus.PENDING,
            prompt="Draft a short note about latency.",
            source_text=None,
            provider="mock",
        )
        edit_req = AIRequest(
            user_id=owner.id,
            kind=AIRequestKind.POST_EDIT,
            status=AIRequestStatus.PENDING,
            prompt="Make this clearer.",
            source_text="Initial draft with measurements.",
            source_post_id=bound_post,
            provider="mock",
        )
        db.add_all([media_req, draft_req, edit_req])
        db.flush()
        db.add(AIRequestMedia(request_id=media_req.id, media_id=media.id))
        db.commit()
        owner_id = owner.id
        req_ids = (media_req.id, draft_req.id, edit_req.id)

    captured: list[ProviderRequest] = []

    class _SpyProvider(ModelProvider):
        async def _generate(self, request: ProviderRequest) -> ProviderResult:
            captured.append(request)
            return ProviderResult(
                text="Safe output",
                model="spy-mock",
                input_tokens=10,
                output_tokens=5,
            )

    cfg = _settings(tmp_path)
    for req_id in req_ids:
        assert (
            process_request(
                req_id,
                session_factory=session_factory,
                settings=cfg,
                provider_factory=lambda _c: _SpyProvider(),
            )
            == "completed"
        )

    assert len(captured) == 3
    media_pr, draft_pr, edit_pr = captured

    assert media_pr.kind == "media_inference"
    assert media_pr.prompt == "Describe the architecture diagram."
    assert media_pr.source_text is None
    assert len(media_pr.media) == 1
    assert media_pr.media[0].data == image_bytes
    assert media_pr.media[0].content_type == "image/png"
    assert media_pr.media[0].filename is None

    assert draft_pr.kind == "post_draft"
    assert draft_pr.prompt == "Draft a short note about latency."
    assert draft_pr.source_text is None
    assert draft_pr.media == ()

    assert edit_pr.kind == "post_edit"
    assert edit_pr.prompt == "Make this clearer."
    assert edit_pr.source_text == "Initial draft with measurements."
    assert edit_pr.media == ()

    forbidden = (
        str(owner_id),
        "nfr28_secret_user",
        "nfr28-private@example.com",
        "Private Display Name",
        "nfr28-secret-filename",
        str(bound_post),
        *(str(r) for r in req_ids),
    )
    for pr in captured:
        rendered = render_prompt(pr)
        for token in forbidden:
            assert token not in rendered
