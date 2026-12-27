"""The Elasticsearch request of one keyword search (FR-51, FR-52, WBS-9.2a).

One `multi_match` runs over the text fields of every searched index, with the field boosts
of `indices.FIELD_BOOSTS`. A `multi_match` never parses query syntax, so a keyword cannot
change the shape of the query. A field that one of the indices does not map matches nothing
there, which lets one request cover all five indices.

Names and titles also match as you type: a second, `bool_prefix` `multi_match` over the short
fields lets "mir" find "mira" and "Mira Kaya". The two sit in a `dis_max`, so a document
scores by its better match and is never counted twice.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from .highlights import POST_TAG, PRE_TAG
from .indices import FIELD_BOOSTS, PREFIX_FIELDS, SEARCH_FIELDS, WHOLE_VALUE_FIELDS

# Relevance first, then newest first, then id so that pages never overlap (catalogue).
SORT: tuple[dict[str, Any], ...] = (
    {"_score": {"order": "desc"}},
    {"created_at": {"order": "desc"}},
    {"id": {"order": "asc"}},
)


@dataclass(frozen=True)
class SearchRequest:
    """A validated search: what to look for, where, and which page."""

    text: str
    entity_types: tuple[str, ...]
    tag_id: uuid.UUID | None
    page: int
    size: int


def search_fields(entity_types: Sequence[str]) -> list[str]:
    """The distinct text fields of `entity_types`, in first-seen order."""
    return list(dict.fromkeys(f for t in entity_types for f in SEARCH_FIELDS[t]))


def prefix_fields(entity_types: Sequence[str]) -> list[str]:
    """The fields of `entity_types` that also match a keyword's last word as a prefix."""
    return [field for field in search_fields(entity_types) if field in PREFIX_FIELDS]


def _boosted(field: str) -> str:
    boost = FIELD_BOOSTS[field]
    return field if boost == 1.0 else f"{field}^{boost:g}"


def build_search_body(
    request: SearchRequest, *, fragment_size: int, fragments: int
) -> dict[str, Any]:
    """The search body (`query`, `sort`, `highlight`, paging) for `request`."""
    fields = search_fields(request.entity_types)
    filters: list[dict[str, Any]] = []
    if request.tag_id is not None:
        filters.append({"term": {"tag_ids": str(request.tag_id)}})
    matches: list[dict[str, Any]] = [
        {
            "multi_match": {
                "query": request.text,
                "fields": [_boosted(field) for field in fields],
                "type": "best_fields",
                "tie_breaker": 0.3,
            }
        }
    ]
    prefixed = prefix_fields(request.entity_types)
    if prefixed:
        matches.append(
            {
                "multi_match": {
                    "query": request.text,
                    "fields": [_boosted(field) for field in prefixed],
                    "type": "bool_prefix",
                }
            }
        )
    return {
        "query": {
            "bool": {
                "must": [{"dis_max": {"queries": matches}}],
                "filter": filters,
            }
        },
        "sort": [dict(item) for item in SORT],
        "from_": (request.page - 1) * request.size,
        "size": request.size,
        "track_total_hits": True,
        "source": False,
        "highlight": {
            "encoder": "html",
            "pre_tags": [PRE_TAG],
            "post_tags": [POST_TAG],
            "fragment_size": fragment_size,
            "number_of_fragments": fragments,
            "fields": {
                # 0 fragments returns the whole (short) value with its matches marked.
                field: ({"number_of_fragments": 0} if field in WHOLE_VALUE_FIELDS else {})
                for field in fields
            },
        },
    }
