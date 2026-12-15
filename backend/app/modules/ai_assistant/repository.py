"""SQLAlchemy 2.x database queries for the ai_assistant module."""

import uuid
from datetime import datetime

from sqlalchemy import Date, Row, and_, cast, func, or_, select, tuple_, update
from sqlalchemy.orm import Session, contains_eager

from app.core.pagination import KeysetCursor
from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AIRequestMedia,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)


def get_request(session: Session, request_id: uuid.UUID) -> AIRequest | None:
    """Return one ai_requests row by primary key."""
    return session.get(AIRequest, request_id)


def lock_request_for_update(session: Session, request_id: uuid.UUID) -> AIRequest | None:
    """Lock and reload one ai_requests row with FOR UPDATE."""
    stmt = (
        select(AIRequest)
        .where(AIRequest.id == request_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return session.scalars(stmt).one_or_none()


def claim_request(
    session: Session,
    request_id: uuid.UUID,
    *,
    now: datetime,
    stale_cutoff: datetime,
) -> AIRequest | None:
    """Atomically claim a pending or stale-running request row for worker execution (NFR-24)."""
    stmt = (
        update(AIRequest)
        .where(
            AIRequest.id == request_id,
            or_(
                AIRequest.status == AIRequestStatus.PENDING,
                and_(
                    AIRequest.status == AIRequestStatus.RUNNING,
                    func.coalesce(AIRequest.started_at, AIRequest.created_at) < stale_cutoff,
                ),
            ),
        )
        .values(
            status=AIRequestStatus.RUNNING,
            started_at=now,
            updated_at=now,
        )
        .returning(AIRequest.id)
    )
    claimed_id = session.scalar(stmt)
    if claimed_id is None:
        return None
    return session.get(AIRequest, claimed_id, populate_existing=True)


def create_suggestion(
    session: Session,
    *,
    request_id: uuid.UUID,
    content: str,
) -> AISuggestion:
    """Insert a pending ai_suggestions row for a completed AI request."""
    suggestion = AISuggestion(
        request_id=request_id,
        content=content,
        status=AISuggestionStatus.PENDING,
    )
    session.add(suggestion)
    session.flush()
    return suggestion


def fail_stale_running_requests(
    session: Session,
    *,
    now: datetime,
    stale_cutoff: datetime,
) -> list[tuple[uuid.UUID, AIRequestKind, datetime]]:
    """Mark running requests older than `stale_cutoff` as failed with `worker_lost`."""
    stmt = (
        update(AIRequest)
        .where(
            AIRequest.status == AIRequestStatus.RUNNING,
            func.coalesce(AIRequest.started_at, AIRequest.created_at) < stale_cutoff,
        )
        .values(
            status=AIRequestStatus.FAILED,
            completed_at=now,
            error_code="worker_lost",
            updated_at=now,
        )
        .returning(
            AIRequest.id,
            AIRequest.kind,
            func.coalesce(AIRequest.started_at, AIRequest.created_at),
        )
    )
    return [(row[0], row[1], row[2]) for row in session.execute(stmt).all()]


def fail_stale_pending_requests(
    session: Session,
    *,
    now: datetime,
    stale_cutoff: datetime,
) -> list[tuple[uuid.UUID, AIRequestKind, datetime]]:
    """Mark pending requests older than `stale_cutoff` as failed with `queue_lost`."""
    stmt = (
        update(AIRequest)
        .where(
            AIRequest.status == AIRequestStatus.PENDING,
            AIRequest.created_at < stale_cutoff,
        )
        .values(
            status=AIRequestStatus.FAILED,
            completed_at=now,
            error_code="queue_lost",
            updated_at=now,
        )
        .returning(AIRequest.id, AIRequest.kind, AIRequest.created_at)
    )
    return [(row[0], row[1], row[2]) for row in session.execute(stmt).all()]


def usage_by_day_and_provider(session: Session, since: datetime) -> list[Row]:
    """Aggregate recorded model calls created at or after `since`, per UTC day and provider.

    A row counts as a call once its usage was recorded: it has token counts (success)
    or an error_code (failure). Rows still waiting for the provider are left out.
    """
    day = cast(func.timezone("UTC", AIRequest.created_at), Date).label("day")
    stmt = (
        select(
            day,
            AIRequest.provider,
            func.count().label("calls"),
            func.count(AIRequest.error_code).label("failures"),
            func.coalesce(func.sum(AIRequest.input_tokens), 0).label("input_tokens"),
            func.coalesce(func.sum(AIRequest.output_tokens), 0).label("output_tokens"),
            func.coalesce(func.sum(AIRequest.cost_usd), 0).label("cost_usd"),
        )
        .where(
            AIRequest.created_at >= since,
            or_(AIRequest.input_tokens.is_not(None), AIRequest.error_code.is_not(None)),
        )
        .group_by(day, AIRequest.provider)
        .order_by(day, AIRequest.provider)
    )
    return list(session.execute(stmt).all())


def create_request(
    session: Session,
    *,
    user_id: uuid.UUID,
    kind: AIRequestKind,
    prompt: str,
    source_text: str | None,
    source_post_id: uuid.UUID | None = None,
    provider: str,
    model: str | None,
    media_ids: list[uuid.UUID],
) -> AIRequest:
    """Insert a pending ai_requests row and its ai_request_media rows (WBS-10.2a)."""
    row = AIRequest(
        user_id=user_id,
        kind=kind,
        status=AIRequestStatus.PENDING,
        prompt=prompt,
        source_text=source_text,
        source_post_id=source_post_id,
        provider=provider,
        model=model,
    )
    session.add(row)
    session.flush()
    for media_id in media_ids:
        session.add(AIRequestMedia(request_id=row.id, media_id=media_id))
    session.flush()
    return row


def request_page(
    session: Session,
    *,
    user_id: uuid.UUID,
    status: AIRequestStatus | None,
    kind: AIRequestKind | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[AIRequest]:
    """Keyset page of the caller's requests, newest first, optionally filtered."""
    stmt = select(AIRequest).where(AIRequest.user_id == user_id)
    if status is not None:
        stmt = stmt.where(AIRequest.status == status)
    if kind is not None:
        stmt = stmt.where(AIRequest.kind == kind)
    if after:
        stmt = stmt.where(tuple_(AIRequest.created_at, AIRequest.id) < (after.created_at, after.id))
    stmt = stmt.order_by(AIRequest.created_at.desc(), AIRequest.id.desc()).limit(limit)
    return list(session.scalars(stmt))


def media_ids_for_request(session: Session, request_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the media ids attached to an inference request, in a stable order."""
    stmt = (
        select(AIRequestMedia.media_id)
        .where(AIRequestMedia.request_id == request_id)
        .order_by(AIRequestMedia.media_id)
    )
    return list(session.scalars(stmt))


def get_suggestion(session: Session, suggestion_id: uuid.UUID) -> AISuggestion | None:
    """Return one ai_suggestions row by primary key."""
    return session.get(AISuggestion, suggestion_id)


def lock_suggestion_for_update(session: Session, suggestion_id: uuid.UUID) -> AISuggestion | None:
    """Lock and reload one ai_suggestions row with FOR UPDATE (decision and single-use claim)."""
    stmt = (
        select(AISuggestion)
        .where(AISuggestion.id == suggestion_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return session.scalars(stmt).one_or_none()


def suggestion_page(
    session: Session,
    *,
    user_id: uuid.UUID,
    status: AISuggestionStatus | None,
    request_id: uuid.UUID | None,
    for_post_id: uuid.UUID | None = None,
    for_new_post: bool = False,
    after: KeysetCursor | None,
    limit: int,
) -> list[AISuggestion]:
    """Keyset page of the caller's suggestions, newest first, optionally filtered.

    Ownership is enforced by joining through the parent ai_requests row. When composer
    scoping (`for_post_id` or `for_new_post`) is requested, `post_edit` suggestions
    whose `source_post_id` does not match the target composer are excluded on the server
    so client-side filtering never suffers from pagination starvation.
    """
    stmt = (
        select(AISuggestion)
        .join(AISuggestion.request)
        .options(contains_eager(AISuggestion.request))
        .where(AIRequest.user_id == user_id)
    )
    if status is not None:
        stmt = stmt.where(AISuggestion.status == status)
    if request_id is not None:
        stmt = stmt.where(AISuggestion.request_id == request_id)
    if for_post_id is not None:
        stmt = stmt.where(
            or_(
                AIRequest.kind != AIRequestKind.POST_EDIT,
                AIRequest.source_post_id == for_post_id,
            )
        )
    elif for_new_post:
        stmt = stmt.where(
            or_(
                AIRequest.kind != AIRequestKind.POST_EDIT,
                AIRequest.source_post_id.is_(None),
            )
        )
    if after:
        stmt = stmt.where(
            tuple_(AISuggestion.created_at, AISuggestion.id) < (after.created_at, after.id)
        )
    stmt = stmt.order_by(AISuggestion.created_at.desc(), AISuggestion.id.desc()).limit(limit)
    return list(session.scalars(stmt))
