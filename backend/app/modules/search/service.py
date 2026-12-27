"""Search rules: keeping the index in step with the database (FR-53, NFR-24, WBS-9.1) and
answering keyword searches (FR-51, FR-52, NFR-22, WBS-9.2a).

An event on `content.events` says only which entity changed. The indexer reads the entity's
current state through its owning module's public `get_search_document` and writes or
deletes one document. Because the index always ends at the current database state, a
repeated, late or reordered event leaves the same index, and a private field can only reach
the index if the owning module puts it in its search document.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Iterable, Iterator, Mapping
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from types import MappingProxyType
from typing import Any

from elasticsearch import NotFoundError as ESNotFoundError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ServiceUnavailableError, validation_error
from app.core.kafka import EventEnvelope
from app.core.pagination import Page
from app.modules.account import service as account_service
from app.modules.article import service as article_service
from app.modules.community import service as community_service
from app.modules.issue import service as issue_service
from app.modules.post import service as post_service

from .highlights import parse_highlights
from .indices import INDEX_SPECS, SEARCH_FIELDS, TAGGED_TYPES
from .query import SearchRequest, build_search_body
from .repository import SearchHitRef, SearchRepository, is_search_outage
from .schemas import IndexOutcome, SearchDocument, SearchHit, SearchType

logger = logging.getLogger("app.modules.search")

# Actions after which the entity is read again: indexed if visible, deleted otherwise.
REFRESH_ACTIONS = frozenset({"created", "updated", "published", "status_changed", "approved"})
# Actions after which the entity is never searchable again.
REMOVE_ACTIONS = frozenset({"deleted", "archived"})


class InvalidEventError(ValueError):
    """The event can never be applied, for example because its entity id is not a UUID."""


@dataclass(frozen=True)
class SearchSource:
    """How to read one entity type from its owning module's public service."""

    load: Callable[[Session, uuid.UUID], SearchDocument | None]
    iterate: Callable[[Session], Iterator[SearchDocument]]
    # The visible entities among some ids, in one batch (search results).
    load_many: Callable[[Session, Iterable[uuid.UUID]], Mapping[uuid.UUID, Any]]


SOURCES: MappingProxyType[str, SearchSource] = MappingProxyType(
    {
        "post": SearchSource(
            post_service.get_search_document,
            post_service.iter_search_documents,
            post_service.get_search_documents,
        ),
        "article": SearchSource(
            article_service.get_search_document,
            article_service.iter_search_documents,
            article_service.get_search_documents,
        ),
        "issue": SearchSource(
            issue_service.get_search_document,
            issue_service.iter_search_documents,
            issue_service.get_search_documents,
        ),
        "community": SearchSource(
            community_service.get_search_document,
            community_service.iter_search_documents,
            community_service.get_search_documents,
        ),
        "user": SearchSource(
            account_service.get_search_document,
            account_service.iter_search_documents,
            account_service.get_search_documents,
        ),
    }
)

# Removing these entities also removes documents that point at them. Account deletion and
# community deletion emit one bulk event instead of one event per cascaded item.
CASCADES: MappingProxyType[str, tuple[tuple[str, ...], str]] = MappingProxyType(
    {
        "user": (("post", "article", "issue"), "author_id"),
        "community": (("post",), "community_id"),
    }
)


