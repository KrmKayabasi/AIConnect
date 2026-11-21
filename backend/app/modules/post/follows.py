"""HTTP-only follow routes; account identity and the relation owner come from bearer auth."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import CurrentUser

from . import service
from .schemas import FollowResponse, UserSummary

follow_router = APIRouter(
    prefix="/users",
    responses={code: {"model": ErrorResponse} for code in (401, 404, 422, 503)},
)


@follow_router.put(
    "/{user_id}/followers/me",
    response_model=FollowResponse,
    status_code=201,
    responses={200: {"model": FollowResponse}},
    summary="Follow a user (FR-15)",
)
def follow_user(
    user_id: uuid.UUID, db: DbSession, user: CurrentUser, response: Response
) -> FollowResponse:
    result, created = service.set_follow(db, follower_id=user.id, followee_id=user_id, follow=True)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return result


@follow_router.delete(
    "/{user_id}/followers/me",
    response_model=FollowResponse,
    summary="Unfollow a user (FR-15)",
)
def unfollow_user(user_id: uuid.UUID, db: DbSession, user: CurrentUser) -> FollowResponse:
    result, _ = service.set_follow(db, follower_id=user.id, followee_id=user_id, follow=False)
    return result


@follow_router.get(
    "/{user_id}/followers",
    response_model=CursorPage[UserSummary],
    summary="List a user's followers (FR-16)",
)
def followers(
    user_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[UserSummary]:
    return service.list_follows(
        db, user_id=user_id, viewer_id=user.id, kind="followers", cursor=cursor, limit=limit
    )


@follow_router.get(
    "/{user_id}/following",
    response_model=CursorPage[UserSummary],
    summary="List users this user follows (FR-16)",
)
def following(
    user_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Annotated[str | None, Query(max_length=1024)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[UserSummary]:
    return service.list_follows(
        db, user_id=user_id, viewer_id=user.id, kind="following", cursor=cursor, limit=limit
    )
