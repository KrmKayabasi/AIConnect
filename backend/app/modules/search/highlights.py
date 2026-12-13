"""Turn Elasticsearch highlight fragments into plain-text segments (NFR-04, WBS-9.2a).

The highlighter runs with `encoder: "html"`, so Elasticsearch escapes the stored text
(`<` becomes `&lt;`) and adds only its own `<mark>` and `</mark>` tags. A literal `<mark>`
in a fragment is therefore always one of those tags: a `<mark>` typed by a user arrives as
`&lt;mark&gt;`. The fragment is split on the tags and each piece is unescaped, so the API
returns the user's text exactly as stored, as text, with the matching runs flagged.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable, Mapping

from .schemas import Highlight, HighlightSegment

PRE_TAG = "<mark>"
POST_TAG = "</mark>"
_TAGS = re.compile(f"({re.escape(PRE_TAG)}|{re.escape(POST_TAG)})")


def parse_fragment(fragment: str) -> list[HighlightSegment]:
    """Split one escaped fragment into segments; adjacent runs of the same kind are merged.

    A stray or repeated tag only switches the flag, so a malformed fragment still yields
    plain text and never markup.
    """
    segments: list[HighlightSegment] = []
    match = False
    for piece in _TAGS.split(fragment):
        if piece == PRE_TAG:
            match = True
            continue
        if piece == POST_TAG:
            match = False
            continue
        text = html.unescape(piece)
        if not text:
            continue
        if segments and segments[-1].match == match:
            text = segments[-1].text + text
            segments.pop()
        segments.append(HighlightSegment(text=text, match=match))
    return segments


def parse_highlights(
    highlight: Mapping[str, Iterable[str]] | None, field_order: Iterable[str]
) -> list[Highlight]:
    """The highlights of one hit, field by field in `field_order`, fragment by fragment."""
    if not highlight:
        return []
    result: list[Highlight] = []
    for field in field_order:
        for fragment in highlight.get(field, ()):
            segments = parse_fragment(fragment)
            if segments:
                result.append(Highlight(field=field, segments=segments))
    return result
