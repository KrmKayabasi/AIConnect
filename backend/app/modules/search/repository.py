"""Elasticsearch reads and writes of the search module (WBS-9.1).

The search index is this module's own store, as tables are for the other modules. Nothing
here decides what is searchable: callers pass documents that the owning modules built.
Errors of the Elasticsearch client reach the caller unchanged, so the indexer can tell an
outage (retry without limit) from a bad event (retry a few times, then skip). The reindex
command instead asks the repository to retry its bulk writes and deletes a few times.
"""

from __future__ import annotations

import logging
import time
import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from itertools import batched
from typing import Any

from elastic_transport import ConnectionError as ESConnectionError
from elastic_transport import ConnectionTimeout as ESConnectionTimeout
from elasticsearch import ApiError, BadRequestError, Elasticsearch

from app.core.config import Settings, get_settings

from .indices import INDEX_SPECS, INDEXED_AT_FIELD, IndexSpec
from .schemas import SearchDocument

logger = logging.getLogger("app.modules.search.repository")

# Elasticsearch answers that mean "try again later", not "this request is wrong".
TRANSIENT_STATUSES = frozenset({408, 429, 502, 503, 504})


class SearchWriteError(Exception):
    """Elasticsearch answered, but reported that some of the write failed."""


@dataclass(frozen=True)
class SearchHitRef:
    """One raw hit: which entity matched and its escaped highlight fragments per field."""

    entity_type: str
    entity_id: uuid.UUID
    highlight: dict[str, list[str]]


@dataclass(frozen=True)
class SearchResult:
    """The hits of one page and the exact number of matching documents."""

    total: int
    hits: list[SearchHitRef]


def is_search_outage(error: BaseException) -> bool:
    """True when Elasticsearch is unreachable or overloaded, not when a request is wrong."""
    if isinstance(error, ESConnectionError | ESConnectionTimeout):
        return True
    return isinstance(error, ApiError) and error.meta.status in TRANSIENT_STATUSES


def quiet_client_logs() -> None:
    """Keep the client's per-request INFO lines out of the indexer and reindex logs."""
    logging.getLogger("elastic_transport.transport").setLevel(logging.WARNING)


def build_client(settings: Settings | None = None) -> Elasticsearch:
    """An Elasticsearch client for `ELASTICSEARCH_URL`; retries are left to the caller."""
    cfg = settings or get_settings()
    return Elasticsearch(
        cfg.ELASTICSEARCH_URL,
        request_timeout=cfg.ELASTICSEARCH_TIMEOUT_SECONDS,
        max_retries=0,
        retry_on_timeout=False,
    )


def _now() -> datetime:
    return datetime.now(UTC)


def _es_date(value: datetime) -> str:
    """ISO 8601 with milliseconds, the resolution of an Elasticsearch `date`."""
    return value.astimezone(UTC).isoformat(timespec="milliseconds")


