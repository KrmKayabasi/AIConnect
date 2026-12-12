"""Unit tests for the shared Kafka client and AI request queue wrapper (WBS-10.2b)."""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest

from app.core.config import Settings
from app.core.kafka import (
    ConsumedMessage,
    EventEnvelope,
    KafkaConsumeError,
    KafkaConsumerClient,
    KafkaProducerClient,
    KafkaPublishError,
    build_event_envelope,
)
from app.modules.ai_assistant.queue import (
    FakeAIRequestQueue,
    KafkaAIRequestQueue,
    QueueUnavailableError,
    enqueue,
    reset_request_queue,
    set_request_queue,
)


class _FakeProducerBackend:
    def __init__(
        self,
        config: dict[str, Any],
        *,
        delivery_err: object | None = None,
        flush_remaining: int = 0,
        raise_buffer_once: bool = False,
        raise_on_flush: Exception | None = None,
    ) -> None:
        self.config = config
        self.delivery_err = delivery_err
        self.flush_remaining = flush_remaining
        self.raise_buffer_once = raise_buffer_once
        self.raise_on_flush = raise_on_flush
        self.produced: list[tuple[str, bytes | None, bytes | None]] = []
        self._callbacks: list[Any] = []
        self.poll_calls = 0
        self.purge_calls = 0

    def produce(
        self,
        topic: str,
        *,
        key: bytes | None = None,
        value: bytes | None = None,
        on_delivery: Any = None,
    ) -> None:
        if self.raise_buffer_once:
            self.raise_buffer_once = False
            raise BufferError("local queue full")
        self.produced.append((topic, key, value))
        if on_delivery is not None:
            self._callbacks.append(on_delivery)

    def poll(self, _timeout: float = 0.0) -> int:
        self.poll_calls += 1
        return 0

    def flush(self, timeout: float = 0.0) -> int:
        del timeout
        if self.raise_on_flush is not None:
            raise self.raise_on_flush
        if self.flush_remaining == 0:
            while self._callbacks:
                cb = self._callbacks.pop(0)
                cb(self.delivery_err, None)
        return self.flush_remaining

    def purge(self) -> None:
        self.purge_calls += 1
        self._callbacks.clear()


class _FakeRawError:
    def __init__(self, msg: str, *, is_eof: bool = False) -> None:
        self._msg = msg
        self._is_eof = is_eof

    def code(self) -> int:
        return -191 if self._is_eof else -1

    def __str__(self) -> str:
        return self._msg


class _FakeRawMessage:
    def __init__(
        self,
        *,
        topic: str = "ai.requests",
        partition: int = 0,
        offset: int = 4,
        key: bytes | None = None,
        value: bytes | None = None,
        err: Any = None,
    ) -> None:
        self._topic = topic
        self._partition = partition
        self._offset = offset
        self._key = key
        self._value = value
        self._err = err

    def topic(self) -> str:
        return self._topic

    def partition(self) -> int:
        return self._partition

    def offset(self) -> int:
        return self._offset

    def key(self) -> bytes | None:
        return self._key

    def value(self) -> bytes | None:
        return self._value

    def error(self) -> Any:
        return self._err


class _FakeConsumerBackend:
    def __init__(self, config: dict[str, Any], messages: list[Any] | None = None) -> None:
        self.config = config
        self.messages = list(messages or [])
        self.subscribed: list[str] = []
        self.commits: list[tuple[Any, bool]] = []
        self.closed = False
        self.raise_on_poll: Exception | None = None
        self.raise_on_commit: Exception | None = None

    def subscribe(self, topics: list[str]) -> None:
        self.subscribed = list(topics)

    def poll(self, timeout: float = 1.0) -> Any:
        del timeout
        if self.raise_on_poll is not None:
            raise self.raise_on_poll
        if not self.messages:
            return None
        return self.messages.pop(0)

    def commit(self, *, message: Any = None, asynchronous: bool = False) -> None:
        if self.raise_on_commit is not None:
            raise self.raise_on_commit
        self.commits.append((message, asynchronous))

    def close(self) -> None:
        self.closed = True


