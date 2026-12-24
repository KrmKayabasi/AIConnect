"""Add saved_items: the posts, articles and issues a user saved for later.

Revision ID: a8b9c0d1e2f3
Revises: f7a8b9c0d1e2
Create Date: 2026-12-24 15:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a8b9c0d1e2f3"
down_revision: str | Sequence[str] | None = "f7a8b9c0d1e2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ITEMS = {"post_id": "posts", "article_id": "articles", "issue_id": "issues"}


def upgrade() -> None:
    """Create saved_items; each row points at exactly one post, article or issue."""
    op.create_table(
        "saved_items",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        *(sa.Column(column, sa.Uuid(), nullable=True) for column in ITEMS),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "num_nonnulls(post_id, article_id, issue_id) = 1",
            name=op.f("ck_saved_items_one_item"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_saved_items_user_id_users"), ondelete="CASCADE"
        ),
        *(
            sa.ForeignKeyConstraint(
                [column],
                [f"{table}.id"],
                name=op.f(f"fk_saved_items_{column}_{table}"),
                ondelete="CASCADE",
            )
            for column, table in ITEMS.items()
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_items")),
        *(
            sa.UniqueConstraint("user_id", column, name=op.f(f"uq_saved_items_user_id_{column}"))
            for column in ITEMS
        ),
    )
    for column in ITEMS:
        op.create_index(op.f(f"ix_saved_items_{column}"), "saved_items", [column], unique=False)
    op.create_index(
        "ix_saved_items_user_created",
        "saved_items",
        ["user_id", sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )


def downgrade() -> None:
    """Drop saved_items."""
    op.drop_table("saved_items")
