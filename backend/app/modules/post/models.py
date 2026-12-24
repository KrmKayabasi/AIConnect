"""SQLAlchemy ORM models for the post module (ERD: posts, media, follows, post_likes, comments)."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Literal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.models import CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin, string_enum


class MediaKind(StrEnum):
    """Type of an uploaded media file."""

    IMAGE = "image"
    VIDEO = "video"


class Post(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Short post; `community_id` is set for a community post and NULL for any other."""

    __tablename__ = "posts"

    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    community_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("communities.id", ondelete="CASCADE"),
    )
    body: Mapped[str | None] = mapped_column(Text)
    ai_assisted: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    media: Mapped[list["Media"]] = relationship(
        back_populates="post",
        order_by="Media.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


Index("ix_posts_created", Post.created_at.desc(), Post.id.desc())
Index("ix_posts_author_feed", Post.author_id, Post.created_at.desc(), Post.id.desc())
Index(
    "ix_posts_community_feed",
    Post.community_id,
    Post.created_at.desc(),
    Post.id.desc(),
    postgresql_where=text("community_id IS NOT NULL"),
)


# Markdown documents whose text shows uploads as ![text](media:<id>).
DocumentKind = Literal["article", "issue"]


class Media(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Uploaded MinIO object; after upload it gets one use.

    It goes in a post, an article or an issue, or becomes a community's cover.
    """

    __tablename__ = "media"
    __table_args__ = (
        UniqueConstraint("post_id", "position"),
        CheckConstraint("(post_id IS NULL) = (position IS NULL)", name="position_iff_attached"),
        CheckConstraint("position >= 0", name="position_non_negative"),
        CheckConstraint(
            "num_nonnulls(post_id, article_id, issue_id, community_id) <= 1", name="one_use"
        ),
        CheckConstraint("size_bytes > 0", name="size_bytes_positive"),
        Index(
            "ix_media_unattached_created",
            "created_at",
            postgresql_where=text(
                "post_id IS NULL AND article_id IS NULL AND issue_id IS NULL "
                "AND community_id IS NULL"
            ),
        ),
    )

    # NULL only on a community's cover whose uploader deleted their account; the Post service
    # deletes the user's other media before the user row goes.
    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
    )
    post_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"))
    # The Markdown of an article or issue decides where the image appears: no position.
    article_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("articles.id", ondelete="CASCADE"),
        index=True,
    )
    issue_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("issues.id", ondelete="CASCADE"),
        index=True,
    )
    # Set on the cover image of a community, which has at most one (FR-49).
    community_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("communities.id", ondelete="CASCADE"),
        unique=True,
    )
    position: Mapped[int | None] = mapped_column(SmallInteger)
    kind: Mapped[MediaKind] = mapped_column(string_enum(MediaKind, name="kind_valid", length=20))
    object_key: Mapped[str] = mapped_column(String(255), unique=True)
    # Smaller copy of an image for cards and lists; NULL when the image is small, or a video.
    preview_key: Mapped[str | None] = mapped_column(String(255), unique=True)
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger)

    post: Mapped[Post | None] = relationship(back_populates="media")

    @property
    def object_keys(self) -> list[str]:
        """Every stored object of this media: delete them all along with the row."""
        return [key for key in (self.object_key, self.preview_key) if key]

    @property
    def in_use(self) -> bool:
        """True once a post, an article, an issue or a community has taken the upload."""
        return any((self.post_id, self.article_id, self.issue_id, self.community_id))


class Follow(CreatedAtMixin, Base):
    """One user following another."""

    __tablename__ = "follows"
    __table_args__ = (CheckConstraint("follower_id <> followee_id", name="no_self_follow"),)

    follower_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    followee_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )


Index("ix_follows_followee_created", Follow.followee_id, Follow.created_at.desc())


class PostLike(CreatedAtMixin, Base):
    """One like by one user on one post."""

    __tablename__ = "post_likes"

    post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )


Index("ix_post_likes_user_created", PostLike.user_id, PostLike.created_at.desc())


class Comment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Comment on a post; replies nest without a depth limit and stay on the same post.

    A deleted comment that still has replies is kept as a "[deleted]" placeholder:
    `body` and `author_id` are NULL and `deleted_at` is set.
    """

    __tablename__ = "comments"
    __table_args__ = (
        UniqueConstraint("id", "post_id"),
        ForeignKeyConstraint(
            ["parent_id", "post_id"],
            ["comments.id", "comments.post_id"],
            ondelete="CASCADE",
        ),
        CheckConstraint("parent_id <> id", name="not_own_parent"),
        CheckConstraint("(deleted_at IS NULL) = (body IS NOT NULL)", name="body_iff_live"),
        CheckConstraint("deleted_at IS NOT NULL OR author_id IS NOT NULL", name="live_has_author"),
        Index("ix_comments_post_thread", "post_id", "created_at", "id"),
        Index("ix_comments_parent_thread", "parent_id", "created_at", "id"),
    )

    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
    )
    parent_id: Mapped[uuid.UUID | None]
    body: Mapped[str | None] = mapped_column(Text)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Joined on parent_id only: post_id is written through Post/the service, and the
    # composite foreign key makes the database reject a parent on another post.
    parent: Mapped["Comment | None"] = relationship(
        back_populates="replies",
        remote_side="Comment.id",
        foreign_keys="Comment.parent_id",
    )
    replies: Mapped[list["Comment"]] = relationship(
        back_populates="parent",
        foreign_keys="Comment.parent_id",
        order_by="[Comment.created_at, Comment.id]",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
