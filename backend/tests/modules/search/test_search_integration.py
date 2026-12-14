"""GET /api/v1/search against a real Elasticsearch (FR-51, FR-52, NFR-04, NFR-22).

Rows are written in the rolled-back test session and indexed through the owning modules,
as the indexer would index them, into indices of a prefix of this module's own, which are
deleted at the end. The English analyzer, the BM25 ranking and the `html` highlighter are
Elasticsearch's own here. Without a cluster the tests are skipped locally and fail in CI.
"""

from __future__ import annotations

import os
import socket
import uuid
from collections.abc import Callable, Generator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.account.models import User
from app.modules.article.models import Article, ArticleStatus, ArticleTag, Tag
from app.modules.community.models import Community, CommunityStatus
from app.modules.issue.models import Issue, IssueTag
from app.modules.post.models import Post
from app.modules.search import get_search_repository, service
from app.modules.search.repository import SearchRepository, build_client
from tests.factories import make_tag, make_topic
from tests.postgres import requires_postgres

pytestmark = requires_postgres

URL = "/api/v1/search"
NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


@pytest.fixture(scope="module")
def real_repository() -> Generator[SearchRepository, None, None]:
    settings = get_settings()
    repository = SearchRepository(
        build_client(settings), prefix=f"itest-search-{uuid.uuid4().hex[:8]}"
    )
    if not repository.ping():
        reason = f"Elasticsearch is not reachable at {settings.ELASTICSEARCH_URL}."
        if os.environ.get("CI"):
            pytest.fail(reason)
        pytest.skip(reason)
    repository.ensure_indices()
    try:
        yield repository
    finally:
        repository.client.options(ignore_status=404).indices.delete(index=repository.index_names())
        repository.client.close()


@pytest.fixture
def api(client: TestClient, real_repository: SearchRepository) -> TestClient:
    client.app.dependency_overrides[get_search_repository] = lambda: real_repository
    return client


@pytest.fixture
def caller(make_member: Callable[..., User], auth_headers) -> dict[str, str]:
    return auth_headers(make_member())


@pytest.fixture
def index(session: Session, real_repository: SearchRepository) -> Callable[..., None]:
    """Index entities through their owning module, then make them searchable."""

    def put(*entities: object) -> None:
        for entity in entities:
            entity_type = {
                Post: "post",
                Article: "article",
                Issue: "issue",
                Community: "community",
                User: "user",
            }[type(entity)]
            document = service.SOURCES[entity_type].load(session, entity.id)  # type: ignore[attr-defined]
            if document is not None:
                real_repository.put(entity_type, document)
        real_repository.client.indices.refresh(index=real_repository.index_names())

    return put


def _post(session: Session, author: User, body: str, **fields: Any) -> Post:
    post = Post(author_id=author.id, body=body, **{"created_at": NOW, **fields})
    session.add(post)
    session.flush()
    return post


def _article(
    session: Session,
    author: User,
    title: str,
    body: str,
    *,
    tags: tuple[Tag, ...] = (),
    status: ArticleStatus = ArticleStatus.PUBLISHED,
) -> Article:
    published = status == ArticleStatus.PUBLISHED
    article = Article(
        author_id=author.id,
        title=title,
        body_md=body,
        topic_id=make_topic(session).id if published else None,
        status=status,
        published_at=NOW if published else None,
        created_at=NOW,
    )
    session.add(article)
    session.flush()
    session.add_all([ArticleTag(article_id=article.id, tag_id=tag.id) for tag in tags])
    session.flush()
    session.expire(article, ["tags"])
    return article


def _issue(
    session: Session, author: User, title: str, body: str, *, tags: tuple[Tag, ...] = ()
) -> Issue:
    issue = Issue(author_id=author.id, title=title, body_md=body, created_at=NOW)
    session.add(issue)
    session.flush()
    session.add_all([IssueTag(issue_id=issue.id, tag_id=tag.id) for tag in tags])
    session.flush()
    return issue


def _community(
    session: Session,
    name: str,
    description: str | None = None,
    status: CommunityStatus = CommunityStatus.APPROVED,
) -> Community:
    community = Community(
        name=name,
        slug=f"c-{uuid.uuid4().hex[:10]}",
        description=description,
        status=status,
        reviewed_at=None if status == CommunityStatus.PENDING else NOW,
        archived_at=NOW if status == CommunityStatus.ARCHIVED else None,
        created_at=NOW,
    )
    session.add(community)
    session.flush()
    return community


