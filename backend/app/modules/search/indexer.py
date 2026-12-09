"""Search indexer consuming `content.events` into Elasticsearch (FR-53, NFR-12, NFR-24).

Lifecycle:
1. Creates the missing indices with their mappings, retrying until Elasticsearch answers.
2. Polls `content.events` with manual offset commits (consumer group `search-indexer`).
3. Applies each event with `service.apply_event`, which reads the entity's current state.
4. Commits the offset only after Elasticsearch confirmed the write.
5. On a failure it does not commit: it seeks back to the same message and retries it with
   exponential backoff. An outage of Elasticsearch or the database is retried without
   limit, so no event is lost. Any other failure is retried `SEARCH_INDEXER_MAX_ATTEMPTS`
   times; then the message is logged with its `event_id` and skipped, so one bad event does
   not block its partition. `make search-reindex` repairs what was skipped.

Run with: `python -m app.modules.search.indexer`
"""

from __future__ import annotations

import logging
import signal
import time
from collections.abc import Callable
from contextlib import AbstractContextManager
from pathlib import Path
from typing import Any

from elastic_transport import ConnectionError as ESConnectionError
from elastic_transport import ConnectionTimeout as ESConnectionTimeout
from elasticsearch import ApiError
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.core.kafka import (
    ConsumedMessage,
    EventEnvelope,
    KafkaConsumerClient,
    build_kafka_consumer,
)
from app.core.logging import configure_logging
from app.core.outbox_relay import compute_backoff_seconds, write_heartbeat

from . import service
from .repository import SearchRepository, build_client, quiet_client_logs

logger = logging.getLogger("app.modules.search.indexer")

SEARCH_INDEXER_GROUP_ID = "search-indexer"

# Elasticsearch answers that mean "try again later", not "this request is wrong".
_TRANSIENT_STATUSES = frozenset({408, 429, 502, 503, 504})
_HEARTBEAT_SLEEP_STEP_SECONDS = 1.0

IndexerOutcome = str


def is_outage(error: BaseException) -> bool:
    """True when Elasticsearch or PostgreSQL is unreachable or overloaded.

    Such a failure says nothing about the event, so it never counts towards the attempts
    after which an event is skipped.
    """
    if isinstance(error, ESConnectionError | ESConnectionTimeout):
        return True
    if isinstance(error, ApiError):
        return error.meta.status in _TRANSIENT_STATUSES
    if isinstance(error, OperationalError | InterfaceError):
        return True
    return isinstance(error, DBAPIError) and error.connection_invalidated


def _message_position(message: ConsumedMessage) -> tuple[str, int, int]:
    return (message.topic, message.partition, message.offset)


