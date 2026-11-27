"""Track explicit article edits separately from row updates."""

import sqlalchemy as sa
from alembic import op

revision = "a61e89d4b013"
down_revision = "6b300c73dec2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("articles", sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("articles", "edited_at")
