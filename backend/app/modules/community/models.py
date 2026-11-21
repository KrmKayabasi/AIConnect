"""SQLAlchemy ORM models for the community module (ERD: communities, community_memberships)."""

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.models import CreatedAtMixin, TimestampMixin, UUIDPrimaryKeyMixin, string_enum


class CommunityStatus(StrEnum):
    """Review state of a community request, and whether an approved community is archived."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    ARCHIVED = "archived"


class CommunityRole(StrEnum):
    """A member's role inside one community; separate from the platform role in ``roles``."""

    MEMBER = "member"
    ADMIN = "admin"


class Community(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Public community; starts as a member's request that a platform administrator reviews.

    On approval the requester becomes the first member and the first community admin.
    The service keeps at least one community admin in every approved community (WBS-8.1).
    """

    __tablename__ = "communities"
    __table_args__ = (
        CheckConstraint(
            "(status = 'pending') = (reviewed_at IS NULL)", name="reviewed_iff_decided"
        ),
        CheckConstraint(
            "status = 'rejected' OR rejection_reason IS NULL",
            name="reason_only_if_rejected",
        ),
        CheckConstraint(
            "(status = 'archived') = (archived_at IS NOT NULL)",
            name="archived_iff_archived_at",
        ),
        Index(
            "ix_communities_name_lower_active",
            func.lower(text("name")),
            unique=True,
            postgresql_where=text("status IN ('pending', 'approved')"),
        ),
        Index(
            "ix_communities_slug_active",
            "slug",
            unique=True,
            postgresql_where=text("status IN ('pending', 'approved')"),
        ),
        Index("ix_communities_status_created", "status", "created_at"),
    )

    name: Mapped[str] = mapped_column(String(80))
    slug: Mapped[str] = mapped_column(String(90))
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[CommunityStatus] = mapped_column(
        string_enum(CommunityStatus, name="status_valid", length=20),
        default=CommunityStatus.PENDING,
        server_default=CommunityStatus.PENDING.value,
    )
    requested_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
    )
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    memberships: Mapped[list["CommunityMembership"]] = relationship(
        back_populates="community",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class CommunityMembership(CreatedAtMixin, Base):
    """A user's membership in a community and their community role.

    Community admins edit the community, manage its members and delete its posts. The
    role grants nothing outside this community, and the platform role grants nothing here.
    """

    __tablename__ = "community_memberships"

    community_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("communities.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    role: Mapped[CommunityRole] = mapped_column(
        string_enum(CommunityRole, name="role_valid", length=20),
        default=CommunityRole.MEMBER,
        server_default=CommunityRole.MEMBER.value,
    )

    community: Mapped[Community] = relationship(back_populates="memberships")