class SearchRepository:
    """The five search indices of one prefix, for example `aiconnect-posts`."""

    def __init__(
        self,
        client: Elasticsearch,
        *,
        prefix: str,
        outage_retries: int = 0,
        retry_base_seconds: float = 1.0,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        """`outage_retries` > 0 retries bulk writes and deletes after an outage, with backoff.

        The indexer keeps the default of 0: it retries whole events itself.
        """
        self.client = client
        self.prefix = prefix
        self.outage_retries = outage_retries
        self.retry_base_seconds = retry_base_seconds
        self._sleep_fn = sleep_fn

    def _call(self, operation: str, request: Callable[..., Any], **kwargs: Any) -> Any:
        """Run one idempotent request, retrying an outage up to `outage_retries` times."""
        retries = 0
        while True:
            try:
                return request(**kwargs)
            except Exception as error:
                if retries >= self.outage_retries or not is_search_outage(error):
                    raise
                delay = self.retry_base_seconds * 2**retries
                retries += 1
                logger.warning(
                    "Elasticsearch unavailable during %s; retry %s of %s in %.1fs.",
                    operation,
                    retries,
                    self.outage_retries,
                    delay,
                    exc_info=error,
                )
                self._sleep_fn(delay)

    def _spec(self, entity_type: str) -> IndexSpec:
        try:
            return INDEX_SPECS[entity_type]
        except KeyError:
            msg = f"No search index for entity type '{entity_type}'."
            raise ValueError(msg) from None

    def index_name(self, entity_type: str) -> str:
        """The index that holds documents of `entity_type`."""
        return self._spec(entity_type).name(self.prefix)

    def index_names(self) -> list[str]:
        """All index names of this prefix, in a fixed order."""
        return [spec.name(self.prefix) for spec in INDEX_SPECS.values()]

    def ping(self, *, timeout_seconds: float | None = None) -> bool:
        """True when the cluster answers (within `timeout_seconds`, if given); never raises."""
        client = self.client
        if timeout_seconds is not None:
            client = client.options(request_timeout=timeout_seconds)
        try:
            return bool(client.ping())
        except Exception:
            return False

    def search(
        self,
        entity_types: Sequence[str],
        body: dict[str, Any],
        *,
        timeout_seconds: float,
    ) -> SearchResult:
        """Run one search over the indices of `entity_types`; client errors reach the caller.

        A hit from an index this call did not name, or with an id that is not a UUID, is
        skipped: neither can be loaded from its owning module.
        """
        names = {self.index_name(entity_type): entity_type for entity_type in entity_types}
        response = self.client.options(request_timeout=timeout_seconds).search(
            index=list(names), **body
        )
        hits: list[SearchHitRef] = []
        for raw in response["hits"]["hits"]:
            entity_type = names.get(raw.get("_index", ""))
            try:
                entity_id = uuid.UUID(raw.get("_id", ""))
            except ValueError:
                entity_id = None
            if entity_type is None or entity_id is None:
                logger.warning(
                    "Skipping unexpected search hit %s/%s.", raw.get("_index"), raw.get("_id")
                )
                continue
            hits.append(SearchHitRef(entity_type, entity_id, raw.get("highlight") or {}))
        return SearchResult(total=int(response["hits"]["total"]["value"]), hits=hits)

    def ensure_indices(self, *, recreate: bool = False) -> list[str]:
        """Create each missing index with its explicit mapping; return the created names.

        `recreate` deletes the indices first, which is needed after a mapping change. An
        existing index is left as it is, so starting two processes at once is safe.
        """
        created: list[str] = []
        for spec in INDEX_SPECS.values():
            name = spec.name(self.prefix)
            if recreate:
                self.client.options(ignore_status=404).indices.delete(index=name)
            if self.client.indices.exists(index=name):
                continue
            try:
                self.client.indices.create(index=name, **spec.body())
            except BadRequestError as exc:
                if exc.error != "resource_already_exists_exception":
                    raise
                continue
            created.append(name)
        return created

    def _source(self, document: SearchDocument, *, indexed_at: datetime) -> dict[str, Any]:
        source = document.model_dump(mode="json")
        source[INDEXED_AT_FIELD] = _es_date(indexed_at)
        return source

    def put(self, entity_type: str, document: SearchDocument) -> None:
        """Create or replace one document under the entity's id."""
        self.client.index(
            index=self.index_name(entity_type),
            id=str(document.id),
            document=self._source(document, indexed_at=_now()),
        )

    def remove(self, entity_type: str, document_id: uuid.UUID) -> None:
        """Delete one document; a document that is already gone is not an error."""
        self.client.options(ignore_status=404).delete(
            index=self.index_name(entity_type),
            id=str(document_id),
        )

    def _delete_by_query(self, names: list[str], query: dict[str, Any]) -> int:
        # delete_by_query only sees refreshed documents. Refresh first, or a document
        # indexed in the last second would survive the delete.
        self._call("refresh", self.client.indices.refresh, index=names)
        response = self._call(
            "delete by query",
            self.client.delete_by_query,
            index=names,
            query=query,
            conflicts="proceed",
            refresh=True,
        )
        failures = response.get("failures") or []
        if failures:
            raise SearchWriteError(f"Delete by query failed on {names}: {failures[0]}")
        return int(response.get("deleted", 0))

    def remove_matching(
        self, entity_types: Sequence[str], field: str, value: uuid.UUID | str
    ) -> int:
        """Delete every document of `entity_types` whose keyword `field` equals `value`."""
        names = [self.index_name(entity_type) for entity_type in entity_types]
        return self._delete_by_query(names, {"term": {field: str(value)}})

    def remove_stale(self, entity_type: str, *, indexed_before: datetime) -> int:
        """Delete documents of `entity_type` last written before `indexed_before`."""
        return self._delete_by_query(
            [self.index_name(entity_type)],
            {"range": {INDEXED_AT_FIELD: {"lt": _es_date(indexed_before)}}},
        )

    def bulk_put(
        self,
        entity_type: str,
        documents: Iterable[SearchDocument],
        *,
        chunk_size: int = 500,
    ) -> int:
        """Create or replace many documents with the bulk API; return how many were written."""
        name = self.index_name(entity_type)
        written = 0
        for chunk in batched(documents, chunk_size):
            indexed_at = _now()
            operations: list[dict[str, Any]] = []
            for document in chunk:
                operations.append({"index": {"_index": name, "_id": str(document.id)}})
                operations.append(self._source(document, indexed_at=indexed_at))
            response = self._call("bulk", self.client.bulk, operations=operations)
            if response.get("errors"):
                failed = next(
                    (
                        item["index"]["error"]
                        for item in response.get("items", [])
                        if item.get("index", {}).get("error")
                    ),
                    "no item reported its error",
                )
                raise SearchWriteError(f"Bulk indexing into {name} failed: {failed}")
            written += len(chunk)
        return written
