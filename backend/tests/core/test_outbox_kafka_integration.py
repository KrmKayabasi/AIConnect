"""Real-broker Kafka integration test for the outbox and event relay (NFR-22, WBS-9.1a).

Verifies that:
1. While Kafka is unreachable/stopped, posts can still be created, edited, and deleted,
   and running the relay keeps all outbox rows intact (`attempts >= 1`, `last_error` set).
2. Once Kafka is back, the relay publishes the pending outbox rows to `content.events`
   in order, deletes them from `event_outbox`, and no message contains user text, emails,
   or media object keys.
"""

from __future__ import annotations

import os
import socket
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import Engine, delete, select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.config import Settings, get_settings
from app.core.kafka import (
    AdminClient,
    ConsumedMessage,
    Producer,
    build_kafka_consumer,
    build_kafka_producer,
    ensure_topic,
)
from app.core.outbox import EventOutbox
from app.core.outbox_relay import OutboxRelay
from app.modules.account import schemas as account_schemas
from app.modules.account.models import Role, User
from app.modules.post import schemas as post_schemas
from app.modules.post import service as post_service
from app.modules.post.models import Media, MediaKind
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


def _unused_local_endpoint() -> str:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    return f"127.0.0.1:{port}"


@requires_postgres
def test_posts_created_while_kafka_down_are_published_in_order_when_kafka_returns(
    test_engine: Engine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    base_settings = get_settings()
    real_bootstrap = os.environ.get(
        "KAFKA_BOOTSTRAP_SERVERS",
        base_settings.KAFKA_BOOTSTRAP_SERVERS,
    )
    _require_kafka_broker(real_bootstrap)

    topic = "content.events"
    ensure_topic(
        bootstrap_servers=real_bootstrap,
        topic=topic,
        num_partitions=3,
        replication_factor=1,
        timeout_seconds=10.0,
    )

    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"https://minio.example/{key}")
    monkeypatch.setattr(storage, "delete_objects", lambda _keys: None)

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

    canary_email = f"outage-{uuid.uuid4().hex[:8]}@secret.example.com"
    canary_body_1 = f"Outage post body {uuid.uuid4().hex}"
    canary_body_edit = f"Outage edited body {uuid.uuid4().hex}"
    canary_media_key = f"media/{uuid.uuid4().hex}/secret-frame.webp"

    created_user_id: uuid.UUID | None = None
    created_role = False

    group_id = f"content-events-it-{uuid.uuid4().hex[:8]}"
    live_settings = Settings(
        _env_file=None,
        KAFKA_BOOTSTRAP_SERVERS=real_bootstrap,
        KAFKA_PUBLISH_TIMEOUT_SECONDS=5.0,
        CONTENT_EVENTS_TOPIC=topic,
        OUTBOX_RELAY_HEARTBEAT_PATH=str(tmp_path / "event_relay_heartbeat"),
    )
    down_settings = Settings(
        _env_file=None,
        KAFKA_BOOTSTRAP_SERVERS=_unused_local_endpoint(),
        KAFKA_PUBLISH_TIMEOUT_SECONDS=1.0,
        CONTENT_EVENTS_TOPIC=topic,
        OUTBOX_RELAY_POLL_INTERVAL_SECONDS=0.2,
        OUTBOX_RELAY_MAX_BACKOFF_SECONDS=1.0,
        OUTBOX_RELAY_HEARTBEAT_PATH=str(tmp_path / "event_relay_heartbeat"),
    )

    consumer = build_kafka_consumer(
        group_id=group_id,
        topics=[topic],
        auto_offset_reset="earliest",
        settings=live_settings,
    )

    try:
        # Clear any leftover outbox rows before beginning
        with session_factory() as db:
            db.execute(delete(EventOutbox))
            if db.get(Role, 1) is None:
                db.add(Role(id=1, name="member"))
                db.flush()
                created_role = True
            user = make_user(db, email=canary_email)
            created_user_id = user.id
            media = Media(
                owner_id=user.id,
                kind=MediaKind.IMAGE,
                object_key=canary_media_key,
                content_type="image/webp",
                size_bytes=2048,
            )
            db.add(media)
            db.commit()
            media_id = media.id
            author_resp = account_schemas.UserResponse(
                id=user.id,
                username=user.username,
                email=user.email,
                display_name=user.display_name,
                role="member",
                avatar_url=None,
            )

        # Phase 1: Kafka is DOWN (unreachable broker endpoint).
        # Creating, editing, and deleting a post + creating a second post all succeed!
        with session_factory() as db:
            post_a = post_service.create_post(
                db,
                author=author_resp,
                data=post_schemas.PostCreate(body=canary_body_1, media_ids=[media_id]),
            )
            post_b = post_service.create_post(
                db,
                author=author_resp,
                data=post_schemas.PostCreate(body="Second outage post"),
            )
            post_service.update_post(
                db,
                post_id=post_a.id,
                editor=author_resp,
                data=post_schemas.PostUpdate(body=canary_body_edit),
            )
            post_service.delete_post(
                db,
                post_id=post_a.id,
                actor=author_resp,
            )

        backoff_sleeps: list[float] = []
        down_relay = OutboxRelay(
            settings=down_settings,
            session_factory=session_factory,
            producer_factory=lambda: build_kafka_producer(down_settings),
            sleep_fn=backoff_sleeps.append,
        )
        outage_attempt = down_relay.run_once()
        assert outage_attempt.published == 0
        assert outage_attempt.failed is True
        assert backoff_sleeps == [0.2]

        with session_factory() as db:
            pending_rows = list(
                db.scalars(select(EventOutbox).order_by(EventOutbox.id.asc())).all()
            )
            assert len(pending_rows) == 4
            assert pending_rows[0].attempts == 1
            assert pending_rows[0].last_error is not None
            assert [r.envelope["type"] for r in pending_rows] == [
                "post.created",
                "post.created",
                "post.updated",
                "post.deleted",
            ]
            expected_event_ids = {r.envelope["event_id"] for r in pending_rows}

        # Phase 2: Kafka is BACK. Relay drains all 4 pending outbox rows and deletes them.
        live_relay = OutboxRelay(
            settings=live_settings,
            session_factory=session_factory,
            producer_factory=lambda: build_kafka_producer(live_settings),
            sleep_fn=lambda _s: None,
        )
        try:
            recovered = live_relay.run_once()
        finally:
            live_relay._reset_producer(purge=False)

        assert recovered.published == 4
        assert recovered.failed is False

        with session_factory() as db:
            assert db.scalars(select(EventOutbox)).all() == []

        # Verify all 4 events arrived on `content.events` and per-post lifecycle order holds.
        received: list[ConsumedMessage] = []
        target_keys = {str(post_a.id), str(post_b.id)}
        for _ in range(40):
            if len(received) >= 4:
                break
            polled = consumer.poll(timeout_seconds=1.0)
            if polled is None:
                continue
            if polled.key in target_keys:
                received.append(polled)
            consumer.commit(polled, asynchronous=False)

        assert len(received) == 4, f"Expected 4 events from Kafka, got {len(received)}"
        decoded_all = [m.decode_envelope() for m in received]
        assert {str(env.event_id) for env in decoded_all} == expected_event_ids

        # All 3 events for `post_a` share key `str(post_a.id)`, so they land on the same partition
        # in exact creation -> update -> deletion order.
        post_a_msgs = [m for m in received if m.key == str(post_a.id)]
        assert len(post_a_msgs) == 3
        assert len({m.partition for m in post_a_msgs}) == 1
        assert [m.offset for m in post_a_msgs] == sorted(m.offset for m in post_a_msgs)
        assert [m.decode_envelope().type for m in post_a_msgs] == [
            "post.created",
            "post.updated",
            "post.deleted",
        ]

        post_b_msgs = [m for m in received if m.key == str(post_b.id)]
        assert len(post_b_msgs) == 1
        assert post_b_msgs[0].decode_envelope().type == "post.created"

        # Verify no message contains user text, emails, or media keys.
        for msg in received:
            raw_payload = msg.value.decode("utf-8") + " " + (msg.key or "")
            for secret in (canary_email, canary_body_1, canary_body_edit, canary_media_key):
                assert secret not in raw_payload
    finally:
        consumer.close()
        with session_factory() as cleanup:
            cleanup.execute(delete(EventOutbox))
            if created_user_id is not None:
                user_obj = cleanup.get(User, created_user_id)
                if user_obj is not None:
                    cleanup.delete(user_obj)
                    cleanup.flush()
            if created_role:
                role_obj = cleanup.get(Role, 1)
                if role_obj is not None:
                    cleanup.delete(role_obj)
            cleanup.commit()
