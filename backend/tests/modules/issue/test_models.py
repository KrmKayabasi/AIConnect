"""Database constraints of the issue models (PostgreSQL only)."""

from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.modules.issue.models import IssueReply, IssueSolution, IssueStatus
from tests.factories import make_issue, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _accepted_solution(issue_id: object, author_id: object) -> IssueSolution:
    return IssueSolution(
        issue_id=issue_id,
        author_id=author_id,
        body_md="Lower the learning rate.",
        is_accepted=True,
        accepted_at=datetime.now(UTC),
    )


def test_issue_has_at_most_one_accepted_solution(session: Session) -> None:
    author = make_user(session)
    helper = make_user(session)
    issue = make_issue(session, author)
    session.add(_accepted_solution(issue.id, helper.id))
    session.flush()

    with violates(session, "ix_issue_solutions_one_accepted"):
        session.add(_accepted_solution(issue.id, author.id))


def test_unaccepted_solutions_default_to_false(session: Session) -> None:
    author = make_user(session)
    issue = make_issue(session, author)

    is_accepted = session.scalar(
        text(
            "INSERT INTO issue_solutions (issue_id, author_id, body_md) "
            "VALUES (:issue_id, :author_id, 'Try gradient clipping.') RETURNING is_accepted",
        ),
        {"issue_id": issue.id, "author_id": author.id},
    )

    assert is_accepted is False


def test_closed_issue_needs_closed_at(session: Session) -> None:
    author = make_user(session)

    with violates(session, "ck_issues_closed_iff_closed_at"):
        make_issue(session, author, status=IssueStatus.CLOSED)


def test_new_issue_is_stored_as_open(session: Session) -> None:
    author = make_user(session)
    issue = make_issue(session, author)

    status = session.scalar(text("SELECT status FROM issues WHERE id = :id"), {"id": issue.id})
    assert status == "open"


def test_reply_must_be_on_the_same_issue_as_its_parent(session: Session) -> None:
    author = make_user(session)
    first_issue = make_issue(session, author)
    second_issue = make_issue(session, author)
    parent = IssueReply(issue_id=first_issue.id, author_id=author.id, body="Same here")
    session.add(parent)
    session.flush()

    with violates(session, "fk_issue_replies_parent_id_issue_replies"):
        session.add(
            IssueReply(
                issue_id=second_issue.id,
                author_id=author.id,
                parent_id=parent.id,
                body="Wrong thread",
            ),
        )


def test_closing_an_issue_and_accepting_a_solution_do_not_mark_edits(session: Session) -> None:
    author = make_user(session)
    issue = make_issue(session, author)
    reply = IssueReply(issue_id=issue.id, author_id=author.id, body="Which GPU?")
    solution = IssueSolution(issue_id=issue.id, author_id=author.id, body_md="Quantize it.")
    session.add_all([reply, solution])
    session.flush()

    solution.is_accepted = True
    solution.accepted_at = datetime.now(UTC)
    issue.status = IssueStatus.CLOSED
    issue.closed_at = datetime.now(UTC)
    session.flush()

    edited = session.execute(
        text(
            "SELECT i.edited_at, r.edited_at, s.edited_at FROM issues i "
            "JOIN issue_replies r ON r.issue_id = i.id "
            "JOIN issue_solutions s ON s.issue_id = i.id WHERE i.id = :id",
        ),
        {"id": issue.id},
    ).one()
    assert tuple(edited) == (None, None, None)
