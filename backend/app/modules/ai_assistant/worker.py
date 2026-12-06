"""Background AI request worker consuming from Kafka topic `ai.requests` (WBS-10.2b).

Lifecycle:
1. Recovery sweep on startup and once per minute marks stale `running` (`worker_lost`)
   and stale `pending` (`queue_lost`) requests as `failed`.
2. Consumer polls `ai.requests` with manual offset commit.
3. Idempotent conditional UPDATE claims `pending` (or stale `running`) requests atomically.
4. Looks up registered input builder by `kind` -> builds `ProviderRequest`.
5. Runs `provider.generate(...)` bounded by `AI_TIMEOUT_SECONDS`.
6. Locks the request row again in a fresh transaction:
   - If `cancelled`, records usage and creates no suggestion (FR-63).
   - On success, marks `completed` + `completed_at`, records usage, creates pending suggestion.
   - On error, marks `failed` + `completed_at` with safe public `error_code` (FR-62).
7. Commits Kafka offset only after the finalization transaction commits.

Run with: `python -m app.modules.ai_assistant.worker`
"""

from __future__ import annotations

import asyncio
import logging
import signal
import time
import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.core.kafka import (
    ConsumedMessage,
    KafkaClientError,
    KafkaConsumerClient,
    build_kafka_consumer,
)
from app.core.logging import configure_logging
from app.modules.ai_assistant import repository, service
from app.modules.ai_assistant.models import AIRequest, AIRequestKind, AIRequestStatus
from app.modules.ai_assistant.providers import (
    ModelProvider,
    ProviderBadResponse,
    ProviderRateLimited,
    ProviderRequest,
    ProviderResult,
    ProviderTimeout,
    ProviderUnavailable,
    ProviderUnsupportedMedia,
    get_provider,
)
from app.modules.ai_assistant.registry import AIModality

logger = logging.getLogger("app.modules.ai_assistant.worker")

AI_WORKER_GROUP_ID = "ai-worker"


class InputUnavailableError(Exception):
    """Raised by an input builder when required request inputs (e.g. media) cannot be loaded."""


class UnsupportedKindError(Exception):
    """Raised when no input builder is registered for the request's `kind`."""


InputBuilder = Callable[[AIRequest], ProviderRequest]

_input_builders: dict[str, InputBuilder] = {}


def _normalize_kind(kind: AIRequestKind | str) -> str:
    raw = kind.value if isinstance(kind, AIRequestKind) else str(kind)
    return raw.strip().lower()


def register_input_builder(kind: AIRequestKind | str, builder: InputBuilder) -> None:
    """Register an input builder callable for an `AIRequestKind`."""
    _input_builders[_normalize_kind(kind)] = builder


def get_input_builder(kind: AIRequestKind | str) -> InputBuilder | None:
    """Return the registered input builder for `kind`, or None if unregistered."""
    return _input_builders.get(_normalize_kind(kind))


def unregister_input_builder(kind: AIRequestKind | str) -> None:
    """Remove any registered input builder for `kind`."""
    _input_builders.pop(_normalize_kind(kind), None)


def clear_input_builders() -> None:
    """Clear all registered input builders (used in unit tests)."""
    _input_builders.clear()


def register_default_input_builders() -> None:
    """Register the input builders this module ships with (media inference, drafts, edits)."""
    register_input_builder(AIRequestKind.MEDIA_INFERENCE, service.media_inference_input_builder)
    register_input_builder(AIRequestKind.POST_DRAFT, service.post_text_input_builder)
    register_input_builder(AIRequestKind.POST_EDIT, service.post_text_input_builder)


# Register on import so any process that imports the worker can build provider requests.
register_default_input_builders()


def map_error_to_public_code(error: BaseException) -> str:
    """Map internal exceptions to safe public `ai_requests.error_code` values (FR-62)."""
    if isinstance(error, ProviderTimeout | TimeoutError):
        return "timeout"
    if isinstance(error, ProviderRateLimited):
        return "rate_limited"
    if isinstance(error, ProviderUnsupportedMedia):
        return "unsupported_media"
    if isinstance(error, ProviderBadResponse):
        return "invalid_response"
    if isinstance(error, ProviderUnavailable):
        return "provider_unavailable"
    if isinstance(error, InputUnavailableError):
        return "input_unavailable"
    if isinstance(error, UnsupportedKindError):
        return "unsupported_kind"
    return "provider_unavailable"


