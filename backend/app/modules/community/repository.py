"""SQLAlchemy 2.x database queries for the community module."""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.pagination import KeysetCursor

from .models import Community, CommunityMembership, CommunityRole, CommunityStatus

ACTIVE_STATUSES = (CommunityStatus.PENDING, CommunityStatus.APPROVED)


def get_community(
    db: Session,
    community_id: uuid.UUID,
    *,
    lock: bool = False,
    shared: bool = False,
) -> Community | None:
    """Return one community row in any status.

    ``lock`` takes FOR UPDATE, which serializes review, archive and the membership changes
    that must keep one community admin. ``shared`` takes FOR SHARE, so a join waits for a
    concurrent archive instead of slipping past it.
    """
    statement = select(Community).where(Community.id == community_id)
    if lock or shared:
        statement = statement.with_for_update(read=shared and not lock).execution_options(
            populate_existing=True
        )
    return db.scalar(statement)


def count_approved(db: Session) -> int:
    """Number of approved (listed, not archived) communities."""
    statement = select(func.count()).where(Community.status == CommunityStatus.APPROVED)
    return int(db.scalar(statement) or 0)


def approved_after(db: Session, after_id: uuid.UUID | None, limit: int) -> list[Community]:
    """Approved communities in ascending id order after `after_id` (search reindex)."""
    statement = (
        select(Community)
        .where(Community.status == CommunityStatus.APPROVED)
        .order_by(Community.id.asc())
        .limit(limit)
    )
    if after_id is not None:
        statement = statement.where(Community.id > after_id)
    return list(db.scalars(statement).all())


def approved_by_ids(db: Session, community_ids: Sequence[uuid.UUID]) -> list[Community]:
    """The approved communities among `community_ids` (search results)."""
    if not community_ids:
        return []
    statement = (
        select(Community)
        .where(Community.id.in_(community_ids), Community.status == CommunityStatus.APPROVED)
        .execution_options(populate_existing=True)
    )
    return list(db.scalars(statement).all())


def name_taken(db: Session, name: str, *, exclude_id: uuid.UUID | None = None) -> bool:
    """Case-insensitive match against pending and approved communities (FR-41)."""
    statement = select(Community.id).where(
        func.lower(Community.name) == func.lower(name),
        Community.status.in_(ACTIVE_STATUSES),
    )
    if exclude_id is not None:
        statement = statement.where(Community.id != exclude_id)
    return db.scalar(statement.limit(1)) is not None


def slug_taken(db: Session, slug: str, *, exclude_id: uuid.UUID | None = None) -> bool:
    statement = select(Community.id).where(
        Community.slug == slug,
        Community.status.in_(ACTIVE_STATUSES),
    )
    if exclude_id is not None:
        statement = statement.where(Community.id != exclude_id)
    return db.scalar(statement.limit(1)) is not None


def create_request(
    db: Session,
    *,
    name: str,
    slug: str,
    description: str | None,
    requested_by: uuid.UUID,
) -> Community:
    community = Community(
        name=name,
        slug=slug,
        description=description,
        requested_by=requested_by,
    )
    db.add(community)
    db.flush()
    return community


def list_user_requests(
    db: Session,
    user_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
) -> list[Community]:
    """Up to `limit + 1` of a user's requests, newest first."""
    statement = select(Community).where(Community.requested_by == user_id)
    if cursor is not None:
        statement = statement.where(
            tuple_(Community.created_at, Community.id) < tuple_(cursor.created_at, cursor.id)
        )
    statement = statement.order_by(Community.created_at.desc(), Community.id.desc())
    return list(db.scalars(statement.limit(limit + 1)))


def list_requests_page(
    db: Session,
    status: CommunityStatus | None,
    offset: int,
    limit: int,
) -> tuple[list[Community], int]:
    """The platform administrators' queue, oldest first (FR-43)."""
    statement = select(Community)
    count = select(func.count()).select_from(Community)
    if status is not None:
        statement = statement.where(Community.status == status)
        count = count.where(Community.status == status)
    statement = statement.order_by(Community.created_at.asc(), Community.id.asc())
    rows = list(db.scalars(statement.offset(offset).limit(limit)))
    return rows, int(db.scalar(count) or 0)


def list_approved(
    db: Session,
    cursor: KeysetCursor | None,
    limit: int,
) -> list[Community]:
    """Up to `limit + 1` approved communities, newest first (FR-45)."""
    statement = select(Community).where(Community.status == CommunityStatus.APPROVED)
    if cursor is not None:
        statement = statement.where(
            tuple_(Community.created_at, Community.id) < tuple_(cursor.created_at, cursor.id)
        )
    statement = statement.order_by(Community.created_at.desc(), Community.id.desc())
    return list(db.scalars(statement.limit(limit + 1)))


