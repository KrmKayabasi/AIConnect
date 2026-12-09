"""Fixtures of the search tests: a fake cluster with the five indices created."""

from __future__ import annotations

import pytest

from app.modules.search.repository import SearchRepository
from tests.modules.search.fakes import FakeElasticsearch

TEST_PREFIX = "test"


@pytest.fixture
def es() -> FakeElasticsearch:
    return FakeElasticsearch()


@pytest.fixture
def search_repository(es: FakeElasticsearch) -> SearchRepository:
    repository = SearchRepository(es, prefix=TEST_PREFIX)  # type: ignore[arg-type]
    repository.ensure_indices()
    return repository
