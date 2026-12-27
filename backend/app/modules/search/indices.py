"""Elasticsearch index names and explicit mappings of the search index (WBS-9.1).

Every index is `dynamic: strict`: a document with a field that is not mapped here is
rejected, so a private field added to a module's search document fails loudly instead of
being indexed. `indexed_at` is written by the indexer and lets the reindex remove documents
it did not rewrite.
"""

from __future__ import annotations

from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

KEYWORD: dict[str, Any] = {"type": "keyword"}
DATE: dict[str, Any] = {"type": "date"}
ENGLISH_TEXT: dict[str, Any] = {"type": "text", "analyzer": "english"}
# Analyzed for matching, with an exact keyword subfield (for example "@username" lookups).
ENGLISH_TEXT_WITH_KEYWORD: dict[str, Any] = {
    **ENGLISH_TEXT,
    "fields": {"keyword": {"type": "keyword", "ignore_above": 256}},
}

INDEXED_AT_FIELD = "indexed_at"

_COMMON_PROPERTIES: dict[str, Any] = {
    "id": KEYWORD,
    "type": KEYWORD,
    # Newest-first tie-break of FR-51.
    "created_at": DATE,
    INDEXED_AT_FIELD: DATE,
}

# A single node cannot place replicas; 0 keeps the indices green.
INDEX_SETTINGS: dict[str, Any] = {"number_of_shards": 1, "number_of_replicas": 0}


@dataclass(frozen=True)
class IndexSpec:
    """One searchable entity type: its index suffix and its own mapped fields."""

    entity_type: str
    suffix: str
    properties: MappingProxyType[str, Any]

    @property
    def mapped_fields(self) -> frozenset[str]:
        """Every field a document of this index may carry, `indexed_at` included."""
        return frozenset({*_COMMON_PROPERTIES, *self.properties})

    def name(self, prefix: str) -> str:
        """The index name for `prefix`, for example `aiconnect-posts`."""
        return f"{prefix}-{self.suffix}"

    def body(self) -> dict[str, Any]:
        """The `settings` and `mappings` used to create the index."""
        return {
            "settings": dict(INDEX_SETTINGS),
            "mappings": {
                "dynamic": "strict",
                "properties": {**_COMMON_PROPERTIES, **self.properties},
            },
        }


def _spec(entity_type: str, suffix: str, properties: dict[str, Any]) -> IndexSpec:
    return IndexSpec(entity_type, suffix, MappingProxyType(properties))


INDEX_SPECS: MappingProxyType[str, IndexSpec] = MappingProxyType(
    {
        "post": _spec(
            "post",
            "posts",
            {"author_id": KEYWORD, "community_id": KEYWORD, "body": ENGLISH_TEXT},
        ),
        "article": _spec(
            "article",
            "articles",
            {
                "author_id": KEYWORD,
                "topic_id": KEYWORD,
                "tag_ids": KEYWORD,
                "title": ENGLISH_TEXT,
                "body": ENGLISH_TEXT,
                "published_at": DATE,
            },
        ),
        "issue": _spec(
            "issue",
            "issues",
            {
                "author_id": KEYWORD,
                "tag_ids": KEYWORD,
                "title": ENGLISH_TEXT,
                "body": ENGLISH_TEXT,
                "status": KEYWORD,
            },
        ),
        "community": _spec(
            "community",
            "communities",
            {
                "name": ENGLISH_TEXT_WITH_KEYWORD,
                "slug": KEYWORD,
                "description": ENGLISH_TEXT,
            },
        ),
        "user": _spec(
            "user",
            "users",
            {
                "username": ENGLISH_TEXT_WITH_KEYWORD,
                "display_name": ENGLISH_TEXT,
                "bio": ENGLISH_TEXT,
                "tag_ids": KEYWORD,
            },
        ),
    }
)

# --- Keyword search (FR-51, WBS-9.2a) -------------------------------------------------

# Relevance weight of a match per text field. A title, name or username match counts three
# times a body match, so "a title match ranks above a body-only match".
FIELD_BOOSTS: MappingProxyType[str, float] = MappingProxyType(
    {
        "title": 3.0,
        "name": 3.0,
        "username": 3.0,
        "display_name": 2.0,
        "body": 1.0,
        "description": 1.0,
        "bio": 1.0,
    }
)

# The text fields searched in each index, in the order their highlights are returned.
SEARCH_FIELDS: MappingProxyType[str, tuple[str, ...]] = MappingProxyType(
    {
        "post": ("body",),
        "article": ("title", "body"),
        "issue": ("title", "body"),
        "community": ("name", "description"),
        "user": ("username", "display_name", "bio"),
    }
)

# Short fields are highlighted whole; long ones in fragments of the configured size.
WHOLE_VALUE_FIELDS = frozenset({"title", "name", "username", "display_name"})

# Fields whose words also match the keyword's last word as a prefix, so a partial name or
# title finds its result while it is still being typed.
PREFIX_FIELDS = WHOLE_VALUE_FIELDS

# The only types `tag_id` applies to (catalogue, FR-52).
TAGGED_TYPES: tuple[str, ...] = ("article", "issue")