def member_counts(db: Session, community_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not community_ids:
        return {}
    rows = db.execute(
        select(CommunityMembership.community_id, func.count().label("count"))
        .where(CommunityMembership.community_id.in_(community_ids))
        .group_by(CommunityMembership.community_id)
    ).all()
    return {row.community_id: int(row.count) for row in rows}


def roles_of(
    db: Session, community_ids: list[uuid.UUID], user_id: uuid.UUID
) -> dict[uuid.UUID, CommunityRole]:
    if not community_ids:
        return {}
    rows = db.execute(
        select(CommunityMembership.community_id, CommunityMembership.role).where(
            CommunityMembership.community_id.in_(community_ids),
            CommunityMembership.user_id == user_id,
        )
    ).all()
    return {row.community_id: row.role for row in rows}


def get_membership(
    db: Session, community_id: uuid.UUID, user_id: uuid.UUID
) -> CommunityMembership | None:
    """Always read the row: joins and leaves use Core statements the identity map misses."""
    return db.scalar(
        select(CommunityMembership)
        .where(
            CommunityMembership.community_id == community_id,
            CommunityMembership.user_id == user_id,
        )
        .execution_options(populate_existing=True)
    )


def add_membership(
    db: Session,
    community_id: uuid.UUID,
    user_id: uuid.UUID,
    role: CommunityRole = CommunityRole.MEMBER,
) -> bool:
    """The primary key arbitrates concurrent joins; only the inserter gets True."""
    statement = (
        insert(CommunityMembership)
        .values(community_id=community_id, user_id=user_id, role=role.value)
        .on_conflict_do_nothing(
            index_elements=[CommunityMembership.community_id, CommunityMembership.user_id]
        )
        .returning(CommunityMembership.user_id)
    )
    return db.scalar(statement) is not None


def delete_membership(db: Session, community_id: uuid.UUID, user_id: uuid.UUID) -> None:
    db.execute(
        delete(CommunityMembership).where(
            CommunityMembership.community_id == community_id,
            CommunityMembership.user_id == user_id,
        )
    )


def count_admins(db: Session, community_id: uuid.UUID) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(CommunityMembership)
            .where(
                CommunityMembership.community_id == community_id,
                CommunityMembership.role == CommunityRole.ADMIN,
            )
        )
        or 0
    )


def list_members(
    db: Session,
    community_id: uuid.UUID,
    cursor: KeysetCursor | None,
    limit: int,
) -> list[CommunityMembership]:
    """Up to `limit + 1` memberships, newest joined first (FR-84)."""
    statement = select(CommunityMembership).where(CommunityMembership.community_id == community_id)
    if cursor is not None:
        statement = statement.where(
            tuple_(CommunityMembership.created_at, CommunityMembership.user_id)
            < tuple_(cursor.created_at, cursor.id)
        )
    statement = statement.order_by(
        CommunityMembership.created_at.desc(), CommunityMembership.user_id.desc()
    )
    return list(db.scalars(statement.limit(limit + 1)))


def delete_community(db: Session, community_id: uuid.UUID) -> None:
    """Delete the row; the database cascades to memberships and community posts (FR-87)."""
    db.execute(delete(Community).where(Community.id == community_id))


def lock_administered_approved(db: Session, user_id: uuid.UUID) -> list[Community]:
    """Approved communities the user administers, locked in a fixed order (no deadlocks)."""
    statement = (
        select(Community)
        .join(CommunityMembership, CommunityMembership.community_id == Community.id)
        .where(
            CommunityMembership.user_id == user_id,
            CommunityMembership.role == CommunityRole.ADMIN,
            Community.status == CommunityStatus.APPROVED,
        )
        .order_by(Community.id)
        .with_for_update(of=Community)
        .execution_options(populate_existing=True)
    )
    return list(db.scalars(statement))


def earliest_other_member(
    db: Session, community_id: uuid.UUID, user_id: uuid.UUID
) -> CommunityMembership | None:
    """The longest-standing member other than `user_id` (earliest join, then user ID)."""
    return db.scalar(
        select(CommunityMembership)
        .where(
            CommunityMembership.community_id == community_id,
            CommunityMembership.user_id != user_id,
        )
        .order_by(CommunityMembership.created_at.asc(), CommunityMembership.user_id.asc())
        .limit(1)
        .execution_options(populate_existing=True)
    )