def apply_event(db: Session, repository: SearchRepository, envelope: EventEnvelope) -> IndexOutcome:
    """Bring the index in line with the current state of the event's entity.

    Events of other entity types or unknown actions are ignored. Database and Elasticsearch
    errors reach the caller unchanged.
    """
    entity_type = envelope.entity_type
    source = SOURCES.get(entity_type)
    prefix, _, action = envelope.type.partition(".")
    if source is None or prefix != entity_type:
        return "ignored"
    if action not in REFRESH_ACTIONS and action not in REMOVE_ACTIONS:
        return "ignored"

    try:
        entity_id = uuid.UUID(envelope.entity_id)
    except ValueError:
        raise InvalidEventError(
            f"Event {envelope.event_id} has a non-UUID entity_id for {entity_type}."
        ) from None

    if action in REFRESH_ACTIONS:
        document = source.load(db, entity_id)
        if document is not None:
            repository.put(entity_type, document)
            return "indexed"
        repository.remove(entity_type, entity_id)
        return "removed"

    repository.remove(entity_type, entity_id)
    cascade = CASCADES.get(entity_type)
    if cascade is not None:
        targets, field = cascade
        repository.remove_matching(targets, field, entity_id)
    return "removed"


@dataclass(frozen=True)
class ReindexResult:
    """Documents written and stale documents removed, per entity type."""

    written: dict[str, int]
    removed: dict[str, int]
    created_indices: list[str]


def reindex(
    *,
    session_factory: Callable[[], AbstractContextManager[Session]],
    repository: SearchRepository,
    recreate: bool = False,
) -> ReindexResult:
    """Rebuild every index from the database without taking search offline.

    Each visible entity is written again, then documents this run did not write are
    deleted. A document the running indexer writes meanwhile is newer than the start of the
    run, so it is kept.

    Accepted trade-off: an entity deleted or changed between this run reading its batch and
    writing it is written as it was read. A deleted entity's document then stays until the
    next reindex, and a changed one until its next event. The window is one batch long;
    pause the indexer during the run if that is not acceptable.
    """
    created = repository.ensure_indices(recreate=recreate)
    started = datetime.now(UTC)
    written: dict[str, int] = {}
    removed: dict[str, int] = {}
    for entity_type, source in SOURCES.items():
        with session_factory() as db:
            written[entity_type] = repository.bulk_put(entity_type, source.iterate(db))
        removed[entity_type] = repository.remove_stale(entity_type, indexed_before=started)
        logger.info(
            "Reindexed %s: %s written, %s stale removed.",
            entity_type,
            written[entity_type],
            removed[entity_type],
        )
    return ReindexResult(written=written, removed=removed, created_indices=created)


# --- Keyword search (FR-51, FR-52, NFR-22, WBS-9.2a) ------------------------------------

UNAVAILABLE_MESSAGE = "Search is unavailable right now."
# Length of a post's start shown as the title of its hit.
EXCERPT_LENGTH = 200


def _validated_request(
    settings: Settings,
    *,
    q: str,
    entity_type: SearchType | None,
    tag_id: uuid.UUID | None,
    page: int,
    size: int,
) -> SearchRequest:
    text = q.strip()
    if not text:
        raise validation_error("q", "Enter a keyword to search for.")
    limit = settings.SEARCH_QUERY_MAX_LENGTH
    if len(text) > limit:
        raise validation_error("q", f"Use at most {limit} characters.")
    if tag_id is not None and entity_type is not None and entity_type not in TAGGED_TYPES:
        raise validation_error("tag_id", "A tag filter applies only to articles and issues.")
    window = settings.SEARCH_MAX_RESULT_WINDOW
    if page * size > window:
        raise validation_error(
            "page", f"Only the first {window} results can be paged through; refine the search."
        )
    if entity_type is not None:
        entity_types: tuple[str, ...] = (entity_type,)
    elif tag_id is not None:
        entity_types = TAGGED_TYPES
    else:
        entity_types = tuple(INDEX_SPECS)
    return SearchRequest(text, entity_types, tag_id, page, size)


def _is_missing_index(error: BaseException) -> bool:
    """The indices were never created (no reindex yet): search cannot answer either."""
    return isinstance(error, ESNotFoundError) and error.error == "index_not_found_exception"


def _excerpt(text: str) -> str:
    """The start of `text` on one line, cut at a word boundary after EXCERPT_LENGTH."""
    flat = " ".join(text.split())
    if len(flat) <= EXCERPT_LENGTH:
        return flat
    prefix = flat[:EXCERPT_LENGTH]
    if flat[EXCERPT_LENGTH] != " ":
        prefix = prefix.rpartition(" ")[0] or prefix
    return prefix.rstrip()


