"""Let an uploaded image be the cover of a community (FR-49).

Revision ID: f7a8b9c0d1e2
Revises: e6f7a8b9c0d1
Create Date: 2026-12-23 23:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f7a8b9c0d1e2"
down_revision: str | Sequence[str] | None = "e6f7a8b9c0d1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add media.community_id; a community has one cover, and a file has one use."""
    op.add_column("media", sa.Column("community_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_media_community_id_communities"),
        "media",
        "communities",
        ["community_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_unique_constraint(op.f("uq_media_community_id"), "media", ["community_id"])
    op.drop_constraint(op.f("ck_media_post_or_article"), "media", type_="check")
    op.create_check_constraint(
        op.f("ck_media_one_use"), "media", "num_nonnulls(post_id, article_id, community_id) <= 1"
    )
    op.drop_index("ix_media_unattached_created", table_name="media")
    op.create_index(
        "ix_media_unattached_created",
        "media",
        ["created_at"],
        unique=False,
        postgresql_where=sa.text(
            "post_id IS NULL AND article_id IS NULL AND community_id IS NULL"
        ),
    )


def downgrade() -> None:
    """Drop media.community_id; covers become unattached uploads again."""
    op.drop_index("ix_media_unattached_created", table_name="media")
    op.create_index(
        "ix_media_unattached_created",
        "media",
        ["created_at"],
        unique=False,
        postgresql_where=sa.text("post_id IS NULL AND article_id IS NULL"),
    )
    op.drop_constraint(op.f("ck_media_one_use"), "media", type_="check")
    op.create_check_constraint(
        op.f("ck_media_post_or_article"), "media", "post_id IS NULL OR article_id IS NULL"
    )
    op.drop_constraint(op.f("uq_media_community_id"), "media", type_="unique")
    op.drop_constraint(op.f("fk_media_community_id_communities"), "media", type_="foreignkey")
    op.drop_column("media", "community_id")
