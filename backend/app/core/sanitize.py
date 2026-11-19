"""Server-side text sanitization helpers (NFR-04).

Plain-text fields (display names, bios, posts, comments, community descriptions) must never
store HTML tags, embedded scripts/styles, event handlers, or dangerous URI schemes.
"""

from __future__ import annotations

import re
from html.parser import HTMLParser

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HTML_COMMENT_RE = re.compile(r"<!--(?:.*?--!?>|.*$)", re.DOTALL)
_DANGEROUS_BLOCK_RE = re.compile(
    r"(?is)<\s*(script|style|iframe|object|embed|noscript|template)\b[^>]*>"
    r".*?(?:<\s*/\s*\1\s*>|$)"
)
_UNCLOSED_TAG_RE = re.compile(r"<[A-Za-z!/][^>]*$")
_DANGEROUS_URI_RE = re.compile(
    r"(?is)\b(?:j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t)\s*:"
)
_DANGEROUS_DATA_URI_RE = re.compile(
    r"(?is)\bdata\s*:\s*(?:"
    r"text/(?:html|javascript|ecmascript)"
    r"|application/(?:x-)?(?:javascript|ecmascript)"
    r"|image/svg\+xml"
    r")\b[^\s]*"
)

_SKIP_CONTENT_TAGS = frozenset(
    {"script", "style", "iframe", "object", "embed", "noscript", "template"}
)
_MAX_SANITIZE_PASSES = 10


class _PlainTextHTMLStripper(HTMLParser):
    """Strip HTML tags and drop text inside dangerous container elements."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in _SKIP_CONTENT_TAGS:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in _SKIP_CONTENT_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._parts.append(data)

    def get_text(self) -> str:
        return "".join(self._parts)


def _normalize_controls(value: str, *, allow_newlines: bool) -> str:
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROL_CHARS_RE.sub("", text)
    if not allow_newlines:
        text = text.replace("\n", " ").replace("\t", " ")
    return text


def sanitize_plain_text(value: str, *, allow_newlines: bool = True) -> str:
    """Strip HTML, scripts, dangerous URIs, and control characters from plain text."""
    text = _normalize_controls(value, allow_newlines=allow_newlines)

    for _ in range(_MAX_SANITIZE_PASSES):
        previous = text
        text = _HTML_COMMENT_RE.sub("", text)
        text = _DANGEROUS_BLOCK_RE.sub("", text)
        parser = _PlainTextHTMLStripper()
        parser.feed(text)
        parser.close()
        text = _normalize_controls(parser.get_text(), allow_newlines=allow_newlines)
        text = _UNCLOSED_TAG_RE.sub("", text)
        text = _DANGEROUS_URI_RE.sub("", text)
        text = _DANGEROUS_DATA_URI_RE.sub("", text)
        if text == previous:
            break

    return text.strip()


def clean_plain_text(value: str, *, allow_newlines: bool = True) -> str:
    """Remove HTML tags/scripts, normalize line endings, and trim plain-text input."""
    return sanitize_plain_text(value, allow_newlines=allow_newlines)


__all__ = ["clean_plain_text", "sanitize_plain_text"]
