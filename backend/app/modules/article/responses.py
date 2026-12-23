"""Article read models shared by the catalogue and author lists."""

import uuid
from datetime import datetime

from pydantic import BaseModel

from app.modules.post.schemas import MediaResponse, UserSummary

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
    # Uploaded images, written in the body as ![text](media:<id>); each url expires (NFR-05).
    media: list[MediaResponse]


class ArticleSummary(ArticleMetadata):
    excerpt: str
    # First image of the body, linked or uploaded; nothing is stored for it.
    cover_image_url: str | None
