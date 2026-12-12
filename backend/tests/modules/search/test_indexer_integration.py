"""End-to-end indexing with PostgreSQL, Kafka and Elasticsearch (WBS-9.1).

Each step writes through the real services (which commit an outbox event), the relay
publishes it to a topic of its own, the indexer consumes it, and the test checks the index
afterwards. The test uses its own topic, consumer group and index prefix, and removes its
rows and indices at the end. Without a broker or a cluster it is skipped locally and fails
in CI (CI is set).
"""

from __future__ import annotations

import json
import os
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from redis import Redis
from sqlalchemy import Engine, delete
from sqlalchemy.orm import Session

from app.core import outbox, storage
from app.core.config import Settings, get_settings
from app.core.kafka import AdminClient, build_kafka_consumer, build_kafka_producer, ensure_topic
from app.core.outbox import EventOutbox
from app.core.outbox_relay import OutboxRelay
from app.modules.account import schemas as account_schemas
from app.modules.account import service as account_service
from app.modules.account.models import Role, User
from app.modules.article import articles
from app.modules.article import schemas as article_schemas
from app.modules.article.models import Tag, Topic
from app.modules.community import schemas as community_schemas
from app.modules.community import service as community_service
from app.modules.community.models import Community
from app.modules.issue import schemas as issue_schemas
from app.modules.issue import service as issue_service
from app.modules.issue.models import IssueStatus
from app.modules.post import schemas as post_schemas
from app.modules.post import service as post_service
from app.modules.search.indexer import SearchIndexer
from app.modules.search.repository import SearchRepository, build_client
from tests.factories import seed_roles
from tests.postgres import requires_postgres

PASSWORD = "Search_indexer_password_123"


def _unavailable(reason: str) -> None:
    if os.environ.get("CI"):
        pytest.fail(reason)
    pytest.skip(reason)


def _require_services(settings: Settings) -> None:
    if AdminClient is None:
        _unavailable("confluent-kafka is not installed in the current environment.")
    try:
        AdminClient({"bootstrap.servers": settings.KAFKA_BOOTSTRAP_SERVERS}).list_topics(
            timeout=2.0
        )
    except Exception as exc:
        _unavailable(f"Kafka is not reachable at {settings.KAFKA_BOOTSTRAP_SERVERS} ({exc}).")
    if not SearchRepository(build_client(settings), prefix="probe").ping():
        _unavailable(f"Elasticsearch is not reachable at {settings.ELASTICSEARCH_URL}.")


