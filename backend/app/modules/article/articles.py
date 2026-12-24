"""Article publication, author edits and newest-first reads."""

import uuid
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import NotFoundError, ServiceUnavailableError, validation_error
from app.core.markdown import first_image_url, markdown_to_text, media_image_ids
from app.core.outbox import record_event
from app.core.pagination import CursorPage, KeysetCursor, decode_cursor, encode_cursor
from app.modules.account import ensure_author
from app.modules.account.schemas import UserResponse
from app.modules.account.service import get_public_users
from app.modules.post import (
    MediaNotUsable,
    attach_document_media,
    build_user_summaries,
    document_media,
    document_media_keys,
)
from app.modules.post.schemas import UserSummary
from app.modules.post.service import delete_media_objects

from . import repository
from .models import Article, ArticleStatus, Topic
from .responses import ArticleResponse, ArticleSummary
from .schemas import ArticleCreate, ArticleUpdate
from .service import database_operation, validate_tag_ids


def _metadata(article: Article, author: UserSummary) -> dict:
    return dict(
        id=article.id,
        author=author,
        title=article.title,
        topic=article.topic,
        tags=article.tags,
        status=article.status,
        published_at=article.published_at,
        created_at=article.created_at,
        edited_at=article.edited_at,
    )


def _detail(db: Session, article: Article, viewer: UserResponse) -> ArticleResponse:
    author = build_user_summaries(db, viewer.id, [article.author_id]).get(article.author_id)
    if author is None:
        raise NotFoundError("Article not found.")
    return ArticleResponse(
        **_metadata(article, author),
        body_md=article.body_md,
        media=document_media(db, "article", [article.id]).get(article.id, []),
    )


def _use_images(db: Session, article: Article) -> list[str]:
    """Attach the uploads shown in the body; returns object keys to delete after the commit."""
    media_ids = media_image_ids(article.body_md)
    limit = get_settings().ARTICLE_MAX_IMAGES
    try:
        if len(media_ids) > limit:
            raise MediaNotUsable(f"An article can have at most {limit} uploaded images.")
        return attach_document_media(
            db, "article", article.id, owner_id=article.author_id, media_ids=media_ids
        )
    except MediaNotUsable as exc:
        db.rollback()  # the article row is already flushed
        raise validation_error("body_md", str(exc)) from None


def _visible(
    db: Session, article_id: uuid.UUID, viewer: UserResponse, *, lock: bool = False
) -> Article:
    article = repository.find_article(db, article_id, lock=lock)
    if article is None or (
        article.status == ArticleStatus.DRAFT and article.author_id != viewer.id
    ):
        raise NotFoundError("Article not found.")
    return article


def _topic(db: Session, topic_id: uuid.UUID) -> Topic:
    topic = repository.taxonomy_entry(db, Topic, topic_id)
    if topic is None:
        raise validation_error("topic_id", "Choose an existing topic.")
    return topic


def publish(db: Session, user: UserResponse, data: ArticleCreate) -> ArticleResponse:
    return _create(db, user, data, ArticleStatus.PUBLISHED)


def save_draft(db: Session, user: UserResponse, data: ArticleCreate) -> ArticleResponse:
    """Create an unpublished, author-only article for the demo dataset."""
    return _create(db, user, data, ArticleStatus.DRAFT)


def _create(
    db: Session, user: UserResponse, data: ArticleCreate, status: ArticleStatus
) -> ArticleResponse:
    with database_operation(db):
        topic = _topic(db, data.topic_id)
        validate_tag_ids(db, data.tag_ids)
        article = Article(
            author_id=user.id,
            title=data.title,
            body_md=data.body_md,
            topic=topic,
            status=status,
            published_at=datetime.now(UTC) if status == ArticleStatus.PUBLISHED else None,
        )
        db.add(article)
        db.flush()
        repository.replace_tags(db, article, data.tag_ids)
        _use_images(db, article)
        if article.status == ArticleStatus.PUBLISHED:
            record_event(
                db,
                event_type="article.published",
                entity_type="article",
                entity_id=article.id,
            )
        result = _detail(db, article, user)
        db.commit()
        return result


def detail(db: Session, user: UserResponse, article_id: uuid.UUID) -> ArticleResponse:
    with database_operation(db):
        return _detail(db, _visible(db, article_id, user), user)


