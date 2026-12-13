"""The process-wide search index used by the API (WBS-9.2a)."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.core.config import get_settings

from .repository import SearchRepository, build_client


@lru_cache
def get_search_repository() -> SearchRepository:
    """The search indices of `SEARCH_INDEX_PREFIX`; the client connects on first use."""
    settings = get_settings()
    return SearchRepository(build_client(settings), prefix=settings.SEARCH_INDEX_PREFIX)


def close_search_client() -> None:
    """Close the client's connections if the repository was ever created."""
    if get_search_repository.cache_info().currsize:
        get_search_repository().client.close()
        get_search_repository.cache_clear()


SearchIndex = Annotated[SearchRepository, Depends(get_search_repository)]
