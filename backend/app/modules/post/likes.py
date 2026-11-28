"""HTTP-only like routes; the like owner comes from bearer auth (FR-17)."""

import uuid

from fastapi import APIRouter, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.modules.account import CurrentUser

from . import service
from .schemas import LikeResponse

like_router = APIRouter(
    prefix="/posts",
    responses={code: {"model": ErrorResponse} for code in (401, 404, 422, 503)},
)


@like_router.put(
    "/{post_id}/likes/me",
    response_model=LikeResponse,
    status_code=201,
    responses={200: {"model": LikeResponse}},
    summary="Like a post (FR-17)",
)
def like_post(
    post_id: uuid.UUID, db: DbSession, user: CurrentUser, response: Response
) -> LikeResponse:
    result, created = service.set_like(db, post_id=post_id, user_id=user.id, like=True)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return result


@like_router.delete(
    "/{post_id}/likes/me",
    response_model=LikeResponse,
    summary="Unlike a post (FR-17)",
)
def unlike_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> LikeResponse:
    result, _ = service.set_like(db, post_id=post_id, user_id=user.id, like=False)
    return result
