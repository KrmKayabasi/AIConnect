"""Consumer loop of the search indexer: commits, retries, outages and skips (NFR-24).

The owning modules are replaced by in-memory sources, so these tests need no database.
"""

from __future__ import annotations

import logging
import uuid
from contextlib import nullcontext
from datetime import UTC, datetime
from pathlib import Path
from types import MappingProxyType

import pytest
from elasticsearch import ApiError
from sqlalchemy.exc import OperationalError

from app.core.config import Settings
from app.core.kafka import KafkaConsumeError
from app.modules.post.schemas import PostSearchDocument
from app.modules.search import indexer as indexer_module
from app.modules.search import service
from app.modules.search.indexer import SearchIndexer, is_outage
from app.modules.search.repository import SearchRepository
from tests.modules.search.fakes import (
    FakeConsumer,
    FakeElasticsearch,
    api_error,
    connection_error,
    event,
    message_for,
)

POSTS = "test-posts"


class _Posts:
    """An in-memory post table standing in for `post.service.get_search_document`."""

    def __init__(self) -> None:
        self.rows: dict[uuid.UUID, PostSearchDocument] = {}
        self.fail_with: list[Exception] = []

    def add(self, body: str = "Hello") -> uuid.UUID:
        post_id = uuid.uuid4()
        self.rows[post_id] = PostSearchDocument(
            id=post_id,
            author_id=uuid.uuid4(),
            community_id=None,
            body=body,
            created_at=datetime.now(UTC),
        )
        return post_id

    def load(self, _db: object, post_id: uuid.UUID) -> PostSearchDocument | None:
        if self.fail_with:
            raise self.fail_with.pop(0)
        return self.rows.get(post_id)


@pytest.fixture
def posts(monkeypatch: pytest.MonkeyPatch) -> _Posts:
    table = _Posts()
    monkeypatch.setattr(
        service,
        "SOURCES",
        MappingProxyType(
            {"post": service.SearchSource(table.load, lambda _db: iter(()), lambda _db, _ids: {})}
        ),
    )
    return table


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        SEARCH_INDEX_PREFIX="test",
        SEARCH_INDEXER_MAX_ATTEMPTS=5,
        SEARCH_INDEXER_RETRY_BASE_SECONDS=0.5,
        SEARCH_INDEXER_MAX_BACKOFF_SECONDS=4.0,
        SEARCH_INDEXER_HEARTBEAT_PATH=str(tmp_path / "heartbeat"),
    )


class _Harness:
    def __init__(self, settings: Settings, es: FakeElasticsearch) -> None:
        self.es = es
        self.consumers: list[FakeConsumer] = []
        self.sleeps: list[float] = []
        self.repository = SearchRepository(es, prefix="test")  # type: ignore[arg-type]
        self.indexer = SearchIndexer(
            settings=settings,
            session_factory=lambda: nullcontext(None),  # type: ignore[arg-type,return-value]
            consumer_factory=self._new_consumer,  # type: ignore[arg-type]
            repository_factory=lambda: self.repository,
            sleep_fn=self.sleeps.append,
            poll_timeout_seconds=0.0,
        )
        self.queued: list = []

    def _new_consumer(self) -> FakeConsumer:
        # A new consumer resumes after the last committed offset.
        committed = {o for c in self.consumers for o in c.committed}
        consumer = FakeConsumer([m for m in self.queued if m.offset not in committed])
        self.consumers.append(consumer)
        return consumer

    @property
    def consumer(self) -> FakeConsumer:
        return self.consumers[-1]

    @property
    def committed(self) -> list[int]:
        return [o for c in self.consumers for o in c.committed]

    def send(self, event_type: str, entity_id: object) -> None:
        envelope = event(event_type, entity_id)
        message = message_for(envelope, offset=len(self.queued))
        self.queued.append(message)
        if self.consumers:
            self.consumer.add(message)


@pytest.fixture
def harness(settings: Settings, posts: _Posts) -> _Harness:
    es = FakeElasticsearch()
    built = _Harness(settings, es)
    assert built.indexer.prepare_indices() is True
    return built


def test_event_is_committed_only_after_the_index_write(harness: _Harness, posts: _Posts) -> None:
    post_id = posts.add("Diffusion models")
    harness.send("post.created", post_id)

    assert harness.indexer.run_once() == "indexed"
    assert harness.es.docs(POSTS)[str(post_id)]["body"] == "Diffusion models"
    assert harness.committed == [0]
    assert Path(harness.indexer.heartbeat_path).exists()
    assert harness.indexer.run_once() is None


