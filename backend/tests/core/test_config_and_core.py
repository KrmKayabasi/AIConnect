"""Tests for Settings, ORM mixins, naming convention, pagination, Alembic, and DB rollback."""

from pathlib import Path

import pytest
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from pydantic import ValidationError
from sqlalchemy import CheckConstraint, Engine, ForeignKey, Index, String, UniqueConstraint, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import PLACEHOLDER_SECRET, Settings
from app.core.database import NAMING_CONVENTION, Base
from app.core.models import TimestampMixin, UUIDPrimaryKeyMixin
from app.core.pagination import CursorPage, Page
from app.core.schemas import TimestampedResponse
from app.main import create_app


@pytest.mark.parametrize(
    "bad_password",
    [
        PLACEHOLDER_SECRET,
        "postgres_password",
        "changeme_postgres_password",
        "changeme",
        "postgres",
        "password",
        "aiconnect",
        "",
        "   ",
    ],
)
def test_production_environment_rejects_placeholder_secrets(bad_password: str) -> None:
    """ENVIRONMENT=production refuses to start when POSTGRES_PASSWORD is a placeholder."""
    with pytest.raises(ValidationError) as exc_info:
        Settings(
            _env_file=None,
            ENVIRONMENT="production",
            POSTGRES_PASSWORD=bad_password,
            APP_TITLE="SensitiveCanaryShouldNotEcho",
        )

    message = str(exc_info.value)
    assert "POSTGRES_PASSWORD" in message
    assert "ENVIRONMENT=production" in message
    assert "SensitiveCanaryShouldNotEcho" not in message


def test_production_environment_accepts_strong_secret() -> None:
    """ENVIRONMENT=production starts normally when secrets are properly configured."""
    settings = Settings(
        _env_file=None,
        ENVIRONMENT="production",
        POSTGRES_PASSWORD="9fK!3xPq#7vLm2$zR8wN",
        JWT_SECRET_KEY="test-only-strong-jwt-key-not-for-production-12345",
        POSTGRES_HOST="db.internal",
        POSTGRES_PORT=5432,
        POSTGRES_USER="aiconnect_prod",
        POSTGRES_DB="aiconnect",
        AI_PROVIDER="mock",
    )

    assert settings.ENVIRONMENT == "production"
    assert "aiconnect_prod" in settings.database_url
    assert settings.test_database_name == "aiconnect_test"


def test_settings_database_url_encodes_special_chars_and_parses_cors() -> None:
    """Settings URL-encodes special password characters, parses CORS, and normalizes '/'."""
    csv_settings = Settings(
        _env_file=None,
        ENVIRONMENT="local",
        POSTGRES_PASSWORD="p@ss:w/rd%1",
        POSTGRES_DB="aiconnect",
        API_V1_PREFIX="/",
        CORS_ORIGINS="http://localhost:5173, http://localhost:3000",  # type: ignore[arg-type]
    )
    assert "%40" in csv_settings.database_url
    assert csv_settings.API_V1_PREFIX == ""
    assert csv_settings.CORS_ORIGINS == ["http://localhost:5173", "http://localhost:3000"]
    assert create_app(settings=csv_settings) is not None

    json_settings = Settings(
        _env_file=None,
        ENVIRONMENT="test",
        POSTGRES_DB="aiconnect_test",
        CORS_ORIGINS='["https://app.example.com"]',  # type: ignore[arg-type]
    )
    assert json_settings.CORS_ORIGINS == ["https://app.example.com"]
    assert json_settings.test_database_name == "aiconnect_test"
    assert json_settings.FEED_CACHE_TTL_SECONDS == 300
    assert json_settings.FEED_CACHE_SIZE == 200
    assert Settings.model_fields["KAFKA_BOOTSTRAP_SERVERS"].default == "localhost:9092"
    assert json_settings.KAFKA_BOOTSTRAP_SERVERS in {"localhost:9092", "kafka:9092"}
    assert json_settings.KAFKA_PUBLISH_TIMEOUT_SECONDS == 5.0
    assert json_settings.AI_REQUEST_TOPIC == "ai.requests"
    assert json_settings.AI_WORKER_STALE_SECONDS == 120
    assert json_settings.AI_QUEUE_STALE_SECONDS == 300
    assert json_settings.CONTENT_EVENTS_TOPIC == "content.events"
    assert json_settings.OUTBOX_RELAY_BATCH_SIZE == 100
    assert json_settings.OUTBOX_RELAY_POLL_INTERVAL_SECONDS == 0.5
    assert json_settings.OUTBOX_RELAY_MAX_BACKOFF_SECONDS == 10.0
    assert Settings.model_fields["AI_MAX_VIDEOS_PER_REQUEST"].default == 1
    assert Settings.model_fields["AI_VIDEO_MAX_BYTES"].default == 10 * 1024 * 1024
    assert json_settings.AI_MAX_VIDEOS_PER_REQUEST >= 1
    assert json_settings.AI_VIDEO_MAX_BYTES >= 1
    with pytest.raises(ValidationError):
        Settings(_env_file=None, FEED_CACHE_TTL_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, FEED_CACHE_SIZE=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, KAFKA_PUBLISH_TIMEOUT_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, AI_WORKER_STALE_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, AI_QUEUE_STALE_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, OUTBOX_RELAY_BATCH_SIZE=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, OUTBOX_RELAY_POLL_INTERVAL_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, OUTBOX_RELAY_MAX_BACKOFF_SECONDS=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, AI_MAX_VIDEOS_PER_REQUEST=0)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, AI_VIDEO_MAX_BYTES=0)


