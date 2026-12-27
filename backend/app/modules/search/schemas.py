"""Types of the search module: index documents (WBS-9.1) and search results (WBS-9.2a)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

from app.modules.account.schemas import PublicUser
from app.modules.issue.schemas import IssueStatus

# What applying one content event did to the index.
IndexOutcome = Literal["indexed", "removed", "ignored"]

# The searchable entity types, in the order of the `type` query parameter.
SearchType = Literal["post", "article", "issue", "community", "user"]


class SearchDocument(Protocol):
    """A document an owning module builds for the index, such as `PostSearchDocument`.

    The owning module decides which fields are public; the search module only stores them.
    """

    @property
    def id(self) -> uuid.UUID: ...

    def model_dump(self, *, mode: str) -> dict[str, Any]: ...


class HighlightSegment(BaseModel):
    """A run of plain text; `match` is true where it matched the keyword.

    The text is never markup: render it as text and mark the matching runs (NFR-04).
    """

    model_config = ConfigDict(frozen=True)

    text: str = Field(min_length=1)
    match: bool


class Highlight(BaseModel):
    """One matched fragment of one field of the hit, as plain-text segments."""

    model_config = ConfigDict(frozen=True)

    field: str
    segments: list[HighlightSegment]


class SearchHit(BaseModel):
    """One search result: enough to show it and open it (FR-51).

    `title_or_excerpt` is the title of an article or issue, the name of a community, the
    display name of a user, or the start of a post. `author` is set for posts, articles and
    issues. `username` is set for user hits only, to open `/u/:username`, and
    `status` for issue hits only.
    """

    type: SearchType
    id: uuid.UUID
    title_or_excerpt: str
    author: PublicUser | None = None
    username: str | None = None
    status: IssueStatus | None = None
    created_at: datetime
    highlights: list[Highlight]
