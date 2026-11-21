"""Database constraints of the community models (PostgreSQL only)."""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.modules.community.models import (
    Community,
    CommunityMembership,
    CommunityRole,
    CommunityStatus,
)
from tests.factories import make_community, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _reviewed(status: CommunityStatus) -> dict[str, object]:
    return {"status": status, "reviewed_at": datetime.now(UTC)}


@pytest.mark.parametrize(
    "existing",
    [{}, _reviewed(CommunityStatus.APPROVED)],
    ids=["pending", "approved"],
)
def test_active_communities_cannot_share_a_name_ignoring_case(
    session: Session,
    existing: dict[str, object],
) -> None:
    make_community(session, name="Computer Vision", **existing)

    with violates(session, "ix_communities_name_lower_active"):
        make_community(session, name="computer vision")


def test_rejected_request_frees_its_name(session: Session) -> None:
    rejected = make_community(
        session,
        name="Reinforcement Learning",
        rejection_reason="Duplicate of an existing community",
        **_reviewed(CommunityStatus.REJECTED),
    )

    retry = make_community(session, name="reinforcement learning")

    assert retry.id != rejected.id
    assert retry.status == CommunityStatus.PENDING


def _archived() -> dict[str, object]:
    return {**_reviewed(CommunityStatus.ARCHIVED), "archived_at": datetime.now(UTC)}


def test_archived_community_frees_its_name(session: Session) -> None:
    archived = make_community(session, name="Generative Art", **_archived())

    successor = make_community(session, name="generative art")

    assert successor.id != archived.id
    assert successor.status == CommunityStatus.PENDING


def test_archived_community_needs_an_archive_time(session: Session) -> None:
    with violates(session, "ck_communities_archived_iff_archived_at"):
        make_community(session, name="Robotics", **_reviewed(CommunityStatus.ARCHIVED))


def test_only_archived_communities_carry_an_archive_time(session: Session) -> None:
    with violates(session, "ck_communities_archived_iff_archived_at"):
        make_community(
            session,
            name="Robotics",
            archived_at=datetime.now(UTC),
            **_reviewed(CommunityStatus.APPROVED),
        )


def test_decision_needs_a_review_time(session: Session) -> None:
    with violates(session, "ck_communities_reviewed_iff_decided"):
        session.add(Community(name="NLP", slug="nlp", status=CommunityStatus.APPROVED))


def test_only_rejections_carry_a_reason(session: Session) -> None:
    with violates(session, "ck_communities_reason_only_if_rejected"):
        session.add(
            Community(
                name="NLP",
                slug="nlp",
                rejection_reason="Looks fine",
                **_reviewed(CommunityStatus.APPROVED),
            ),
        )


def test_user_joins_a_community_only_once(session: Session) -> None:
    member = make_user(session)
    community = make_community(session, name="MLOps", **_reviewed(CommunityStatus.APPROVED))
    session.add(CommunityMembership(community_id=community.id, user_id=member.id))
    session.flush()
    session.expunge_all()

    with violates(session, "pk_community_memberships"):
        session.add(CommunityMembership(community_id=community.id, user_id=member.id))


def test_membership_without_a_role_is_a_member(session: Session) -> None:
    community = make_community(session, name="MLOps", **_reviewed(CommunityStatus.APPROVED))
    orm_member, sql_member = make_user(session), make_user(session)
    session.add(CommunityMembership(community_id=community.id, user_id=orm_member.id))
    session.flush()

    sql_role = session.scalar(
        text(
            "INSERT INTO community_memberships (community_id, user_id) "
            "VALUES (:community_id, :user_id) RETURNING role",
        ),
        {"community_id": community.id, "user_id": sql_member.id},
    )
    session.expunge_all()
    orm_role = session.scalar(
        select(CommunityMembership.role).where(CommunityMembership.user_id == orm_member.id),
    )

    assert orm_role == CommunityRole.MEMBER
    assert sql_role == CommunityRole.MEMBER.value


def test_membership_role_is_member_or_admin(session: Session) -> None:
    member = make_user(session)
    community = make_community(session, name="MLOps", **_reviewed(CommunityStatus.APPROVED))

    with violates(session, "ck_community_memberships_role_valid"):
        session.execute(
            text(
                "INSERT INTO community_memberships (community_id, user_id, role) "
                "VALUES (:community_id, :user_id, 'moderator')",
            ),
            {"community_id": community.id, "user_id": member.id},
        )
