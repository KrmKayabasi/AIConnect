"""GET /api/v1/search against PostgreSQL and the fake Elasticsearch (FR-51, FR-52, NFR-22).

Rows are written in the rolled-back test session and indexed through the owning modules'
`get_search_document`, as the indexer would index them.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from elastic_transport import ConnectionTimeout
from elasticsearch import BadRequestError, NotFoundError
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.account.models import User
from app.modules.article.models import Article, ArticleStatus, ArticleTag, Tag
from app.modules.community.models import Community, CommunityStatus
from app.modules.issue.models import Issue, IssueStatus, IssueTag
from app.modules.post.models import Post
from app.modules.search import service
from app.modules.search.repository import SearchRepository
from tests.factories import make_tag, make_topic
from tests.modules.search.fakes import FakeElasticsearch, api_error, connection_error
from tests.postgres import requires_postgres

pytestmark = requires_postgres

URL = "/api/v1/search"
NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


@pytest.fixture
def caller(make_member: Callable[..., User], auth_headers) -> dict[str, str]:
    return auth_headers(make_member())


@pytest.fixture
def index(session: Session, search_repository: SearchRepository) -> Callable[..., None]:
    """Index entities through their owning module, as the indexer does on an event."""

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
            assert document is not None, entity
            search_repository.put(entity_type, document)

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
    created_at: datetime = NOW,
) -> Article:
    published = status == ArticleStatus.PUBLISHED
    article = Article(
        author_id=author.id,
        title=title,
        body_md=body,
        topic_id=make_topic(session).id if published else None,
        status=status,
        published_at=created_at if published else None,
        created_at=created_at,
    )
    session.add(article)
    session.flush()
    session.add_all([ArticleTag(article_id=article.id, tag_id=tag.id) for tag in tags])
    session.flush()
    session.expire(article, ["tags"])
    return article


def _issue(
    session: Session,
    author: User,
    title: str,
    body: str,
    *,
    tags: tuple[Tag, ...] = (),
    created_at: datetime = NOW,
) -> Issue:
    issue = Issue(author_id=author.id, title=title, body_md=body, created_at=created_at)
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


def _search(client: TestClient, headers: dict[str, str], **params: Any):
    return client.get(URL, params=params, headers=headers)


def _field_error(response) -> tuple[str, str]:
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["code"] == "validation_error"
    (error,) = body["errors"]
    return error["field"], error["message"]


# --- Validation -----------------------------------------------------------------------


def test_requires_a_signed_in_member(client: TestClient) -> None:
    response = client.get(URL, params={"q": "anything"})

    assert response.status_code == 401


@pytest.mark.parametrize("q", ["", "   ", "\t\n"])
def test_rejects_a_blank_keyword_on_q(client: TestClient, caller, q: str) -> None:
    field, _ = _field_error(_search(client, caller, q=q))

    assert field == "q"


def test_rejects_a_missing_keyword_on_q(client: TestClient, caller) -> None:
    response = client.get(URL, headers=caller)

    assert _field_error(response)[0] == "q"


def test_rejects_a_keyword_over_the_length_limit_on_q(client: TestClient, caller) -> None:
    limit = get_settings().SEARCH_QUERY_MAX_LENGTH

    assert _search(client, caller, q="a" * limit).status_code == 200
    field, message = _field_error(_search(client, caller, q="a" * (limit + 1)))
    assert field == "q"
    assert str(limit) in message


def test_surrounding_whitespace_does_not_count_against_the_limit(
    client: TestClient, caller, es: FakeElasticsearch
) -> None:
    limit = get_settings().SEARCH_QUERY_MAX_LENGTH

    response = _search(client, caller, q=f"  {'a' * limit}  ")

    assert response.status_code == 200
    (full, *_) = es.state.searches[-1]["query"]["bool"]["must"][0]["dis_max"]["queries"]
    assert full["multi_match"]["query"] == "a" * limit


@pytest.mark.parametrize("entity_type", ["post", "community", "user"])
def test_rejects_a_tag_with_a_type_that_has_no_tags_on_tag_id(
    client: TestClient, caller, es: FakeElasticsearch, entity_type: str
) -> None:
    field, _ = _field_error(
        _search(client, caller, q="llm", type=entity_type, tag_id=str(uuid.uuid4()))
    )

    assert field == "tag_id"
    assert es.state.searches == []


@pytest.mark.parametrize("entity_type", ["article", "issue"])
def test_accepts_a_tag_with_articles_and_issues(
    client: TestClient, caller, entity_type: str
) -> None:
    response = _search(client, caller, q="llm", type=entity_type, tag_id=str(uuid.uuid4()))

    assert response.status_code == 200


def test_rejects_a_page_beyond_the_result_window_on_page(
    client: TestClient, caller, es: FakeElasticsearch
) -> None:
    window = get_settings().SEARCH_MAX_RESULT_WINDOW
    last_page = window // 50

    assert _search(client, caller, q="llm", page=last_page, size=50).status_code == 200
    field, _ = _field_error(_search(client, caller, q="llm", page=last_page + 1, size=50))
    assert field == "page"
    assert len(es.state.searches) == 1


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"size": 0}, "size"),
        ({"size": 51}, "size"),
        ({"page": 0}, "page"),
        ({"type": "group"}, "type"),
        ({"tag_id": "not-a-uuid"}, "tag_id"),
    ],
)
def test_rejects_out_of_range_parameters(
    client: TestClient, caller, params: dict[str, Any], field: str
) -> None:
    assert _field_error(_search(client, caller, q="llm", **params))[0] == field


def test_no_match_is_an_empty_page(client: TestClient, caller) -> None:
    response = _search(client, caller, q="nothing-matches-this", page=2, size=5)

    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "page": 2, "size": 5}


# --- The Elasticsearch request ----------------------------------------------------------


def test_searches_every_index_with_the_configured_timeout(
    client: TestClient, caller, es: FakeElasticsearch
) -> None:
    settings = get_settings()

    _search(client, caller, q="llm", page=2, size=10)

    (request,) = es.state.searches
    assert request["index"] == [
        "test-posts",
        "test-articles",
        "test-issues",
        "test-communities",
        "test-users",
    ]
    assert request["from_"] == 10
    assert request["size"] == 10
    assert request["track_total_hits"] is True
    assert request["sort"][0] == {"_score": {"order": "desc"}}
    assert request["highlight"]["encoder"] == "html"
    assert request["highlight"]["fragment_size"] == settings.SEARCH_HIGHLIGHT_FRAGMENT_SIZE
    assert request["highlight"]["number_of_fragments"] == settings.SEARCH_HIGHLIGHT_FRAGMENTS
    assert es.state.request_timeouts == [settings.SEARCH_REQUEST_TIMEOUT_SECONDS]


def test_a_type_searches_its_index_only(client: TestClient, caller, es: FakeElasticsearch) -> None:
    _search(client, caller, q="llm", type="community")

    assert es.state.searches[0]["index"] == ["test-communities"]


def test_a_tag_without_a_type_searches_articles_and_issues(
    client: TestClient, caller, es: FakeElasticsearch
) -> None:
    tag_id = uuid.uuid4()

    _search(client, caller, q="llm", tag_id=str(tag_id))

    (request,) = es.state.searches
    assert request["index"] == ["test-articles", "test-issues"]
    assert request["query"]["bool"]["filter"] == [{"term": {"tag_ids": str(tag_id)}}]


# --- Unavailable (NFR-22) ---------------------------------------------------------------


@pytest.mark.parametrize(
    "error",
    [
        pytest.param(connection_error(), id="connection-refused"),
        pytest.param(ConnectionTimeout("timed out"), id="timeout"),
        pytest.param(api_error(BadRequestError, 503, "unavailable"), id="http-503"),
        pytest.param(api_error(NotFoundError, 404, "index_not_found_exception"), id="no-index"),
    ],
)
def test_returns_503_when_elasticsearch_cannot_answer(
    client: TestClient, caller, es: FakeElasticsearch, error: Exception
) -> None:
    es.state.fail_search.append(error)

    response = _search(client, caller, q="llm")

    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "service_unavailable"
    assert body["detail"] == "Search is unavailable right now."


def test_other_modules_keep_working_while_elasticsearch_is_down(
    client: TestClient, caller, es: FakeElasticsearch
) -> None:
    es.state.down = True

    assert _search(client, caller, q="llm").status_code == 503
    assert client.get("/api/v1/feed", headers=caller).status_code == 200
    assert client.get("/api/v1/users/me", headers=caller).status_code == 200


def test_a_rejected_request_is_not_reported_as_an_outage(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    es.state.fail_search.append(api_error(BadRequestError, 400, "search_phase_execution"))

    with pytest.raises(BadRequestError):
        service.search(session, search_repository, get_settings(), q="llm")


# --- Hits -----------------------------------------------------------------------------


def test_finds_every_type_with_its_identity_author_and_highlights(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member(display_name="Burak")
    found_user = make_member(display_name="Quantization Fan", bio="I study quantization.")
    post = _post(session, author, "Trying quantization on a small GPU")
    article = _article(session, author, "Model quantization", "How to shrink a model.")
    issue = _issue(session, author, "OOM error", "Would quantization help here?")
    community = _community(session, "Quantization Club", "Smaller models.")
    index(post, article, issue, community, found_user)

    response = _search(client, caller, q="quantization")

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 5
    hits = {hit["type"]: hit for hit in body["items"]}
    assert set(hits) == {"post", "article", "issue", "community", "user"}

    assert hits["post"]["id"] == str(post.id)
    assert hits["post"]["title_or_excerpt"] == "Trying quantization on a small GPU"
    assert hits["post"]["author"] == {
        "id": str(author.id),
        "username": author.username,
        "display_name": "Burak",
        "avatar_url": None,
    }
    assert hits["post"]["username"] is None
    assert hits["post"]["highlights"] == [
        {
            "field": "body",
            "segments": [
                {"text": "Trying ", "match": False},
                {"text": "quantization", "match": True},
                {"text": " on a small GPU", "match": False},
            ],
        }
    ]
    assert hits["article"]["title_or_excerpt"] == "Model quantization"
    assert hits["article"]["author"]["id"] == str(author.id)
    assert hits["issue"]["title_or_excerpt"] == "OOM error"
    assert hits["issue"]["highlights"][0]["field"] == "body"
    assert hits["community"]["title_or_excerpt"] == "Quantization Club"
    assert hits["community"]["author"] is None
    assert hits["user"]["title_or_excerpt"] == "Quantization Fan"
    assert hits["user"]["username"] == found_user.username
    assert hits["user"]["author"] is None
    assert [h["field"] for h in hits["user"]["highlights"]] == ["display_name", "bio"]
    assert hits["user"]["created_at"]
    assert {kind: hit["status"] for kind, hit in hits.items()} == {
        "post": None,
        "article": None,
        "issue": "open",
        "community": None,
        "user": None,
    }


def test_an_issue_hit_shows_its_current_status(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    issue = _issue(session, make_member(), "Quantization OOM", "body")
    index(issue)
    # Closed after it was indexed: the hit follows the database, not the older document.
    issue.status = IssueStatus.CLOSED
    issue.closed_at = datetime.now(UTC)
    session.commit()

    [hit] = _search(client, caller, q="quantization").json()["items"]

    assert hit["id"] == str(issue.id)
    assert hit["status"] == "closed"


def test_a_partial_name_finds_the_member_while_it_is_being_typed(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    mira = make_member(display_name="Mira Kaya")
    other = make_member(display_name="Deniz Aksoy", bio="Mirrors and lenses.")
    post = _post(session, other, "Mirage of a model")
    index(mira, other, post)

    response = _search(client, caller, q="mir", type="user")

    assert response.status_code == 200
    items = response.json()["items"]
    assert [hit["id"] for hit in items] == [str(mira.id)]
    assert items[0]["highlights"][0] == {
        "field": "display_name",
        "segments": [{"text": "Mira", "match": True}, {"text": " Kaya", "match": False}],
    }


def test_title_match_ranks_above_a_body_only_match_then_newest_first(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    body_only = _article(
        session, author, "Shrinking models", "Notes on pruning.", created_at=NOW + timedelta(1)
    )
    titled = _article(session, author, "Pruning guide", "Step by step.", created_at=NOW)
    older_post = _post(session, author, "pruning", created_at=NOW - timedelta(days=2))
    newer_post = _post(session, author, "pruning", created_at=NOW - timedelta(days=1))
    index(body_only, titled, older_post, newer_post)

    response = _search(client, caller, q="pruning")

    ids = [hit["id"] for hit in response.json()["items"]]
    assert ids[0] == str(titled.id)
    assert ids[1:] == [str(body_only.id), str(newer_post.id), str(older_post.id)]


def test_pages_split_the_ordered_hits_with_an_exact_total(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    posts = [
        _post(session, author, "diffusion", created_at=NOW - timedelta(minutes=n)) for n in range(5)
    ]
    index(*posts)

    first = _search(client, caller, q="diffusion", page=1, size=2).json()
    third = _search(client, caller, q="diffusion", page=3, size=2).json()

    assert first["total"] == third["total"] == 5
    assert [hit["id"] for hit in first["items"]] == [str(posts[0].id), str(posts[1].id)]
    assert [hit["id"] for hit in third["items"]] == [str(posts[4].id)]


def test_type_and_tag_filters_return_only_matching_hits(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    llm = make_tag(session)
    other = make_tag(session)
    tagged_article = _article(session, author, "LLM serving", "serving", tags=(llm,))
    other_article = _article(session, author, "Serving", "serving", tags=(other,))
    tagged_issue = _issue(session, author, "Serving is slow", "serving", tags=(llm,))
    post = _post(session, author, "serving")
    index(tagged_article, other_article, tagged_issue, post)

    def ids(**params: Any) -> set[str]:
        response = _search(client, caller, q="serving", **params)
        assert response.status_code == 200
        return {hit["id"] for hit in response.json()["items"]}

    assert ids(type="post") == {str(post.id)}
    assert ids(type="article") == {str(tagged_article.id), str(other_article.id)}
    assert ids(type="article", tag_id=str(llm.id)) == {str(tagged_article.id)}
    assert ids(tag_id=str(llm.id)) == {str(tagged_article.id), str(tagged_issue.id)}
    assert ids(type="issue", tag_id=str(other.id)) == set()


def test_hits_that_are_gone_or_hidden_since_indexing_are_dropped(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    """The index may lag the database by up to 5 s (NFR-12); the page never shows it."""
    author = make_member()
    leaving = make_member(display_name="Transformer fan")
    community = _community(session, "Transformer Club")
    community_post = _post(session, author, "transformer", community_id=community.id)
    article = _article(session, author, "Transformer basics", "transformer")
    deleted_post = _post(session, author, "transformer")
    kept = _post(session, author, "transformer", created_at=NOW - timedelta(days=1))
    index(community, community_post, article, deleted_post, kept, leaving)

    community.status = CommunityStatus.ARCHIVED
    community.archived_at = NOW
    article.status = ArticleStatus.DRAFT
    article.topic_id = None
    article.published_at = None
    session.delete(deleted_post)
    session.delete(leaving)
    session.flush()

    body = _search(client, caller, q="transformer").json()

    assert [hit["id"] for hit in body["items"]] == [str(kept.id)]
    assert body["total"] == 6


def test_drafts_pending_communities_and_emails_never_reach_the_index(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    search_repository: SearchRepository,
    es: FakeElasticsearch,
) -> None:
    author = make_member(email="hiddenmailbox@example.com", display_name="Mailer")
    draft = _article(session, author, "Draft on RLHF", "rlhf", status=ArticleStatus.DRAFT)
    pending = _community(session, "RLHF Club", status=CommunityStatus.PENDING)
    archived = _community(session, "RLHF Old", status=CommunityStatus.ARCHIVED)
    for entity_type, entity in (
        ("article", draft),
        ("community", pending),
        ("community", archived),
        ("user", author),
    ):
        document = service.SOURCES[entity_type].load(session, entity.id)
        if document is not None:
            search_repository.put(entity_type, document)

    rlhf = _search(client, caller, q="rlhf").json()
    mail = _search(client, caller, q="hiddenmailbox").json()

    assert rlhf == {"items": [], "total": 0, "page": 1, "size": 20}
    assert mail["items"] == []
    assert "hiddenmailbox" not in str(es.docs("test-users"))


def test_user_text_with_markup_comes_back_as_text(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
    shared_text_inputs: tuple[str, ...],
) -> None:
    author = make_member()
    payloads = [line for line in shared_text_inputs if line.strip()]
    posts = [
        _post(session, author, f"{payload} keyword", created_at=NOW - timedelta(seconds=n))
        for n, payload in enumerate(payloads)
    ]
    index(*posts)

    response = _search(client, caller, q="keyword", size=50)

    assert response.status_code == 200
    items = {hit["id"]: hit for hit in response.json()["items"]}
    assert len(items) == len(payloads)
    for post, payload in zip(posts, payloads, strict=True):
        (highlight,) = items[str(post.id)]["highlights"]
        segments = highlight["segments"]
        assert "".join(s["text"] for s in segments) == f"{payload} keyword"
        assert [s for s in segments if s["match"]] == [{"text": "keyword", "match": True}]
    assert "<mark>" not in response.text


def test_a_page_is_loaded_with_a_fixed_number_of_queries(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    """One batch per type and one for the authors, however many hits the page has."""

    def queries_for(count: int, keyword: str) -> int:
        authors = [make_member() for _ in range(count)]
        index(*[_post(session, author, keyword) for author in authors])
        index(*[_issue(session, author, keyword, "body") for author in authors])
        statements: list[str] = []

        def record(_conn, _cursor, statement, *_args) -> None:
            if statement.lstrip().upper().startswith("SELECT"):
                statements.append(statement)

        bind = session.get_bind()
        event.listen(bind, "before_cursor_execute", record)
        try:
            response = _search(client, caller, q=keyword, size=50)
        finally:
            event.remove(bind, "before_cursor_execute", record)
        assert len(response.json()["items"]) == 2 * count
        return len(statements)

    assert queries_for(2, "alpha") == queries_for(8, "beta")


def test_a_long_post_is_shown_by_its_start(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
) -> None:
    author = make_member()
    words = " ".join(f"word{n}" for n in range(100))
    post = _post(session, author, f"bert\n\n{words}")
    index(post)

    (hit,) = _search(client, caller, q="bert").json()["items"]

    excerpt = hit["title_or_excerpt"]
    assert excerpt.startswith("bert word0 word1")
    assert len(excerpt) <= service.EXCERPT_LENGTH
    assert f"{excerpt} " in f"bert {words} "


def test_excerpt_of_one_long_word_is_cut_at_the_limit() -> None:
    assert service._excerpt("x" * 500) == "x" * service.EXCERPT_LENGTH
    assert service._excerpt("  short   text ") == "short text"


def test_hits_from_unknown_indices_or_with_bad_ids_are_skipped(
    search_repository: SearchRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    good = uuid.uuid4()

    def search(self, **_kwargs: Any) -> dict:
        return {
            "hits": {
                "total": {"value": 3, "relation": "eq"},
                "hits": [
                    {"_index": "other-posts", "_id": str(uuid.uuid4())},
                    {"_index": "test-posts", "_id": "not-a-uuid"},
                    {"_index": "test-posts", "_id": str(good), "highlight": {"body": ["x"]}},
                ],
            }
        }

    monkeypatch.setattr(FakeElasticsearch, "search", search)

    result = search_repository.search(["post"], {}, timeout_seconds=1.0)

    assert result.total == 3
    assert [(hit.entity_type, hit.entity_id) for hit in result.hits] == [("post", good)]
    assert result.hits[0].highlight == {"body": ["x"]}


def test_returns_503_when_the_hits_cannot_be_loaded_from_the_database(
    client: TestClient,
    caller,
    session: Session,
    make_member: Callable[..., User],
    index: Callable[..., None],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    index(_post(session, make_member(), "gradient"))

    def broken(_db: Session, _ids: object) -> dict:
        raise OperationalError("SELECT", {}, Exception("connection lost"))

    sources = {**service.SOURCES, "post": replace(service.SOURCES["post"], load_many=broken)}
    monkeypatch.setattr(service, "SOURCES", sources)

    response = _search(client, caller, q="gradient")

    assert response.status_code == 503
    assert response.json()["detail"] == "Search is unavailable right now."
