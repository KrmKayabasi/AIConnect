"""Transactional outbox relay publishing `event_outbox` rows to Kafka (FR-53, NFR-12, NFR-22).

Lifecycle:
1. Queries unpublished rows in `id` order using `SELECT ... FOR UPDATE SKIP LOCKED`.
2. Publishes each row synchronously with `KafkaProducerClient` (waiting for broker delivery ack).
3. Deletes each published row after its delivery report.
4. On publish failure, stops the batch to preserve `id` ordering, increments `attempts`,
   records `last_error`, commits those updates, resets the producer, and backs off
   exponentially so nothing is lost while Kafka is down.

Run with: `python -m app.core.outbox_relay`
"""

from __future__ import annotations

import logging
import signal
import time
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.core.kafka import (
    EventEnvelope,
    KafkaProducerClient,
    build_kafka_producer,
)
from app.core.logging import configure_logging
from app.core.outbox import EventOutbox

logger = logging.getLogger("app.core.outbox_relay")

_MAX_LAST_ERROR_LENGTH = 2000
_HEARTBEAT_SLEEP_STEP_SECONDS = 1.0


def write_heartbeat(heartbeat_path: Path, *, now: float | None = None) -> None:
    """Update the relay liveness heartbeat file atomically (NFR-21)."""
    ts = now if now is not None else time.time()
    heartbeat_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = heartbeat_path.with_suffix(f"{heartbeat_path.suffix}.tmp")
    tmp_path.write_text(f"{ts:.3f}\n", encoding="utf-8")
    tmp_path.replace(heartbeat_path)


def compute_backoff_seconds(
    consecutive_failures: int,
    *,
    base_seconds: float,
    max_seconds: float,
) -> float:
    """Compute bounded exponential backoff duration after `consecutive_failures`."""
    exponent = max(0, consecutive_failures - 1)
    return min(max_seconds, base_seconds * (2**exponent))


@dataclass(frozen=True)
class RelayBatchResult:
    """Outcome of draining up to `batch_size` rows from `event_outbox`."""

    published: int = 0
    failed: bool = False
    error: str | None = None


