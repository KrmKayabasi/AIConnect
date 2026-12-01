"""Kafka request queue producer and in-memory test double for AI requests (WBS-10.2b).

Messages contain only the Design Spec event envelope referencing `request_id` (`ai_requests.id`);
prompts, text, and media never enter Kafka (NFR-28).
"""

from __future__ import annotations

import uuid
from typing import Protocol

from app.core.config import Settings, get_settings
from app.core.errors import ServiceUnavailableError
from app.core.kafka import (
    EventEnvelope,
    KafkaClientError,
    KafkaProducerClient,
    build_event_envelope,
    build_kafka_producer,
)

AI_REQUEST_CREATED_EVENT_TYPE = "ai_request.created"
AI_REQUEST_ENTITY_TYPE = "ai_request"


class QueueUnavailableError(ServiceUnavailableError):
    """Raised when publishing an AI request event to Kafka fails or times out (NFR-22)."""

    def __init__(self, detail: str = "AI request queue is unavailable. Try again later.") -> None:
        super().__init__(detail)


class AIRequestQueue(Protocol):
    """Queue interface consumed by WBS-10.2a admission and unit test fakes."""

    def enqueue(self, request_id: uuid.UUID) -> EventEnvelope:
        """Publish an `ai_request.created` event for `request_id`."""


def build_ai_request_envelope(request_id: uuid.UUID) -> EventEnvelope:
    """Build the Design Spec event envelope for an AI request (no prompt/media payload)."""
    return build_event_envelope(
        event_type=AI_REQUEST_CREATED_EVENT_TYPE,
        entity_type=AI_REQUEST_ENTITY_TYPE,
        entity_id=request_id,
        version=1,
    )


class KafkaAIRequestQueue:
    """Kafka-backed AI request queue waiting for broker confirmation on publish."""

    def __init__(
        self,
        *,
        producer: KafkaProducerClient | None = None,
        settings: Settings | None = None,
        topic: str | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.topic = topic or self.settings.AI_REQUEST_TOPIC
        self._owns_producer = producer is None
        self._producer = producer or build_kafka_producer(self.settings)

    def enqueue(self, request_id: uuid.UUID) -> EventEnvelope:
        """Publish `ai_request.created` keyed by `request_id` and await broker ack."""
        envelope = build_ai_request_envelope(request_id)
        try:
            self._producer.publish(
                self.topic,
                key=str(request_id),
                value=envelope,
                timeout_seconds=self.settings.KAFKA_PUBLISH_TIMEOUT_SECONDS,
            )
        except KafkaClientError as exc:
            raise QueueUnavailableError() from exc
        return envelope

    def close(self) -> None:
        """Close the underlying producer if owned by this queue instance."""
        if self._owns_producer:
            self._producer.close()


class FakeAIRequestQueue:
    """In-memory AI request queue fake for unit tests."""

    def __init__(self, *, topic: str = "ai.requests") -> None:
        self.topic = topic
        self.messages: list[tuple[str, str, EventEnvelope]] = []
        self.fail_with: Exception | None = None

    @property
    def request_ids(self) -> list[uuid.UUID]:
        """Return enqueued request UUIDs in insertion order."""
        return [uuid.UUID(env.entity_id) for _, _, env in self.messages]

    def enqueue(self, request_id: uuid.UUID) -> EventEnvelope:
        """Record an `ai_request.created` envelope in memory or simulate failure."""
        if self.fail_with is not None:
            if isinstance(self.fail_with, QueueUnavailableError):
                raise self.fail_with
            raise QueueUnavailableError(str(self.fail_with)) from self.fail_with
        envelope = build_ai_request_envelope(request_id)
        self.messages.append((self.topic, str(request_id), envelope))
        return envelope

    def pop(self) -> EventEnvelope | None:
        """Remove and return the oldest queued envelope, or None when empty."""
        if not self.messages:
            return None
        _, _, envelope = self.messages.pop(0)
        return envelope

    def clear(self) -> None:
        """Remove all recorded messages and failure injection."""
        self.messages.clear()
        self.fail_with = None


_default_queue: AIRequestQueue | None = None


def get_request_queue(settings: Settings | None = None) -> AIRequestQueue:
    """Return the active module-level AI request queue, creating a Kafka one on demand."""
    global _default_queue
    if _default_queue is None:
        _default_queue = KafkaAIRequestQueue(settings=settings)
    return _default_queue


def set_request_queue(queue_impl: AIRequestQueue | None) -> None:
    """Override the module-level AI request queue (used in tests)."""
    global _default_queue
    _default_queue = queue_impl


def reset_request_queue() -> None:
    """Close and clear the cached module-level AI request queue."""
    global _default_queue
    if isinstance(_default_queue, KafkaAIRequestQueue):
        _default_queue.close()
    _default_queue = None


def enqueue(
    request_id: uuid.UUID,
    *,
    queue_impl: AIRequestQueue | None = None,
    producer: KafkaProducerClient | None = None,
    settings: Settings | None = None,
) -> EventEnvelope:
    """Publish `request_id` to the AI requests queue and wait for broker ack."""
    if queue_impl is not None:
        return queue_impl.enqueue(request_id)
    if producer is not None:
        return KafkaAIRequestQueue(producer=producer, settings=settings).enqueue(request_id)
    return get_request_queue(settings).enqueue(request_id)
