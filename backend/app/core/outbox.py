"""Transactional event outbox table and recording helper (FR-53, NFR-12, NFR-22, WBS-9.1a).

Service functions call `record_event(...)` inside the same database transaction as the
domain write. It only stages an `EventOutbox` row on the caller's `Session` — never
committing and never talking to Kafka — so a rolled-back write leaves no event and a
broker outage never fails or drops a content write.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, BigInteger, DateTime, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import get_settings
from app.core.database import Base
from app.core.kafka import build_event_envelope


def _utc_now() -> datetime:
    return datetime.now(UTC)


class EventOutbox(Base):
    """Unpublished domain event persisted atomically with its originating write."""

    __tablename__ = "event_outbox"

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True,
    )
    topic: Mapped[str] = mapped_column(String(100), nullable=False)
    key: Mapped[str] = mapped_column(String(100), nullable=False)
    envelope: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        server_default=func.now(),
        nullable=False,
    )
    attempts: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default=text("0"),
        nullable=False,
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


def record_event(
    db: Session,
    *,
    event_type: str,
    entity_type: str,
    entity_id: uuid.UUID | str,
    topic: str | None = None,
) -> EventOutbox:
    """Stage an `EventOutbox` row on `db` without committing or contacting Kafka."""
    cleaned_event_type = event_type.strip()
    cleaned_entity_type = entity_type.strip()
    cleaned_entity_id = str(entity_id).strip()
    if not cleaned_event_type:
        msg = "event_type must not be empty."
        raise ValueError(msg)
    if not cleaned_entity_type:
        msg = "entity_type must not be empty."
        raise ValueError(msg)
    if not cleaned_entity_id:
        msg = "entity_id must not be empty."
        raise ValueError(msg)

    resolved_topic = (topic or get_settings().CONTENT_EVENTS_TOPIC).strip()
    if not resolved_topic:
        msg = "topic must not be empty."
        raise ValueError(msg)

    envelope = build_event_envelope(
        event_type=cleaned_event_type,
        entity_type=cleaned_entity_type,
        entity_id=cleaned_entity_id,
    )
    row = EventOutbox(
        topic=resolved_topic,
        key=cleaned_entity_id,
        envelope=envelope.model_dump(mode="json"),
        attempts=0,
        last_error=None,
    )
    db.add(row)
    return row
