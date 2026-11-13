"""SQLAlchemy 2.x database queries for the ai_assistant module."""

import uuid
from datetime import datetime

from sqlalchemy import Date, Row, cast, func, or_, select
from sqlalchemy.orm import Session

from app.modules.ai_assistant.models import AIRequest


def get_request(session: Session, request_id: uuid.UUID) -> AIRequest | None:
    """Return one ai_requests row by primary key."""
    return session.get(AIRequest, request_id)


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
