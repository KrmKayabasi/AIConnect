"""Add a smaller copy of an uploaded image for cards and lists (FR-11).

Revision ID: e2f3a4b5c6d7
Revises: d1e2f3a4b5c6
Create Date: 2026-12-24 23:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e2f3a4b5c6d7"
down_revision: str | Sequence[str] | None = "d1e2f3a4b5c6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add media.preview_key; existing images keep NULL and are served at full size."""
    op.add_column("media", sa.Column("preview_key", sa.String(length=255), nullable=True))
    op.create_unique_constraint(op.f("uq_media_preview_key"), "media", ["preview_key"])


def downgrade() -> None:
    """Drop media.preview_key; the smaller copies stay in storage unused."""
    op.drop_constraint(op.f("uq_media_preview_key"), "media", type_="unique")
    op.drop_column("media", "preview_key")
