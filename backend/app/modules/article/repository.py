"""SQLAlchemy 2.x database queries for the article module."""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.orm import Session, selectinload

from app.core.pagination import KeysetCursor

from .models import Article, ArticleStatus, ArticleTag, Tag, Topic


def list_tags(db: Session) -> list[Tag]:
    """Return all tags in case-insensitive alphabetical order with id tie-breaker."""
    return list(db.scalars(select(Tag).order_by(func.lower(Tag.name).asc(), Tag.id.asc())).all())


def get_tags_by_ids(db: Session, ids: Sequence[uuid.UUID]) -> list[Tag]:
    """Return existing tags matching `ids`, ordered alphabetically."""
    if not ids:
        return []
    stmt = select(Tag).where(Tag.id.in_(ids)).order_by(func.lower(Tag.name).asc(), Tag.id.asc())
    return list(db.scalars(stmt).all())


def list_topics(db: Session) -> list[Topic]:
    return list(db.scalars(select(Topic).order_by(func.lower(Topic.name), Topic.id)))


def lock_taxonomy_names(db: Session, model: type[Tag] | type[Topic]) -> None:
    # Serialize the rare admin name/slug allocations, including concurrent first inserts.
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext("taxonomy:" + model.__tablename__))))


def taxonomy_entry[T: (Tag, Topic)](
    db: Session, model: type[T], entry_id: uuid.UUID, *, write: bool = False
) -> T | None:
    stmt = select(model).where(model.id == entry_id)
    if write:
        stmt = stmt.with_for_update()
    else:
        stmt = stmt.with_for_update(read=True, key_share=True)
    return db.scalar(stmt)


def existing_name(
    db: Session, model: type[Tag] | type[Topic], name: str, exclude_id: uuid.UUID | None
) -> bool:
    stmt = select(model.id).where(func.lower(model.name) == func.lower(name))
    if exclude_id is not None:
        stmt = stmt.where(model.id != exclude_id)
    return db.scalar(stmt) is not None


def slug_exists(
    db: Session, model: type[Tag] | type[Topic], slug: str, exclude_id: uuid.UUID | None
) -> bool:
    stmt = select(model.id).where(model.slug == slug)
    if exclude_id is not None:
        stmt = stmt.where(model.id != exclude_id)
    return db.scalar(stmt) is not None


def article_usage(db: Session, model: type[Tag] | type[Topic], entry_id: uuid.UUID) -> int:
    reference = Article.topic_id if model is Topic else ArticleTag.tag_id
    return db.scalar(select(func.count()).where(reference == entry_id))


def tags_for_assignment(db: Session, ids: Sequence[uuid.UUID]) -> list[Tag]:
    # A concurrent taxonomy delete must see this assignment or finish before validation.
    return list(
        db.scalars(
            select(Tag)
            .where(Tag.id.in_(ids))
            .order_by(Tag.id)
            .with_for_update(read=True, key_share=True)
        )
    )


def find_article(db: Session, article_id: uuid.UUID, *, lock: bool = False) -> Article | None:
    stmt = (
        select(Article)
        .options(selectinload(Article.tags), selectinload(Article.topic))
        .where(Article.id == article_id)
        .execution_options(populate_existing=True)
    )
    if lock:
        stmt = stmt.with_for_update()
    return db.scalar(stmt)


def replace_tags(db: Session, article: Article, tag_ids: Sequence[uuid.UUID]) -> None:
    db.execute(delete(ArticleTag).where(ArticleTag.article_id == article.id))
    db.add_all(ArticleTag(article_id=article.id, tag_id=tag_id) for tag_id in tag_ids)
    db.flush()
    db.expire(article, ["tags"])


def published_page(
    db: Session,
    *,
    author_id: uuid.UUID | None,
    topic_id: uuid.UUID | None,
    tag_id: uuid.UUID | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[Article]:
    stmt = (
        select(Article)
        .where(Article.status == ArticleStatus.PUBLISHED)
        .options(selectinload(Article.topic), selectinload(Article.tags))
    )
    if author_id is not None:
        stmt = stmt.where(Article.author_id == author_id)
    if topic_id is not None:
        stmt = stmt.where(Article.topic_id == topic_id)
    if tag_id is not None:
        stmt = stmt.where(Article.tags.any(Tag.id == tag_id))
    if after:
        stmt = stmt.where(tuple_(Article.published_at, Article.id) < (after.created_at, after.id))
    return list(
        db.scalars(stmt.order_by(Article.published_at.desc(), Article.id.desc()).limit(limit))
    )


def published_articles_after(db: Session, after_id: uuid.UUID | None, limit: int) -> list[Article]:
    """Published articles in ascending id order after `after_id`, with tags (search reindex)."""
    stmt = (
        select(Article)
        .where(Article.status == ArticleStatus.PUBLISHED)
        .options(selectinload(Article.tags))
        .order_by(Article.id.asc())
        .limit(limit)
    )
    if after_id is not None:
        stmt = stmt.where(Article.id > after_id)
    return list(db.scalars(stmt).all())


def published_articles_by_ids(db: Session, article_ids: Sequence[uuid.UUID]) -> list[Article]:
    """The published articles among `article_ids`, with tags (search results)."""
    if not article_ids:
        return []
    stmt = (
        select(Article)
        .where(Article.id.in_(article_ids), Article.status == ArticleStatus.PUBLISHED)
        .options(selectinload(Article.tags))
        .execution_options(populate_existing=True)
    )
    return list(db.scalars(stmt).all())


def recent_published_tag_ids(
    db: Session,
    user_id: uuid.UUID,
    *,
    since: datetime,
) -> set[uuid.UUID]:
    """Return distinct tag IDs of articles `user_id` published at or after `since` (FR-54)."""
    stmt = (
        select(ArticleTag.tag_id)
        .distinct()
        .join(Article, Article.id == ArticleTag.article_id)
        .where(
            Article.author_id == user_id,
            Article.status == ArticleStatus.PUBLISHED,
            Article.published_at >= since,
        )
    )
    return set(db.scalars(stmt).all())


def recommendation_candidates(
    db: Session,
    *,
    exclude_author_id: uuid.UUID,
    tag_ids: Sequence[uuid.UUID] | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[Article]:
    """Return published articles not by `exclude_author_id`, newest first by (created_at, id).

    When `tag_ids` is given, only articles carrying at least one of those tags are returned
    without duplicates. When `tag_ids` is None, all eligible published articles are returned
    for the FR-56 newest-content fallback.
    """
    if limit <= 0 or (tag_ids is not None and not tag_ids):
        return []
    stmt = (
        select(Article)
        .where(
            Article.status == ArticleStatus.PUBLISHED,
            Article.author_id != exclude_author_id,
        )
        .options(selectinload(Article.topic), selectinload(Article.tags))
    )
    if tag_ids is not None:
        stmt = stmt.where(
            select(ArticleTag.article_id)
            .where(ArticleTag.article_id == Article.id, ArticleTag.tag_id.in_(tag_ids))
            .exists()
        )
    if after is not None:
        stmt = stmt.where(tuple_(Article.created_at, Article.id) < (after.created_at, after.id))
    return list(
        db.scalars(stmt.order_by(Article.created_at.desc(), Article.id.desc()).limit(limit))
    )
