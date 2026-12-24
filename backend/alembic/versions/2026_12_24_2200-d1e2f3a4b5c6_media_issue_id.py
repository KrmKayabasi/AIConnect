"""Let an uploaded image belong to an issue (FR-30).

Revision ID: d1e2f3a4b5c6
Revises: c0d1e2f3a4b5
Create Date: 2026-12-24 22:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d1e2f3a4b5c6"
down_revision: str | Sequence[str] | None = "c0d1e2f3a4b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_use_rules(columns: list[str]) -> None:
    """A file has at most one use, and unattached uploads are found by the partial index."""
    op.drop_constraint(op.f("ck_media_one_use"), "media", type_="check")
    op.create_check_constraint(
        op.f("ck_media_one_use"), "media", f"num_nonnulls({', '.join(columns)}) <= 1"
    )
    op.drop_index("ix_media_unattached_created", table_name="media")
    op.create_index(
        "ix_media_unattached_created",
        "media",
        ["created_at"],
        unique=False,
        postgresql_where=sa.text(" AND ".join(f"{column} IS NULL" for column in columns)),
    )


def upgrade() -> None:
    """Add media.issue_id; a file still has one use."""
    op.add_column("media", sa.Column("issue_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_media_issue_id_issues"),
        "media",
        "issues",
        ["issue_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(op.f("ix_media_issue_id"), "media", ["issue_id"], unique=False)
    _replace_use_rules(["post_id", "article_id", "issue_id", "community_id"])


def downgrade() -> None:
    """Drop media.issue_id; images of issues become unattached uploads again."""
    _replace_use_rules(["post_id", "article_id", "community_id"])
    op.drop_index(op.f("ix_media_issue_id"), table_name="media")
    op.drop_constraint(op.f("fk_media_issue_id_issues"), "media", type_="foreignkey")
    op.drop_column("media", "issue_id")
