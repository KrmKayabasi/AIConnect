"""Shared pytest fixtures: isolated <POSTGRES_DB>_test database and savepoint rollback."""

import re
import uuid
from collections.abc import Generator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.core.database import Base, get_db
from app.main import create_app
from app.modules import load_all_models
from app.modules.account.models import User
from app.modules.account.security import create_access_token, hash_password
from tests.factories import seed_roles
from tests.postgres import resolve_test_database_url

_SAFE_DB_IDENTIFIER_RE = re.compile(r"^[A-Za-z0-9_]+$")


def _attach_sqlite_savepoint_support(db_engine: Engine) -> None:
    @event.listens_for(db_engine, "connect")
    def _do_connect(dbapi_connection: Any, _connection_record: Any) -> None:
        dbapi_connection.isolation_level = None

    @event.listens_for(db_engine, "begin")
    def _do_begin(conn: Any) -> None:
        conn.exec_driver_sql("BEGIN")


def _ensure_postgres_test_database(test_url_str: str, dev_db_name: str) -> None:
    parsed_url = make_url(test_url_str)
    test_db_name = parsed_url.database
    if not test_db_name or not _SAFE_DB_IDENTIFIER_RE.fullmatch(test_db_name):
        msg = f"Unsafe or missing test database name: {test_db_name!r}"
        raise ValueError(msg)
    if test_db_name == dev_db_name and not dev_db_name.endswith("_test"):
        msg = f"Refusing to run tests against development database {dev_db_name!r}."
        raise RuntimeError(msg)

    candidate_admin_dbs = ("postgres", dev_db_name)
    last_error: Exception | None = None
    for admin_db in candidate_admin_dbs:
        admin_url = URL.create(
            drivername=parsed_url.drivername,
            username=parsed_url.username,
            password=parsed_url.password,
            host=parsed_url.host,
            port=parsed_url.port,
            database=admin_db,
        ).render_as_string(hide_password=False)
        admin_engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
        try:
            with admin_engine.connect() as conn:
                exists = conn.scalar(
                    text("SELECT 1 FROM pg_database WHERE datname = :db_name"),
                    {"db_name": test_db_name},
                )
                if not exists:
                    try:
                        conn.exec_driver_sql(f'CREATE DATABASE "{test_db_name}"')
                    except ProgrammingError as exc:
                        pgcode = getattr(exc.orig, "pgcode", None)
                        if pgcode != "42P04" and "already exists" not in str(exc).lower():
                            raise
            return
        except OperationalError as exc:
            last_error = exc
        finally:
            admin_engine.dispose()

    if last_error is not None:
        raise last_error


def build_test_engine() -> Engine:
    """Create the SQLAlchemy engine targeting <POSTGRES_DB>_test (or TEST_DATABASE_URL)."""
    settings = get_settings()
    target_url = resolve_test_database_url()

    load_all_models()

    if target_url.startswith("sqlite"):
        sqlite_kwargs: dict[str, Any] = {"connect_args": {"check_same_thread": False}}
        if ":memory:" in target_url:
            sqlite_kwargs["poolclass"] = StaticPool
        db_engine = create_engine(target_url, **sqlite_kwargs)
        _attach_sqlite_savepoint_support(db_engine)
        # The module tables use PostgreSQL-only DDL; tests that need them are marked
        # with tests.postgres.requires_postgres and skipped on SQLite.
        return db_engine

    _ensure_postgres_test_database(target_url, settings.POSTGRES_DB)
    db_engine = create_engine(
        target_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": 3},
    )
    Base.metadata.drop_all(bind=db_engine)
    Base.metadata.create_all(bind=db_engine)
    return db_engine


@pytest.fixture(scope="session")
def test_engine() -> Generator[Engine, None, None]:
    """Provide the session-scoped SQLAlchemy Engine connected to the test database."""
    db_engine = build_test_engine()
    try:
        yield db_engine
    finally:
        Base.metadata.drop_all(bind=db_engine)
        db_engine.dispose()


@pytest.fixture
def db_session(test_engine: Engine) -> Generator[Session, None, None]:
    """Yield a test database session rolled back after every test via SAVEPOINTs."""
    connection = test_engine.connect()
    outer_transaction = connection.begin()
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )
    try:
        yield session
    finally:
        session.close()
        if outer_transaction.is_active:
            outer_transaction.rollback()
        connection.close()


@pytest.fixture
def session(db_session: Session) -> Session:
    """Rolled-back test session with the `member` and `admin` roles inserted."""
    seed_roles(db_session)
    return db_session


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    """Yield a FastAPI TestClient wired to the per-test rolled-back db_session."""
    application = create_app()

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    application.dependency_overrides[get_db] = _override_get_db
    with TestClient(application) as test_client:
        yield test_client
    application.dependency_overrides.clear()


def _account_factory(session: Session, role_id: int):
    """Build real password hashes and flush; test savepoints own persistence."""

    def factory(*, username=None, email=None, password="Test_password_123", **fields):
        name = username or f"user_{uuid.uuid4().hex[:8]}"
        user = User(
            username=name,
            email=(email or f"{name}@example.com").lower(),
            password_hash=hash_password(password),
            role_id=role_id,
            display_name=fields.pop("display_name", name),
            **fields,
        )
        session.add(user)
        session.flush()
        return user

    return factory


@pytest.fixture
def make_member(session: Session):
    """Callable that creates a persisted member within the current test savepoint."""
    return _account_factory(session, 1)


@pytest.fixture
def make_admin(session: Session):
    """Callable that creates an administrator for other modules' authorization tests."""
    return _account_factory(session, 2)


@pytest.fixture
def auth_headers():
    """Callable: auth_headers(user) returns a valid bearer header for that user."""

    def headers(user: User) -> dict[str, str]:
        token = create_access_token(user.id, uuid.uuid4(), user.role.name)
        return {"Authorization": f"Bearer {token}"}

    return headers
