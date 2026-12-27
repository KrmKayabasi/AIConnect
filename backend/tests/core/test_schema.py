"""Schema-wide checks of the module models against the ERD (docs/design/ERD.md)."""

from enum import StrEnum

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Enum, Index, Table
from sqlalchemy.orm import Mapper, configure_mappers
from sqlalchemy.sql.schema import (
    CheckConstraint,
    ForeignKeyConstraint,
    PrimaryKeyConstraint,
    UniqueConstraint,
)

from app.core.database import Base
from app.main import create_app
from app.modules import MODULES, load_all_models

# Table ownership from the ERD, with the package names fixed by the backend skeleton.
ERD_TABLE_OWNERS: dict[str, str] = {
    "roles": "account",
    "users": "account",
    "user_interests": "account",
    "posts": "post",
    "media": "post",
    "follows": "post",
    "post_likes": "post",
    "comments": "post",
    "topics": "article",
    "tags": "article",
    "articles": "article",
    "article_tags": "article",
    "issues": "issue",
    "issue_tags": "issue",
    "issue_replies": "issue",
    "issue_solutions": "issue",
    "communities": "community",
    "community_memberships": "community",
    "notifications": "notification",
    "ai_requests": "ai_assistant",
    "ai_request_media": "ai_assistant",
    "ai_suggestions": "ai_assistant",
    "saved_items": "saved",
}

# Shared infrastructure tables residing in app.core rather than a single feature module.
CORE_TABLE_MODULES: dict[str, str] = {
    "event_outbox": "app.core.outbox",
}

CONSTRAINT_PREFIXES: dict[type, str] = {
    PrimaryKeyConstraint: "pk",
    ForeignKeyConstraint: "fk",
    UniqueConstraint: "uq",
    CheckConstraint: "ck",
}

POSTGRES_MAX_IDENTIFIER_LENGTH = 63


@pytest.fixture(scope="module")
def erd_tables() -> list[Table]:
    load_all_models()
    configure_mappers()
    return [Base.metadata.tables[name] for name in sorted(ERD_TABLE_OWNERS)]


def _erd_mappers() -> list[Mapper]:
    return [
        mapper
        for mapper in Base.registry.mappers
        if getattr(mapper.local_table, "name", None) in ERD_TABLE_OWNERS
    ]


def test_metadata_contains_exactly_the_erd_tables(erd_tables: list[Table]) -> None:
    assert len(ERD_TABLE_OWNERS) == 23
    assert set(Base.metadata.tables) == set(ERD_TABLE_OWNERS) | set(CORE_TABLE_MODULES)


def test_each_table_is_defined_in_its_owning_module(erd_tables: list[Table]) -> None:
    mapped = {mapper.local_table.name: mapper.class_ for mapper in _erd_mappers()}

    assert set(mapped) == set(ERD_TABLE_OWNERS)
    for table_name, owner in ERD_TABLE_OWNERS.items():
        assert mapped[table_name].__module__ == f"app.modules.{owner}.models", table_name

    all_mapped = {
        mapper.local_table.name: mapper.class_
        for mapper in Base.registry.mappers
        if getattr(mapper.local_table, "name", None) in CORE_TABLE_MODULES
    }
    assert set(all_mapped) == set(CORE_TABLE_MODULES)
    for table_name, module_path in CORE_TABLE_MODULES.items():
        assert all_mapped[table_name].__module__ == module_path, table_name


def test_modules_without_tables_are_not_loaded_for_models() -> None:
    owners = set(ERD_TABLE_OWNERS.values())
    for module in MODULES:
        assert module.has_models == (module.name in owners), module.name


def test_relationships_stay_inside_their_module(erd_tables: list[Table]) -> None:
    for mapper in _erd_mappers():
        for relationship in mapper.relationships:
            target = relationship.mapper.class_
            assert target.__module__ == mapper.class_.__module__, (
                f"{mapper.class_.__name__}.{relationship.key} points at "
                f"{target.__module__}.{target.__name__}"
            )


def test_every_constraint_and_index_has_a_convention_name(erd_tables: list[Table]) -> None:
    core_tables = [Base.metadata.tables[name] for name in sorted(CORE_TABLE_MODULES)]
    for table in [*erd_tables, *core_tables]:
        for constraint in table.constraints:
            prefix = CONSTRAINT_PREFIXES[type(constraint)]
            name = constraint.name
            assert isinstance(name, str), f"unnamed {prefix} constraint on {table.name}"
            assert name.startswith(f"{prefix}_{table.name}"), name
            assert len(name) <= POSTGRES_MAX_IDENTIFIER_LENGTH, name
        for index in table.indexes:
            assert isinstance(index, Index)
            name = index.name
            assert isinstance(name, str), f"unnamed index on {table.name}"
            assert name.startswith(f"ix_{table.name}_"), name
            assert len(name) <= POSTGRES_MAX_IDENTIFIER_LENGTH, name


def test_enum_columns_store_lowercase_values_with_a_check(erd_tables: list[Table]) -> None:
    enum_columns = [
        column for table in erd_tables for column in table.columns if isinstance(column.type, Enum)
    ]
    assert enum_columns

    for column in enum_columns:
        enum_type = column.type
        assert isinstance(enum_type, Enum)
        enum_class = enum_type.enum_class
        assert enum_class is not None and issubclass(enum_class, StrEnum), column
        assert enum_type.enums == [member.value for member in enum_class], column
        assert all(value == value.lower() for value in enum_type.enums), column
        assert enum_type.native_enum is False, column
        assert enum_type.create_constraint is True, column


def test_openapi_lists_the_community_tag() -> None:
    with TestClient(create_app()) as client:
        tags = {tag["name"] for tag in client.get("/openapi.json").json()["tags"]}

    assert "community" in tags
    assert "group" not in tags
