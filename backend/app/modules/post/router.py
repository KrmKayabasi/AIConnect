"""HTTP routes for the post module (D-06)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.core.redis import RedisClient
from app.modules.account import CurrentUser, OptionalUser

from . import service
from .comments import comment_router
from .follows import follow_router
from .likes import like_router
from .media import media_router
from .schemas import PostCreate, PostResponse, PostUpdate

router = APIRouter()
router.include_router(media_router)
router.include_router(follow_router)
router.include_router(like_router)
router.include_router(comment_router)


@router.post(
    "/posts",
    response_model=PostResponse,
    status_code=status.HTTP_201_CREATED,
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
    summary="Create a post (FR-11)",
)
def create_post(
    data: PostCreate,
    db: DbSession,
    user: CurrentUser,
) -> PostResponse:
    return service.create_post(db, author=user, data=data)


@router.get(
    "/posts/{post_id}",
    response_model=PostResponse,
    responses={code: {"model": ErrorResponse} for code in (401, 404, 422, 503)},
    summary="Get a post by ID (FR-12)",
)
def get_post(
    post_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
) -> PostResponse:
    return service.get_post(db, post_id=post_id, viewer_id=user.id)


@router.patch(
    "/posts/{post_id}",
    response_model=PostResponse,
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
    summary="Edit a post's text (FR-08, FR-13)",
)
def update_post(
    post_id: uuid.UUID,
    data: PostUpdate,
    db: DbSession,
    user: CurrentUser,
) -> PostResponse:
    return service.update_post(db, post_id=post_id, editor=user, data=data)


@router.delete(
    "/posts/{post_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 422, 503)},
    summary="Delete a post (FR-08, FR-14)",
)
def delete_post(
    post_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
) -> Response:
    service.delete_post(db, post_id=post_id, actor=user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/feed",
    response_model=CursorPage[PostResponse],
    responses={code: {"model": ErrorResponse} for code in (401, 422, 503)},
    summary="List the caller's Following feed newest first (FR-21)",
)
def list_feed(
    db: DbSession,
    user: CurrentUser,
    redis: RedisClient,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[PostResponse]:
    return service.list_feed(db, viewer_id=user.id, cursor=cursor, limit=limit, redis=redis)


@router.get(
    "/feed/latest",
    response_model=CursorPage[PostResponse],
    responses={code: {"model": ErrorResponse} for code in (401, 422, 503)},
    summary="List everyone's posts newest first, also for signed-out visitors (FR-88)",
)
def list_latest(
    db: DbSession,
    user: OptionalUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[PostResponse]:
    return service.list_latest(db, viewer_id=user.id if user else None, cursor=cursor, limit=limit)


@router.get(
    "/users/{user_id}/posts",
    response_model=CursorPage[PostResponse],
    responses={code: {"model": ErrorResponse} for code in (401, 404, 422, 503)},
    summary="List a user's posts newest first (FR-05, FR-12)",
)
def list_user_posts(
    user_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[PostResponse]:
    return service.list_user_posts(
        db, user_id=user_id, viewer_id=user.id, cursor=cursor, limit=limit
    )


@router.get(
    "/communities/{community_id}/posts",
    response_model=CursorPage[PostResponse],
    responses={code: {"model": ErrorResponse} for code in (401, 404, 422, 503)},
    summary="List a community's posts newest first (FR-46, FR-48, FR-50)",
)
def list_community_posts(
    community_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[PostResponse]:
    return service.list_community_posts(
        db, community_id=community_id, viewer_id=user.id, cursor=cursor, limit=limit
    )
