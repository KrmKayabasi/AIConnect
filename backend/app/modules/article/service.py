"""Business rules and transaction boundaries for the article module."""

from __future__ import annotations

import re
import unicodedata
import uuid
from collections.abc import Iterable, Iterator, Sequence
from contextlib import contextmanager
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    FieldError,
    NotFoundError,
    ServiceUnavailableError,
    validation_error,
)
from app.core.markdown import markdown_to_text
from app.core.pagination import KeysetCursor, iterate_by_id

from . import repository
from .models import Article, ArticleStatus, Tag, Topic
from .schemas import (
    ArticleSearchDocument,
    TagListResponse,
    TagResponse,
    TopicListResponse,
    TopicResponse,
)

if TYPE_CHECKING:
    from .responses import ArticleSummary


def list_tags(db: Session) -> TagListResponse:
    """Return the complete unpaged tag list in alphabetical order."""
    try:
        tags = repository.list_tags(db)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None
    return TagListResponse(items=[TagResponse.model_validate(tag) for tag in tags])


def get_tags(db: Session, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, TagResponse]:
    """Look up existing tags by ID for interest validation and serialization."""
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        return {}
    try:
        tags = repository.get_tags_by_ids(db, unique_ids)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None
    return {tag.id: TagResponse.model_validate(tag) for tag in tags}


@contextmanager
def database_operation(db: Session) -> Iterator[None]:
    try:
        yield
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None


def validate_tag_ids(
    db: Session, ids: Sequence[uuid.UUID], *, field: str = "tag_ids"
) -> list[TagResponse]:
    """Resolve each requested tag and hold its key until the caller finishes assigning it."""
    if len(ids) != len(set(ids)):
        raise validation_error(field, "Tag IDs must be unique.")
    with database_operation(db):
        found = {
            tag.id: TagResponse.model_validate(tag)
            for tag in repository.tags_for_assignment(db, ids)
        }
    missing = [str(tag_id) for tag_id in ids if tag_id not in found]
    if missing:
        raise validation_error(field, "Unknown tag IDs: " + ", ".join(missing) + ".")
    return [found[tag_id] for tag_id in ids]


def list_topics(db: Session) -> TopicListResponse:
    with database_operation(db):
        return TopicListResponse(items=repository.list_topics(db))


def _conflict(field: str, message: str) -> ConflictError:
    return ConflictError(message, errors=[FieldError(field=field, message=message)])


def _save_entry(
    db: Session,
    model: type[Tag] | type[Topic],
    name: str,
    entry_id: uuid.UUID | None = None,
    description: str | None = None,
) -> TagResponse:
    with database_operation(db):
        repository.lock_taxonomy_names(db, model)
        entry = None
        if entry_id is not None:
            entry = repository.taxonomy_entry(db, model, entry_id, write=True)
            if entry is None:
                raise NotFoundError(f"{model.__name__} not found.")
        if repository.existing_name(db, model, name, entry_id):
            raise _conflict("name", f"A {model.__name__.lower()} with this name already exists.")
        if entry is None:
            entry = model()
            if model is Topic:
                entry.description = description
        if entry.name != name:
            ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
            base = (
                re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-") or model.__name__.lower()
            )
            base = base[:40].rstrip("-")
            slug = base
            suffix = 1
            while repository.slug_exists(db, model, slug, entry_id):
                suffix += 1
                slug = f"{base}-{suffix}"
            entry.name = name
            entry.slug = slug
        db.add(entry)
        db.flush()
        response = (TopicResponse if model is Topic else TagResponse).model_validate(entry)
        db.commit()
        return response


def save_topic(
    db: Session, name: str, topic_id: uuid.UUID | None = None, description: str | None = None
) -> TopicResponse:
    return _save_entry(db, Topic, name, topic_id, description)


def save_tag(db: Session, name: str, tag_id: uuid.UUID | None = None) -> TagResponse:
    return _save_entry(db, Tag, name, tag_id)


def delete_taxonomy(db: Session, entry_id: uuid.UUID, *, topic: bool) -> None:
    from app.modules.account import service as accounts
    from app.modules.issue import service as issues

    model = Topic if topic else Tag
    with database_operation(db):
        entry = repository.taxonomy_entry(db, model, entry_id, write=True)
        if entry is None:
            raise NotFoundError(f"{model.__name__} not found.")
        counts = {"articles": repository.article_usage(db, model, entry_id)}
        if not topic:
            counts.update(
                issues=issues.count_tag_usage(db, entry_id),
                profiles=accounts.count_tag_usage(db, entry_id),
            )
        if any(counts.values()):
            usage = ", ".join(f"{key}: {value}" for key, value in counts.items())
            raise _conflict(
                "topic_id" if topic else "tag_id", f"{model.__name__} is in use ({usage})."
            )
        db.delete(entry)
        db.commit()


def recent_published_tag_ids(
    db: Session,
    user_id: uuid.UUID,
    *,
    since: datetime,
) -> set[uuid.UUID]:
    """Return distinct tag IDs of articles `user_id` published since `since` (FR-54)."""
    try:
        return repository.recent_published_tag_ids(db, user_id, since=since)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None


def recommend_candidates(
    db: Session,
    *,
    viewer_id: uuid.UUID,
    exclude_author_id: uuid.UUID,
    tag_ids: Iterable[uuid.UUID] | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[ArticleSummary]:
    """Return newest published article candidates before `after` for recommendation merging."""
    from . import articles

    return articles.recommend_candidates(
        db,
        viewer_id=viewer_id,
        exclude_author_id=exclude_author_id,
        tag_ids=tag_ids,
        after=after,
        limit=limit,
    )


# --- Search documents (WBS-9.1) ----------------------------------------------


def _search_document(article: Article) -> ArticleSearchDocument:
    # A published article always has a topic and a date (published_has_topic_and_date).
    return ArticleSearchDocument(
        id=article.id,
        author_id=article.author_id,
        topic_id=article.topic_id,
        tag_ids=[tag.id for tag in article.tags],
        title=article.title,
        body=markdown_to_text(article.body_md),
        created_at=article.created_at,
        published_at=article.published_at,
    )


def get_search_document(db: Session, article_id: uuid.UUID) -> ArticleSearchDocument | None:
    """The search document of a published article; None for a draft or a missing article.

    Database errors reach the caller unchanged, so the search indexer can retry them.
    """
    article = repository.find_article(db, article_id)
    if article is None or article.status != ArticleStatus.PUBLISHED:
        return None
    return _search_document(article)


def get_search_documents(
    db: Session, article_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, ArticleSearchDocument]:
    """Search documents of the published articles among `article_ids` (search results).

    A draft or missing article is left out of the map. Database errors reach the caller.
    """
    articles = repository.published_articles_by_ids(db, list(dict.fromkeys(article_ids)))
    return {article.id: _search_document(article) for article in articles}


def iter_search_documents(db: Session, *, batch_size: int = 500) -> Iterator[ArticleSearchDocument]:
    """Every published article as a search document, read in id-ordered batches (reindex)."""
    for article in iterate_by_id(
        lambda after, limit: repository.published_articles_after(db, after, limit),
        id_of=lambda row: row.id,
        batch_size=batch_size,
    ):
        yield _search_document(article)
