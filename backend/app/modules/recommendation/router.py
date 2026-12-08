"""HTTP route definitions for the recommendation module."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import CurrentUser

from . import service
from .schemas import ContentRecommendation, UserRecommendationList

router = APIRouter(
    prefix="/recommendations",
    responses={
        401: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
)

Limit = Annotated[
    int,
    Query(ge=1, le=50, description="Maximum number of recommended items to return (1-50)."),
]


@router.get(
    "/content",
    response_model=CursorPage[ContentRecommendation],
    summary='Recommend "Suggested for you" articles and issues (FR-54, FR-56)',
)
def recommend_content(
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[ContentRecommendation]:
    """Return a newest-first cursor page of recommended articles and issues for the caller.

    Candidates (FR-54): published articles and issues not authored by the caller that share at
    least one tag with the caller's interest tags or recent interaction tags (published articles,
    authored issues, live issue replies, and proposed solutions within
    ``RECOMMENDATION_INTERACTION_DAYS``).

    Fallback rule (FR-56): when no matching candidate exists on the first page, fall back to the
    newest eligible published articles and issues not authored by the caller. The chosen strategy
    is bound into the opaque cursor so subsequent pages never switch strategies.
    """
    return service.recommend_content(db, user_id=user.id, cursor=cursor, limit=limit)


@router.get(
    "/users",
    response_model=UserRecommendationList,
    summary='Recommend "Who to follow" users (FR-55, FR-56)',
)
def recommend_users(
    user: CurrentUser,
    db: DbSession,
    limit: Limit = 20,
) -> UserRecommendationList:
    """Return a bounded, deterministically ranked "Who to follow" list for the caller.

    Candidates (FR-55): members who share at least one interest tag with the caller or
    are followed by at least one user the caller follows. The caller and users the caller
    already follows are always excluded.

    Ranking rule:
      1. ``shared_interest_tags + followed_users_following_candidate`` descending,
      2. candidate's total ``follower_count`` descending,
      3. candidate's ``user_id`` ascending.

    Fallback rule (FR-56): when no candidate qualifies under FR-55, return eligible users
    (still excluding the caller and already-followed users) ordered by total
    ``follower_count`` descending, then ``user_id`` ascending.
    """
    return service.recommend_users(db, user_id=user.id, limit=limit)
