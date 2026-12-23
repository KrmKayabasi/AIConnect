"""Extract readable text from CommonMark for excerpts and indexing."""

import re
import uuid
from collections.abc import Iterable, Iterator, Mapping
from html.parser import HTMLParser
from itertools import groupby
from urllib.parse import urlsplit

from markdown_it import MarkdownIt
from markdown_it.token import Token

_parser = MarkdownIt("commonmark", {"html": True}).disable("text_join")
# No renderer is invoked. Parse disallowed destinations too so only their labels survive.
_parser.validateLink = lambda url: True


class _FragmentText(HTMLParser):
    """Read data from HTML-like fragments CommonMark classified as ordinary text."""

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def _segments(tokens: Iterable[Token]) -> Iterable[tuple[bool, str]]:
    for token in tokens:
        if token.type == "text":
            yield False, token.content
        elif token.type in {"code_inline", "text_special"}:
            # Keep verbatim code and explicit Markdown escapes/entities intact.
            yield True, token.content
        elif token.type in {"softbreak", "hardbreak"}:
            yield False, " "
        elif token.children:
            yield from _segments(token.children)


def _inline(tokens: Iterable[Token]) -> str:
    parts = []
    for literal, group in groupby(_segments(tokens), key=lambda part: part[0]):
        value = "".join(content for _, content in group)
        # Broken markup can survive as text or reassemble across a discarded HTML token.
        if not literal and "<" in value and ">" in value:
            fragment = _FragmentText()
            fragment.feed(value)
            fragment.close()
            value = "".join(fragment.parts)
        parts.append(value)
    return "".join(parts)


def markdown_to_text(value: str) -> str:
    parts = []
    for token in _parser.parse(value):
        if token.type == "inline":
            parts.append(_inline(token.children or []))
        elif token.type in {"code_block", "fence"}:
            parts.append(token.content)
    return " ".join(" ".join(parts).split())


def _is_web_url(value: str) -> bool:
    try:
        parts = urlsplit(value)
    except ValueError:
        return False
    return parts.scheme in {"http", "https"} and bool(parts.hostname)


# An uploaded image is written as ![text](media:<id>). The reference never expires and is
# never a link by itself: the API sends a time-limited URL for it next to the text (NFR-05).
_MEDIA_TARGET = re.compile(r"media:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})", re.IGNORECASE)


def _image_targets(value: str) -> Iterator[str]:
    for token in _parser.parse(value):
        for child in token.children or []:
            if child.type == "image":
                yield str(child.attrGet("src") or "")


def _media_id(target: str) -> uuid.UUID | None:
    match = _MEDIA_TARGET.fullmatch(target)
    return uuid.UUID(match[1]) if match else None


def media_image_ids(value: str) -> list[uuid.UUID]:
    """Ids of the uploaded images the Markdown shows, each once, in order."""
    if "media:" not in value.lower():
        return []
    ids = (_media_id(target) for target in _image_targets(value))
    return list(dict.fromkeys(media_id for media_id in ids if media_id is not None))


def first_image_url(value: str, media_urls: Mapping[uuid.UUID, str] | None = None) -> str | None:
    """Address of the first image that is rendered (NFR-04): http(s), or an uploaded image."""
    for target in _image_targets(value):
        if _is_web_url(target):
            return target
        media_id = _media_id(target)
        if media_id is not None and media_urls and media_id in media_urls:
            return media_urls[media_id]
    return None
