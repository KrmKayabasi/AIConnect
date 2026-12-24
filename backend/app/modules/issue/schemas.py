"""Pydantic request and response schemas for the issue module."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema

from app.core.config import get_settings
from app.core.sanitize import clean_plain_text
from app.modules.article.schemas import TagResponse
from app.modules.post.schemas import MediaResponse, UserSummary

from .models import IssueStatus


class WriteModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _checked_text(value: str, limit: int) -> str:
    if not 1 <= len(value) <= limit:
        raise ValueError(f"Must contain between 1 and {limit} characters.")
    return value


def _title(value: str) -> str:
    text = clean_plain_text(value, allow_newlines=False)
    return _checked_text(text, get_settings().ISSUE_TITLE_MAX_LENGTH)


def _body(value: str) -> str:
    return _checked_text(clean_plain_text(value), get_settings().ISSUE_BODY_MAX_LENGTH)


def _solution(value: str) -> str:
    return _checked_text(clean_plain_text(value), get_settings().ISSUE_SOLUTION_MAX_LENGTH)


def _reply(value: str) -> str:
    return _checked_text(clean_plain_text(value), get_settings().ISSUE_REPLY_MAX_LENGTH)


def _tags(ids: list[uuid.UUID]) -> list[uuid.UUID]:
    limit = get_settings().ISSUE_MAX_TAGS
    if not 1 <= len(ids) <= limit or len(set(ids)) != len(ids):
        raise ValueError(f"Choose between 1 and {limit} distinct tags.")
    return ids


Title = Annotated[str, AfterValidator(_title)]
Body = Annotated[str, AfterValidator(_body)]
SolutionBody = Annotated[str, AfterValidator(_solution)]
ReplyBody = Annotated[str, AfterValidator(_reply)]
TagIds = Annotated[list[uuid.UUID], AfterValidator(_tags)]


class IssueCreate(WriteModel):
    title: Title
    body_md: Body
    tag_ids: TagIds


class IssueUpdate(WriteModel):
    title: Title | SkipJsonSchema[None] = None
    body_md: Body | SkipJsonSchema[None] = None
    tag_ids: TagIds | SkipJsonSchema[None] = None

    @field_validator("*", mode="before")
    @classmethod
    def reject_explicit_null(cls, value):
        if value is None:
            raise ValueError("Omit an unchanged field or supply a value.")
        return value

    @model_validator(mode="after")
    def require_a_field(self):
        if not self.model_fields_set:
            raise ValueError("Supply at least one of title, body_md or tag_ids.")
        return self


class IssueStatusUpdate(WriteModel):
    status: IssueStatus


class SolutionCreate(WriteModel):
    body_md: SolutionBody


class SolutionUpdate(SolutionCreate):
    pass


class AcceptedSolutionUpdate(WriteModel):
    solution_id: uuid.UUID


class IssueReplyCreate(WriteModel):
    """A root reply, or a reply to `parent_id` of the same issue (FR-32)."""

    body: ReplyBody
    parent_id: uuid.UUID | None = None


class IssueReplyUpdate(WriteModel):
    body: ReplyBody


class IssueReplyResponse(BaseModel):
    """A reply; `author` and `body` are null for a `[deleted]` placeholder (FR-38).

    The fields are those of `CommentResponse`; `body` is Markdown.
    """

    id: uuid.UUID
    parent_id: uuid.UUID | None
    author: UserSummary | None
    body: str | None
    created_at: datetime
    edited_at: datetime | None
    deleted_at: datetime | None
    reply_count: int = Field(ge=0)


class SolutionResponse(BaseModel):
    id: uuid.UUID
    issue_id: uuid.UUID
    author: UserSummary
    body_md: str
    is_accepted: bool
    accepted_at: datetime | None
    created_at: datetime
    edited_at: datetime | None


class IssueSummary(BaseModel):
    """List card: everything but the description and the accepted solution."""

    id: uuid.UUID
    author: UserSummary
    title: str
    tags: list[TagResponse]
    status: IssueStatus
    created_at: datetime
    edited_at: datetime | None
    closed_at: datetime | None
    reply_count: int
    solution_count: int


class IssueResponse(IssueSummary):
    body_md: str
    # Uploaded images, written in the body as ![text](media:<id>); each url expires (NFR-05).
    media: list[MediaResponse]
    accepted_solution: SolutionResponse | None


class AcceptedSolutionResponse(BaseModel):
    issue_id: uuid.UUID
    accepted_solution: SolutionResponse | None


class IssueSearchDocument(BaseModel):
    """The public fields of an issue that the search index stores (WBS-9.1).

    `body` is the Markdown body reduced to plain text, so markup does not reach the index.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: uuid.UUID
    type: Literal["issue"] = "issue"
    author_id: uuid.UUID
    tag_ids: list[uuid.UUID]
    title: str
    body: str
    status: IssueStatus
    created_at: datetime
