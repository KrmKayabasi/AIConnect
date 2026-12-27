"""The search request body and the highlight segment parser (FR-51, FR-52, NFR-04)."""

from __future__ import annotations

import re
import uuid

import pytest

from app.modules.search.highlights import parse_fragment, parse_highlights
from app.modules.search.indices import (
    FIELD_BOOSTS,
    INDEX_SPECS,
    SEARCH_FIELDS,
    TAGGED_TYPES,
    WHOLE_VALUE_FIELDS,
)
from app.modules.search.query import SearchRequest, build_search_body, search_fields
from app.modules.search.schemas import HighlightSegment
from tests.modules.search.fakes import html_encode

ALL_TYPES = tuple(INDEX_SPECS)
_MARKED_WORDS = re.compile(r"(javascript|script|alert|img|mark|onerror)", re.IGNORECASE)


def _request(**overrides: object) -> SearchRequest:
    values: dict[str, object] = {
        "text": "quantization",
        "entity_types": ALL_TYPES,
        "tag_id": None,
        "page": 1,
        "size": 20,
        **overrides,
    }
    return SearchRequest(**values)  # type: ignore[arg-type]


def _segments(*pairs: tuple[str, bool]) -> list[HighlightSegment]:
    return [HighlightSegment(text=text, match=match) for text, match in pairs]


# --- Index field configuration --------------------------------------------------------


def test_every_searched_field_is_an_analyzed_text_field_with_a_boost() -> None:
    assert set(SEARCH_FIELDS) == set(INDEX_SPECS)
    for entity_type, fields in SEARCH_FIELDS.items():
        properties = INDEX_SPECS[entity_type].properties
        for field in fields:
            assert properties[field]["type"] == "text", (entity_type, field)
            assert properties[field]["analyzer"] == "english"
            assert field in FIELD_BOOSTS
    assert WHOLE_VALUE_FIELDS <= set(FIELD_BOOSTS)
    assert set(TAGGED_TYPES) == {"article", "issue"}


def test_title_like_fields_outweigh_body_fields() -> None:
    for strong in ("title", "name", "username"):
        for weak in ("body", "description", "bio"):
            assert FIELD_BOOSTS[strong] > FIELD_BOOSTS[weak]


# --- Request body ---------------------------------------------------------------------


def test_body_is_a_boosted_multi_match_plus_a_prefix_match_on_names_and_titles() -> None:
    body = build_search_body(_request(), fragment_size=150, fragments=3)

    (clause,) = body["query"]["bool"]["must"]
    assert clause == {
        "dis_max": {
            "queries": [
                {
                    "multi_match": {
                        "query": "quantization",
                        "fields": [
                            "body",
                            "title^3",
                            "name^3",
                            "description",
                            "username^3",
                            "display_name^2",
                            "bio",
                        ],
                        "type": "best_fields",
                        "tie_breaker": 0.3,
                    }
                },
                {
                    "multi_match": {
                        "query": "quantization",
                        "fields": ["title^3", "name^3", "username^3", "display_name^2"],
                        "type": "bool_prefix",
                    }
                },
            ]
        }
    }
    assert body["query"]["bool"]["filter"] == []


def test_posts_alone_have_no_prefix_match() -> None:
    body = build_search_body(_request(entity_types=("post",)), fragment_size=150, fragments=3)

    (clause,) = body["query"]["bool"]["must"]
    (only,) = clause["dis_max"]["queries"]
    assert only["multi_match"]["type"] == "best_fields"


def test_body_sorts_by_score_then_newest_then_id_with_an_exact_total() -> None:
    body = build_search_body(_request(page=3, size=10), fragment_size=150, fragments=3)

    assert body["sort"] == [
        {"_score": {"order": "desc"}},
        {"created_at": {"order": "desc"}},
        {"id": {"order": "asc"}},
    ]
    assert body["from_"] == 20
    assert body["size"] == 10
    assert body["track_total_hits"] is True
    assert body["source"] is False


def test_body_highlights_with_the_html_encoder_and_mark_tags() -> None:
    body = build_search_body(_request(entity_types=("article",)), fragment_size=120, fragments=2)

    assert body["highlight"] == {
        "encoder": "html",
        "pre_tags": ["<mark>"],
        "post_tags": ["</mark>"],
        "fragment_size": 120,
        "number_of_fragments": 2,
        "fields": {"title": {"number_of_fragments": 0}, "body": {}},
    }