def _title_or_excerpt(entity_type: str, document: Any) -> str:
    match entity_type:
        case "post":
            return _excerpt(document.body or "")
        case "article" | "issue":
            return document.title
        case "community":
            return document.name
        case _:
            return document.display_name


def _hits(db: Session, refs: list[SearchHitRef]) -> list[SearchHit]:
    """Hits in the order of `refs`, loaded from the owning modules in one batch per type.

    A hit whose entity is gone or no longer visible is dropped, so the indexing delay
    (NFR-12) cannot show deleted, draft or hidden content.
    """
    ids_by_type: dict[str, list[uuid.UUID]] = {}
    for ref in refs:
        ids_by_type.setdefault(ref.entity_type, []).append(ref.entity_id)
    documents = {
        entity_type: SOURCES[entity_type].load_many(db, ids)
        for entity_type, ids in ids_by_type.items()
    }
    author_ids = [
        document.author_id
        for loaded in documents.values()
        for document in loaded.values()
        if getattr(document, "author_id", None) is not None
    ]
    authors = account_service.get_public_users(db, author_ids)

    hits: list[SearchHit] = []
    for ref in refs:
        document = documents[ref.entity_type].get(ref.entity_id)
        if document is None:
            continue
        author_id = getattr(document, "author_id", None)
        hits.append(
            SearchHit(
                type=ref.entity_type,
                id=ref.entity_id,
                title_or_excerpt=_title_or_excerpt(ref.entity_type, document),
                author=authors.get(author_id) if author_id is not None else None,
                username=document.username if ref.entity_type == "user" else None,
                status=document.status if ref.entity_type == "issue" else None,
                created_at=document.created_at,
                highlights=parse_highlights(ref.highlight, SEARCH_FIELDS[ref.entity_type]),
            )
        )
    return hits


def search(
    db: Session,
    repository: SearchRepository,
    settings: Settings,
    *,
    q: str,
    entity_type: SearchType | None = None,
    tag_id: uuid.UUID | None = None,
    page: int = 1,
    size: int = 20,
) -> Page[SearchHit]:
    """One page of hits for `q`, by relevance, then newest first, then id (FR-51, FR-52).

    `total` counts the matching documents of the index; a hit dropped because its entity
    has just been deleted or hidden is still counted until the indexer removes it.
    Raises 422 for an invalid request and 503 when Elasticsearch cannot answer (NFR-22).
    """
    request = _validated_request(
        settings, q=q, entity_type=entity_type, tag_id=tag_id, page=page, size=size
    )
    body = build_search_body(
        request,
        fragment_size=settings.SEARCH_HIGHLIGHT_FRAGMENT_SIZE,
        fragments=settings.SEARCH_HIGHLIGHT_FRAGMENTS,
    )
    try:
        result = repository.search(
            request.entity_types, body, timeout_seconds=settings.SEARCH_REQUEST_TIMEOUT_SECONDS
        )
    except Exception as error:
        if not (is_search_outage(error) or _is_missing_index(error)):
            raise
        logger.warning("Search is unavailable: %s", error)
        raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from None
    try:
        items = _hits(db, result.hits)
    except SQLAlchemyError:
        logger.warning("Search results could not be loaded from the database.", exc_info=True)
        raise ServiceUnavailableError(UNAVAILABLE_MESSAGE) from None
    return Page[SearchHit](items=items, total=result.total, page=page, size=size)


def search_status(repository: SearchRepository, settings: Settings) -> str:
    """Return "ok" when Elasticsearch answers within the search timeout, else "down"."""
    up = repository.ping(timeout_seconds=settings.SEARCH_REQUEST_TIMEOUT_SECONDS)
    return "ok" if up else "down"