def test_failed_write_is_not_committed_and_is_retried_with_backoff(
    harness: _Harness, posts: _Posts
) -> None:
    post_id = posts.add()
    harness.send("post.created", post_id)
    harness.es.state.fail_next.extend([RuntimeError("boom"), RuntimeError("boom")])

    assert harness.indexer.run_once() == "retry"
    assert harness.indexer.run_once() == "retry"
    assert harness.committed == []
    assert harness.consumer.seeks == [0, 0]
    assert harness.sleeps == [0.5, 1.0]

    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0]
    assert str(post_id) in harness.es.docs(POSTS)


def test_event_failing_five_times_is_logged_with_its_event_id_and_skipped(
    harness: _Harness, posts: _Posts, caplog: pytest.LogCaptureFixture
) -> None:
    bad = posts.add()
    good = posts.add()
    harness.send("post.created", bad)
    harness.send("post.created", good)
    bad_event_id = harness.queued[0].decode_envelope().event_id
    posts.fail_with.extend(ValueError("broken row") for _ in range(5))

    with caplog.at_level(logging.WARNING, logger="app.modules.search.indexer"):
        outcomes = [harness.indexer.run_once() for _ in range(5)]
    assert outcomes == ["retry"] * 4 + ["skipped"]
    assert harness.committed == [0]
    skipped = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert len(skipped) == 1
    assert str(bad_event_id) in skipped[0].getMessage()
    assert "make search-reindex" in skipped[0].getMessage()

    # The next event of the partition is not blocked.
    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0, 1]
    assert set(harness.es.docs(POSTS)) == {str(good)}


def test_elasticsearch_outage_never_skips_or_loses_an_event(
    harness: _Harness, posts: _Posts
) -> None:
    post_id = posts.add()
    harness.send("post.created", post_id)
    harness.es.state.down = True

    outcomes = [harness.indexer.run_once() for _ in range(12)]
    assert outcomes == ["retry"] * 12
    assert harness.committed == []
    # Backoff grows and is capped; an outage never counts towards the five attempts.
    # Sleeps are cut into 1 s steps so the heartbeat stays fresh.
    assert harness.sleeps[:4] == [0.5, 1.0, 1.0, 1.0]
    assert sum(harness.sleeps) == pytest.approx(0.5 + 1.0 + 2.0 + 4.0 * 9)

    harness.es.state.down = False
    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0]
    assert str(post_id) in harness.es.docs(POSTS)


def test_database_outage_is_retried_without_counting_attempts(
    harness: _Harness, posts: _Posts
) -> None:
    post_id = posts.add()
    harness.send("post.created", post_id)
    posts.fail_with.extend(
        OperationalError("SELECT", {}, Exception("server closed the connection")) for _ in range(7)
    )

    assert [harness.indexer.run_once() for _ in range(7)] == ["retry"] * 7
    assert harness.committed == []
    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0]


def test_malformed_messages_and_invalid_events_are_committed_and_skipped(
    harness: _Harness,
) -> None:
    harness.queued.append(message_for(value=b"not json", offset=0))
    harness.queued.append(message_for(event("post.created", "not-a-uuid"), offset=1))
    harness.queued.append(message_for(event("post.liked", uuid.uuid4()), offset=2))

    assert harness.indexer.run_once() == "malformed"
    assert harness.indexer.run_once() == "malformed"
    assert harness.indexer.run_once() == "ignored"
    assert harness.committed == [0, 1, 2]


def test_poll_failure_reconnects_and_resumes_at_the_committed_offset(
    harness: _Harness, posts: _Posts
) -> None:
    first = posts.add()
    harness.send("post.created", first)
    assert harness.indexer.run_once() == "indexed"
    second = posts.add()
    harness.send("post.created", second)

    harness.consumer.fail_poll.append(KafkaConsumeError("broker down"))
    assert harness.indexer.run_once() == "kafka_error"
    assert harness.consumers[0].closed is True

    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0, 1]
    assert len(harness.consumers) == 2


def test_failed_seek_reconnects_so_the_message_is_delivered_again(
    harness: _Harness, posts: _Posts
) -> None:
    assert harness.indexer.run_once() is None  # creates the first consumer
    post_id = posts.add()
    harness.send("post.created", post_id)
    harness.es.state.fail_next.append(RuntimeError("boom"))
    harness.consumer.fail_seek = True

    assert harness.indexer.run_once() == "retry"
    assert harness.consumers[0].closed is True
    assert harness.indexer.run_once() == "indexed"
    assert harness.committed == [0]