def test_event_envelope_matches_design_spec_and_omits_prompt_or_media() -> None:
    req_id = uuid.uuid4()
    env = build_event_envelope(
        event_type="ai_request.created",
        entity_type="ai_request",
        entity_id=req_id,
    )
    payload = json.loads(env.model_dump_json())
    assert set(payload.keys()) == {
        "event_id",
        "type",
        "version",
        "occurred_at",
        "entity_type",
        "entity_id",
    }
    assert uuid.UUID(payload["event_id"])
    assert payload["type"] == "ai_request.created"
    assert payload["version"] == 1
    assert payload["entity_type"] == "ai_request"
    assert payload["entity_id"] == str(req_id)


def test_kafka_producer_configures_idempotence_acks_all_and_timeout() -> None:
    backends: list[_FakeProducerBackend] = []

    def factory(cfg: dict[str, Any]) -> _FakeProducerBackend:
        backend = _FakeProducerBackend(cfg, raise_buffer_once=True)
        backends.append(backend)
        return backend

    client = KafkaProducerClient(
        bootstrap_servers="kafka:9092",
        publish_timeout_seconds=3.5,
        producer_factory=factory,
    )
    assert client.config["bootstrap.servers"] == "kafka:9092"
    assert client.config["acks"] == "all"
    assert client.config["enable.idempotence"] is True
    assert client.config["delivery.timeout.ms"] == 3500
    assert client.config["request.timeout.ms"] == 3500

    req_id = uuid.uuid4()
    env = build_event_envelope(
        event_type="ai_request.created",
        entity_type="ai_request",
        entity_id=req_id,
    )
    client.publish("ai.requests", key=str(req_id), value=env)

    assert len(backends) == 1
    assert backends[0].poll_calls == 1
    topic, key_bytes, val_bytes = backends[0].produced[0]
    assert topic == "ai.requests"
    assert key_bytes == str(req_id).encode("utf-8")
    assert val_bytes is not None
    assert EventEnvelope.model_validate_json(val_bytes.decode("utf-8")).entity_id == str(req_id)
    client.purge()
    assert backends[0].purge_calls == 1
    client.close()


def test_kafka_producer_raises_publish_error_on_rejection_or_timeout() -> None:
    rejected = KafkaProducerClient(
        bootstrap_servers="kafka:9092",
        publish_timeout_seconds=2.0,
        producer_factory=lambda cfg: _FakeProducerBackend(cfg, delivery_err="BROKER_FAIL"),
    )
    with pytest.raises(KafkaPublishError, match="BROKER_FAIL"):
        rejected.publish("ai.requests", key="k", value="v")

    timed_out = KafkaProducerClient(
        bootstrap_servers="kafka:9092",
        publish_timeout_seconds=2.0,
        producer_factory=lambda cfg: _FakeProducerBackend(cfg, flush_remaining=1),
    )
    with pytest.raises(KafkaPublishError, match="Timed out"):
        timed_out.publish("ai.requests", key="k", value="v")


