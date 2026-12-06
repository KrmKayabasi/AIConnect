"""Business rules and transaction boundaries for the recommendation module."""

import uuid

from sqlalchemy.orm import Session

from app.core.errors import validation_error
from app.modules.account import service as account_service
from app.modules.post import service as post_service

from .schemas import UserRecommendationList


def recommend_users(
    db: Session,
    *,
    user_id: uuid.UUID,
    limit: int = 20,
) -> UserRecommendationList:
    """Build a bounded, deterministically ranked "Who to follow" list (FR-55, FR-56).

    Candidates are eligible users (excluding ``user_id`` and users they already follow)
    who share at least one interest tag with the caller or are followed by someone the
    caller follows. They are ranked by:
      1. ``shared_interest_tags + mutual_followed_users`` descending,
      2. total ``follower_count`` descending,
      3. ``user_id`` ascending.

    When no candidate qualifies (FR-56), falls back to eligible non-excluded users
    ordered by ``follower_count`` descending, then ``user_id`` ascending.
    """
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")

    followed_ids = post_service.following_ids(db, user_id)
    excluded = {user_id, *followed_ids}

    shared_counts = account_service.shared_interest_user_counts(
        db, user_id, exclude_user_ids=excluded
    )
    second_degree_counts = post_service.second_degree_follow_counts(
        db, follower_ids=followed_ids, exclude_user_ids=excluded
    )
    candidate_ids = set(shared_counts) | set(second_degree_counts)

    if candidate_ids:
        follower_totals = post_service.follower_counts(db, candidate_ids)
        ranked_ids = sorted(
            candidate_ids,
            key=lambda uid: (
                -(shared_counts.get(uid, 0) + second_degree_counts.get(uid, 0)),
                -follower_totals.get(uid, 0),
                uid,
            ),
        )[:limit]
    else:
        ranked_ids = post_service.most_followed_user_ids(db, exclude_user_ids=excluded, limit=limit)
        if len(ranked_ids) < limit:
            remaining = limit - len(ranked_ids)
            ranked_ids.extend(
                account_service.list_user_ids(
                    db,
                    exclude_user_ids=excluded | set(ranked_ids),
                    limit=remaining,
                )
            )

    summaries = post_service.build_user_summaries(db, user_id, ranked_ids)
    return UserRecommendationList(items=[summaries[uid] for uid in ranked_ids if uid in summaries])