def test_attempts_survive_reconnects_so_a_bad_event_is_skipped_when_seeks_keep_failing(
    harness: _Harness, posts: _Posts
) -> None:
    assert harness.indexer.run_once() is None  # creates the first consumer
    new_consumer = harness._new_consumer

    def failing_seek_consumer() -> FakeConsumer:
        consumer = new_consumer()
        consumer.fail_seek = True
        return consumer

    harness.indexer._consumer_factory = failing_seek_consumer  # type: ignore[assignment]
    harness.consumer.fail_seek = True
    bad = posts.add()
    harness.send("post.created", bad)
    posts.fail_with.extend(ValueError("broken row") for _ in range(5))

    # Every failed seek reconnects, yet the count goes on from where it was.
    outcomes = [harness.indexer.run_once() for _ in range(5)]
    assert outcomes == ["retry"] * 4 + ["skipped"]
    assert harness.committed == [0]
    assert len(harness.consumers) == 5


def test_a_committed_message_ends_the_outage_backoff_streak(
    harness: _Harness, posts: _Posts
) -> None:
    harness.send("post.created", posts.add())
    harness.send("post.created", posts.add())
    harness.es.state.fail_next.extend([connection_error() for _ in range(3)])
    harness.es.state.fail_next.extend(RuntimeError("boom") for _ in range(5))

    outcomes = [harness.indexer.run_once() for _ in range(8)]
    assert outcomes == ["retry"] * 7 + ["skipped"]
    assert harness.committed == [0]

    # The next outage starts again at the base delay, not where the last streak ended.
    harness.sleeps.clear()
    harness.es.state.fail_next.append(connection_error())
    assert harness.indexer.run_once() == "retry"
    assert harness.sleeps == [0.5]
    assert harness.indexer.run_once() == "indexed"


def test_commit_failure_is_logged_and_the_event_stays_applied(
    harness: _Harness, posts: _Posts, caplog: pytest.LogCaptureFixture
) -> None:
    post_id = posts.add()
    harness.send("post.created", post_id)
    harness.indexer.run_once()
    harness.consumer.fail_commit = True
    harness.send("post.updated", post_id)

    with caplog.at_level(logging.WARNING, logger="app.modules.search.indexer"):
        assert harness.indexer.run_once() == "indexed"
    assert "will be applied again" in caplog.text


def test_prepare_indices_waits_for_elasticsearch(settings: Settings, posts: _Posts) -> None:
    es = FakeElasticsearch()
    es.state.down = True
    built = _Harness(settings, es)
    calls = {"n": 0}

    def sleep(seconds: float) -> None:
        built.sleeps.append(seconds)
        calls["n"] += 1
        if calls["n"] == 2:
            es.state.down = False

    built.indexer._sleep_fn = sleep
    assert built.indexer.prepare_indices() is True
    assert set(es.state.indices) == {
        "test-posts",
        "test-articles",
        "test-issues",
        "test-communities",
        "test-users",
    }
    assert built.sleeps == [0.5, 1.0]

    stopped = _Harness(settings, FakeElasticsearch())
    stopped.indexer.request_stop()
    assert stopped.indexer.prepare_indices() is False


def test_run_forever_indexes_until_stopped_and_closes_the_consumer(
    settings: Settings, posts: _Posts
) -> None:
    built = _Harness(settings, FakeElasticsearch())
    post_id = posts.add()
    built.send("post.created", post_id)

    original = built._new_consumer

    def consumer_that_stops_when_drained() -> FakeConsumer:
        consumer = original()
        poll = consumer.poll

        def stop_on_empty(timeout_seconds: float = 1.0):
            message = poll(timeout_seconds)
            if message is None:
                built.indexer.request_stop()
            return message

        consumer.poll = stop_on_empty  # type: ignore[method-assign]
        return consumer

    built.indexer._consumer_factory = consumer_that_stops_when_drained  # type: ignore[assignment]
    built.indexer.run_forever()
    assert str(post_id) in built.es.docs(POSTS)
    assert built.consumer.closed is True


@pytest.mark.parametrize(
    ("error", "outage"),
    [
        (connection_error(), True),
        (api_error(ApiError, 429, "too_many_requests"), True),
        (api_error(ApiError, 503, "unavailable"), True),
        (api_error(ApiError, 400, "strict_dynamic_mapping_exception"), False),
        (OperationalError("SELECT", {}, Exception("down")), True),
        (ValueError("bad row"), False),
    ],
)
def test_outage_classification(error: Exception, outage: bool) -> None:
    assert is_outage(error) is outage


def test_main_runs_the_indexer_with_signal_handlers(monkeypatch: pytest.MonkeyPatch) -> None:
    ran: list[bool] = []
    monkeypatch.setattr(SearchIndexer, "run_forever", lambda self: ran.append(True))
    monkeypatch.setattr(indexer_module, "configure_logging", lambda _level: None)
    handlers: dict[int, object] = {}
    monkeypatch.setattr(indexer_module.signal, "signal", lambda s, h: handlers.setdefault(s, h))

    assert indexer_module.main() == 0
    assert ran == [True]
    assert set(handlers) == {indexer_module.signal.SIGINT, indexer_module.signal.SIGTERM}