def test_kafka_consumer_uses_manual_commits_and_decodes_envelope(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    req_id = uuid.uuid4()
    env = build_event_envelope(
        event_type="ai_request.created",
        entity_type="ai_request",
        entity_id=req_id,
    )
    raw_msg = _FakeRawMessage(
        key=str(req_id).encode("utf-8"),
        value=env.model_dump_json().encode("utf-8"),
    )
    eof_msg = _FakeRawMessage(err=_FakeRawError("eof", is_eof=True))
    err_msg = _FakeRawMessage(err=_FakeRawError("broken pipe", is_eof=False))

    class _FakeKafkaError:
        _PARTITION_EOF = -191

    monkeypatch.setattr("app.core.kafka.KafkaError", _FakeKafkaError)

    backend_holder: list[_FakeConsumerBackend] = []

    def factory(cfg: dict[str, Any]) -> _FakeConsumerBackend:
        backend = _FakeConsumerBackend(cfg, messages=[eof_msg, raw_msg, err_msg])
        backend_holder.append(backend)
        return backend

    consumer = KafkaConsumerClient(
        bootstrap_servers="kafka:9092",
        group_id="ai-worker",
        topics=["ai.requests"],
        consumer_factory=factory,
    )
    assert consumer.config["enable.auto.commit"] is False
    assert consumer.config["group.id"] == "ai-worker"
    assert backend_holder[0].subscribed == ["ai.requests"]

    # 1. EOF yields None
    assert consumer.poll(timeout_seconds=0.1) is None

    # 2. Valid message decodes envelope and commits synchronously
    consumed = consumer.poll(timeout_seconds=0.1)
    assert consumed is not None
    assert consumed.key == str(req_id)
    assert consumed.decode_envelope().entity_id == str(req_id)
    consumer.commit(consumed, asynchronous=False)
    assert backend_holder[0].commits == [(raw_msg, False)]

    # 3. Non-EOF broker error raises KafkaConsumeError
    with pytest.raises(KafkaConsumeError, match="broken pipe"):
        consumer.poll(timeout_seconds=0.1)

    consumer.close()
    assert backend_holder[0].closed is True


def test_kafka_consumer_seek_rewinds_to_the_message_offset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _FakeTopicPartition:
        def __init__(self, topic: str, partition: int, offset: int) -> None:
            self.position = (topic, partition, offset)

    class _SeekingBackend(_FakeConsumerBackend):
        def __init__(self, config: dict[str, Any]) -> None:
            super().__init__(config)
            self.seeks: list[tuple[str, int, int]] = []
            self.raise_on_seek: Exception | None = None

        def seek(self, partition: _FakeTopicPartition) -> None:
            if self.raise_on_seek is not None:
                raise self.raise_on_seek
            self.seeks.append(partition.position)

    monkeypatch.setattr("app.core.kafka.TopicPartition", _FakeTopicPartition)
    backends: list[_SeekingBackend] = []

    def factory(cfg: dict[str, Any]) -> _SeekingBackend:
        backends.append(_SeekingBackend(cfg))
        return backends[0]

    consumer = KafkaConsumerClient(
        bootstrap_servers="kafka:9092", group_id="search-indexer", consumer_factory=factory
    )
    message = ConsumedMessage(
        topic="content.events", partition=2, offset=41, key="k", value=b"{}", raw=None
    )

    consumer.seek(message)
    assert backends[0].seeks == [("content.events", 2, 41)]

    backends[0].raise_on_seek = RuntimeError("partition not assigned")
    with pytest.raises(KafkaConsumeError, match="partition not assigned"):
        consumer.seek(message)


def test_queue_enqueue_and_fake_queue_behavior() -> None:
    settings = Settings(_env_file=None, AI_REQUEST_TOPIC="ai.requests")
    fake = FakeAIRequestQueue()
    set_request_queue(fake)
    try:
        req_id = uuid.uuid4()
        env = enqueue(req_id, settings=settings)
        assert env.type == "ai_request.created"
        assert env.entity_type == "ai_request"
        assert env.entity_id == str(req_id)
        assert fake.request_ids == [req_id]
        assert fake.pop() == env
        assert fake.pop() is None

        fake.fail_with = RuntimeError("broker down")
        with pytest.raises(QueueUnavailableError):
            enqueue(req_id, settings=settings)
        fake.clear()
        assert fake.request_ids == []
    finally:
        reset_request_queue()


def test_kafka_ai_request_queue_wraps_publish_errors_as_queue_unavailable() -> None:
    settings = Settings(_env_file=None, KAFKA_PUBLISH_TIMEOUT_SECONDS=1.5)
    producer = KafkaProducerClient(
        bootstrap_servers="kafka:9092",
        publish_timeout_seconds=1.5,
        producer_factory=lambda cfg: _FakeProducerBackend(cfg, flush_remaining=1),
    )
    queue_client = KafkaAIRequestQueue(producer=producer, settings=settings)
    with pytest.raises(QueueUnavailableError):
        queue_client.enqueue(uuid.uuid4())