def _log_transition(
    *,
    request_id: uuid.UUID,
    kind: AIRequestKind | str,
    status: AIRequestStatus | str,
    latency_ms: int | None,
    error_code: str | None = None,
    total_latency_ms: int | None = None,
    modality: str | None = None,
) -> None:
    kind_val = kind.value if isinstance(kind, AIRequestKind) else str(kind)
    status_val = status.value if isinstance(status, AIRequestStatus) else str(status)
    logger.info(
        (
            "ai_request_transition request_id=%s kind=%s modality=%s "
            "status=%s latency_ms=%s total_latency_ms=%s"
        ),
        request_id,
        kind_val,
        modality,
        status_val,
        latency_ms,
        total_latency_ms,
        extra={
            "log_fields": {
                "event": "ai_request_transition",
                "ai_request_id": str(request_id),
                "kind": kind_val,
                "modality": modality,
                "status": status_val,
                "latency_ms": latency_ms,
                "total_latency_ms": total_latency_ms,
                "error_code": error_code,
            }
        },
    )


def _elapsed_ms(start: datetime | None, end: datetime) -> int | None:
    if start is None:
        return None
    start_utc = start if start.tzinfo is not None else start.replace(tzinfo=UTC)
    end_utc = end if end.tzinfo is not None else end.replace(tzinfo=UTC)
    return max(0, int(round((end_utc - start_utc).total_seconds() * 1000)))


@dataclass(frozen=True)
class RecoveryResult:
    """Counts of stale requests marked failed by one recovery sweep."""

    worker_lost: int = 0
    queue_lost: int = 0


def run_recovery_sweep(
    *,
    session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
    settings: Settings | None = None,
    now: datetime | None = None,
) -> RecoveryResult:
    """Fail stale `running` (`worker_lost`) and `pending` (`queue_lost`) requests."""
    cfg = settings or get_settings()
    current_time = now or datetime.now(UTC)
    worker_cutoff = current_time - timedelta(seconds=cfg.AI_WORKER_STALE_SECONDS)
    queue_cutoff = current_time - timedelta(seconds=cfg.AI_QUEUE_STALE_SECONDS)

    with session_factory() as db:
        lost_running = repository.fail_stale_running_requests(
            db, now=current_time, stale_cutoff=worker_cutoff
        )
        lost_pending = repository.fail_stale_pending_requests(
            db, now=current_time, stale_cutoff=queue_cutoff
        )
        db.commit()

    for req_id, kind, started_at in lost_running:
        _log_transition(
            request_id=req_id,
            kind=kind,
            status=AIRequestStatus.FAILED,
            latency_ms=_elapsed_ms(started_at, current_time),
            error_code="worker_lost",
        )
    for req_id, kind, created_at in lost_pending:
        _log_transition(
            request_id=req_id,
            kind=kind,
            status=AIRequestStatus.FAILED,
            latency_ms=_elapsed_ms(created_at, current_time),
            error_code="queue_lost",
        )
    return RecoveryResult(worker_lost=len(lost_running), queue_lost=len(lost_pending))


def _invoke_provider_with_timeout(
    provider: ModelProvider,
    provider_request: ProviderRequest,
    timeout_seconds: float,
) -> ProviderResult:
    async def _run() -> ProviderResult:
        return await asyncio.wait_for(
            provider.generate(provider_request),
            timeout=timeout_seconds,
        )

    return asyncio.run(_run())


