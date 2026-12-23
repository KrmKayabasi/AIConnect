"""Article read models shared by the catalogue and author lists."""

import uuid
from datetime import datetime

from pydantic import BaseModel

from app.modules.post.schemas import UserSummary

from .models import ArticleStatus
from .schemas import TagResponse, TopicResponse


class ArticleMetadata(BaseModel):
    id: uuid.UUID
    author: UserSummary
    title: str
    topic: TopicResponse | None
    tags: list[TagResponse]
    status: ArticleStatus
    published_at: datetime | None
    created_at: datetime
    edited_at: datetime | None


class ArticleResponse(ArticleMetadata):
    body_md: str


class ArticleSummary(ArticleMetadata):
    excerpt: str
    # First http(s) image of the body; nothing is stored for it.
    cover_image_url: str | None
