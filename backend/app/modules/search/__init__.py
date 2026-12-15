"""Public API of the search module."""

from . import schemas, service
from .dependencies import SearchIndex, close_search_client, get_search_repository

__all__ = ["SearchIndex", "close_search_client", "get_search_repository", "schemas", "service"]
