"""Unit tests for `app.core.outbox` and `app.core.outbox_relay` (WBS-9.1a)."""

from __future__ import annotations

import signal
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.core.kafka import EventEnvelope, KafkaPublishError
from app.core.outbox import EventOutbox, record_event
from app.core.outbox_relay import (
    OutboxRelay,
    compute_backoff_seconds,
    main,
    relay_batch,
    write_heartbeat,
)


@pytest.fixture
def sqlite_outbox_session_factory() -> Any:
    """In-memory SQLite engine with `event_outbox` created for fast relay unit tests."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    EventOutbox.__table__.create(bind=engine)

    @contextmanager
    def _factory() -> Generator[Session, None, None]:
        db = Session(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    try:
        yield _factory
    finally:
        EventOutbox.__table__.drop(bind=engine)
        engine.dispose()


class _FakeRelayProducer:
    def __init__(self, *, fail_on_keys: set[str] | None = None) -> None:
        self.fail_on_keys = set(fail_on_keys or ())
        self.published: list[tuple[str, str, EventEnvelope]] = []
        self.closed = False
        self.purged = 0

    def publish(
        self,
        topic: str,
        *,
        key: str | bytes,
        value: EventEnvelope | str | bytes,
        timeout_seconds: float | None = None,
    ) -> None:
        del timeout_seconds
        key_str = key.decode("utf-8") if isinstance(key, bytes) else key
        if key_str in self.fail_on_keys:
            raise KafkaPublishError(f"Simulated broker failure for key={key_str}")
        assert isinstance(value, EventEnvelope)
        self.published.append((topic, key_str, value))

    def purge(self) -> None:
        self.purged += 1

    def close(self) -> None:
        self.closed = True


def test_record_event_stages_row_without_committing_or_contacting_kafka(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _forbidden_producer(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("record_event must never instantiate or call a Kafka producer.")

    monkeypatch.setattr("app.core.kafka.Producer", _forbidden_producer)
    mock_db = MagicMock(spec=Session)
    entity_id = uuid.uuid4()

    row = record_event(
        mock_db,
        event_type="post.created",
        entity_type="post",
        entity_id=entity_id,
    )

    mock_db.add.assert_called_once_with(row)
    mock_db.commit.assert_not_called()
    mock_db.flush.assert_not_called()
    assert row.topic == "content.events"
    assert row.key == str(entity_id)
    assert row.attempts == 0
    assert row.last_error is None
    assert set(row.envelope.keys()) == {
        "event_id",
        "type",
        "version",
        "occurred_at",
        "entity_type",
        "entity_id",
    }
    assert row.envelope["type"] == "post.created"
    assert row.envelope["entity_type"] == "post"
    assert row.envelope["entity_id"] == str(entity_id)
    assert row.envelope["version"] == 1


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        (
            {"event_type": "  ", "entity_type": "post", "entity_id": "1"},
            "event_type",
        ),
        (
            {"event_type": "post.created", "entity_type": " ", "entity_id": "1"},
            "entity_type",
        ),
        (
            {"event_type": "post.created", "entity_type": "post", "entity_id": "   "},
            "entity_id",
        ),
        (
            {
                "event_type": "post.created",
                "entity_type": "post",
                "entity_id": "1",
                "topic": "   ",
            },
            "topic",
        ),
    ],
)
def test_record_event_validates_non_empty_arguments(
    kwargs: dict[str, Any],
    match: str,
) -> None:
    mock_db = MagicMock(spec=Session)
    with pytest.raises(ValueError, match=match):
        record_event(mock_db, **kwargs)
    mock_db.add.assert_not_called()


def test_rolled_back_transaction_leaves_zero_outbox_rows(
    sqlite_outbox_session_factory: Any,
) -> None:
    with sqlite_outbox_session_factory() as db:
        record_event(
            db,
            event_type="post.created",
            entity_type="post",
            entity_id=uuid.uuid4(),
        )
        db.flush()
        db.rollback()

    with sqlite_outbox_session_factory() as db:
        assert db.scalars(select(EventOutbox)).all() == []


def test_relay_publishes_rows_in_id_order_and_deletes_them(
    sqlite_outbox_session_factory: Any,
) -> None:
    ids = [uuid.uuid4(), uuid.uuid4(), uuid.uuid4()]
    types = ["post.created", "post.updated", "post.deleted"]

    with sqlite_outbox_session_factory() as db:
        for ent_id, ev_type in zip(ids, types, strict=True):
            record_event(db, event_type=ev_type, entity_type="post", entity_id=ent_id)
        db.commit()

    producer = _FakeRelayProducer()
    result = relay_batch(
        session_factory=sqlite_outbox_session_factory,
        producer=producer,  # type: ignore[arg-type]
        batch_size=10,
    )

    assert result.published == 3
    assert result.failed is False
    assert [(topic, key, env.type) for topic, key, env in producer.published] == [
        ("content.events", str(ids[0]), "post.created"),
        ("content.events", str(ids[1]), "post.updated"),
        ("content.events", str(ids[2]), "post.deleted"),
    ]

    with sqlite_outbox_session_factory() as db:
        assert db.scalars(select(EventOutbox)).all() == []


def test_relay_stops_on_failure_increments_attempts_backs_off_and_preserves_order(
    sqlite_outbox_session_factory: Any,
    tmp_path: Path,
) -> None:
    id1, id2, id3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    with sqlite_outbox_session_factory() as db:
        r1 = record_event(db, event_type="post.created", entity_type="post", entity_id=id1)
        r2 = record_event(db, event_type="post.updated", entity_type="post", entity_id=id2)
        r3 = record_event(db, event_type="post.deleted", entity_type="post", entity_id=id3)
        db.commit()
        env2_id = r2.envelope["event_id"]
        outbox_ids = (r1.id, r2.id, r3.id)

    assert outbox_ids[0] < outbox_ids[1] < outbox_ids[2]

    failing_producer = _FakeRelayProducer(fail_on_keys={str(id2), str(id3)})
    healthy_producer = _FakeRelayProducer()
    producers = [failing_producer, failing_producer, healthy_producer]
    sleeps: list[float] = []
    heartbeat = tmp_path / "relay_heartbeat"
    settings = Settings(
        _env_file=None,
        OUTBOX_RELAY_HEARTBEAT_PATH=str(heartbeat),
        OUTBOX_RELAY_POLL_INTERVAL_SECONDS=0.5,
        OUTBOX_RELAY_MAX_BACKOFF_SECONDS=4.0,
    )

    relay = OutboxRelay(
        settings=settings,
        session_factory=sqlite_outbox_session_factory,
        producer_factory=lambda: producers.pop(0),  # type: ignore[misc,return-value]
        sleep_fn=sleeps.append,
    )

    # First attempt: row 1 succeeds and is deleted; row 2 fails -> row 3 is NOT published ahead.
    first = relay.run_once()
    assert first.published == 1
    assert first.failed is True
    assert first.error is not None and str(id2) in first.error
    assert relay.consecutive_failures == 1
    assert failing_producer.purged == 1
    assert sleeps == [0.5]
    assert heartbeat.exists()

    with sqlite_outbox_session_factory() as db:
        remaining = list(db.scalars(select(EventOutbox).order_by(EventOutbox.id.asc())).all())
        assert [row.key for row in remaining] == [str(id2), str(id3)]
        assert remaining[0].attempts == 1
        assert remaining[0].last_error is not None
        assert "Simulated broker failure" in remaining[0].last_error
        assert remaining[1].attempts == 0
        assert remaining[1].last_error is None

    # Second attempt while still failing: attempts becomes 2, backoff doubles to 1.0 s.
    second = relay.run_once()
    assert second.published == 0
    assert second.failed is True
    assert relay.consecutive_failures == 2
    assert sleeps == [0.5, 1.0]

    with sqlite_outbox_session_factory() as db:
        remaining = list(db.scalars(select(EventOutbox).order_by(EventOutbox.id.asc())).all())
        assert remaining[0].attempts == 2

    # Third attempt with healthy producer: row 2 (preserving original event_id) then row 3 publish.
    third = relay.run_once()
    assert third.published == 2
    assert third.failed is False
    assert relay.consecutive_failures == 0
    assert [(key, env.type) for _, key, env in healthy_producer.published] == [
        (str(id2), "post.updated"),
        (str(id3), "post.deleted"),
    ]
    assert str(healthy_producer.published[0][2].event_id) == env2_id

    with sqlite_outbox_session_factory() as db:
        assert db.scalars(select(EventOutbox)).all() == []


def test_backoff_and_run_forever_and_db_error_handling(
    sqlite_outbox_session_factory: Any,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert compute_backoff_seconds(1, base_seconds=0.5, max_seconds=5.0) == 0.5
    assert compute_backoff_seconds(2, base_seconds=0.5, max_seconds=5.0) == 1.0
    assert compute_backoff_seconds(3, base_seconds=0.5, max_seconds=5.0) == 2.0
    assert compute_backoff_seconds(10, base_seconds=0.5, max_seconds=5.0) == 5.0

    heartbeat = tmp_path / "hb"
    write_heartbeat(heartbeat, now=1700000000.123)
    assert heartbeat.read_text(encoding="utf-8").strip() == "1700000000.123"

    @contextmanager
    def _broken_db() -> Generator[Session, None, None]:
        raise OperationalError("SELECT 1", {}, Exception("db down"))
        yield  # pragma: no cover

    sleeps: list[float] = []
    settings = Settings(
        _env_file=None,
        OUTBOX_RELAY_HEARTBEAT_PATH=str(heartbeat),
        OUTBOX_RELAY_POLL_INTERVAL_SECONDS=0.5,
        OUTBOX_RELAY_MAX_BACKOFF_SECONDS=2.5,
    )
    broken_relay = OutboxRelay(
        settings=settings,
        session_factory=_broken_db,
        producer_factory=lambda: _FakeRelayProducer(),  # type: ignore[return-value]
        sleep_fn=sleeps.append,
    )
    res = broken_relay.run_once()
    assert res.failed is True
    assert broken_relay.consecutive_failures == 1
    assert sleeps == [0.5]

    # Exercise multi-step heartbeat sleep + clean shutdown in run_forever()
    loop_sleeps: list[float] = []
    healthy_producer = _FakeRelayProducer()
    loop_relay = OutboxRelay(
        settings=settings,
        session_factory=sqlite_outbox_session_factory,
        producer_factory=lambda: healthy_producer,  # type: ignore[return-value]
        poll_interval_seconds=1.5,
        sleep_fn=lambda s: (loop_sleeps.append(s), loop_relay.request_stop())[0],
    )
    loop_relay.run_forever()
    assert loop_sleeps == [1.0]
    assert healthy_producer.closed is True

    # Exercise CLI main() signal wiring
    registered_signals: dict[int, Any] = {}
    monkeypatch.setattr(signal, "signal", lambda sig, fn: registered_signals.setdefault(sig, fn))
    monkeypatch.setattr(
        OutboxRelay,
        "run_forever",
        lambda self: registered_signals[signal.SIGTERM](signal.SIGTERM, None),
    )
    assert main() == 0
    assert signal.SIGINT in registered_signals
    assert signal.SIGTERM in registered_signals


def test_relay_discards_malformed_envelope_without_blocking_valid_rows_and_reports_progress(
    sqlite_outbox_session_factory: Any,
) -> None:
    valid_id = uuid.uuid4()
    with sqlite_outbox_session_factory() as db:
        db.add(
            EventOutbox(
                topic="content.events",
                key="bad-key",
                envelope={"corrupt": True},
                attempts=0,
            )
        )
        record_event(
            db,
            event_type="post.created",
            entity_type="post",
            entity_id=valid_id,
        )
        db.commit()

    progress_ticks: list[int] = []
    producer = _FakeRelayProducer()
    result = relay_batch(
        session_factory=sqlite_outbox_session_factory,
        producer=producer,  # type: ignore[arg-type]
        batch_size=10,
        on_progress=lambda: progress_ticks.append(1),
    )

    assert result.published == 1
    assert result.failed is False
    assert len(progress_ticks) == 2
    assert [(key, env.type) for _, key, env in producer.published] == [
        (str(valid_id), "post.created"),
    ]
    with sqlite_outbox_session_factory() as db:
        assert db.scalars(select(EventOutbox)).all() == []