@contextmanager
def _session(engine: Engine) -> Generator[Session, None, None]:
    db = Session(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


class _Pipeline:
    """Relay the committed outbox rows, index every published event, refresh the index."""

    def __init__(self, engine: Engine, settings: Settings) -> None:
        self.settings = settings
        self.session_factory = lambda: _session(engine)
        self.relay = OutboxRelay(
            settings=settings,
            session_factory=self.session_factory,
            producer_factory=lambda: build_kafka_producer(settings),
            sleep_fn=lambda _s: None,
        )
        self.repository = SearchRepository(
            build_client(settings), prefix=settings.SEARCH_INDEX_PREFIX
        )
        self.indexer = SearchIndexer(
            settings=settings,
            session_factory=self.session_factory,
            consumer_factory=lambda: build_kafka_consumer(
                group_id=f"search-indexer-it-{uuid.uuid4().hex[:8]}",
                topics=[settings.CONTENT_EVENTS_TOPIC],
                settings=settings,
            ),
            repository_factory=lambda: self.repository,
        )
        assert self.indexer.prepare_indices()
        self.outcomes: list[str] = []

    def pump(self) -> None:
        published = self.relay.run_once()
        assert not published.failed, published.error
        processed = 0
        for _ in range(60):
            if processed >= published.published:
                break
            outcome = self.indexer.run_once()
            if outcome is not None:
                assert outcome in {"indexed", "removed", "ignored"}, outcome
                self.outcomes.append(outcome)
                processed += 1
        assert processed == published.published, (processed, published.published)
        self.repository.client.indices.refresh(index=self.repository.index_names())

    def ids(self, entity_type: str) -> set[str]:
        response = self.repository.client.search(
            index=self.repository.index_name(entity_type), query={"match_all": {}}, size=100
        )
        return {hit["_id"] for hit in response["hits"]["hits"]}

    def source(self, entity_type: str, entity_id: Any) -> dict[str, Any]:
        return self.repository.client.get(
            index=self.repository.index_name(entity_type), id=str(entity_id)
        )["_source"]

    def all_sources(self) -> str:
        response = self.repository.client.search(
            index=self.repository.index_names(), query={"match_all": {}}, size=500
        )
        return json.dumps([hit["_source"] for hit in response["hits"]["hits"]])

    def close(self) -> None:
        self.indexer._reset_consumer()
        self.relay._reset_producer(purge=False)
        self.repository.client.options(ignore_status=404).indices.delete(
            index=",".join(self.repository.index_names())
        )


def _register(db: Session, name: str) -> account_schemas.UserResponse:
    return account_service.register(
        db,
        account_schemas.RegisterRequest(
            username=name, email=f"{name}@private.example.com", password=PASSWORD
        ),
    )


@requires_postgres
def test_content_lifecycle_reaches_the_index_through_kafka(
    test_engine: Engine,
    redis_store: Redis,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    base = get_settings()
    suffix = uuid.uuid4().hex[:8]
    settings = Settings(
        _env_file=None,
        KAFKA_BOOTSTRAP_SERVERS=os.environ.get(
            "KAFKA_BOOTSTRAP_SERVERS", base.KAFKA_BOOTSTRAP_SERVERS
        ),
        ELASTICSEARCH_URL=os.environ.get("ELASTICSEARCH_URL", base.ELASTICSEARCH_URL),
        CONTENT_EVENTS_TOPIC=f"content.events.it-{suffix}",
        SEARCH_INDEX_PREFIX=f"it-{suffix}",
        OUTBOX_RELAY_HEARTBEAT_PATH=str(tmp_path / "relay"),
        SEARCH_INDEXER_HEARTBEAT_PATH=str(tmp_path / "indexer"),
    )
    _require_services(settings)
    ensure_topic(
        bootstrap_servers=settings.KAFKA_BOOTSTRAP_SERVERS,
        topic=settings.CONTENT_EVENTS_TOPIC,
        num_partitions=3,
    )
    # Services record events on the topic of this test instead of content.events.
    monkeypatch.setattr(outbox, "get_settings", lambda: settings)
    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"https://minio.test/{key}")
    monkeypatch.setattr(storage, "delete_objects", lambda _keys: None)

    user_ids: list[uuid.UUID] = []
    community_ids: list[uuid.UUID] = []
    taxonomy: list[Any] = []
    created_roles = False
    with _session(test_engine) as db:
        db.execute(delete(EventOutbox))
        if db.get(Role, 1) is None:
            seed_roles(db)
            created_roles = True
        topic = Topic(name=f"Search {suffix}", slug=f"search-{suffix}")
        tag = Tag(name=f"retrieval {suffix}", slug=f"retrieval-{suffix}")
        db.add_all([topic, tag])
        db.commit()
        taxonomy = [tag, topic]

    pipeline = _Pipeline(test_engine, settings)
    try:
        with _session(test_engine) as db:
            alice = _register(db, f"alice_{suffix}")
            bob = _register(db, f"bob_{suffix}")
            admin = _register(db, f"admin_{suffix}").model_copy(update={"role": "admin"})
        user_ids += [alice.id, bob.id, admin.id]
        pipeline.pump()
        assert {str(alice.id), str(bob.id)} <= pipeline.ids("user")

        # Post: create, edit, delete.
        with _session(test_engine) as db:
            post = post_service.create_post(
                db, author=alice, data=post_schemas.PostCreate(body="Sparse attention notes")
            )
        pipeline.pump()
        assert pipeline.source("post", post.id)["body"] == "Sparse attention notes"
        with _session(test_engine) as db:
            post_service.update_post(
                db,
                post_id=post.id,
                editor=alice,
                data=post_schemas.PostUpdate(body="Sparse attention, edited"),
            )
        pipeline.pump()
        assert pipeline.source("post", post.id)["body"] == "Sparse attention, edited"
        with _session(test_engine) as db:
            post_service.delete_post(db, post_id=post.id, actor=alice)
        pipeline.pump()
        assert str(post.id) not in pipeline.ids("post")

        # Article: publish, edit, delete.
        with _session(test_engine) as db:
            article = articles.publish(
                db,
                alice,
                article_schemas.ArticleCreate(
                    title="Retrieval augmented generation",
                    body_md="## Why\n\nGrounding answers in **documents**.",
                    topic_id=topic.id,
                    tag_ids=[tag.id],
                ),
            )
        pipeline.pump()
        assert pipeline.source("article", article.id)["tag_ids"] == [str(tag.id)]
        with _session(test_engine) as db:
            articles.update(
                db, alice, article.id, article_schemas.ArticleUpdate(title="RAG in practice")
            )
        pipeline.pump()
        assert pipeline.source("article", article.id)["title"] == "RAG in practice"
        with _session(test_engine) as db:
            articles.delete_article(db, alice, article.id)
        pipeline.pump()
        assert str(article.id) not in pipeline.ids("article")

        # Issue: open, edit, close, delete.
        with _session(test_engine) as db:
            issue = issue_service.create_issue(
                db,
                alice,
                issue_schemas.IssueCreate(
                    title="Loss diverges", body_md="After warmup.", tag_ids=[tag.id]
                ),
            )
        pipeline.pump()
        assert pipeline.source("issue", issue.id)["status"] == "open"
        with _session(test_engine) as db:
            issue_service.update_issue(
                db, alice, issue.id, issue_schemas.IssueUpdate(title="Loss diverges at 1e-3")
            )
            issue_service.set_status(db, alice, issue.id, IssueStatus.CLOSED)
        pipeline.pump()
        closed = pipeline.source("issue", issue.id)
        assert (closed["title"], closed["status"]) == ("Loss diverges at 1e-3", "closed")
        with _session(test_engine) as db:
            issue_service.delete_issue(db, alice, issue.id)
        pipeline.pump()
        assert str(issue.id) not in pipeline.ids("issue")

        # Community: a pending request is not searchable; approval is; archive removes it
        # together with its posts.
        with _session(test_engine) as db:
            request = community_service.create_request(
                db,
                user=bob,
                data=community_schemas.CommunityRequestCreate(
                    name=f"Search {suffix}", description="Information retrieval"
                ),
            )
        community_ids.append(request.id)
        pipeline.pump()
        assert str(request.id) not in pipeline.ids("community")
        with _session(test_engine) as db:
            community_service.review_request(
                db,
                user=admin,
                request_id=request.id,
                data=community_schemas.CommunityReview(status="approved"),
            )
            community_post = post_service.create_post(
                db,
                author=bob,
                data=post_schemas.PostCreate(body="Welcome", community_id=request.id),
            )
        pipeline.pump()
        assert str(request.id) in pipeline.ids("community")
        assert str(community_post.id) in pipeline.ids("post")
        with _session(test_engine) as db:
            community_service.archive_community(
                db,
                user=admin,
                community_id=request.id,
                data=community_schemas.CommunityArchive(status="archived"),
            )
        pipeline.pump()
        assert str(request.id) not in pipeline.ids("community")
        assert str(community_post.id) not in pipeline.ids("post")

        # Account deletion removes the user and all of their posts, articles and issues.
        with _session(test_engine) as db:
            kept = post_service.create_post(
                db, author=bob, data=post_schemas.PostCreate(body="Bob stays")
            )
            alice_items = [
                post_service.create_post(
                    db, author=alice, data=post_schemas.PostCreate(body="Alice again")
                ).id,
                articles.publish(
                    db,
                    alice,
                    article_schemas.ArticleCreate(
                        title="Leaving", body_md="Bye", topic_id=topic.id, tag_ids=[tag.id]
                    ),
                ).id,
                issue_service.create_issue(
                    db,
                    alice,
                    issue_schemas.IssueCreate(title="Last one", body_md="Bye", tag_ids=[tag.id]),
                ).id,
            ]
        pipeline.pump()
        assert {str(i) for i in alice_items} <= (
            pipeline.ids("post") | pipeline.ids("article") | pipeline.ids("issue")
        )
        with _session(test_engine) as db:
            account_service.delete_account(
                db,
                redis_store,
                alice.id,
                account_schemas.DeleteAccountRequest(password=PASSWORD),
                client_ip=None,
            )
        pipeline.pump()
        assert str(alice.id) not in pipeline.ids("user")
        indexed = pipeline.ids("post") | pipeline.ids("article") | pipeline.ids("issue")
        assert not {str(i) for i in alice_items} & indexed
        assert str(kept.id) in pipeline.ids("post")
        assert str(bob.id) in pipeline.ids("user")

        # Nothing private reached the index on the way.
        everything = pipeline.all_sources()
        assert "private.example.com" not in everything
        assert PASSWORD not in everything
    finally:
        pipeline.close()
        with _session(test_engine) as db:
            db.execute(delete(EventOutbox))
            db.execute(delete(Community).where(Community.id.in_(community_ids)))
            db.execute(delete(User).where(User.id.in_(user_ids)))
            for row in taxonomy:
                db.execute(delete(type(row)).where(type(row).id == row.id))
            if created_roles:
                # Other tests insert the roles in their own rolled-back transaction.
                db.execute(delete(Role))
            db.commit()