def relay_batch(
    *,
    session_factory: Callable[[], AbstractContextManager[Session]],
    producer: KafkaProducerClient,
    batch_size: int = 100,
    publish_timeout_seconds: float | None = None,
    on_progress: Callable[[], None] | None = None,
) -> RelayBatchResult:
    """Lock, publish in `id` order, and delete up to `batch_size` outbox rows."""
    published = 0
    with session_factory() as db:
        stmt = (
            select(EventOutbox)
            .order_by(EventOutbox.id.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
        rows = list(db.scalars(stmt).all())
        if not rows:
            db.commit()
            return RelayBatchResult(published=0, failed=False)

        for row in rows:
            try:
                envelope = EventEnvelope.model_validate(row.envelope)
            except (ValidationError, ValueError):
                logger.error(
                    "Discarding malformed outbox envelope for id=%s topic=%s key=%s.",
                    row.id,
                    row.topic,
                    row.key,
                    exc_info=True,
                )
                db.delete(row)
                if on_progress is not None:
                    on_progress()
                continue

            try:
                producer.publish(
                    row.topic,
                    key=row.key,
                    value=envelope,
                    timeout_seconds=publish_timeout_seconds,
                )
            except Exception as exc:
                err_msg = (str(exc) or exc.__class__.__name__)[:_MAX_LAST_ERROR_LENGTH]
                row.attempts = (row.attempts or 0) + 1
                row.last_error = err_msg
                db.commit()
                logger.warning(
                    "Outbox publish failed for id=%s topic=%s attempts=%s; backing off.",
                    row.id,
                    row.topic,
                    row.attempts,
                    exc_info=True,
                )
                return RelayBatchResult(published=published, failed=True, error=err_msg)

            db.delete(row)
            published += 1
            if on_progress is not None:
                on_progress()

        db.commit()
    return RelayBatchResult(published=published, failed=False)


class OutboxRelay:
    """Long-running transactional outbox relay with exponential backoff and heartbeat."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
        producer_factory: Callable[[], KafkaProducerClient] | None = None,
        batch_size: int | None = None,
        poll_interval_seconds: float | None = None,
        max_backoff_seconds: float | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.settings = settings or get_settings()
        self.session_factory = session_factory
        self._producer_factory = producer_factory or (lambda: build_kafka_producer(self.settings))
        self.batch_size = (
            batch_size if batch_size is not None else self.settings.OUTBOX_RELAY_BATCH_SIZE
        )
        self.poll_interval_seconds = (
            poll_interval_seconds
            if poll_interval_seconds is not None
            else self.settings.OUTBOX_RELAY_POLL_INTERVAL_SECONDS
        )
        self.max_backoff_seconds = (
            max_backoff_seconds
            if max_backoff_seconds is not None
            else self.settings.OUTBOX_RELAY_MAX_BACKOFF_SECONDS
        )
        self.heartbeat_path = Path(self.settings.OUTBOX_RELAY_HEARTBEAT_PATH)
        self._sleep_fn = sleep_fn
        self._producer: KafkaProducerClient | None = None
        self._stop_requested = False
        self._consecutive_failures = 0

    @property
    def consecutive_failures(self) -> int:
        """Current consecutive failure count driving exponential backoff."""
        return self._consecutive_failures

    def request_stop(self) -> None:
        """Signal the relay loop to exit cleanly after the current iteration."""
        self._stop_requested = True

    def _ensure_producer(self) -> KafkaProducerClient:
        if self._producer is None:
            self._producer = self._producer_factory()
        return self._producer

    def _reset_producer(self, *, purge: bool = False) -> None:
        if self._producer is None:
            return
        producer = self._producer
        self._producer = None
        if purge:
            producer.purge()
            return
        producer.close()

    def _sleep_with_heartbeat(self, duration_seconds: float) -> None:
        remaining = max(0.0, duration_seconds)
        if remaining <= 0.0:
            return
        while remaining > 0.0 and not self._stop_requested:
            step = min(remaining, _HEARTBEAT_SLEEP_STEP_SECONDS)
            self._sleep_fn(step)
            remaining -= step
            if remaining > 0.0 and not self._stop_requested:
                write_heartbeat(self.heartbeat_path)

    def run_once(self) -> RelayBatchResult:
        """Execute one heartbeat, outbox batch drain, and backoff on error."""
        write_heartbeat(self.heartbeat_path)

        try:
            producer = self._ensure_producer()
            result = relay_batch(
                session_factory=self.session_factory,
                producer=producer,
                batch_size=self.batch_size,
                publish_timeout_seconds=self.settings.KAFKA_PUBLISH_TIMEOUT_SECONDS,
                on_progress=lambda: write_heartbeat(self.heartbeat_path),
            )
        except SQLAlchemyError as exc:
            err_msg = (str(exc) or exc.__class__.__name__)[:_MAX_LAST_ERROR_LENGTH]
            logger.warning("Database error while polling event_outbox; backing off.", exc_info=True)
            result = RelayBatchResult(published=0, failed=True, error=err_msg)
        except Exception as exc:
            err_msg = (str(exc) or exc.__class__.__name__)[:_MAX_LAST_ERROR_LENGTH]
            logger.exception("Unexpected error initializing producer or polling outbox.")
            result = RelayBatchResult(published=0, failed=True, error=err_msg)

        if result.failed:
            self._consecutive_failures += 1
            self._reset_producer(purge=True)
            backoff = compute_backoff_seconds(
                self._consecutive_failures,
                base_seconds=self.poll_interval_seconds,
                max_seconds=self.max_backoff_seconds,
            )
            self._sleep_with_heartbeat(backoff)
            return result

        self._consecutive_failures = 0
        return result

    def run_forever(self) -> None:
        """Continuously drain `event_outbox` until `request_stop()` is called."""
        write_heartbeat(self.heartbeat_path)
        try:
            while not self._stop_requested:
                result = self.run_once()
                if not result.failed and result.published < self.batch_size:
                    self._sleep_with_heartbeat(self.poll_interval_seconds)
        finally:
            self._reset_producer(purge=False)


def main() -> int:
    """CLI entrypoint for `python -m app.core.outbox_relay`."""
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    relay = OutboxRelay(settings=settings)

    def _handle_signal(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received; stopping outbox event relay.")
        relay.request_stop()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    logger.info(
        "Starting outbox event relay (bootstrap='%s', topic='%s').",
        settings.KAFKA_BOOTSTRAP_SERVERS,
        settings.CONTENT_EVENTS_TOPIC,
    )
    relay.run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
