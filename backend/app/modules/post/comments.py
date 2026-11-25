"""HTTP routes for post comments and threaded replies (FR-18, FR-19, FR-20)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import CurrentUser

from . import service
from .schemas import CommentCreate, CommentResponse, CommentUpdate

comment_router = APIRouter(
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
)


@comment_router.get(
    "/posts/{post_id}/comments",
    response_model=CursorPage[CommentResponse],
    summary="List a post's root comments, newest first (FR-18)",
)
def list_comments(
    post_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[CommentResponse]:
    return service.list_comments(
        db, post_id=post_id, viewer_id=user.id, cursor=cursor, limit=limit
    )


@comment_router.post(
    "/posts/{post_id}/comments",
    response_model=CommentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Comment on a post or reply to a comment (FR-18)",
)
def create_comment(
    post_id: uuid.UUID,
    data: CommentCreate,
    db: DbSession,
    user: CurrentUser,
) -> CommentResponse:
    return service.create_comment(db, post_id=post_id, author=user, data=data)


@comment_router.get(
    "/comments/{comment_id}/replies",
    response_model=CursorPage[CommentResponse],
    summary="List a comment's replies, oldest first (FR-18)",
)
def list_replies(
    comment_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[CommentResponse]:
    return service.list_replies(
        db, comment_id=comment_id, viewer_id=user.id, cursor=cursor, limit=limit
    )


@comment_router.patch(
    "/comments/{comment_id}",
    response_model=CommentResponse,
    summary="Edit a comment (FR-08, FR-19)",
)
def update_comment(
    comment_id: uuid.UUID,
    data: CommentUpdate,
    db: DbSession,
    user: CurrentUser,
) -> CommentResponse:
    return service.update_comment(db, comment_id=comment_id, editor=user, data=data)


@comment_router.delete(
    "/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete a comment (FR-08, FR-20)",
)
def delete_comment(
    comment_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
) -> Response:
    service.delete_comment(db, comment_id=comment_id, actor=user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
