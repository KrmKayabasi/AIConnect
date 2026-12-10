"""`make search-reindex`: rebuild every index from the database (WBS-9.1)."""

from __future__ import annotations

import json
import uuid
from contextlib import nullcontext
from datetime import UTC, datetime

import pytest
from sqlalchemy.orm import Session

from app.modules.account import service as account_service
from app.modules.article.models import ArticleStatus
from app.modules.community.models import CommunityStatus
from app.modules.issue import service as issue_service
from app.modules.post import service as post_service
from app.modules.post.models import Media, MediaKind
from app.modules.search import reindex as reindex_module
from app.modules.search import service
from app.modules.search.repository import SearchRepository
from tests.factories import make_article, make_community, make_issue, make_post, make_user
from tests.modules.search.fakes import FakeElasticsearch
from tests.postgres import requires_postgres


@requires_postgres
def test_reindex_writes_every_visible_entity_and_nothing_private(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session, email="indexed.author@secret.example.com", bio="Hi")
    now = datetime.now(UTC)
    approved = make_community(
        session, name="Approved", status=CommunityStatus.APPROVED, reviewed_at=now
    )
    archived = make_community(
        session,
        name="Archived",
        status=CommunityStatus.ARCHIVED,
        reviewed_at=now,
        archived_at=now,
    )
    pending = make_community(session, name="Pending secret community")
    rejected = make_community(
        session,
        name="Rejected secret community",
        status=CommunityStatus.REJECTED,
        reviewed_at=now,
        rejection_reason="No",
    )
    independent = make_post(session, author)
    in_approved = make_post(session, author, community_id=approved.id)
    in_archived = make_post(session, author, community_id=archived.id)
    media_key = f"media/{uuid.uuid4().hex}.webp"
    session.add(
        Media(
            owner_id=author.id,
            post_id=independent.id,
            position=0,
            kind=MediaKind.IMAGE,
            object_key=media_key,
            content_type="image/webp",
            size_bytes=1,
        )
    )
    published = make_article(session, author)
    draft = make_article(session, author)
    draft.status = ArticleStatus.DRAFT
    draft.published_at = None
    draft.title = "Unpublished secret draft"
    issue = make_issue(session, author)
    session.flush()

    # A document whose entity no longer exists, as left by a skipped event.
    stale_id = str(uuid.uuid4())
    search_repository.put("post", post_service.get_search_document(session, independent.id))
    es.docs("test-posts")[stale_id] = {
        **es.docs("test-posts")[str(independent.id)],
        "id": stale_id,
        "indexed_at": "2020-01-01T00:00:00.000+00:00",
    }

    result = service.reindex(
        session_factory=lambda: nullcontext(session),  # type: ignore[arg-type,return-value]
        repository=search_repository,
    )

    posts = set(es.docs("test-posts"))
    assert {str(independent.id), str(in_approved.id)} <= posts
    assert str(in_archived.id) not in posts
    assert stale_id not in posts
    assert result.removed["post"] >= 1
    assert str(published.id) in es.docs("test-articles")
    assert str(draft.id) not in es.docs("test-articles")
    assert str(issue.id) in es.docs("test-issues")
    communities = set(es.docs("test-communities"))
    assert str(approved.id) in communities
    assert not {str(archived.id), str(pending.id), str(rejected.id)} & communities
    assert str(author.id) in es.docs("test-users")

    everything = json.dumps({name: index.docs for name, index in es.state.indices.items()})
    for private in (
        "secret.example.com",
        "argon2-hash",
        media_key,
        "Unpublished secret draft",
        "Pending secret community",
        "Rejected secret community",
    ):
        assert private not in everything


@requires_postgres
def test_owning_modules_iterate_in_batches(session: Session) -> None:
    users = [make_user(session) for _ in range(3)]
    for user in users:
        make_issue(session, user)
    session.flush()

    user_ids = {d.id for d in account_service.iter_search_documents(session, batch_size=1)}
    assert {u.id for u in users} <= user_ids
    issue_docs = list(issue_service.iter_search_documents(session, batch_size=2))
    assert [d.id for d in issue_docs] == sorted(d.id for d in issue_docs)
    assert {d.author_id for d in issue_docs} >= {u.id for u in users}


def test_reindex_command_waits_for_elasticsearch_and_prints_counts(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    es = FakeElasticsearch()
    monkeypatch.setattr(reindex_module, "build_client", lambda _settings: es)
    monkeypatch.setattr(reindex_module, "configure_logging", lambda _level: None)
    used: list[SearchRepository] = []

    def fake_reindex(**kwargs: object) -> service.ReindexResult:
        used.append(kwargs["repository"])  # type: ignore[arg-type]
        return service.ReindexResult(written={"post": 3}, removed={"post": 1}, created_indices=[])

    monkeypatch.setattr(service, "reindex", fake_reindex)

    assert reindex_module.main(["--wait-seconds", "0"]) == 0
    assert "-posts: 3 written, 1 stale removed" in capsys.readouterr().out
    # A brief Elasticsearch outage is retried instead of stopping the run.
    assert used[0].outage_retries == reindex_module.REINDEX_OUTAGE_RETRIES > 0

    es.state.down = True
    assert reindex_module.main(["--wait-seconds", "0"]) == 1


def test_wait_for_elasticsearch_polls_until_the_deadline() -> None:
    es = FakeElasticsearch()
    es.state.down = True
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    now = {"t": 0.0}
    sleeps: list[float] = []

    def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        now["t"] += seconds
        if now["t"] >= 4:
            es.state.down = False

    assert reindex_module.wait_for_elasticsearch(
        repository, timeout_seconds=10, sleep_fn=sleep, clock=lambda: now["t"]
    )
    assert sleeps == [2.0, 2.0]

    es.state.down = True
    start = now["t"]

    def sleep_while_down(seconds: float) -> None:
        now["t"] += seconds

    assert not reindex_module.wait_for_elasticsearch(
        repository, timeout_seconds=3, sleep_fn=sleep_while_down, clock=lambda: now["t"]
    )
    assert now["t"] - start == 4.0