def process_request(
    request_id: uuid.UUID,
    *,
    session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
    settings: Settings | None = None,
    provider_factory: Callable[[Settings], ModelProvider] | None = None,
) -> str:
    """Claim, execute, and finalize one AI request. Returns final transition outcome label."""
    cfg = settings or get_settings()
    claim_time = datetime.now(UTC)
    stale_cutoff = claim_time - timedelta(seconds=cfg.AI_WORKER_STALE_SECONDS)

    # 1. Idempotent claim + input build in Transaction 1
    provider_request: ProviderRequest | None = None
    input_error: Exception | None = None
    req_model: str | None = None
    req_modality: AIModality | None = None
    with session_factory() as db:
        row = repository.claim_request(
            db,
            request_id,
            now=claim_time,
            stale_cutoff=stale_cutoff,
        )
        if row is None:
            db.commit()
            return "skipped"

        req_kind = row.kind
        req_created_at = row.created_at
        req_model = row.model
        db.commit()

        _log_transition(
            request_id=request_id,
            kind=req_kind,
            status=AIRequestStatus.RUNNING,
            latency_ms=_elapsed_ms(req_created_at, claim_time),
        )

        builder = get_input_builder(req_kind)
        if builder is None:
            input_error = UnsupportedKindError(
                f"No input builder registered for kind '{req_kind}'."
            )
        else:
            try:
                provider_request = builder(row)
                if provider_request.has_video:
                    req_modality = AIModality.VIDEO
                elif provider_request.media:
                    req_modality = AIModality.IMAGE
                else:
                    req_modality = AIModality.TEXT
            except InputUnavailableError as exc:
                input_error = exc
            except Exception:
                logger.warning(
                    "Unexpected input builder error for request %s",
                    request_id,
                    exc_info=True,
                )
                input_error = InputUnavailableError("Failed to prepare request inputs.")

    req_modality_str = req_modality.value if req_modality is not None else None

    # 2. Execute external provider outside any DB transaction (NFR-13 timeout)
    provider_called = False
    outcome: ProviderResult | BaseException
    latency_ms: int | None = None

    if input_error is not None:
        outcome = input_error
        latency_ms = 0
    else:
        assert provider_request is not None
        provider_called = True
        if provider_factory is not None:
            provider = provider_factory(cfg)
        else:
            provider = get_provider(cfg, model=req_model, modality=req_modality)
        t0 = time.perf_counter()
        try:
            outcome = _invoke_provider_with_timeout(
                provider,
                provider_request,
                cfg.AI_TIMEOUT_SECONDS,
            )
            latency_ms = outcome.latency_ms or max(1, int(round((time.perf_counter() - t0) * 1000)))
        except TimeoutError:
            latency_ms = max(1, int(round((time.perf_counter() - t0) * 1000)))
            outcome = ProviderTimeout("Provider request exceeded configured timeout limit.")
        except Exception as exc:
            latency_ms = max(1, int(round((time.perf_counter() - t0) * 1000)))
            outcome = exc

    # 3. Finish in a fresh transaction: lock row, check cancellation, record usage & persist
    finish_time = datetime.now(UTC)
    final_status = AIRequestStatus.FAILED
    final_error_code: str | None = None

    with session_factory() as db:
        locked = repository.lock_request_for_update(db, request_id)
        if locked is None:
            db.commit()
            return "missing"

        if provider_called:
            service.UsageRecorder(db, cfg).record(request_id, outcome, latency_ms=latency_ms)

        if locked.status == AIRequestStatus.CANCELLED:
            # FR-63: Discard late provider output and preserve cancelled state + usage log.
            if isinstance(outcome, BaseException):
                locked.error_code = map_error_to_public_code(outcome)
            db.commit()
            _log_transition(
                request_id=request_id,
                kind=locked.kind,
                status=AIRequestStatus.CANCELLED,
                latency_ms=latency_ms,
                error_code=locked.error_code,
                total_latency_ms=_elapsed_ms(req_created_at, finish_time),
                modality=req_modality_str,
            )
            return "cancelled"

        if locked.status != AIRequestStatus.RUNNING:
            db.commit()
            return "skipped"

        if isinstance(outcome, ProviderResult):
            locked.status = AIRequestStatus.COMPLETED
            locked.completed_at = finish_time
            locked.error_code = None
            locked.updated_at = finish_time
            repository.create_suggestion(
                db,
                request_id=locked.id,
                content=outcome.text,
            )
            final_status = AIRequestStatus.COMPLETED
            final_error_code = None
        else:
            public_code = map_error_to_public_code(outcome)
            locked.status = AIRequestStatus.FAILED
            locked.completed_at = finish_time
            locked.error_code = public_code
            locked.updated_at = finish_time
            final_status = AIRequestStatus.FAILED
            final_error_code = public_code

        db.commit()

    _log_transition(
        request_id=request_id,
        kind=req_kind,
        status=final_status,
        latency_ms=latency_ms,
        error_code=final_error_code,
        total_latency_ms=_elapsed_ms(req_created_at, finish_time),
        modality=req_modality_str,
    )
    return final_status.value


def process_kafka_message(
    message: ConsumedMessage,
    *,
    session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
    settings: Settings | None = None,
    provider_factory: Callable[[Settings], ModelProvider] | None = None,
) -> str:
    """Decode one Kafka envelope and process the referenced `ai_requests` row."""
    envelope = message.decode_envelope()
    request_id = uuid.UUID(envelope.entity_id)
    return process_request(
        request_id,
        session_factory=session_factory,
        settings=settings,
        provider_factory=provider_factory,
    )


def write_heartbeat(heartbeat_path: Path, *, now: float | None = None) -> None:
    """Update the worker liveness heartbeat file atomically (NFR-21)."""
    ts = now if now is not None else time.time()
    heartbeat_path.parent.mkdir(parents=True, exist_ok=True)
    heartbeat_path.write_text(f"{ts:.3f}\n", encoding="utf-8")


