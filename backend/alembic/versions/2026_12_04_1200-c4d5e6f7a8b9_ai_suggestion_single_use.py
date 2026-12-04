"""Add durable source-post binding and single-use guard for AI suggestions.

Revision ID: c4d5e6f7a8b9
Revises: b7c8d9e0f1a2
Create Date: 2026-12-04 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4d5e6f7a8b9"
down_revision: str | Sequence[str] | None = "b7c8d9e0f1a2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add ai_requests.source_post_id (no FK) and ai_suggestions.used_at (single-use guard).

    source_post_id has no foreign key on purpose: the binding must survive the deletion
    of the post it references. used_at records consumption and is kept separate from
    resulting_post_id so the single-use guard survives the resulting post's deletion
    (resulting_post_id is SET NULL on delete).
    """
    op.add_column(
        "ai_requests",
        sa.Column("source_post_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "ai_suggestions",
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    """Drop the single-use guard and the durable source-post binding."""
    op.drop_column("ai_suggestions", "used_at")
    op.drop_column("ai_requests", "source_post_id")
