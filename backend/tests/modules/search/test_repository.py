"""Index mappings and the Elasticsearch access layer of the search module (WBS-9.1)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from elastic_transport import ConnectionError as ESConnectionError
from elasticsearch import ApiError, BadRequestError, Elasticsearch

from app.core.config import Settings
from app.core.pagination import iterate_by_id
from app.modules.account.schemas import UserSearchDocument
from app.modules.article.schemas import ArticleSearchDocument
from app.modules.community.schemas import CommunitySearchDocument
from app.modules.issue.schemas import IssueSearchDocument
from app.modules.post.schemas import PostSearchDocument
from app.modules.search.indices import ENGLISH_TEXT, INDEX_SPECS, KEYWORD
from app.modules.search.repository import SearchRepository, SearchWriteError, build_client
from tests.modules.search.fakes import FakeElasticsearch, api_error, connection_error

DOCUMENT_SCHEMAS = {
    "post": PostSearchDocument,
    "article": ArticleSearchDocument,
    "issue": IssueSearchDocument,
    "community": CommunitySearchDocument,
    "user": UserSearchDocument,
}


@pytest.mark.parametrize("entity_type", sorted(DOCUMENT_SCHEMAS))
def test_every_document_field_is_mapped_and_nothing_else(entity_type: str) -> None:
    spec = INDEX_SPECS[entity_type]
    assert set(DOCUMENT_SCHEMAS[entity_type].model_fields) == spec.mapped_fields - {"indexed_at"}
    body = spec.body()
    assert body["mappings"]["dynamic"] == "strict"
    assert body["mappings"]["properties"]["created_at"] == {"type": "date"}


def test_mappings_use_the_english_analyzer_and_keywords_from_the_issue() -> None:
    expected_text = {
        "post": {"body"},
        "article": {"title", "body"},
        "issue": {"title", "body"},
        "community": {"name", "description"},
        "user": {"display_name", "username", "bio"},
    }
    for entity_type, fields in expected_text.items():
        properties = INDEX_SPECS[entity_type].body()["mappings"]["properties"]
        for name in fields:
            assert properties[name]["analyzer"] == ENGLISH_TEXT["analyzer"], (entity_type, name)
        for name in ("id", "type", "author_id", "community_id", "tag_ids", "status"):
            if name in properties:
                assert properties[name] == KEYWORD, (entity_type, name)


def _post(body: str = "Hello") -> PostSearchDocument:
    return PostSearchDocument(
        id=uuid.uuid4(),
        author_id=uuid.uuid4(),
        community_id=None,
        body=body,
        created_at=datetime.now(UTC),
    )


def test_ensure_indices_creates_missing_indices_once_and_recreates_on_request() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]

    assert repository.ensure_indices() == repository.index_names()
    assert repository.index_names()[0] == "unit-posts"
    repository.put("post", _post())
    assert repository.ensure_indices() == []
    assert len(es.docs("unit-posts")) == 1

    assert repository.ensure_indices(recreate=True) == repository.index_names()
    assert es.docs("unit-posts") == {}


def test_ensure_indices_tolerates_a_concurrent_create_but_not_other_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    monkeypatch.setattr(es.indices, "exists", lambda *, index: False)

    def create_conflict(**_kwargs):
        raise api_error(BadRequestError, 400, "resource_already_exists_exception")

    monkeypatch.setattr(es.indices, "create", create_conflict)
    assert repository.ensure_indices() == []

    def create_invalid(**_kwargs):
        raise api_error(BadRequestError, 400, "mapper_parsing_exception")

    monkeypatch.setattr(es.indices, "create", create_invalid)
    with pytest.raises(BadRequestError):
        repository.ensure_indices()


def test_writes_reject_unknown_entities_and_ignore_missing_documents() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    repository.ensure_indices()

    with pytest.raises(ValueError, match="comment"):
        repository.index_name("comment")
    repository.remove("post", uuid.uuid4())  # already gone: no error


def test_remove_matching_refreshes_first_and_reports_failures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    repository.ensure_indices()
    mine, other = _post(), _post()
    repository.put("post", mine)
    repository.put("post", other)

    assert repository.remove_matching(["post"], "author_id", mine.author_id) == 1
    assert set(es.docs("unit-posts")) == {str(other.id)}
    assert es.state.refreshes == 1

    monkeypatch.setattr(
        es,
        "delete_by_query",
        lambda **_kwargs: {"deleted": 0, "failures": [{"cause": "shard failed"}]},
    )
    with pytest.raises(SearchWriteError, match="shard failed"):
        repository.remove_matching(["post"], "author_id", other.author_id)


def test_bulk_put_and_remove_stale() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    repository.ensure_indices()
    old = _post("old")
    repository.put("post", old)
    es.docs("unit-posts")[str(old.id)]["indexed_at"] = "2020-01-01T00:00:00.000+00:00"

    fresh = [_post(f"post {n}") for n in range(5)]
    assert repository.bulk_put("post", iter(fresh), chunk_size=2) == 5
    assert repository.remove_stale("post", indexed_before=datetime.now(UTC) - timedelta(1)) == 1
    assert set(es.docs("unit-posts")) == {str(p.id) for p in fresh}


def test_bulk_put_raises_when_an_item_fails() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    repository.ensure_indices()
    del es.state.indices["unit-posts"].mappings["properties"]["body"]

    with pytest.raises(SearchWriteError, match="strict_dynamic_mapping_exception"):
        repository.bulk_put("post", [_post()])


def test_bulk_put_raises_a_write_error_even_when_no_item_names_the_error() -> None:
    class _ErrorsWithoutDetail:
        def bulk(self, *, operations: list) -> dict:
            return {"errors": True, "items": [{"create": {"status": 500}}]}

    repository = SearchRepository(_ErrorsWithoutDetail(), prefix="unit")  # type: ignore[arg-type]
    with pytest.raises(SearchWriteError, match="no item reported its error"):
        repository.bulk_put("post", [_post()])


def test_outage_retries_repeat_bulk_writes_and_deletes_with_backoff() -> None:
    es = FakeElasticsearch()
    sleeps: list[float] = []
    repository = SearchRepository(
        es,  # type: ignore[arg-type]
        prefix="unit",
        outage_retries=2,
        sleep_fn=sleeps.append,
    )
    repository.ensure_indices()

    es.state.fail_next.extend([connection_error(), api_error(ApiError, 503, "unavailable")])
    assert repository.bulk_put("post", [_post()]) == 1
    assert sleeps == [1.0, 2.0]

    sleeps.clear()
    es.state.fail_next.append(connection_error())
    assert repository.remove_stale("post", indexed_before=datetime.now(UTC) + timedelta(1)) == 1
    assert sleeps == [1.0]

    # Out of retries, the outage reaches the caller.
    es.state.fail_next.extend(connection_error() for _ in range(3))
    with pytest.raises(ESConnectionError):
        repository.bulk_put("post", [_post()])


def test_outage_retries_never_repeat_a_rejected_request() -> None:
    es = FakeElasticsearch()
    sleeps: list[float] = []
    repository = SearchRepository(
        es,  # type: ignore[arg-type]
        prefix="unit",
        outage_retries=5,
        sleep_fn=sleeps.append,
    )
    repository.ensure_indices()
    es.state.fail_next.append(api_error(BadRequestError, 400, "parsing_exception"))
    with pytest.raises(BadRequestError):
        repository.bulk_put("post", [_post()])
    assert sleeps == []


def test_without_outage_retries_errors_reach_the_caller_at_once() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    repository.ensure_indices()
    es.state.fail_next.append(connection_error())
    with pytest.raises(ESConnectionError):
        repository.bulk_put("post", [_post()])


def test_ping_never_raises() -> None:
    es = FakeElasticsearch()
    repository = SearchRepository(es, prefix="unit")  # type: ignore[arg-type]
    assert repository.ping() is True
    es.state.down = True
    assert repository.ping() is False

    class _Exploding:
        def ping(self) -> bool:
            raise RuntimeError("socket closed")

    assert SearchRepository(_Exploding(), prefix="unit").ping() is False  # type: ignore[arg-type]


def test_build_client_points_at_the_configured_url() -> None:
    client = build_client(Settings(_env_file=None, ELASTICSEARCH_URL="http://search.internal:9200"))
    assert isinstance(client, Elasticsearch)
    node = client.transport.node_pool.all()[0]
    assert (node.config.host, node.config.port) == ("search.internal", 9200)


def test_iterate_by_id_reads_in_batches() -> None:
    ids = sorted(uuid.uuid4() for _ in range(5))
    calls: list[tuple[uuid.UUID | None, int]] = []

    def fetch(after: uuid.UUID | None, limit: int) -> list[uuid.UUID]:
        calls.append((after, limit))
        rest = [i for i in ids if after is None or i > after]
        return rest[:limit]

    assert list(iterate_by_id(fetch, id_of=lambda i: i, batch_size=2)) == ids
    assert calls == [(None, 2), (ids[1], 2), (ids[3], 2)]
    with pytest.raises(ValueError):
        list(iterate_by_id(fetch, id_of=lambda i: i, batch_size=0))