def _search(api: TestClient, headers: dict[str, str], **params: Any) -> dict[str, Any]:
    response = api.get(URL, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_seeded_keyword_finds_every_type_with_highlights(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    user = make_member(display_name="Quantized Ada", bio="Working on model quantization.")
    post = _post(session, author, "Quantizing a model to 4 bits")
    article = _article(session, author, "A guide to quantization", "Fewer bits per weight.")
    issue = _issue(session, author, "OOM on a small GPU", "Should I quantize the model?")
    community = _community(session, "Quantization Lab", "Smaller and faster models.")
    index(post, article, issue, community, user)

    body = _search(api, caller, q="quantization")

    hits = {hit["type"]: hit for hit in body["items"]}
    assert set(hits) == {"post", "article", "issue", "community", "user"}
    assert body["total"] == 5
    assert hits["post"]["id"] == str(post.id)
    assert hits["article"]["author"]["id"] == str(author.id)
    assert hits["user"]["username"] == user.username
    # The English analyzer stems "quantizing", "quantize" and "quantization" alike.
    for hit in body["items"]:
        marked = [s["text"] for h in hit["highlights"] for s in h["segments"] if s["match"]]
        assert marked, hit
        assert all(text.lower().startswith("quantiz") for text in marked), hit


def test_title_match_ranks_above_a_body_only_match(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    body_only = _article(session, author, "Shrinking networks", "Notes on distillation.")
    titled = _article(session, author, "Distillation explained", "Teacher and student.")
    post = _post(session, author, "Distillation worked for us")
    index(body_only, titled, post)

    ids = [hit["id"] for hit in _search(api, caller, q="distillation")["items"]]

    assert ids[0] == str(titled.id)
    assert ids.index(str(titled.id)) < ids.index(str(body_only.id))
    assert set(ids) == {str(titled.id), str(body_only.id), str(post.id)}


def test_equal_scores_are_ordered_newest_first(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    posts = [
        _post(session, author, "Reranker", created_at=NOW - timedelta(hours=hours))
        for hours in (3, 1, 2)
    ]
    index(*posts)

    ids = [hit["id"] for hit in _search(api, caller, q="reranker", type="post")["items"]]

    assert ids == [str(posts[1].id), str(posts[2].id), str(posts[0].id)]


def test_type_and_tag_filters_return_only_matching_hits(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    llm = make_tag(session)
    tagged_article = _article(session, author, "Tokenizer tricks", "tokenizer", tags=(llm,))
    untagged_article = _article(session, author, "Tokenizer basics", "tokenizer")
    tagged_issue = _issue(session, author, "Tokenizer bug", "tokenizer", tags=(llm,))
    post = _post(session, author, "My tokenizer")
    index(tagged_article, untagged_article, tagged_issue, post)

    def ids(**params: Any) -> set[str]:
        return {hit["id"] for hit in _search(api, caller, q="tokenizer", **params)["items"]}

    assert ids(type="post") == {str(post.id)}
    assert ids(type="article") == {str(tagged_article.id), str(untagged_article.id)}
    assert ids(type="article", tag_id=str(llm.id)) == {str(tagged_article.id)}
    assert ids(tag_id=str(llm.id)) == {str(tagged_article.id), str(tagged_issue.id)}
    response = api.get(
        URL, params={"q": "tokenizer", "type": "user", "tag_id": str(llm.id)}, headers=caller
    )
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "tag_id"


def test_drafts_hidden_communities_and_deleted_items_never_appear(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member(email="secretinbox@example.com")
    draft = _article(session, author, "Mixture of experts", "moe", status=ArticleStatus.DRAFT)
    pending = _community(session, "Mixture Club", status=CommunityStatus.PENDING)
    archived = _community(session, "Mixture Archive", status=CommunityStatus.ARCHIVED)
    hidden_post = _post(session, author, "mixture", community_id=archived.id)
    deleted = _post(session, author, "mixture of experts again")
    later_archived = _community(session, "Mixture Lab")
    later_hidden_post = _post(session, author, "mixture", community_id=later_archived.id)
    index(draft, pending, archived, hidden_post, deleted, later_archived, later_hidden_post)

    session.delete(deleted)
    later_archived.status = CommunityStatus.ARCHIVED
    later_archived.archived_at = NOW
    session.flush()

    assert _search(api, caller, q="mixture")["items"] == []
    assert _search(api, caller, q="secretinbox")["total"] == 0


def test_user_text_with_markup_comes_back_as_text(
    api: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
    shared_text_inputs: tuple[str, ...],
) -> None:
    author = make_member()
    payloads = [line for line in shared_text_inputs if line.strip()]
    posts = {
        _post(session, author, f"{payload} embeddings", created_at=NOW - timedelta(seconds=n)).id: (
            f"{payload} embeddings"
        )
        for n, payload in enumerate(payloads)
    }
    index(*[session.get(Post, post_id) for post_id in posts])

    response = api.get(URL, params={"q": "embeddings", "size": 50}, headers=caller)

    assert response.status_code == 200
    assert "<mark" not in response.text
    items = response.json()["items"]
    assert len(items) == len(payloads)
    for hit in items:
        stored = posts[uuid.UUID(hit["id"])]
        (highlight,) = hit["highlights"]
        text = "".join(segment["text"] for segment in highlight["segments"])
        assert text in stored, (text, stored)
        assert [s["text"] for s in highlight["segments"] if s["match"]] == ["embeddings"]


def test_search_returns_503_while_the_feed_keeps_working_when_elasticsearch_is_down(
    api: TestClient, caller
) -> None:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    settings = get_settings().model_copy(update={"ELASTICSEARCH_URL": f"http://127.0.0.1:{port}"})
    stopped = SearchRepository(build_client(settings), prefix="stopped")
    api.app.dependency_overrides[get_search_repository] = lambda: stopped

    search = api.get(URL, params={"q": "anything"}, headers=caller)
    feed = api.get("/api/v1/feed", headers=caller)
    health = api.get("/health")

    assert search.status_code == 503
    assert search.json()["code"] == "service_unavailable"
    assert search.json()["detail"] == "Search is unavailable right now."
    assert feed.status_code == 200
    assert health.status_code == 200
    assert health.json()["dependencies"]["elasticsearch"] == "down"
