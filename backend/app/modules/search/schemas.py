"""Types shared by the search module (WBS-9.1)."""

from __future__ import annotations

import uuid
from typing import Any, Literal, Protocol

# What applying one content event did to the index.
IndexOutcome = Literal["indexed", "removed", "ignored"]


class SearchDocument(Protocol):
    """A document an owning module builds for the index, such as `PostSearchDocument`.

    The owning module decides which fields are public; the search module only stores them.
    """

    @property
    def id(self) -> uuid.UUID: ...

    def model_dump(self, *, mode: str) -> dict[str, Any]: ...
