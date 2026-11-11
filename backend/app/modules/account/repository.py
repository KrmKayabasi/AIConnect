"""SQLAlchemy 2.x database queries for the account module."""

import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from .models import Role, User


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
    value = identifier.lower()
    return db.scalar(
        select(User)
        .options(joinedload(User.role))
        .where(or_(func.lower(User.username) == value, func.lower(User.email) == value))
    )


def get_by_id(db: Session, user_id: uuid.UUID) -> User | None:
    return db.scalar(select(User).options(joinedload(User.role)).where(User.id == user_id))
