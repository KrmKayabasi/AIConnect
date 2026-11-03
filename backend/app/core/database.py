"""SQLAlchemy 2.x engine, session factory, declarative Base, and DB dependency."""

from collections.abc import Generator
from contextlib import suppress
from typing import Any

from sqlalchemy import Engine, MetaData, create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Declarative base with deterministic constraint naming for Alembic."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def build_engine(database_url: str, **kwargs: Any) -> Engine:
    """Create a SQLAlchemy engine with pool_pre_ping enabled."""
    connect_args: dict[str, Any] = dict(kwargs.pop("connect_args", {}))
    if database_url.startswith("postgresql"):
        connect_args.setdefault("connect_timeout", 3)
    return create_engine(
        database_url,
        pool_pre_ping=True,
        connect_args=connect_args,
        **kwargs,
    )


engine: Engine = build_engine(get_settings().database_url)

SessionLocal = sessionmaker(
    bind=engine,
    class_=Session,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """Yield a request-scoped database session and close it afterwards."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        with suppress(SQLAlchemyError):
            db.rollback()
        raise
    finally:
        with suppress(SQLAlchemyError):
            db.close()
