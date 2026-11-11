"""Database constraints of the account models (PostgreSQL only)."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.modules.account.models import Role, UserInterest
from tests.factories import MEMBER_ROLE_ID, make_tag, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def test_usernames_differing_only_in_case_conflict(session: Session) -> None:
    make_user(session, username="Ada_Lovelace")

    with violates(session, "ix_users_username_lower"):
        make_user(session, username="ada_lovelace", email="other@example.com")


def test_emails_differing_only_in_case_conflict(session: Session) -> None:
    make_user(session, username="alan", email="Alan@Example.com")

    with violates(session, "ix_users_email_lower"):
        make_user(session, username="turing", email="alan@example.com")


@pytest.mark.parametrize("username", ["ab", "has space", "dash-name", "dot.name", "ümit_k"])
def test_username_with_invalid_characters_or_too_short_is_rejected(
    session: Session,
    username: str,
) -> None:
    with violates(session, "ck_users_username_format"):
        make_user(session, username=username, email="invalid@example.com")


def test_role_in_use_cannot_be_deleted(session: Session) -> None:
    make_user(session)

    with violates(session, "fk_users_role_id_roles"):
        session.execute(delete(Role).where(Role.id == MEMBER_ROLE_ID))


def test_user_interest_is_unique_per_user_and_tag(session: Session) -> None:
    user = make_user(session)
    tag = make_tag(session)
    session.add(UserInterest(user_id=user.id, tag_id=tag.id))
    session.flush()
    session.expunge_all()

    with violates(session, "pk_user_interests"):
        session.add(UserInterest(user_id=user.id, tag_id=tag.id))


def test_new_user_has_not_acknowledged_the_ai_notice(session: Session) -> None:
    user = make_user(session)
    session.refresh(user)

    assert user.ai_notice_acknowledged_at is None

    acknowledged = datetime.now(UTC)
    user.ai_notice_acknowledged_at = acknowledged
    session.flush()
    session.refresh(user)

    assert user.ai_notice_acknowledged_at == acknowledged
