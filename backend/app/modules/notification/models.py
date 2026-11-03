"""SQLAlchemy ORM models for the notification module (ERD: notifications)."""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.models import CreatedAtMixin, UUIDPrimaryKeyMixin, string_enum


class NotificationType(StrEnum):
    """Event types from WBS-11.1, plus the decision on a community request."""

    FOLLOW = "follow"
    POST_LIKE = "post_like"
    COMMENT = "comment"
    COMMENT_REPLY = "comment_reply"
    COMMUNITY_JOIN = "community_join"
    COMMUNITY_APPROVED = "community_approved"
    COMMUNITY_REJECTED = "community_rejected"
    NEW_POST = "new_post"
    NEW_ARTICLE = "new_article"
    NEW_ISSUE = "new_issue"
    ISSUE_REPLY = "issue_reply"
    SOLUTION_PROPOSED = "solution_proposed"
    SOLUTION_ACCEPTED = "solution_accepted"


class Notification(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Notification created from a Kafka event; `event_id` makes the consumer idempotent.

    `entity_id` has no foreign key: the entity may be deleted and the notification stays.
    """

    __tablename__ = "notifications"
    __table_args__ = (
        Index(
            "ix_notifications_recipient_unread",
            "recipient_id",
            postgresql_where=text("read_at IS NULL"),
        ),
    )

    event_id: Mapped[uuid.UUID] = mapped_column(unique=True)
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    type: Mapped[NotificationType] = mapped_column(
        string_enum(NotificationType, name="type_valid", length=30),
    )
    entity_type: Mapped[str] = mapped_column(String(30))
    entity_id: Mapped[uuid.UUID]
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


Index(
    "ix_notifications_recipient_feed",
    Notification.recipient_id,
    Notification.created_at.desc(),
    Notification.id.desc(),
)
