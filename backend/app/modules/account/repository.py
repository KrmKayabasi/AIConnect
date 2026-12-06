"""SQLAlchemy 2.x database queries for the account module."""

import uuid
from collections.abc import Sequence

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, joinedload

from .models import Role, User, UserInterest


def conflicting_fields(db: Session, username: str, email: str) -> list[str]:
    rows = db.execute(
        select(User.username, User.email).where(
            or_(
                func.lower(User.username) == username.lower(),
                func.lower(User.email) == email.lower(),
            )
        )
    ).all()
    fields = set()
    for row in rows:
        if row.username.lower() == username.lower():
            fields.add("username")
        if row.email.lower() == email.lower():
            fields.add("email")
    return [name for name in ("username", "email") if name in fields]


def get_role(db: Session, name: str) -> Role | None:
    return db.scalar(select(Role).where(Role.name == name))


def create_user(db: Session, *, username: str, email: str, password_hash: str, role: Role) -> User:
    user = User(
        username=username,
        email=email,
        password_hash=password_hash,
        display_name=username,
        role=role,
    )
    db.add(user)
    db.flush()
    return user


def get_by_identifier(db: Session, identifier: str) -> User | None:
    if "\x00" in identifier:
        return None
    value = identifier.lower()
    return db.scalar(
        select(User)
        .options(joinedload(User.role))
        .where(or_(func.lower(User.username) == value, func.lower(User.email) == value))
    )


def get_by_id(db: Session, user_id: uuid.UUID, *, for_update: bool = False) -> User | None:
    if for_update:
        # Lock only the User row; Postgres rejects FOR UPDATE with an outer join (Role).
        stmt = (
            select(User)
            .where(User.id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return db.scalar(stmt)
    return db.scalar(select(User).options(joinedload(User.role)).where(User.id == user_id))


def get_by_ids(db: Session, user_ids: Sequence[uuid.UUID]) -> list[User]:
    if not user_ids:
        return []
    return list(db.scalars(select(User).where(User.id.in_(user_ids))).all())


def get_by_username(db: Session, username: str) -> User | None:
    if "\x00" in username:
        return None
    return db.scalar(
        select(User)
        .options(joinedload(User.role))
        .where(func.lower(User.username) == username.lower())
    )


def get_interest_tag_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(select(UserInterest.tag_id).where(UserInterest.user_id == user_id)).all()
    )


def replace_user_interests(db: Session, user_id: uuid.UUID, tag_ids: Sequence[uuid.UUID]) -> None:
    db.execute(delete(UserInterest).where(UserInterest.user_id == user_id))
    db.flush()
    if tag_ids:
        db.add_all([UserInterest(user_id=user_id, tag_id=tag_id) for tag_id in tag_ids])
        db.flush()


def delete_user(db: Session, user_id: uuid.UUID) -> None:
    db.execute(delete(User).where(User.id == user_id))


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).where(UserInterest.tag_id == tag_id))


def count_shared_interest_users(
    db: Session,
    user_id: uuid.UUID,
    exclude_user_ids: Sequence[uuid.UUID] = (),
) -> dict[uuid.UUID, int]:
    """Return ``{user_id: shared_tag_count}`` for users sharing at least one tag."""
    caller_tags = select(UserInterest.tag_id).where(UserInterest.user_id == user_id)
    stmt = select(UserInterest.user_id, func.count().label("cnt")).where(
        UserInterest.tag_id.in_(caller_tags),
        UserInterest.user_id != user_id,
    )
    if exclude_user_ids:
        stmt = stmt.where(UserInterest.user_id.notin_(exclude_user_ids))
    stmt = stmt.group_by(UserInterest.user_id)
    return {row.user_id: int(row.cnt) for row in db.execute(stmt).all()}


def list_user_ids(
    db: Session,
    *,
    exclude_user_ids: Sequence[uuid.UUID] = (),
    limit: int,
) -> list[uuid.UUID]:
    """Return up to ``limit`` user IDs ordered ascending by UUID."""
    if limit <= 0:
        return []
    stmt = select(User.id)
    if exclude_user_ids:
        stmt = stmt.where(User.id.notin_(exclude_user_ids))
    stmt = stmt.order_by(User.id.asc()).limit(limit)
    return list(db.scalars(stmt).all())
