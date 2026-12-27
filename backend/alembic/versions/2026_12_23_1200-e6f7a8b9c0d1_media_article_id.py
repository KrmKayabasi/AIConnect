"""Let an uploaded image belong to an article instead of a post (FR-22).

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-12-23 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e6f7a8b9c0d1"
down_revision: str | Sequence[str] | None = "d5e6f7a8b9c0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add media.article_id; a file belongs to one post or one article, never both."""
    op.add_column("media", sa.Column("article_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_media_article_id_articles"),
        "media",
        "articles",
        ["article_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_check_constraint(
        op.f("ck_media_post_or_article"), "media", "post_id IS NULL OR article_id IS NULL"
    )
    op.create_index(op.f("ix_media_article_id"), "media", ["article_id"], unique=False)
    op.drop_index("ix_media_unattached_created", table_name="media")
    op.create_index(
        "ix_media_unattached_created",
        "media",
        ["created_at"],
        unique=False,
        postgresql_where=sa.text("post_id IS NULL AND article_id IS NULL"),
    )


def downgrade() -> None:
    """Drop media.article_id; images of articles become unattached uploads again."""
    op.drop_index("ix_media_unattached_created", table_name="media")
    op.create_index(
        "ix_media_unattached_created",
        "media",
        ["created_at"],
        unique=False,
        postgresql_where=sa.text("post_id IS NULL"),
    )
    op.drop_index(op.f("ix_media_article_id"), table_name="media")
    op.drop_constraint(op.f("ck_media_post_or_article"), "media", type_="check")
    op.drop_constraint(op.f("fk_media_article_id_articles"), "media", type_="foreignkey")
    op.drop_column("media", "article_id")
