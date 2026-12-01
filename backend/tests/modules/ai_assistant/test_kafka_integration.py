"""Real-broker Kafka integration test for AI request queue + worker (WBS-10.2b)."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from typing import Any

import pytest
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.kafka import (
    AdminClient,
    Producer,
    build_kafka_consumer,
    build_kafka_producer,
    ensure_topic,
)
from app.modules.account.models import Role, User
from app.modules.ai_assistant.models import AIRequest, AIRequestKind, AIRequestStatus, AISuggestion
from app.modules.ai_assistant.providers import ProviderRequest
from app.modules.ai_assistant.queue import KafkaAIRequestQueue
from app.modules.ai_assistant.worker import (
    clear_input_builders,
    process_kafka_message,
    register_input_builder,
)
from tests.factories import make_user
from tests.postgres import requires_postgres


def _require_kafka_broker(bootstrap_servers: str) -> None:
    if AdminClient is None or Producer is None:
        reason = "confluent-kafka is not installed in the current environment."
        if os.environ.get("CI"):
            pytest.fail(reason)
        pytest.skip(reason)
    try:
        admin = AdminClient({"bootstrap.servers": bootstrap_servers})
        admin.list_topics(timeout=2.0)
    except Exception as exc:
        reason = f"Kafka broker is not reachable at {bootstrap_servers} ({exc})."
        if os.environ.get("CI"):
            pytest.fail(reason)
        pytest.skip(reason)


@pytest.fixture
def kafka_test_settings() -> Settings:
    base = get_settings()
    bootstrap = os.environ.get("KAFKA_BOOTSTRAP_SERVERS", base.KAFKA_BOOTSTRAP_SERVERS)
    _require_kafka_broker(bootstrap)
    topic = "ai.requests"
    ensure_topic(
        bootstrap_servers=bootstrap,
        topic=topic,
        num_partitions=3,
        replication_factor=1,
        timeout_seconds=10.0,
    )
    return Settings(
        _env_file=None,
        KAFKA_BOOTSTRAP_SERVERS=bootstrap,
        KAFKA_PUBLISH_TIMEOUT_SECONDS=5.0,
        AI_REQUEST_TOPIC=topic,
        AI_PROVIDER="mock",
        AI_MOCK_MODE="succeed",
    )


@requires_postgres
def test_real_kafka_broker_enqueue_consume_commit_and_complete(
    test_engine: Engine,
    kafka_test_settings: Settings,
) -> None:
    """Publish a real message to Kafka topic `ai.requests`, consume it, process & commit."""
    clear_input_builders()
    register_input_builder(
        AIRequestKind.POST_DRAFT,
        lambda req: ProviderRequest(kind=req.kind, prompt=req.prompt, source_text=req.source_text),
    )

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

    created_users: list[uuid.UUID] = []
    created_role = False
    producer = build_kafka_producer(kafka_test_settings)
    group_id = f"ai-worker-it-{uuid.uuid4().hex[:8]}"
    consumer = build_kafka_consumer(
        group_id=group_id,
        topics=[kafka_test_settings.AI_REQUEST_TOPIC],
        auto_offset_reset="earliest",
        settings=kafka_test_settings,
    )
    try:
        with session_factory() as db:
            if db.get(Role, 1) is None:
                db.add(Role(id=1, name="member"))
                db.flush()
                created_role = True
            user = make_user(db)
            created_users.append(user.id)
            req = AIRequest(
                user_id=user.id,
                kind=AIRequestKind.POST_DRAFT,
                status=AIRequestStatus.PENDING,
                prompt="Kafka real-broker integration test prompt",
                provider="mock",
            )
            db.add(req)
            db.commit()
            request_id = req.id

        queue_client = KafkaAIRequestQueue(producer=producer, settings=kafka_test_settings)
        published_envelope = queue_client.enqueue(request_id)

        matched_msg: Any = None
        for _ in range(30):
            polled = consumer.poll(timeout_seconds=1.0)
            if polled is None:
                continue
            if polled.key == str(request_id):
                matched_msg = polled
                break
            consumer.commit(polled, asynchronous=False)

        assert matched_msg is not None, "Did not receive published AI request from Kafka."
        decoded = matched_msg.decode_envelope()
        assert decoded.event_id == published_envelope.event_id
        assert decoded.type == "ai_request.created"
        assert decoded.entity_id == str(request_id)

        outcome = process_kafka_message(
            matched_msg,
            session_factory=session_factory,
            settings=kafka_test_settings,
        )
        assert outcome == "completed"
        consumer.commit(matched_msg, asynchronous=False)

        with session_factory() as db:
            stored = db.get(AIRequest, request_id)
            assert stored is not None
            assert stored.status == AIRequestStatus.COMPLETED
            assert stored.completed_at is not None
            suggestions = list(
                db.scalars(select(AISuggestion).where(AISuggestion.request_id == request_id)).all()
            )
            assert len(suggestions) == 1
            assert suggestions[0].status.value == "pending"
    finally:
        clear_input_builders()
        consumer.close()
        producer.close()
        if created_users or created_role:
            with session_factory() as cleanup:
                if created_users:
                    users = cleanup.scalars(select(User).where(User.id.in_(created_users))).all()
                    for u in users:
                        cleanup.delete(u)
                    cleanup.flush()
                if created_role:
                    role = cleanup.get(Role, 1)
                    if role is not None:
                        cleanup.delete(role)
                cleanup.commit()
