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


_HTML_TAGS = frozenset(
    (
        "a abbr address area article aside audio b base bdi bdo blockquote body br button "
        "canvas caption cite code col colgroup data datalist dd del details dfn dialog div "
        "dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head "
        "header hgroup hr html i iframe img input ins kbd label legend li link main map "
        "mark menu meta meter nav noscript object ol optgroup option output p picture "
        "portal pre progress q rp rt ruby s samp script search section select slot small "
        "source span strong style sub summary sup table tbody td template textarea tfoot "
        "th thead time title tr track u ul var video wbr svg math "
        "marquee blink frame frameset noframes applet bgsound isindex keygen menuitem "
        "nextid plaintext xmp listing multicol spacer acronym big center dir font strike tt "
        "nobr rb rtc"
    ).split()
)
_BLOCKED_UNCLOSED_HTML_TAGS = frozenset(
    (
        "script style iframe object embed noscript template img svg math marquee blink "
        "details summary form input select option textarea title xmp plaintext frame "
        "frameset noframes applet bgsound isindex keygen base meta link video audio "
        "source track portal canvas picture"
    ).split()
)
_MAX_SANITIZE_PASSES = 20

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HTML_COMMENT_RE = re.compile(r"<!--(?:.*?--!?>|.*$)", re.DOTALL)
_DANGEROUS_BLOCK_RE = re.compile(
    r"(?is)<\s*(script|style|iframe|object|embed|noscript|template)\b[^>]*>"
    r".*?(?:<\s*/\s*\1\s*>|$)"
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
    r"|[a-zA-Z_$][a-zA-Z0-9_$.]*\s*(?:[(=\[`'\"]|\.\s*[a-zA-Z_$])"
    r"))"
)
_UNCLOSED_BROKEN_TAG_RE = re.compile(r"<[A-Za-z!/][^>]*$")

_GENERIC_INNER_RE = re.compile(r"(?<=\w)<([a-zA-Z_][a-zA-Z0-9_, \t\[\]&;]*)>")
_SIMPLE_TYPE_ARG_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*(?:\[[a-zA-Z0-9_, \t\[\]]*\])?$")
_NESTED_TYPE_ARG_RE = re.compile(
    r"^[a-zA-Z_][a-zA-Z0-9_]*&lt;.+&gt;(?:\[[a-zA-Z0-9_, \t\[\]]*\])?$"
)

_COMPARISON_LHS_RE = re.compile(r"(?:[\w)\]]|(?:[\w)\]][ \t]+))<(?=[a-zA-Z0-9_(])")
_COMPARISON_OP_RE = re.compile(r"\b(?:and|or|xor|not)\b|&&|\|\||,|;|[+*%^~]|(?:\s-\s)")
_ATTR_LIKE_WORDS_RE = re.compile(
    r"\b(?!and\b|or\b|xor\b|not\b)([a-zA-Z_][a-zA-Z0-9_]*)[ \t]+"
    r"(?!and\b|or\b|xor\b|not\b)([a-zA-Z_][a-zA-Z0-9_]*)\b"
)
_FORBIDDEN_ATTR_CHARS = frozenset(("=", "/", '"', "'", "\n", "\r", "<"))
_FORBIDDEN_UNCLOSED_CHARS = frozenset(("=", "/", '"', "'", ">"))


def _has_closing_tag(text: str, tag_name: str) -> bool:
    return bool(re.search(rf"</\s*{re.escape(tag_name)}\b", text, re.IGNORECASE))


def _split_top_level_commas(expr: str) -> list[str] | None:
    parts: list[str] = []
    start = 0
    angle_depth = 0
    bracket_depth = 0
    i = 0
    n = len(expr)
    while i < n:
        if expr.startswith("&lt;", i):
            angle_depth += 1
            i += 4
            continue
        if expr.startswith("&gt;", i):
            angle_depth -= 1
            if angle_depth < 0:
                return None
            i += 4
            continue
        ch = expr[i]
        if ch == "&":
            return None
        if ch == "[":
            bracket_depth += 1
        elif ch == "]":
            bracket_depth -= 1
            if bracket_depth < 0:
                return None
        elif ch == "," and angle_depth == 0 and bracket_depth == 0:
            parts.append(expr[start:i].strip())
            start = i + 1
        i += 1
    if angle_depth != 0 or bracket_depth != 0:
        return None
    parts.append(expr[start:].strip())
    return parts


def _is_valid_generic_args(inner: str, full_text: str) -> bool:
    parts = _split_top_level_commas(inner)
    if not parts:
        return False
    for part in parts:
        if not part:
            return False
        if _SIMPLE_TYPE_ARG_RE.match(part):
            ident = part.split("[", 1)[0]
            if len(parts) == 1 and ident.lower() in _HTML_TAGS:
                return False
        elif _NESTED_TYPE_ARG_RE.match(part):
            ident = part.split("&lt;", 1)[0]
        else:
            return False
        is_blocked = ident.lower() in _BLOCKED_UNCLOSED_HTML_TAGS
        if is_blocked or _has_closing_tag(full_text, ident):
            return False
    return True


def _escape_generic_pass(text: str) -> tuple[str, bool]:
    """Run one pass escaping innermost generic type arguments in `text`."""
    changed = False

    def repl(m: re.Match[str]) -> str:
        nonlocal changed
        inner = m.group(1)
        if _is_valid_generic_args(inner, text):
            changed = True
            return f"&lt;{inner}&gt;"
        return m.group(0)

    return _GENERIC_INNER_RE.sub(repl, text), changed


def _protect_generics(text: str) -> str:
    """Escape innermost generic type arguments iteratively so nested generics stay intact."""
    current = text
    for _ in range(16):
        current, changed = _escape_generic_pass(current)
        if not changed:
            break
    return current


