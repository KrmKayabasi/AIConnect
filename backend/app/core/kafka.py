"""Shared synchronous Apache Kafka client built on confluent-kafka (TC-08, WBS-10.2b, WBS-9.1).

Provides:
- Design Spec event envelope (`EventEnvelope`, `build_event_envelope`)
- Idempotent, acks=all producer with delivery timeout (`KafkaProducerClient`)
- Manual-offset-commit consumer helper (`KafkaConsumerClient`)
- Topic administration helper (`ensure_topic`) for integration tests and tooling
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, Field

from app.core.config import Settings, get_settings

try:
    from confluent_kafka import Consumer, KafkaError, KafkaException, Producer, TopicPartition
    from confluent_kafka.admin import AdminClient, NewTopic
except ImportError:  # pragma: no cover - allows non-Kafka modules/tests before image rebuild
    Consumer = None  # type: ignore[assignment,misc]
    KafkaError = None  # type: ignore[assignment,misc]
    KafkaException = Exception  # type: ignore[assignment,misc]
    Producer = None  # type: ignore[assignment,misc]
    TopicPartition = None  # type: ignore[assignment,misc]
    AdminClient = None  # type: ignore[assignment,misc]
    NewTopic = None  # type: ignore[assignment,misc]

logger = logging.getLogger("app.core.kafka")


class KafkaClientError(Exception):
    """Base exception raised for Kafka client failures."""


class KafkaPublishError(KafkaClientError):
    """Raised when publishing a message to Kafka fails or exceeds its delivery timeout."""


class KafkaConsumeError(KafkaClientError):
    """Raised when polling from or committing offsets to Kafka fails."""


class EventEnvelope(BaseModel):
    """Standard event envelope shared across AI and content Kafka topics."""

    event_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    type: str
    version: int = 1
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    entity_type: str
    entity_id: str


def build_event_envelope(
    *,
    event_type: str,
    entity_type: str,
    entity_id: uuid.UUID | str,
    version: int = 1,
    event_id: uuid.UUID | None = None,
    occurred_at: datetime | None = None,
) -> EventEnvelope:
    """Create a validated Design Spec event envelope with no sensitive payload fields."""
    return EventEnvelope(
        event_id=event_id or uuid.uuid4(),
        type=event_type,
        version=version,
        occurred_at=occurred_at or datetime.now(UTC),
        entity_type=entity_type,
        entity_id=str(entity_id),
    )


@dataclass(frozen=True)
class ConsumedMessage:
    """Normalized wrapper around a single polled Kafka message."""

    topic: str
    partition: int
    offset: int
    key: str | None
    value: bytes
    raw: Any

    def decode_envelope(self) -> EventEnvelope:
        """Deserialize and validate the JSON value as an `EventEnvelope`."""
        return EventEnvelope.model_validate_json(self.value.decode("utf-8"))


def _require_confluent_symbol(symbol: Any, name: str) -> Any:
    if symbol is None:
        msg = (
            f"confluent-kafka ({name}) is not installed. "
            "Rebuild the backend image or install backend/requirements.txt."
        )
        raise RuntimeError(msg)
    return symbol


def _is_partition_eof(err: Any) -> bool:
    code_fn = getattr(err, "code", None)
    if callable(code_fn) and KafkaError is not None:
        return bool(code_fn() == KafkaError._PARTITION_EOF)
    return False


class KafkaProducerClient:
    """Synchronous Kafka producer with `acks=all`, idempotence enabled, and delivery timeout."""

    def __init__(
        self,
        *,
        bootstrap_servers: str,
        publish_timeout_seconds: float = 5.0,
        producer_factory: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        if publish_timeout_seconds <= 0:
            msg = "publish_timeout_seconds must be positive."
            raise ValueError(msg)
        self.bootstrap_servers = bootstrap_servers
        self.publish_timeout_seconds = publish_timeout_seconds
        timeout_ms = max(1, int(round(publish_timeout_seconds * 1000)))
        config: dict[str, Any] = {
            "bootstrap.servers": bootstrap_servers,
            "acks": "all",
            "enable.idempotence": True,
            "delivery.timeout.ms": timeout_ms,
        }
        if timeout_ms >= 1000:
            config["request.timeout.ms"] = min(timeout_ms, 30_000)
        self.config = config
        factory = producer_factory or _require_confluent_symbol(Producer, "Producer")
        self._producer = factory(dict(config))

    def publish(
        self,
        topic: str,
        *,
        key: str | bytes,
        value: EventEnvelope | str | bytes,
        timeout_seconds: float | None = None,
    ) -> None:
        """Publish one message and block until broker confirmation or delivery timeout."""
        effective_timeout = (
            timeout_seconds if timeout_seconds is not None else self.publish_timeout_seconds
        )
        key_bytes = key.encode("utf-8") if isinstance(key, str) else key
        if isinstance(value, EventEnvelope):
            value_bytes = value.model_dump_json().encode("utf-8")
        elif isinstance(value, str):
            value_bytes = value.encode("utf-8")
        else:
            value_bytes = value

        delivery_state: dict[str, Any] = {"delivered": False, "error": None}

        def _on_delivery(err: Any, _msg: Any) -> None:
            delivery_state["error"] = err
            delivery_state["delivered"] = err is None

        try:
            try:
                self._producer.produce(
                    topic,
                    key=key_bytes,
                    value=value_bytes,
                    on_delivery=_on_delivery,
                )
            except BufferError:
                self._producer.poll(0.2)
                self._producer.produce(
                    topic,
                    key=key_bytes,
                    value=value_bytes,
                    on_delivery=_on_delivery,
                )
            remaining = self._producer.flush(timeout=effective_timeout)
        except Exception as exc:
            raise KafkaPublishError(f"Failed to publish to Kafka topic '{topic}': {exc}") from exc

        if delivery_state["error"] is not None:
            raise KafkaPublishError(
                f"Kafka broker rejected message on topic '{topic}': {delivery_state['error']}"
            )
        if remaining > 0 or not delivery_state["delivered"]:
            raise KafkaPublishError(
                f"Timed out after {effective_timeout:.2f}s waiting for Kafka ack on '{topic}'."
            )

    def purge(self) -> None:
        """Discard any queued or in-flight messages on the underlying producer."""
        purge_fn = getattr(self._producer, "purge", None)
        if not callable(purge_fn):
            return
        try:
            purge_fn()
        except Exception:
            logger.warning("Error while purging Kafka producer.", exc_info=True)

    def close(self) -> None:
        """Flush any buffered messages before releasing the producer."""
        try:
            self._producer.flush(timeout=self.publish_timeout_seconds)
        except Exception:
            logger.warning("Error while flushing Kafka producer on close.", exc_info=True)


class KafkaConsumerClient:
    """Synchronous Kafka consumer with manual offset commits."""

    def __init__(
        self,
        *,
        bootstrap_servers: str,
        group_id: str,
        topics: Sequence[str] | None = None,
        auto_offset_reset: str = "earliest",
        consumer_factory: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        self.bootstrap_servers = bootstrap_servers
        self.group_id = group_id
        config: dict[str, Any] = {
            "bootstrap.servers": bootstrap_servers,
            "group.id": group_id,
            "enable.auto.commit": False,
            "auto.offset.reset": auto_offset_reset,
        }
        self.config = config
        factory = consumer_factory or _require_confluent_symbol(Consumer, "Consumer")
        self._consumer = factory(dict(config))
        if topics:
            self.subscribe(topics)

    def subscribe(self, topics: Sequence[str]) -> None:
        """Subscribe the consumer to the given Kafka topics."""
        try:
            self._consumer.subscribe(list(topics))
        except Exception as exc:
            raise KafkaConsumeError(f"Failed to subscribe to Kafka topics {list(topics)}") from exc

    def poll(self, timeout_seconds: float = 1.0) -> ConsumedMessage | None:
        """Poll for one Kafka message; returns None on timeout or partition EOF."""
        try:
            raw = self._consumer.poll(timeout=timeout_seconds)
        except Exception as exc:
            raise KafkaConsumeError(f"Kafka poll failed: {exc}") from exc

        if raw is None:
            return None

        err = raw.error()
        if err is not None:
            if _is_partition_eof(err):
                return None
            raise KafkaConsumeError(f"Kafka consumer error: {err}")

        raw_key = raw.key()
        key = raw_key.decode("utf-8") if isinstance(raw_key, bytes) else raw_key
        raw_val = raw.value() or b""
        value = raw_val.encode("utf-8") if isinstance(raw_val, str) else raw_val
        return ConsumedMessage(
            topic=str(raw.topic()),
            partition=int(raw.partition()),
            offset=int(raw.offset()),
            key=key,
            value=value,
            raw=raw,
        )

    def commit(
        self,
        message: ConsumedMessage | None = None,
        *,
        asynchronous: bool = False,
    ) -> None:
        """Manually commit the processed message's offset (or current assignment)."""
        try:
            if message is not None:
                self._consumer.commit(message=message.raw, asynchronous=asynchronous)
            else:
                self._consumer.commit(asynchronous=asynchronous)
        except Exception as exc:
            raise KafkaConsumeError(f"Kafka offset commit failed: {exc}") from exc

    def seek(self, message: ConsumedMessage) -> None:
        """Rewind the message's partition so the next poll returns the same message again.

        A consumer that leaves a message uncommitted and polls on would skip it; seeking back
        retries it while the poll loop keeps the consumer in its group.
        """
        partition_cls = _require_confluent_symbol(TopicPartition, "TopicPartition")
        try:
            self._consumer.seek(partition_cls(message.topic, message.partition, message.offset))
        except Exception as exc:
            raise KafkaConsumeError(
                f"Kafka seek to {message.topic}[{message.partition}]@{message.offset} failed: {exc}"
            ) from exc

    def close(self) -> None:
        """Leave the consumer group cleanly and close sockets."""
        try:
            self._consumer.close()
        except Exception:
            logger.warning("Error while closing Kafka consumer.", exc_info=True)


