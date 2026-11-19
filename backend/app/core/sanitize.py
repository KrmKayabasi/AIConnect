"""Server-side text sanitization helpers (NFR-04).

Plain-text fields (display names, bios, posts, comments, community descriptions) must never
store HTML tags, embedded scripts/styles, event handlers, or dangerous URI schemes.
"""

from __future__ import annotations

import html
import re

try:
    import nh3
except ImportError:
    nh3 = None

_HTML_TAGS = frozenset({
    "a", "abbr", "address", "area", "article", "aside", "audio", "b", "base",
    "bdi", "bdo", "blockquote", "body", "br", "button", "canvas", "caption",
    "cite", "code", "col", "colgroup", "data", "datalist", "dd", "del",
    "details", "dfn", "dialog", "div", "dl", "dt", "em", "embed", "fieldset",
    "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5",
    "h6", "head", "header", "hgroup", "hr", "html", "i", "iframe", "img",
    "input", "ins", "kbd", "label", "legend", "li", "link", "main", "map",
    "mark", "menu", "meta", "meter", "nav", "noscript", "object", "ol",
    "optgroup", "option", "output", "p", "picture", "portal", "pre", "progress",
    "q", "rp", "rt", "ruby", "s", "samp", "script", "search", "section",
    "select", "slot", "small", "source", "span", "strong", "style", "sub",
    "summary", "sup", "table", "tbody", "td", "template", "textarea", "tfoot",
    "th", "thead", "time", "title", "tr", "track", "u", "ul", "var", "video",
    "wbr", "svg", "math",
})

_DANGEROUS_CONTENT_TAGS = frozenset({
    "script", "style", "iframe", "object", "embed", "noscript", "template", "img", "svg",
})

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HTML_COMMENT_RE = re.compile(r"<!--(?:.*?--!?>|.*$)", re.DOTALL)
_DANGEROUS_BLOCK_RE = re.compile(
    r"(?is)<\s*(script|style|iframe|object|embed|noscript|template)\b[^>]*>.*?(?:<\s*/\s*\1\s*>|$)"
)
_DANGEROUS_DATA_URI_RE = re.compile(
    r"(?is)\bdata\s*:\s*(?:"
    r"text/(?:html|javascript|ecmascript)"
    r"|application/(?:x-)?(?:javascript|ecmascript)"
    r"|image/svg\+xml"
    r")\b[^\s]*"
)
_DANGEROUS_URI_RE = re.compile(
    r"(?is)\b(?:j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t|v\s*b\s*s\s*c\s*r\s*i\s*p\s*t)\s*:"
    r"(?=\s*(?:"
    r"[^\s\w]|alert|prompt|confirm|eval|document|window|location|void"
    r"|[a-zA-Z_$][a-zA-Z0-9_$]*\s*[(={]"
    r"))"
)
_TAG_PATTERN = re.compile(
    r"(?P<prefix>\w+)?<(?P<closing>/)?(?P<tag>[a-zA-Z][a-zA-Z0-9]*)(?P<rest>[^>]*)>",
    re.IGNORECASE,
)
_UNCLOSED_BROKEN_TAG_RE = re.compile(r"(?<!\w)<[a-zA-Z!/][^>]*$")


def _protect_non_html(text: str) -> str:
    """Escape non-HTML generic types and comparisons so ammonia/nh3 doesn't strip them."""

    def repl(m: re.Match) -> str:
        prefix = m.group("prefix") or ""
        is_closing = bool(m.group("closing"))
        tag = m.group("tag").lower()
        rest = m.group("rest")
        is_html = tag in _HTML_TAGS
        if prefix and not is_closing and tag not in _DANGEROUS_CONTENT_TAGS:
            is_html = False
        closing_slash = "/" if is_closing else ""
        raw_tag = m.group("tag")
        if is_html:
            return f"{prefix}<{closing_slash}{raw_tag}{rest}>"
        return f"{prefix}&lt;{closing_slash}{raw_tag}{rest}&gt;"

    return _TAG_PATTERN.sub(repl, text)


def _normalize_controls(value: str, *, allow_newlines: bool) -> str:
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROL_CHARS_RE.sub("", text)
    if not allow_newlines:
        text = text.replace("\n", " ").replace("\t", " ")
    return text


def clean_plain_text(value: str, *, allow_newlines: bool = True) -> str:
    """Remove HTML tags/scripts with nh3, normalize line endings, and unescape entities."""
    if not value:
        return ""
    text = _normalize_controls(value, allow_newlines=allow_newlines)

    for _ in range(5):
        prev = text
        if "&" in text:
            text = html.unescape(text)
            text = _normalize_controls(text, allow_newlines=allow_newlines)
        text = _HTML_COMMENT_RE.sub("", text)
        text = _DANGEROUS_BLOCK_RE.sub("", text)
        text = _UNCLOSED_BROKEN_TAG_RE.sub("", text)
        text = _DANGEROUS_DATA_URI_RE.sub("", text)
        text = _DANGEROUS_URI_RE.sub("", text)
        if text == prev:
            break

    protected = _protect_non_html(text)

    if nh3 is not None:
        cleaned = nh3.clean(
            protected,
            tags=set(),
            clean_content_tags=_DANGEROUS_CONTENT_TAGS,
            strip_comments=True,
        )
    else:
        cleaned = protected
        for _ in range(5):
            p = cleaned
            cleaned = _DANGEROUS_BLOCK_RE.sub("", cleaned)
            cleaned = re.sub(r"<\s*/?[a-zA-Z][^>]*>", "", cleaned)
            if cleaned == p:
                break

    result = html.unescape(cleaned)
    result = _normalize_controls(result, allow_newlines=allow_newlines)
    return result.strip()


sanitize_plain_text = clean_plain_text


__all__ = ["clean_plain_text", "sanitize_plain_text"]
