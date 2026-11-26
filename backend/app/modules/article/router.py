"""HTTP route definitions for the article module."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import AdminUser, CurrentUser

from . import articles, service
from .responses import ArticleResponse, ArticleSummary
from .schemas import (
    ArticleCreate,
    ArticleUpdate,
    TagCreate,
    TagListResponse,
    TagResponse,
    TagUpdate,
    TopicCreate,
    TopicListResponse,
    TopicResponse,
    TopicUpdate,
)

router = APIRouter()
_ERRORS = {401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}


@router.get(
    "/tags",
    response_model=TagListResponse,
    responses=_ERRORS,
    summary="List all tags alphabetically (FR-06, FR-22, FR-29, FR-30)",
    description="Returns the complete unpaged tag taxonomy sorted alphabetically by name.",
)
def list_tags(user: CurrentUser, db: DbSession) -> TagListResponse:
    del user  # Bearer authentication required; tags are shared across all members.
    return service.list_tags(db)


Limit = Annotated[int, Query(ge=1, le=50)]
_READ = {**_ERRORS, 404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}}
_WRITE = {**_READ, 403: {"model": ErrorResponse}}
_TAXONOMY = {**_WRITE, 409: {"model": ErrorResponse}}


@router.post("/articles", status_code=201, responses={**_ERRORS, 422: {"model": ErrorResponse}})
def publish_article(data: ArticleCreate, user: CurrentUser, db: DbSession) -> ArticleResponse:
    return articles.publish(db, user, data)


@router.get("/articles/{article_id}", responses=_READ)
def article_detail(article_id: uuid.UUID, user: CurrentUser, db: DbSession) -> ArticleResponse:
    return articles.detail(db, user, article_id)


@router.patch("/articles/{article_id}", responses=_WRITE)
def update_article(
    article_id: uuid.UUID, data: ArticleUpdate, user: CurrentUser, db: DbSession
) -> ArticleResponse:
    return articles.update(db, user, article_id, data)


@router.delete("/articles/{article_id}", status_code=204, responses=_WRITE)
def delete_article(article_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    articles.delete_article(db, user, article_id)
    return Response(status_code=204)


@router.get("/articles", responses={**_ERRORS, 422: {"model": ErrorResponse}})
def list_articles(
    user: CurrentUser,
    db: DbSession,
    topic_id: uuid.UUID | None = None,
    tag_id: uuid.UUID | None = None,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[ArticleSummary]:
    return articles.list_articles(
        db, user, topic_id=topic_id, tag_id=tag_id, cursor=cursor, limit=limit
    )


@router.get("/users/{user_id}/articles", responses=_READ)
def author_articles(
    user_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[ArticleSummary]:
    return articles.list_articles(db, user, author_id=user_id, cursor=cursor, limit=limit)


@router.get("/topics", responses=_ERRORS)
def list_topics(user: CurrentUser, db: DbSession) -> TopicListResponse:
    return service.list_topics(db)


@router.post("/topics", status_code=201, responses=_TAXONOMY)
def create_topic(data: TopicCreate, user: AdminUser, db: DbSession) -> TopicResponse:
    return service.save_topic(db, data.name, description=data.description)


@router.patch("/topics/{topic_id}", responses=_TAXONOMY)
def rename_topic(
    topic_id: uuid.UUID, data: TopicUpdate, user: AdminUser, db: DbSession
) -> TopicResponse:
    return service.save_topic(db, data.name, topic_id)


@router.delete("/topics/{topic_id}", status_code=204, responses=_TAXONOMY)
def delete_topic(topic_id: uuid.UUID, user: AdminUser, db: DbSession) -> Response:
    service.delete_taxonomy(db, topic_id, topic=True)
    return Response(status_code=204)


@router.post("/tags", status_code=201, responses=_TAXONOMY)
def create_tag(data: TagCreate, user: AdminUser, db: DbSession) -> TagResponse:
    return service.save_tag(db, data.name)


@router.patch("/tags/{tag_id}", responses=_TAXONOMY)
def rename_tag(tag_id: uuid.UUID, data: TagUpdate, user: AdminUser, db: DbSession) -> TagResponse:
    return service.save_tag(db, data.name, tag_id)


@router.delete("/tags/{tag_id}", status_code=204, responses=_TAXONOMY)
def delete_tag(tag_id: uuid.UUID, user: AdminUser, db: DbSession) -> Response:
    service.delete_taxonomy(db, tag_id, topic=False)
    return Response(status_code=204)
