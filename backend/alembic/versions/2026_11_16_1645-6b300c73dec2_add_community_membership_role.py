"""add community membership role

Adds community_memberships.role (issue #29): 'member' or 'admin' inside one community.
Existing memberships become 'member'. Autogenerate does not emit the CHECK of a
non-native Enum on add_column, so the column is a plain varchar and the named CHECK
is created by hand.

Revision ID: 6b300c73dec2
Revises: 711f36592ed3
Create Date: 2026-11-16 16:45:35.438753

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = '6b300c73dec2'
down_revision: str | Sequence[str] | None = '711f36592ed3'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade database schema."""
    op.add_column(
        'community_memberships',
        sa.Column('role', sa.String(length=20), server_default='member', nullable=False),
    )
    op.create_check_constraint(
        op.f('ck_community_memberships_role_valid'),
        'community_memberships',
        "role IN ('member', 'admin')",
    )


def downgrade() -> None:
    """Downgrade database schema."""
    op.drop_constraint(
        op.f('ck_community_memberships_role_valid'),
        'community_memberships',
        type_='check',
    )
    op.drop_column('community_memberships', 'role')