class SearchIndexer:
    """Long-running `content.events` consumer with retries, backoff and a heartbeat file."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory: Callable[[], AbstractContextManager[Session]] = SessionLocal,
        consumer_factory: Callable[[], KafkaConsumerClient] | None = None,
        repository_factory: Callable[[], SearchRepository] | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        poll_timeout_seconds: float = 1.0,
    ) -> None:
        self.settings = settings or get_settings()
        self.session_factory = session_factory
        self._consumer_factory = consumer_factory or (
            lambda: build_kafka_consumer(
                group_id=SEARCH_INDEXER_GROUP_ID,
                topics=[self.settings.CONTENT_EVENTS_TOPIC],
                settings=self.settings,
            )
        )
        self._repository_factory = repository_factory or (
            lambda: SearchRepository(
                build_client(self.settings), prefix=self.settings.SEARCH_INDEX_PREFIX
            )
        )
        self.max_attempts = self.settings.SEARCH_INDEXER_MAX_ATTEMPTS
        self.heartbeat_path = Path(self.settings.SEARCH_INDEXER_HEARTBEAT_PATH)
        self.poll_timeout_seconds = poll_timeout_seconds
        self._sleep_fn = sleep_fn
        self._consumer: KafkaConsumerClient | None = None
        self._repository: SearchRepository | None = None
        self._stop_requested = False
        # Failed attempts of a message that is not an outage, by (topic, partition, offset).
        self._attempts: dict[tuple[str, int, int], int] = {}
        self._outage_failures = 0

    # --- Lifecycle -----------------------------------------------------------------------

    def request_stop(self) -> None:
        """Signal the loop to exit cleanly after the current iteration."""
        self._stop_requested = True

    @property
    def repository(self) -> SearchRepository:
        if self._repository is None:
            self._repository = self._repository_factory()
        return self._repository

    def _ensure_consumer(self) -> KafkaConsumerClient:
        if self._consumer is None:
            self._consumer = self._consumer_factory()
        return self._consumer

    def _reset_consumer(self) -> None:
        """Close the consumer; the next one resumes at the last committed offset."""
        self._attempts.clear()
        if self._consumer is not None:
            consumer = self._consumer
            self._consumer = None
            consumer.close()

    def _backoff(self, failures: int) -> float:
        return compute_backoff_seconds(
            failures,
            base_seconds=self.settings.SEARCH_INDEXER_RETRY_BASE_SECONDS,
            max_seconds=self.settings.SEARCH_INDEXER_MAX_BACKOFF_SECONDS,
        )

    def _sleep_with_heartbeat(self, duration_seconds: float) -> None:
        remaining = max(0.0, duration_seconds)
        while remaining > 0.0 and not self._stop_requested:
            step = min(remaining, _HEARTBEAT_SLEEP_STEP_SECONDS)
            self._sleep_fn(step)
            remaining -= step
            write_heartbeat(self.heartbeat_path)

    def prepare_indices(self) -> bool:
        """Create the missing indices, retrying with backoff until Elasticsearch answers.

        Returns False only when a stop was requested first.
        """
        failures = 0
        while not self._stop_requested:
            write_heartbeat(self.heartbeat_path)
            try:
                created = self.repository.ensure_indices()
            except Exception:
                failures += 1
                delay = self._backoff(failures)
                logger.warning(
                    "Could not prepare the search indices; retrying in %.1fs.",
                    delay,
                    exc_info=True,
                )
                self._sleep_with_heartbeat(delay)
                continue
            if created:
                logger.info("Created search indices: %s.", ", ".join(created))
            return True
        return False

    # --- One message ---------------------------------------------------------------------

    def _commit(self, consumer: KafkaConsumerClient, message: ConsumedMessage) -> None:
        try:
            consumer.commit(message, asynchronous=False)
        except Exception:
            # The message is delivered again and applied again, which changes nothing.
            logger.warning(
                "Failed to commit %s[%s]@%s; it will be applied again.",
                message.topic,
                message.partition,
                message.offset,
                exc_info=True,
            )

    def _rewind(self, consumer: KafkaConsumerClient, message: ConsumedMessage) -> None:
        try:
            consumer.seek(message)
        except Exception:
            logger.warning(
                "Seek back to %s[%s]@%s failed; reconnecting at the committed offset.",
                message.topic,
                message.partition,
                message.offset,
                exc_info=True,
            )
            self._reset_consumer()

    def _apply(self, envelope: EventEnvelope) -> service.IndexOutcome:
        with self.session_factory() as db:
            return service.apply_event(db, self.repository, envelope)

    def _handle_failure(
        self,
        consumer: KafkaConsumerClient,
        message: ConsumedMessage,
        envelope: EventEnvelope,
        error: Exception,
    ) -> IndexerOutcome:
        position = _message_position(message)
        if is_outage(error):
            self._outage_failures += 1
            delay = self._backoff(self._outage_failures)
            logger.warning(
                "Search index or database unavailable for event_id=%s type=%s; "
                "retrying in %.1fs (not counted as an attempt).",
                envelope.event_id,
                envelope.type,
                delay,
                exc_info=error,
            )
            self._rewind(consumer, message)
            self._sleep_with_heartbeat(delay)
            return "retry"

        attempts = self._attempts.get(position, 0) + 1
        if attempts >= self.max_attempts:
            self._attempts.pop(position, None)
            logger.error(
                "Skipping event_id=%s type=%s entity_id=%s at %s[%s]@%s after %s failed "
                "attempts; run `make search-reindex` to repair the index.",
                envelope.event_id,
                envelope.type,
                envelope.entity_id,
                message.topic,
                message.partition,
                message.offset,
                attempts,
                exc_info=error,
                extra={
                    "log_fields": {
                        "event": "search_event_skipped",
                        "event_id": str(envelope.event_id),
                        "event_type": envelope.type,
                        "entity_id": envelope.entity_id,
                        "attempts": attempts,
                    }
                },
            )
            self._commit(consumer, message)
            return "skipped"

        self._attempts[position] = attempts
        delay = self._backoff(attempts)
        logger.warning(
            "Indexing event_id=%s type=%s failed (attempt %s of %s); retrying in %.1fs.",
            envelope.event_id,
            envelope.type,
            attempts,
            self.max_attempts,
            delay,
            exc_info=error,
        )
        self._rewind(consumer, message)
        self._sleep_with_heartbeat(delay)
        return "retry"

    def handle_message(
        self, consumer: KafkaConsumerClient, message: ConsumedMessage
    ) -> IndexerOutcome:
        """Apply one message; commit it on success, rewind it for a retry on failure."""
        try:
            envelope = message.decode_envelope()
        except (ValidationError, ValueError, UnicodeDecodeError):
            logger.warning(
                "Discarding malformed message on %s[%s]@%s.",
                message.topic,
                message.partition,
                message.offset,
                exc_info=True,
            )
            self._commit(consumer, message)
            return "malformed"

        try:
            outcome = self._apply(envelope)
        except service.InvalidEventError:
            logger.warning("Discarding invalid event_id=%s.", envelope.event_id, exc_info=True)
            self._commit(consumer, message)
            return "malformed"
        except Exception as error:
            return self._handle_failure(consumer, message, envelope, error)

        self._attempts.pop(_message_position(message), None)
        self._outage_failures = 0
        self._commit(consumer, message)
        logger.debug(
            "Applied event_id=%s type=%s entity_id=%s: %s.",
            envelope.event_id,
            envelope.type,
            envelope.entity_id,
            outcome,
        )
        return outcome

    # --- Loop ----------------------------------------------------------------------------

    def run_once(self) -> IndexerOutcome | None:
        """One heartbeat and one poll; returns what happened to the polled message."""
        write_heartbeat(self.heartbeat_path)
        try:
            consumer = self._ensure_consumer()
            message = consumer.poll(timeout_seconds=self.poll_timeout_seconds)
        except Exception:
            self._outage_failures += 1
            delay = self._backoff(self._outage_failures)
            logger.warning(
                "Kafka unavailable while polling '%s'; reconnecting in %.1fs.",
                self.settings.CONTENT_EVENTS_TOPIC,
                delay,
                exc_info=True,
            )
            self._reset_consumer()
            self._sleep_with_heartbeat(delay)
            return "kafka_error"
        if message is None:
            return None
        return self.handle_message(consumer, message)

    def run_forever(self) -> None:
        """Prepare the indices, then index events until a stop is requested."""
        write_heartbeat(self.heartbeat_path)
        try:
            if not self.prepare_indices():
                return
            while not self._stop_requested:
                self.run_once()
        finally:
            self._reset_consumer()


def main() -> int:
    """CLI entrypoint for `python -m app.modules.search.indexer`."""
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    quiet_client_logs()
    indexer = SearchIndexer(settings=settings)

    def _handle_signal(_signum: int, _frame: Any) -> None:
        logger.info("Shutdown signal received; stopping the search indexer.")
        indexer.request_stop()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    logger.info(
        "Starting the search indexer on '%s' (bootstrap='%s', elasticsearch='%s', prefix='%s').",
        settings.CONTENT_EVENTS_TOPIC,
        settings.KAFKA_BOOTSTRAP_SERVERS,
        settings.ELASTICSEARCH_URL,
        settings.SEARCH_INDEX_PREFIX,
    )
    indexer.run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