def test_settings_ai_api_keys_and_deprecated_key_removal() -> None:
    """Settings defines AI_* keys, strips whitespace, and removes deprecated unprefixed keys."""
    fields = set(Settings.model_fields.keys())
    assert "OPENAI_API_KEY" not in fields
    assert "GOOGLE_API_KEY" not in fields
    assert "AI_API_KEY" in fields
    assert "AI_OPENAI_API_KEY" in fields
    assert "AI_ANTHROPIC_API_KEY" in fields
    assert "AI_GOOGLE_API_KEY" in fields

    s = Settings(
        _env_file=None,
        AI_API_KEY="  fallback-key  ",
        AI_OPENAI_API_KEY="  nvapi-key  ",
        AI_ANTHROPIC_API_KEY="  sk-ant-key  ",
        AI_GOOGLE_API_KEY="  aiza-key  ",
    )
    assert s.AI_API_KEY.get_secret_value() == "fallback-key"
    assert s.AI_OPENAI_API_KEY.get_secret_value() == "nvapi-key"
    assert s.AI_ANTHROPIC_API_KEY.get_secret_value() == "sk-ant-key"
    assert s.AI_GOOGLE_API_KEY.get_secret_value() == "aiza-key"
    # NFR-06: the keys are masked in repr() and in serialized settings.
    for secret in ("fallback-key", "nvapi-key", "sk-ant-key", "aiza-key"):
        assert secret not in repr(s)
        assert secret not in s.model_dump_json()


def test_pagination_envelopes_validate_bounds() -> None:
    """CursorPage[T] and Page[T] serialize generic items and enforce positive bounds."""
    cursor_page = CursorPage[str](items=["post-1", "post-2"], next_cursor="opaque-token")
    assert cursor_page.model_dump() == {
        "items": ["post-1", "post-2"],
        "next_cursor": "opaque-token",
    }

    empty_cursor = CursorPage[int](items=[])
    assert empty_cursor.next_cursor is None

    offset_page = Page[str](items=["a"], total=1, page=1, size=20)
    assert offset_page.model_dump() == {
        "items": ["a"],
        "total": 1,
        "page": 1,
        "size": 20,
    }

    with pytest.raises(ValidationError):
        Page[str](items=[], total=-1, page=1, size=10)
    with pytest.raises(ValidationError):
        Page[str](items=[], total=0, page=0, size=10)
    with pytest.raises(ValidationError):
        Page[str](items=[], total=0, page=1, size=0)


