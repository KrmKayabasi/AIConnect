"""Pydantic request and response schemas for the article module."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator
from pydantic.json_schema import SkipJsonSchema

from app.core.config import get_settings
from app.core.sanitize import clean_plain_text
from app.core.schemas import ORMModel


class TagResponse(ORMModel):
    """Public tag representation shared across articles, issues, and user interests."""

    id: uuid.UUID
    name: str
    slug: str


class TagListResponse(BaseModel):
    """Complete alphabetical tag list returned by GET /tags."""

    items: list[TagResponse]


class TopicResponse(TagResponse):
    description: str | None


class TopicListResponse(BaseModel):
    items: list[TopicResponse]


class WriteModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _single_line(value: str) -> str:
    return clean_plain_text(value, allow_newlines=False)


TopicName = Annotated[str, AfterValidator(_single_line), Field(min_length=1, max_length=50)]
TagName = Annotated[str, AfterValidator(_single_line), Field(min_length=1, max_length=40)]


class TopicUpdate(WriteModel):
    name: TopicName


class TopicCreate(TopicUpdate):
    description: Annotated[str, AfterValidator(clean_plain_text)] | None = None


class TagCreate(WriteModel):
    name: TagName


class TagUpdate(TagCreate):
    pass


def _checked_text(value: str, limit: int) -> str:
    if not 1 <= len(value) <= limit:
        raise ValueError(f"Must contain between 1 and {limit} characters.")
    return value


def _title(value: str) -> str:
    return _checked_text(_single_line(value), get_settings().ARTICLE_TITLE_MAX_LENGTH)


def _body(value: str) -> str:
    return _checked_text(clean_plain_text(value), get_settings().ARTICLE_BODY_MAX_LENGTH)


def _tags(ids: list[uuid.UUID]) -> list[uuid.UUID]:
    limit = get_settings().ARTICLE_MAX_TAGS
    if not 1 <= len(ids) <= limit or len(set(ids)) != len(ids):
        raise ValueError(f"Choose between 1 and {limit} distinct tags.")
    return ids


Title = Annotated[str, AfterValidator(_title)]
Body = Annotated[str, AfterValidator(_body)]
TagIds = Annotated[list[uuid.UUID], AfterValidator(_tags)]


class ArticleCreate(WriteModel):
    title: Title
    body_md: Body
    topic_id: uuid.UUID
    tag_ids: TagIds


class ArticleUpdate(WriteModel):
    title: Title | SkipJsonSchema[None] = None
    body_md: Body | SkipJsonSchema[None] = None
    topic_id: uuid.UUID | SkipJsonSchema[None] = None
    tag_ids: TagIds | SkipJsonSchema[None] = None

    @field_validator("*", mode="before")
    @classmethod
    def reject_explicit_null(cls, value):
        if value is None:
            raise ValueError("Omit an unchanged field or supply a value.")
        return value


class ArticleSearchDocument(BaseModel):
    """The public fields of a published article that the search index stores (WBS-9.1).

    Drafts are never turned into documents. `body` is the Markdown body as plain text.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: uuid.UUID
    type: Literal["article"] = "article"
    author_id: uuid.UUID
    topic_id: uuid.UUID
    tag_ids: list[uuid.UUID]
    title: str
    body: str
    created_at: datetime
    published_at: datetime
