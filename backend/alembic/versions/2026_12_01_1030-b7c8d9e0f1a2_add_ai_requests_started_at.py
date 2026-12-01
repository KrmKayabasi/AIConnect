"""Add nullable started_at timestamp to ai_requests for stale detection and latency.

Revision ID: b7c8d9e0f1a2
Revises: a61e89d4b013
Create Date: 2026-12-01 10:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7c8d9e0f1a2"
down_revision: str | Sequence[str] | None = "a61e89d4b013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable started_at column to ai_requests."""
    op.add_column(
        "ai_requests",
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    """Drop started_at column from ai_requests."""
    op.drop_column("ai_requests", "started_at")
