"""Normalize user-authored text before storage (NFR-04)."""

import re

_CONTROLS = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")


def clean_plain_text(value: str, *, allow_newlines: bool = True) -> str:
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROLS.sub("", text)
    if not allow_newlines:
        text = text.replace("\n", " ").replace("\t", " ")
    return text.strip()
