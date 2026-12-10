"""Rules that keep the search index in step with the database (FR-53, NFR-24, WBS-9.1).

An event on `content.events` says only which entity changed. The indexer reads the entity's
current state through its owning module's public `get_search_document` and writes or
deletes one document. Because the index always ends at the current database state, a
repeated, late or reordered event leaves the same index, and a private field can only reach
the index if the owning module puts it in its search document.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from types import MappingProxyType

from sqlalchemy.orm import Session

from app.core.kafka import EventEnvelope
from app.modules.account import service as account_service
from app.modules.article import service as article_service
from app.modules.community import service as community_service
from app.modules.issue import service as issue_service
from app.modules.post import service as post_service

from .repository import SearchRepository
from .schemas import IndexOutcome, SearchDocument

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


SOURCES: MappingProxyType[str, SearchSource] = MappingProxyType(
    {
        "post": SearchSource(post_service.get_search_document, post_service.iter_search_documents),
        "article": SearchSource(
            article_service.get_search_document, article_service.iter_search_documents
        ),
        "issue": SearchSource(
            issue_service.get_search_document, issue_service.iter_search_documents
        ),
        "community": SearchSource(
            community_service.get_search_document, community_service.iter_search_documents
        ),
        "user": SearchSource(
            account_service.get_search_document, account_service.iter_search_documents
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
