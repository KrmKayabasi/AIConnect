"""SQLAlchemy ORM models for the saved module (ERD: saved_items)."""

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.core.models import CreatedAtMixin, UUIDPrimaryKeyMixin


class SavedItem(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """One post, article or issue a user saved for later.

    One nullable foreign key per kind instead of a bare id, so the database drops the row with
    its content. The unique constraints ignore NULLs: each guards its own kind.
    """

    __tablename__ = "saved_items"
    __table_args__ = (
        CheckConstraint("num_nonnulls(post_id, article_id, issue_id) = 1", name="one_item"),
        UniqueConstraint("user_id", "post_id", name="uq_saved_items_user_id_post_id"),
        UniqueConstraint("user_id", "article_id", name="uq_saved_items_user_id_article_id"),
        UniqueConstraint("user_id", "issue_id", name="uq_saved_items_user_id_issue_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    post_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"), index=True
    )
    article_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("articles.id", ondelete="CASCADE"), index=True
    )
    issue_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("issues.id", ondelete="CASCADE"), index=True
    )


Index(
    "ix_saved_items_user_created",
    SavedItem.user_id,
    SavedItem.created_at.desc(),
    SavedItem.id.desc(),
)