def _is_valid_closed_comparison(inner: str, lhs_context: str) -> bool:
    if not inner or any(ch in _FORBIDDEN_ATTR_CHARS for ch in inner):
        return False
    has_op = bool(_COMPARISON_OP_RE.search(inner))
    has_closing_paren = (
        "(" in lhs_context
        and ")" in inner
        and "(" not in inner
        and re.match(r"^[a-zA-Z0-9_.\[\]]+[ \t]*\)[ \t]*$", inner) is not None
    )
    if not (has_op or has_closing_paren):
        return False
    if _ATTR_LIKE_WORDS_RE.search(inner):
        return False
    first_match = re.match(r"^[ \t]*([a-zA-Z_][a-zA-Z0-9_]*)", inner)
    return not (first_match and first_match.group(1).lower() in _BLOCKED_UNCLOSED_HTML_TAGS)


def _is_valid_unclosed_comparison(line_rest: str, span_to_gt: str | None) -> bool:
    if not line_rest or any(ch in _FORBIDDEN_UNCLOSED_CHARS for ch in line_rest):
        return False
    if span_to_gt is not None and any(ch in _FORBIDDEN_UNCLOSED_CHARS for ch in span_to_gt):
        return False
    first_match = re.match(r"^([a-zA-Z_][a-zA-Z0-9_]*)", line_rest)
    if first_match:
        tag = first_match.group(1)
        if tag.lower() in _BLOCKED_UNCLOSED_HTML_TAGS:
            return False
        if tag.lower() in _HTML_TAGS and _ATTR_LIKE_WORDS_RE.match(line_rest):
            return False
    return True


def _protect_comparisons(text: str) -> str:
    """Escape comparison `<` and matching `>` when no HTML attributes or dangerous tags appear."""
    out: list[str] = []
    pos = 0
    n = len(text)
    while pos < n:
        m = _COMPARISON_LHS_RE.search(text, pos)
        if not m:
            out.append(text[pos:])
            break
        lt_pos = m.end() - 1
        out.append(text[pos:lt_pos])

        next_lt = text.find("<", lt_pos + 1)
        next_gt = text.find(">", lt_pos + 1)
        nl_pos = text.find("\n", lt_pos + 1)
        cr_pos = text.find("\r", lt_pos + 1)
        line_end = min((idx for idx in (nl_pos, cr_pos) if idx != -1), default=n)

        has_same_line_gt = (
            next_gt != -1 and next_gt < line_end and (next_lt == -1 or next_gt < next_lt)
        )
        if has_same_line_gt:
            inner = text[lt_pos + 1 : next_gt]
            line_start = max(text.rfind("\n", 0, lt_pos), text.rfind("\r", 0, lt_pos)) + 1
            if _is_valid_closed_comparison(inner, text[line_start:lt_pos]):
                out.append(f"&lt;{inner}&gt;")
                pos = next_gt + 1
                continue
        else:
            stop = line_end if next_lt == -1 else min(line_end, next_lt)
            line_rest = text[lt_pos + 1 : stop]
            span_to_gt: str | None = None
            if next_gt != -1 and (next_lt == -1 or next_gt < next_lt):
                span_to_gt = text[lt_pos + 1 : next_gt]
            if _is_valid_unclosed_comparison(line_rest, span_to_gt):
                out.append("&lt;")
                pos = lt_pos + 1
                continue

        out.append("<")
        pos = lt_pos + 1

    return "".join(out)


def _protect_non_html(text: str) -> str:
    """Protect generic type arguments and comparison operators from HTML stripping."""
    return _protect_comparisons(_protect_generics(text))


def _unescape_all(value: str) -> str:
    text = value
    while "&" in text:
        unescaped = html.unescape(text)
        if unescaped == text or len(unescaped) >= len(text):
            break
        text = unescaped
    return text


def _normalize_controls(value: str, *, allow_newlines: bool) -> str:
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROL_CHARS_RE.sub("", text)
    if not allow_newlines:
        text = text.replace("\n", " ").replace("\t", " ")
    return text


def _fallback_clean(value: str) -> str:
    cleaned = value
    for _ in range(_MAX_SANITIZE_PASSES):
        previous = cleaned
        cleaned = _DANGEROUS_BLOCK_RE.sub("", cleaned)
        cleaned = re.sub(r"<\s*/?[a-zA-Z][^>]*>", "", cleaned)
        cleaned = _UNCLOSED_BROKEN_TAG_RE.sub("", cleaned)
        if cleaned == previous:
            break
    return cleaned


def clean_plain_text(value: str, *, allow_newlines: bool = True) -> str:
    """Remove HTML tags/scripts with nh3, normalize line endings, and unescape entities."""
    if not value:
        return ""
    text = _normalize_controls(value, allow_newlines=allow_newlines)

    for _ in range(_MAX_SANITIZE_PASSES):
        previous = text
        text = _normalize_controls(_unescape_all(text), allow_newlines=allow_newlines)
        text = _HTML_COMMENT_RE.sub("", text)
        text = _DANGEROUS_BLOCK_RE.sub("", text)
        text = _DANGEROUS_DATA_URI_RE.sub("", text)
        text = _DANGEROUS_URI_RE.sub("", text)

        protected = _protect_non_html(text)
        protected = _UNCLOSED_BROKEN_TAG_RE.sub("", protected)

        if nh3 is not None:
            cleaned = nh3.clean(protected, tags=set())
        else:
            cleaned = _fallback_clean(protected)

        text = _normalize_controls(html.unescape(cleaned), allow_newlines=allow_newlines)
        if text == previous:
            break

    return text.strip()


sanitize_plain_text = clean_plain_text

__all__ = ["clean_plain_text", "sanitize_plain_text"]
