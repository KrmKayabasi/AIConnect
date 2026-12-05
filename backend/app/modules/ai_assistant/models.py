"""SQLAlchemy ORM models for the AI assistant module.

ERD tables: ai_requests, ai_request_media, ai_suggestions.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.models import CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin, string_enum


class AIRequestKind(StrEnum):
    """What the model is asked to do."""

    MEDIA_INFERENCE = "media_inference"
    POST_DRAFT = "post_draft"
    POST_EDIT = "post_edit"


class AIRequestStatus(StrEnum):
    """Progress of an asynchronous model call."""

    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class AISuggestionStatus(StrEnum):
    """The user's decision on a suggestion."""

    PENDING = "pending"
    ACCEPTED = "accepted"
    EDITED = "edited"
    REJECTED = "rejected"


class AIRequest(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """One asynchronous model call; also the cost log (tokens, cost, latency)."""

    __tablename__ = "ai_requests"
    __table_args__ = (
        CheckConstraint(
            "(status IN ('completed', 'failed', 'cancelled')) = (completed_at IS NOT NULL)",
            name="completed_iff_finished",
        ),
        Index(
            "ix_ai_requests_unfinished_created",
            "created_at",
            postgresql_where=text("status IN ('pending', 'running')"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[AIRequestKind] = mapped_column(
        string_enum(AIRequestKind, name="kind_valid", length=20),
    )
    status: Mapped[AIRequestStatus] = mapped_column(
        string_enum(AIRequestStatus, name="status_valid", length=20),
        default=AIRequestStatus.PENDING,
        server_default=AIRequestStatus.PENDING.value,
    )
    prompt: Mapped[str] = mapped_column(Text)
    source_text: Mapped[str | None] = mapped_column(Text)
    # No foreign key on purpose: the binding must survive deletion of the source post.
    source_post_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    provider: Mapped[str] = mapped_column(String(50))
    model: Mapped[str | None] = mapped_column(String(100))
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 6))
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    error_code: Mapped[str | None] = mapped_column(String(50))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    suggestions: Mapped[list["AISuggestion"]] = relationship(
        back_populates="request",
        order_by="AISuggestion.created_at",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


Index("ix_ai_requests_user_created", AIRequest.user_id, AIRequest.created_at.desc())


class AIRequestMedia(CreatedAtMixin, Base):
    """Input image or video of an inference request (media is owned by the post module)."""

    __tablename__ = "ai_request_media"

    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ai_requests.id", ondelete="CASCADE"),
        primary_key=True,
    )
    media_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )


class AISuggestion(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Stored model output; nothing is published without the user's decision."""

    __tablename__ = "ai_suggestions"
    __table_args__ = (
        CheckConstraint(
            "(status = 'pending') = (decided_at IS NULL)", name="decided_iff_not_pending"
        ),
        CheckConstraint(
            "resulting_post_id IS NULL OR status IN ('accepted', 'edited')",
            name="post_only_if_accepted",
        ),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ai_requests.id", ondelete="CASCADE"),
        index=True,
    )
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[AISuggestionStatus] = mapped_column(
        string_enum(AISuggestionStatus, name="status_valid", length=20),
        default=AISuggestionStatus.PENDING,
        server_default=AISuggestionStatus.PENDING.value,
    )
    resulting_post_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("posts.id", ondelete="SET NULL"),
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Single-use guard: set when the suggestion is published through a Post write.
    # Kept separate from resulting_post_id (SET NULL on delete) so reuse stays blocked
    # even after the resulting post is deleted (FR-68).
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    request: Mapped[AIRequest] = relationship(back_populates="suggestions")
