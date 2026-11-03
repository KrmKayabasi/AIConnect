"""Database constraints of the article models (PostgreSQL only)."""

from datetime import UTC, datetime

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.modules.article.models import Article, ArticleStatus, Tag, Topic
from tests.factories import make_topic, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def test_status_is_stored_as_lowercase_value(session: Session) -> None:
    author = make_user(session)
    topic = make_topic(session)
    article = Article(
        author_id=author.id,
        topic_id=topic.id,
        title="Attention, explained",
        body_md="# Attention",
        status=ArticleStatus.PUBLISHED,
        published_at=datetime.now(UTC),
    )
    session.add(article)
    session.flush()

    stored = session.scalar(text("SELECT status FROM articles WHERE id = :id"), {"id": article.id})
    assert stored == "published"


def test_server_defaults_fill_id_status_and_timestamps(session: Session) -> None:
    """Raw SQL bypasses the Python-side defaults, so only the server defaults apply."""
    author = make_user(session)

    row = session.execute(
        text(
            "INSERT INTO articles (author_id, title, body_md) VALUES (:author_id, 'Draft', '...') "
            "RETURNING id, status, created_at, updated_at",
        ),
        {"author_id": author.id},
    ).one()

    assert row.id is not None
    assert row.status == "draft"
    assert row.created_at is not None
    assert row.updated_at is not None


def test_published_article_needs_a_topic(session: Session) -> None:
    author = make_user(session)

    with violates(session, "ck_articles_published_has_topic_and_date"):
        session.add(
            Article(
                author_id=author.id,
                title="No topic",
                body_md="...",
                status=ArticleStatus.PUBLISHED,
                published_at=datetime.now(UTC),
            ),
        )


def test_published_article_needs_a_publication_time(session: Session) -> None:
    author = make_user(session)
    topic = make_topic(session)

    with violates(session, "ck_articles_published_has_topic_and_date"):
        session.add(
            Article(
                author_id=author.id,
                topic_id=topic.id,
                title="No date",
                body_md="...",
                status=ArticleStatus.PUBLISHED,
            ),
        )


def test_draft_needs_neither_topic_nor_publication_time(session: Session) -> None:
    author = make_user(session)
    session.add(Article(author_id=author.id, title="Draft", body_md="..."))
    session.flush()

    assert session.scalar(select(Article.status)) == ArticleStatus.DRAFT


def test_topic_in_use_cannot_be_deleted(session: Session) -> None:
    author = make_user(session)
    topic = make_topic(session)
    session.add(Article(author_id=author.id, topic_id=topic.id, title="Draft", body_md="..."))
    session.flush()

    with violates(session, "fk_articles_topic_id_topics"):
        session.execute(delete(Topic).where(Topic.id == topic.id))


def test_tag_slug_is_unique(session: Session) -> None:
    session.add(Tag(name="LLM", slug="llm"))
    session.flush()

    with violates(session, "uq_tags_slug"):
        session.add(Tag(name="Large language models", slug="llm"))
