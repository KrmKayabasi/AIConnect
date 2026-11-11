"""SQLAlchemy ORM models for the issue module.

ERD tables: issues, issue_tags, issue_replies, issue_solutions.
"""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.models import CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin, string_enum


class IssueStatus(StrEnum):
    """Whether an issue is still open for discussion."""

    OPEN = "open"
    CLOSED = "closed"


class Issue(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Technical AI question; reopening a closed issue clears `closed_at`."""

    __tablename__ = "issues"
    __table_args__ = (
        CheckConstraint(
            "(status = 'closed') = (closed_at IS NOT NULL)", name="closed_iff_closed_at"
        ),
    )

    author_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200))
    body_md: Mapped[str] = mapped_column(Text)
    status: Mapped[IssueStatus] = mapped_column(
        string_enum(IssueStatus, name="status_valid", length=20),
        default=IssueStatus.OPEN,
        server_default=IssueStatus.OPEN.value,
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    replies: Mapped[list["IssueReply"]] = relationship(
        back_populates="issue",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    solutions: Mapped[list["IssueSolution"]] = relationship(
        back_populates="issue",
        order_by="IssueSolution.created_at",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


Index("ix_issues_status_created", Issue.status, Issue.created_at.desc(), Issue.id.desc())


class IssueTag(CreatedAtMixin, Base):
    """Link between an issue and a tag (tags are owned by the article module)."""

    __tablename__ = "issue_tags"

    issue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("issues.id", ondelete="CASCADE"),
        primary_key=True,
    )
    tag_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )


class IssueReply(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Reply in an issue discussion; same nesting and placeholder rules as comments."""

    __tablename__ = "issue_replies"
    __table_args__ = (
        UniqueConstraint("id", "issue_id"),
        ForeignKeyConstraint(
            ["parent_id", "issue_id"],
            ["issue_replies.id", "issue_replies.issue_id"],
            ondelete="CASCADE",
        ),
        CheckConstraint("parent_id <> id", name="not_own_parent"),
        CheckConstraint("(deleted_at IS NULL) = (body IS NOT NULL)", name="body_iff_live"),
        CheckConstraint("deleted_at IS NOT NULL OR author_id IS NOT NULL", name="live_has_author"),
        Index("ix_issue_replies_issue_thread", "issue_id", "created_at", "id"),
        Index("ix_issue_replies_parent_thread", "parent_id", "created_at", "id"),
    )

    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("issues.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
    )
    parent_id: Mapped[uuid.UUID | None]
    body: Mapped[str | None] = mapped_column(Text)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    issue: Mapped[Issue] = relationship(back_populates="replies")
    # Joined on parent_id only, as in Comment: the composite foreign key keeps the
    # parent on the same issue.
    parent: Mapped["IssueReply | None"] = relationship(
        back_populates="children",
        remote_side="IssueReply.id",
        foreign_keys="IssueReply.parent_id",
    )
    children: Mapped[list["IssueReply"]] = relationship(
        back_populates="parent",
        foreign_keys="IssueReply.parent_id",
        order_by="[IssueReply.created_at, IssueReply.id]",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class IssueSolution(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Proposed solution; at most one per issue is accepted."""

    __tablename__ = "issue_solutions"
    __table_args__ = (
        CheckConstraint(
            "is_accepted = (accepted_at IS NOT NULL)",
            name="accepted_iff_accepted_at",
        ),
        Index(
            "ix_issue_solutions_one_accepted",
            "issue_id",
            unique=True,
            postgresql_where=text("is_accepted"),
        ),
        Index("ix_issue_solutions_issue_created", "issue_id", "created_at"),
    )

    issue_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("issues.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )
    body_md: Mapped[str] = mapped_column(Text)
    is_accepted: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    issue: Mapped[Issue] = relationship(back_populates="solutions")