def test_tag_filter_is_a_term_filter_on_tag_ids() -> None:
    tag_id = uuid.uuid4()
    body = build_search_body(
        _request(entity_types=TAGGED_TYPES, tag_id=tag_id), fragment_size=150, fragments=3
    )

    assert body["query"]["bool"]["filter"] == [{"term": {"tag_ids": str(tag_id)}}]
    assert search_fields(TAGGED_TYPES) == ["title", "body"]


def test_keyword_is_passed_as_text_and_never_parsed_as_query_syntax() -> None:
    text = 'title:secret OR "x" AND {"match_all": {}}'
    body = build_search_body(_request(text=text), fragment_size=150, fragments=3)

    (clause,) = body["query"]["bool"]["must"]
    assert all(q["multi_match"]["query"] == text for q in clause["dis_max"]["queries"])
    assert "query_string" not in str(body)


# --- Highlight segments ---------------------------------------------------------------


def test_fragment_is_split_into_plain_and_matching_runs() -> None:
    assert parse_fragment("Model <mark>quantization</mark> on a <mark>GPU</mark>") == _segments(
        ("Model ", False), ("quantization", True), (" on a ", False), ("GPU", True)
    )


def test_escaped_text_is_returned_unescaped_as_text() -> None:
    fragment = "List&lt;int&gt; &amp; a &lt; b &quot;q&quot; it&#x27;s a&#x2F;b <mark>int</mark>"

    assert parse_fragment(fragment) == _segments(
        ('List<int> & a < b "q" it\'s a/b ', False), ("int", True)
    )


def test_adjacent_runs_of_the_same_kind_are_merged() -> None:
    assert parse_fragment("<mark>large</mark><mark> language</mark> model") == _segments(
        ("large language", True), (" model", False)
    )


def test_stray_and_repeated_tags_only_switch_the_flag() -> None:
    assert parse_fragment("a</mark>b<mark><mark>c") == _segments(("ab", False), ("c", True))
    assert parse_fragment("<mark></mark>") == []


def test_a_mark_typed_by_a_user_stays_text() -> None:
    typed = "see <mark>this</mark> quantization"
    fragment = html_encode(typed).replace("quantization", "<mark>quantization</mark>")

    assert parse_fragment(fragment) == _segments(
        ("see <mark>this</mark> ", False), ("quantization", True)
    )


def test_highlights_follow_the_field_order_and_skip_empty_fragments() -> None:
    highlights = parse_highlights(
        {"body": ["a <mark>b</mark>", "<mark></mark>"], "title": ["<mark>b</mark>"]},
        ("title", "body"),
    )

    assert [h.field for h in highlights] == ["title", "body"]
    assert highlights[1].segments == _segments(("a ", False), ("b", True))
    assert parse_highlights(None, ("title",)) == []
    assert parse_highlights({}, ("title",)) == []


@pytest.fixture(scope="module")
def payload_lines(shared_text_inputs: tuple[str, ...]) -> tuple[str, ...]:
    lines = tuple(line for line in shared_text_inputs if line.strip())
    assert lines
    return lines


def test_every_xss_payload_comes_back_as_the_same_text(payload_lines: tuple[str, ...]) -> None:
    """Escaped by the encoder and marked, each payload is returned exactly, as text only."""
    for payload in payload_lines:
        marked = f"{html_encode(payload)} <mark>quantization</mark>"
        segments = parse_fragment(marked)

        assert "".join(s.text for s in segments) == f"{payload} quantization", payload
        assert segments[-1] == HighlightSegment(text="quantization", match=True)
        assert [s.match for s in segments[:-1]] == [False] * (len(segments) - 1)


def test_every_xss_payload_with_its_own_words_marked_stays_text(
    payload_lines: tuple[str, ...],
) -> None:
    """Marks inside a payload (for example around "script") split it, never rebuild a tag."""
    for payload in payload_lines:
        encoded = _MARKED_WORDS.sub(r"<mark>\1</mark>", html_encode(payload))
        segments = parse_fragment(encoded)

        assert "".join(s.text for s in segments) == payload, payload
        for segment in segments:
            if segment.match:
                assert segment.text.isalpha(), (payload, segment)
