"""Test database URL resolution and the marker for PostgreSQL-only tests."""

import os

import pytest

from app.core.config import get_settings


def resolve_test_database_url() -> str:
    """Return TEST_DATABASE_URL when set, otherwise the <POSTGRES_DB>_test URL."""
    override_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    return override_url or get_settings().test_database_url


def uses_sqlite() -> bool:
    """Return True when the test database is SQLite instead of PostgreSQL."""
    return resolve_test_database_url().startswith("sqlite")


requires_postgres = pytest.mark.skipif(
    uses_sqlite(),
    reason=(
        "The module models use PostgreSQL-only features (gen_random_uuid(), partial and "
        "lower() indexes, the ~ regex check), so their tables are not created on SQLite. "
        "Point TEST_DATABASE_URL at PostgreSQL (or unset it) to run these tests."
    ),
)