class AIWorker:
    """Long-running Kafka consumer loop with recovery sweeps and heartbeat healthcheck."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
        consumer_factory: Callable[[], KafkaConsumerClient] | None = None,
        provider_factory: Callable[[Settings], ModelProvider] | None = None,
        sweep_interval_seconds: float = 60.0,
        poll_timeout_seconds: float = 1.0,
        reconnect_delay_seconds: float = 2.0,
    ) -> None:
        self.settings = settings or get_settings()
        self.session_factory = session_factory
        self._consumer_factory = consumer_factory or (
            lambda: build_kafka_consumer(
                group_id=AI_WORKER_GROUP_ID,
                topics=[self.settings.AI_REQUEST_TOPIC],
                settings=self.settings,
            )
        )
        self.provider_factory = provider_factory
        self.sweep_interval_seconds = sweep_interval_seconds
        self.poll_timeout_seconds = poll_timeout_seconds
        self.reconnect_delay_seconds = reconnect_delay_seconds
        self.heartbeat_path = Path(self.settings.AI_WORKER_HEARTBEAT_PATH)
        self._stop_requested = False
        self._consumer: KafkaConsumerClient | None = None
        self._last_sweep_monotonic = 0.0

    def request_stop(self) -> None:
        """Signal the worker loop to exit cleanly after the current iteration."""
        self._stop_requested = True

    def _ensure_consumer(self) -> KafkaConsumerClient:
        if self._consumer is None:
            self._consumer = self._consumer_factory()
        return self._consumer

    def _reset_consumer(self) -> None:
        if self._consumer is not None:
            self._consumer.close()
            self._consumer = None

    def _maybe_run_sweep(self, *, force: bool = False) -> None:
        now_mono = time.monotonic()
        if force or (now_mono - self._last_sweep_monotonic) >= self.sweep_interval_seconds:
            try:
                run_recovery_sweep(
                    session_factory=self.session_factory,
                    settings=self.settings,
                )
            except Exception:
                logger.warning("Recovery sweep failed; continuing worker loop.", exc_info=True)
            finally:
                self._last_sweep_monotonic = now_mono

    def run_once(self) -> str | None:
        """Execute one heartbeat, optional sweep, and single poll/process/commit cycle."""
        write_heartbeat(self.heartbeat_path)
        self._maybe_run_sweep()

        try:
            consumer = self._ensure_consumer()
            msg = consumer.poll(timeout_seconds=self.poll_timeout_seconds)
        except KafkaClientError:
            logger.warning(
                "Kafka unavailable while polling topic '%s'; reconnecting.",
                self.settings.AI_REQUEST_TOPIC,
                exc_info=True,
            )
            self._reset_consumer()
            time.sleep(self.reconnect_delay_seconds)
            return "kafka_error"
        except Exception:
            logger.exception("Unexpected error polling Kafka; reconnecting.")
            self._reset_consumer()
            time.sleep(self.reconnect_delay_seconds)
            return "kafka_error"

        if msg is None:
            return None

        try:
            outcome = process_kafka_message(
                msg,
                session_factory=self.session_factory,
                settings=self.settings,
                provider_factory=self.provider_factory,
            )
        except ValueError:
            logger.warning(
                "Discarding malformed Kafka message on %s[%s]@%s",
                msg.topic,
                msg.partition,
                msg.offset,
                exc_info=True,
            )
            consumer.commit(msg, asynchronous=False)
            return "malformed"
        except Exception:
            logger.exception(
                "Unhandled error processing Kafka message on %s[%s]@%s; leaving uncommitted.",
                msg.topic,
                msg.partition,
                msg.offset,
            )
            return "error"

        try:
            consumer.commit(msg, asynchronous=False)
        except KafkaClientError:
            logger.warning("Failed to commit Kafka offset after processing.", exc_info=True)
        return outcome

    def run_forever(self) -> None:
        """Run startup recovery sweep and process requests until stop is requested."""
        write_heartbeat(self.heartbeat_path)
        self._maybe_run_sweep(force=True)
        try:
            while not self._stop_requested:
                self.run_once()
        finally:
            self._reset_consumer()


def main() -> int:
    """CLI entrypoint for `python -m app.modules.ai_assistant.worker`."""
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    worker = AIWorker(settings=settings)

    def _handle_signal(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received; stopping AI worker.")
        worker.request_stop()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    logger.info(
        "Starting AI worker on topic '%s' (bootstrap='%s').",
        settings.AI_REQUEST_TOPIC,
        settings.KAFKA_BOOTSTRAP_SERVERS,
    )
    worker.run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