def ensure_topic(
    *,
    bootstrap_servers: str,
    topic: str,
    num_partitions: int = 3,
    replication_factor: int = 1,
    timeout_seconds: float = 10.0,
) -> None:
    """Create `topic` if it does not already exist on the broker."""
    admin_cls = _require_confluent_symbol(AdminClient, "AdminClient")
    new_topic_cls = _require_confluent_symbol(NewTopic, "NewTopic")
    admin = admin_cls({"bootstrap.servers": bootstrap_servers})
    metadata = admin.list_topics(timeout=timeout_seconds)
    if topic in metadata.topics:
        return
    futures = admin.create_topics(
        [
            new_topic_cls(
                topic,
                num_partitions=num_partitions,
                replication_factor=replication_factor,
            )
        ]
    )
    future = futures.get(topic)
    if future is not None:
        try:
            future.result(timeout=timeout_seconds)
        except KafkaException as exc:
            if "TOPIC_ALREADY_EXISTS" not in str(exc):
                raise


def build_kafka_producer(settings: Settings | None = None) -> KafkaProducerClient:
    """Build a `KafkaProducerClient` configured from application settings."""
    cfg = settings or get_settings()
    return KafkaProducerClient(
        bootstrap_servers=cfg.KAFKA_BOOTSTRAP_SERVERS,
        publish_timeout_seconds=cfg.KAFKA_PUBLISH_TIMEOUT_SECONDS,
    )


def build_kafka_consumer(
    *,
    group_id: str,
    topics: Sequence[str],
    auto_offset_reset: str = "earliest",
    settings: Settings | None = None,
) -> KafkaConsumerClient:
    """Build a `KafkaConsumerClient` configured from application settings."""
    cfg = settings or get_settings()
    return KafkaConsumerClient(
        bootstrap_servers=cfg.KAFKA_BOOTSTRAP_SERVERS,
        group_id=group_id,
        topics=topics,
        auto_offset_reset=auto_offset_reset,
    )
