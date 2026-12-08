"""Business rules and transaction boundaries for the recommendation module."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppException, validation_error
from app.core.pagination import CursorPage, KeysetCursor, decode_cursor, encode_cursor
from app.modules.account import service as account_service
from app.modules.article import service as article_service
from app.modules.issue import service as issue_service
from app.modules.post import service as post_service

from .schemas import (
    ArticleRecommendation,
    ContentRecommendation,
    IssueRecommendation,
    UserRecommendationList,
)

ContentStrategy = Literal["matched", "fallback"]


def member_recommendation_tag_ids(
    db: Session,
    user_id: uuid.UUID,
    *,
    now: datetime | None = None,
) -> set[uuid.UUID]:
    """Return the union of `user_id`'s interest tags and recent interaction tags (FR-54).

    Interaction tags cover published articles and issues the member authored, as well as
    issues they replied to or proposed a solution on, within `RECOMMENDATION_INTERACTION_DAYS`.
    """
    days = get_settings().RECOMMENDATION_INTERACTION_DAYS
    since = (now or datetime.now(UTC)) - timedelta(days=days)
    interest_tags = account_service.get_interest_tag_ids(db, user_id)
    article_tags = article_service.recent_published_tag_ids(db, user_id, since=since)
    issue_tags = issue_service.recent_interaction_tag_ids(db, user_id, since=since)
    return interest_tags | article_tags | issue_tags


def _content_scopes(user_id: uuid.UUID) -> tuple[str, str]:
    return (
        f"rec_content:{user_id}:matched",
        f"rec_content:{user_id}:fallback",
    )


def _decode_content_cursor(
    cursor: str,
    *,
    matched_scope: str,
    fallback_scope: str,
) -> tuple[ContentStrategy, KeysetCursor]:
    try:
        return "matched", decode_cursor(cursor, matched_scope)
    except AppException:
        return "fallback", decode_cursor(cursor, fallback_scope)


def _fetch_content_candidates(
    db: Session,
    *,
    user_id: uuid.UUID,
    tag_ids: set[uuid.UUID] | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[ArticleRecommendation | IssueRecommendation]:
    if tag_ids is not None and not tag_ids:
        return []
    articles = article_service.recommend_candidates(
        db,
        viewer_id=user_id,
        exclude_author_id=user_id,
        tag_ids=tag_ids,
        after=after,
        limit=limit,
    )
    issues = issue_service.recommend_candidates(
        db,
        viewer_id=user_id,
        exclude_author_id=user_id,
        tag_ids=tag_ids,
        after=after,
        limit=limit,
    )
    merged: list[ArticleRecommendation | IssueRecommendation] = [
        *(ArticleRecommendation(**dict(item)) for item in articles),
        *(IssueRecommendation(**dict(item)) for item in issues),
    ]
    merged.sort(key=lambda item: (item.created_at, item.id), reverse=True)
    return merged[:limit]


def recommend_content(
    db: Session,
    *,
    user_id: uuid.UUID,
    cursor: str | None = None,
    limit: int = 20,
) -> CursorPage[ContentRecommendation]:
    """Return a cursor page of "Suggested for you" articles and issues (FR-54, FR-56).

    The normal vs. fallback strategy is chosen on the first page (`cursor is None`) and bound
    into the opaque cursor scope so later pages never switch strategies mid-stream.
    """
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")

    matched_scope, fallback_scope = _content_scopes(user_id)
    fetch_limit = limit + 1

    if cursor is None:
        tag_ids = member_recommendation_tag_ids(db, user_id)
        candidates = _fetch_content_candidates(
            db,
            user_id=user_id,
            tag_ids=tag_ids,
            after=None,
            limit=fetch_limit,
        )
        if candidates:
            scope = matched_scope
        else:
            scope = fallback_scope
            candidates = _fetch_content_candidates(
                db,
                user_id=user_id,
                tag_ids=None,
                after=None,
                limit=fetch_limit,
            )
    else:
        strategy, after = _decode_content_cursor(
            cursor,
            matched_scope=matched_scope,
            fallback_scope=fallback_scope,
        )
        if strategy == "matched":
            scope = matched_scope
            tag_ids = member_recommendation_tag_ids(db, user_id)
            candidates = _fetch_content_candidates(
                db,
                user_id=user_id,
                tag_ids=tag_ids,
                after=after,
                limit=fetch_limit,
            )
        else:
            scope = fallback_scope
            candidates = _fetch_content_candidates(
                db,
                user_id=user_id,
                tag_ids=None,
                after=after,
                limit=fetch_limit,
            )

    page = candidates[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(candidates) > limit else None
    )
    return CursorPage(items=page, next_cursor=next_cursor)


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
