"""Keep a community's cover when its uploader deletes their account (FR-10, FR-49).

Revision ID: b9c0d1e2f3a4
Revises: a8b9c0d1e2f3
Create Date: 2026-12-24 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b9c0d1e2f3a4"
down_revision: str | Sequence[str] | None = "a8b9c0d1e2f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_owner_fk(ondelete: str) -> None:
    op.drop_constraint(op.f("fk_media_owner_id_users"), "media", type_="foreignkey")
    op.create_foreign_key(
        op.f("fk_media_owner_id_users"),
        "media",
        "users",
        ["owner_id"],
        ["id"],
        ondelete=ondelete,
    )


def upgrade() -> None:
    """Make media.owner_id nullable; deleting the user sets it to NULL."""
    op.alter_column("media", "owner_id", existing_type=sa.Uuid(), nullable=True)
    _replace_owner_fk("SET NULL")


def downgrade() -> None:
    """Require an owner again; covers whose uploader is gone lose their row."""
    op.execute("DELETE FROM media WHERE owner_id IS NULL")
    _replace_owner_fk("CASCADE")
    op.alter_column("media", "owner_id", existing_type=sa.Uuid(), nullable=False)