def test_base_naming_convention_has_all_required_prefixes() -> None:
    """Declarative Base metadata carries deterministic ix_, uq_, ck_, fk_, pk_ conventions."""
    assert set(NAMING_CONVENTION.keys()) == {"ix", "uq", "ck", "fk", "pk"}
    assert Base.metadata.naming_convention == NAMING_CONVENTION

    class _ParentRecord(UUIDPrimaryKeyMixin, TimestampMixin, Base):
        __tablename__ = "_test_naming_parents"
        slug: Mapped[str] = mapped_column(String(64))
        __table_args__ = (
            UniqueConstraint("slug"),
            Index(None, "created_at"),
            CheckConstraint("slug <> ''", name="slug_non_empty"),
        )

    class _ChildRecord(UUIDPrimaryKeyMixin, Base):
        __tablename__ = "_test_naming_children"
        parent_id: Mapped[object] = mapped_column(ForeignKey("_test_naming_parents.id"))

    try:
        parent_table = Base.metadata.tables["_test_naming_parents"]
        child_table = Base.metadata.tables["_test_naming_children"]

        assert parent_table.primary_key.name == "pk__test_naming_parents"
        constraint_names = {c.name for c in parent_table.constraints if c.name}
        assert "uq__test_naming_parents_slug" in constraint_names
        assert "ck__test_naming_parents_slug_non_empty" in constraint_names
        index_names = {idx.name for idx in parent_table.indexes}
        assert "ix__test_naming_parents_created_at" in index_names

        child_fk_names = {fk.constraint.name for fk in child_table.foreign_keys if fk.constraint}
        assert "fk__test_naming_children_parent_id__test_naming_parents" in child_fk_names
    finally:
        Base.metadata.remove(Base.metadata.tables["_test_naming_children"])
        Base.metadata.remove(Base.metadata.tables["_test_naming_parents"])


def test_test_session_rolls_back_committed_rows_and_isolates_dev_db(
    test_engine: Engine,
) -> None:
    """Rows committed inside a savepoint session roll back cleanly and never persist."""
    if test_engine.url.database:
        assert test_engine.url.database.endswith("_test") or ":memory:" in str(test_engine.url)

    class _EphemeralRow(UUIDPrimaryKeyMixin, TimestampMixin, Base):
        __tablename__ = "_test_rollback_probe"
        label: Mapped[str] = mapped_column(String(64), nullable=False)

    table = _EphemeralRow.__table__
    table.create(bind=test_engine, checkfirst=True)
    try:
        conn = test_engine.connect()
        outer_tx = conn.begin()
        inner_session = Session(
            bind=conn,
            join_transaction_mode="create_savepoint",
            autocommit=False,
            autoflush=False,
            expire_on_commit=False,
        )
        probe = _EphemeralRow(label="committed-in-service")
        inner_session.add(probe)
        inner_session.commit()

        serialized = TimestampedResponse.model_validate(probe)
        assert serialized.id == probe.id
        assert serialized.created_at is not None

        found_in_tx = inner_session.scalars(select(_EphemeralRow)).all()
        assert len(found_in_tx) == 1

        inner_session.close()
        outer_tx.rollback()
        conn.close()

        # Verify zero rows remain in the test database after outer rollback
        with Session(test_engine) as verify_session:
            remaining = verify_session.scalars(select(_EphemeralRow)).all()
            assert remaining == []
    finally:
        table.drop(bind=test_engine, checkfirst=True)
        Base.metadata.remove(table)


def test_alembic_configuration_has_date_template_and_no_hardcoded_url(
    test_engine: Engine,
) -> None:
    """alembic.ini omits credentials, dates migration files and has one linear history."""
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_ini = backend_dir / "alembic.ini"
    alembic_cfg = Config(str(alembic_ini))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))

    assert not alembic_cfg.get_main_option("sqlalchemy.url")
    file_template = alembic_cfg.get_main_option("file_template")
    assert file_template is not None
    assert file_template.startswith("%(year)d_%(month).2d_%(day).2d")

    script_dir = ScriptDirectory.from_config(alembic_cfg)
    assert len(script_dir.get_heads()) == 1

    with test_engine.connect() as connection:
        migration_ctx = MigrationContext.configure(connection)
        assert migration_ctx.get_current_revision() is None
