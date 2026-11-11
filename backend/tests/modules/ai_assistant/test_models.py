"""Database constraints of the AI assistant models (PostgreSQL only)."""

from datetime import UTC, datetime

import pytest
from sqlalchemy.orm import Session

from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)
from tests.factories import make_post, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _request(session: Session, user_id: object) -> AIRequest:
    request = AIRequest(
        user_id=user_id,
        kind=AIRequestKind.POST_DRAFT,
        prompt="Write a post about diffusion models",
        provider="anthropic",
    )
    session.add(request)
    session.flush()
    return request


def test_pending_suggestion_cannot_point_at_a_post(session: Session) -> None:
    user = make_user(session)
    post = make_post(session, user)
    request = _request(session, user.id)

    with violates(session, "ck_ai_suggestions_post_only_if_accepted"):
        session.add(AISuggestion(request_id=request.id, content="Draft", resulting_post_id=post.id))


def test_accepted_suggestion_can_point_at_its_post(session: Session) -> None:
    user = make_user(session)
    post = make_post(session, user)
    request = _request(session, user.id)
    suggestion = AISuggestion(
        request_id=request.id,
        content="Draft",
        status=AISuggestionStatus.ACCEPTED,
        decided_at=datetime.now(UTC),
        resulting_post_id=post.id,
    )
    session.add(suggestion)
    session.flush()

    session.refresh(request)
    assert [s.id for s in request.suggestions] == [suggestion.id]


@pytest.mark.parametrize(
    "status",
    [AIRequestStatus.COMPLETED, AIRequestStatus.FAILED, AIRequestStatus.CANCELLED],
)
def test_finished_request_needs_completed_at(session: Session, status: AIRequestStatus) -> None:
    user = make_user(session)
    request = _request(session, user.id)

    with violates(session, "ck_ai_requests_completed_iff_finished"):
        request.status = status


@pytest.mark.parametrize("status", [AIRequestStatus.PENDING, AIRequestStatus.RUNNING])
def test_unfinished_request_has_no_completed_at(session: Session, status: AIRequestStatus) -> None:
    user = make_user(session)
    request = _request(session, user.id)
    request.status = status

    with violates(session, "ck_ai_requests_completed_iff_finished"):
        request.completed_at = datetime.now(UTC)


def test_cancelled_request_is_stored_with_its_completion_time(session: Session) -> None:
    user = make_user(session)
    request = _request(session, user.id)

    request.status = AIRequestStatus.CANCELLED
    request.completed_at = datetime.now(UTC)
    session.flush()
    session.refresh(request)

    assert request.status == AIRequestStatus.CANCELLED
