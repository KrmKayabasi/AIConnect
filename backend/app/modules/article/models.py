"""SQLAlchemy ORM models for the article module (ERD: topics, tags, articles, article_tags)."""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.models import CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin, string_enum


class ArticleStatus(StrEnum):
    """Publication state of an article."""

    DRAFT = "draft"
    PUBLISHED = "published"


class Topic(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Coarse article category, managed by administrators."""

    __tablename__ = "topics"

    name: Mapped[str] = mapped_column(String(50), unique=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    description: Mapped[str | None] = mapped_column(Text)


class Tag(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Shared tag for articles, issues and user interests; other modules use the service."""

    __tablename__ = "tags"

    name: Mapped[str] = mapped_column(String(40))
    slug: Mapped[str] = mapped_column(String(50), unique=True)


class Article(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Long-form Markdown article; a published article always has a topic and a date."""

    __tablename__ = "articles"
    __table_args__ = (
        CheckConstraint(
            "status = 'draft' OR (topic_id IS NOT NULL AND published_at IS NOT NULL)",
            name="published_has_topic_and_date",
        ),
    )

    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    topic_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("topics.id", ondelete="RESTRICT"),
    )
    title: Mapped[str] = mapped_column(String(200))
    body_md: Mapped[str] = mapped_column(Text)
    status: Mapped[ArticleStatus] = mapped_column(
        string_enum(ArticleStatus, name="status_valid", length=20),
        default=ArticleStatus.DRAFT,
        server_default=ArticleStatus.DRAFT.value,
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tags: Mapped[list[Tag]] = relationship(
        secondary="article_tags", order_by=lambda: (func.lower(Tag.name), Tag.id), viewonly=True
    )

    topic: Mapped[Topic | None] = relationship()


Index(
    "ix_articles_published",
    Article.published_at.desc(),
    Article.id.desc(),
    postgresql_where=text("status = 'published'"),
)
Index(
    "ix_articles_topic_published",
    Article.topic_id,
    Article.published_at.desc(),
    postgresql_where=text("status = 'published'"),
)
Index("ix_articles_author_created", Article.author_id, Article.created_at.desc())


class ArticleTag(CreatedAtMixin, Base):
    """Link between an article and a tag."""

    __tablename__ = "article_tags"

    article_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("articles.id", ondelete="CASCADE"),
        primary_key=True,
    )
    tag_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
