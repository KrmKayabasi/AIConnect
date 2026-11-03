"""Database constraints of the notification model (PostgreSQL only)."""

import uuid

from sqlalchemy.orm import Session

from app.modules.notification.models import Notification, NotificationType
from tests.factories import make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _notification(event_id: uuid.UUID, recipient_id: uuid.UUID) -> Notification:
    return Notification(
        event_id=event_id,
        recipient_id=recipient_id,
        type=NotificationType.FOLLOW,
        entity_type="user",
        entity_id=uuid.uuid4(),
    )


def test_redelivered_event_does_not_create_a_second_notification(session: Session) -> None:
    recipient = make_user(session)
    event_id = uuid.uuid4()
    session.add(_notification(event_id, recipient.id))
    session.flush()

    with violates(session, "uq_notifications_event_id"):
        session.add(_notification(event_id, recipient.id))