def update(
    db: Session, user: UserResponse, article_id: uuid.UUID, data: ArticleUpdate
) -> ArticleResponse:
    with database_operation(db):
        article = _visible(db, article_id, user, lock=True)
        ensure_author(article.author_id, user)
        changed = False
        unused_keys: list[str] = []
        if data.topic_id is not None and data.topic_id != article.topic_id:
            topic = _topic(db, data.topic_id)
        else:
            topic = None
        if data.tag_ids is not None and set(data.tag_ids) != {tag.id for tag in article.tags}:
            validate_tag_ids(db, data.tag_ids)
            repository.replace_tags(db, article, data.tag_ids)
            changed = True
        if topic is not None:
            article.topic = topic
            changed = True
        for field in ("title", "body_md"):
            value = getattr(data, field)
            if value is not None and value != getattr(article, field):
                setattr(article, field, value)
                changed = True
        if data.body_md is not None and changed:
            unused_keys = _use_images(db, article)
        if changed:
            article.edited_at = datetime.now(UTC)
            if article.status == ArticleStatus.PUBLISHED:
                record_event(
                    db,
                    event_type="article.updated",
                    entity_type="article",
                    entity_id=article.id,
                )
        result = _detail(db, article, user)
        db.commit()
    delete_media_objects(unused_keys, context=f"editing article {article_id}")
    return result


def delete_article(db: Session, user: UserResponse, article_id: uuid.UUID) -> None:
    with database_operation(db):
        article = _visible(db, article_id, user, lock=True)
        ensure_author(article.author_id, user)
        was_published = article.status == ArticleStatus.PUBLISHED
        deleted_id = article.id
        object_keys = document_media_keys(db, "article", deleted_id)
        db.delete(article)
        if was_published:
            record_event(
                db,
                event_type="article.deleted",
                entity_type="article",
                entity_id=deleted_id,
            )
        db.commit()
    delete_media_objects(object_keys, context=f"deleting article {article_id}")


def _excerpt(body: str) -> str:
    text = markdown_to_text(body)
    limit = get_settings().ARTICLE_EXCERPT_LENGTH
    if len(text) <= limit:
        return text
    # Include a word ending exactly at the cutoff. Omit an incomplete first word.
    prefix = text[:limit]
    if text[limit] != " ":
        prefix = prefix.rpartition(" ")[0]
    return prefix.rstrip()


def _summaries(db: Session, viewer_id: uuid.UUID, rows: Sequence[Article]) -> list[ArticleSummary]:
    if not rows:
        return []
    authors = build_user_summaries(db, viewer_id, [row.author_id for row in rows])
    images = document_media(db, "article", [row.id for row in rows])
    return [
        ArticleSummary(
            **_metadata(row, authors[row.author_id]),
            excerpt=_excerpt(row.body_md),
            cover_image_url=first_image_url(
                row.body_md,
                {image.id: image.preview_url or image.url for image in images.get(row.id, [])},
            ),
        )
        for row in rows
        if row.author_id in authors
    ]


def list_articles(
    db: Session,
    user: UserResponse,
    *,
    cursor: str | None,
    limit: int,
    topic_id: uuid.UUID | None = None,
    tag_id: uuid.UUID | None = None,
    author_id: uuid.UUID | None = None,
) -> CursorPage[ArticleSummary]:
    scope = f"author_articles:{author_id}" if author_id else f"articles:{topic_id}:{tag_id}"
    after = decode_cursor(cursor, scope)
    with database_operation(db):
        if author_id is not None and author_id not in get_public_users(db, [author_id]):
            raise NotFoundError("User not found.")
        rows = repository.published_page(
            db, author_id=author_id, topic_id=topic_id, tag_id=tag_id, after=after, limit=limit + 1
        )
        page = rows[:limit]
        items = _summaries(db, user.id, page)
        next_cursor = (
            encode_cursor(scope, page[-1].published_at, page[-1].id) if len(rows) > limit else None
        )
        return CursorPage(items=items, next_cursor=next_cursor)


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
    unique_tags = list(dict.fromkeys(tag_ids)) if tag_ids is not None else None
    try:
        rows = repository.recommendation_candidates(
            db,
            exclude_author_id=exclude_author_id,
            tag_ids=unique_tags,
            after=after,
            limit=limit,
        )
        return _summaries(db, viewer_id, rows)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Article service is unavailable. Try again later.") from None
