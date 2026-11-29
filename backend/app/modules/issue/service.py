"""Business rules and transaction boundaries for the issue module (FR-30 – FR-37, FR-39, FR-40).

Every write locks the issue row before it touches a solution. Status changes,
edits, new solutions and acceptance on one issue are therefore serialized, and
all of them take the locks in the same order. Replies are WBS-7.1b.
"""

import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError, ServiceUnavailableError, validation_error
from app.core.pagination import CursorPage, decode_cursor, encode_cursor
from app.modules.account import ensure_author
from app.modules.account.schemas import UserResponse
from app.modules.account.service import get_public_users
from app.modules.article import service as taxonomy
from app.modules.post import build_user_summaries

from . import repository
from .models import Issue, IssueSolution, IssueStatus
from .repository import Lock
from .schemas import (
    AcceptedSolutionResponse,
    IssueCreate,
    IssueResponse,
    IssueSummary,
    IssueUpdate,
    SolutionCreate,
    SolutionResponse,
    SolutionUpdate,
)


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    """Return the number of links for the taxonomy deletion check."""
    return repository.count_tag_usage(db, tag_id)


@contextmanager
def _database(db: Session) -> Iterator[None]:
    try:
        yield
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Issue service is unavailable. Try again later.") from None


def _now() -> datetime:
    return datetime.now(UTC)


# --- Serialization ------------------------------------------------------------------------


def _solutions(
    db: Session, viewer_id: uuid.UUID, solutions: Sequence[IssueSolution]
) -> list[SolutionResponse]:
    authors = build_user_summaries(db, viewer_id, [row.author_id for row in solutions])
    return [
        SolutionResponse(
            id=row.id,
            issue_id=row.issue_id,
            author=authors[row.author_id],
            body_md=row.body_md,
            is_accepted=row.is_accepted,
            accepted_at=row.accepted_at,
            created_at=row.created_at,
            edited_at=row.edited_at,
        )
        for row in solutions
        if row.author_id in authors
    ]


def _issues(
    db: Session, viewer_id: uuid.UUID, issues: Sequence[Issue], *, detail: bool
) -> list[IssueSummary] | list[IssueResponse]:
    """Hydrate a page with batched queries; issues of hidden authors are left out."""
    ids = [issue.id for issue in issues]
    links = repository.tag_ids(db, ids)
    # get_tags returns the tags in taxonomy order (case-insensitive name, then ID).
    tags = taxonomy.get_tags(db, [tag_id for tag_ids in links.values() for tag_id in tag_ids])
    replies = repository.reply_counts(db, ids)
    solutions = repository.solution_counts(db, ids)
    authors = build_user_summaries(db, viewer_id, [issue.author_id for issue in issues])
    accepted: dict[uuid.UUID, SolutionResponse] = {}
    if detail:
        rows = list(repository.accepted_solutions(db, ids).values())
        accepted = {row.issue_id: row for row in _solutions(db, viewer_id, rows)}
    items = []
    for issue in issues:
        if issue.author_id not in authors:
            continue
        own = set(links.get(issue.id, ()))
        fields = dict(
            id=issue.id,
            author=authors[issue.author_id],
            title=issue.title,
            tags=[tag for tag_id, tag in tags.items() if tag_id in own],
            status=issue.status,
            created_at=issue.created_at,
            edited_at=issue.edited_at,
            closed_at=issue.closed_at,
            reply_count=replies.get(issue.id, 0),
            solution_count=solutions.get(issue.id, 0),
        )
        if detail:
            items.append(
                IssueResponse(
                    **fields, body_md=issue.body_md, accepted_solution=accepted.get(issue.id)
                )
            )
        else:
            items.append(IssueSummary(**fields))
    return items


def _detail(db: Session, viewer: UserResponse, issue: Issue) -> IssueResponse:
    items = _issues(db, viewer.id, [issue], detail=True)
    if not items:
        raise NotFoundError("Issue not found.")
    return items[0]


def _accepted(db: Session, viewer: UserResponse, issue: Issue) -> AcceptedSolutionResponse:
    rows = list(repository.accepted_solutions(db, [issue.id]).values())
    solutions = _solutions(db, viewer.id, rows)
    return AcceptedSolutionResponse(
        issue_id=issue.id, accepted_solution=solutions[0] if solutions else None
    )


# --- Loading and rules --------------------------------------------------------------------


def _issue(db: Session, issue_id: uuid.UUID, *, lock: Lock = None) -> Issue:
    issue = repository.find_issue(db, issue_id, lock=lock)
    if issue is None:
        raise NotFoundError("Issue not found.")
    return issue


def _ensure_open(issue: Issue) -> None:
    if issue.status == IssueStatus.CLOSED:
        raise ConflictError("Issue is closed. Reopen it first.")


def _owned_solution(
    db: Session, user: UserResponse, solution_id: uuid.UUID
) -> tuple[Issue, IssueSolution]:
    """Lock the parent issue (share) and then the solution; 404 → 403 for the author."""
    issue_id = repository.issue_id_of_solution(db, solution_id)
    issue = repository.find_issue(db, issue_id, lock="share") if issue_id else None
    solution = repository.find_solution(db, solution_id, lock="update") if issue else None
    if solution is None:
        raise NotFoundError("Solution not found.")
    ensure_author(solution.author_id, user)
    return issue, solution


# --- Issues -------------------------------------------------------------------------------


def create_issue(db: Session, user: UserResponse, data: IssueCreate) -> IssueResponse:
    with _database(db):
        taxonomy.validate_tag_ids(db, data.tag_ids)
        issue = Issue(
            author_id=user.id, title=data.title, body_md=data.body_md, status=IssueStatus.OPEN
        )
        db.add(issue)
        db.flush()
        repository.replace_tags(db, issue.id, data.tag_ids)
        result = _detail(db, user, issue)
        db.commit()
        return result


def get_issue(db: Session, user: UserResponse, issue_id: uuid.UUID) -> IssueResponse:
    with _database(db):
        return _detail(db, user, _issue(db, issue_id))


def update_issue(
    db: Session, user: UserResponse, issue_id: uuid.UUID, data: IssueUpdate
) -> IssueResponse:
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        _ensure_open(issue)
        changed = False
        if data.tag_ids is not None:
            current = repository.tag_ids(db, [issue.id]).get(issue.id, [])
            if set(data.tag_ids) != set(current):
                taxonomy.validate_tag_ids(db, data.tag_ids)
                repository.replace_tags(db, issue.id, data.tag_ids)
                changed = True
        for field in ("title", "body_md"):
            value = getattr(data, field)
            if value is not None and value != getattr(issue, field):
                setattr(issue, field, value)
                changed = True
        if changed:
            issue.edited_at = _now()
        db.flush()
        result = _detail(db, user, issue)
        db.commit()
        return result


def delete_issue(db: Session, user: UserResponse, issue_id: uuid.UUID) -> None:
    """Allowed while closed; the database cascades tags, replies and solutions (FR-37)."""
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        db.delete(issue)
        db.commit()


def set_status(
    db: Session, user: UserResponse, issue_id: uuid.UUID, status: IssueStatus
) -> IssueResponse:
    """Close or reopen; the accepted solution and `edited_at` stay unchanged (FR-35)."""
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        if issue.status != status:
            issue.status = status
            issue.closed_at = _now() if status == IssueStatus.CLOSED else None
            db.flush()
        result = _detail(db, user, issue)
        db.commit()
        return result


def list_issues(
    db: Session,
    user: UserResponse,
    *,
    cursor: str | None,
    limit: int,
    tag_id: uuid.UUID | None = None,
    status: IssueStatus | None = None,
    author_id: uuid.UUID | None = None,
) -> CursorPage[IssueSummary]:
    if author_id is not None:
        scope = f"user_issues:{author_id}"
    else:
        scope = f"issues:{tag_id or ''}:{status or ''}"
    after = decode_cursor(cursor, scope)
    with _database(db):
        if author_id is not None and author_id not in get_public_users(db, [author_id]):
            raise NotFoundError("User not found.")
        rows = repository.issue_page(
            db, author_id=author_id, tag_id=tag_id, status=status, after=after, limit=limit + 1
        )
        page = rows[:limit]
        next_cursor = (
            encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
        )
        return CursorPage(items=_issues(db, user.id, page, detail=False), next_cursor=next_cursor)


# --- Solutions ----------------------------------------------------------------------------


def list_solutions(
    db: Session, user: UserResponse, issue_id: uuid.UUID, *, cursor: str | None, limit: int
) -> CursorPage[SolutionResponse]:
    scope = f"solutions:{issue_id}"
    after = decode_cursor(cursor, scope)
    with _database(db):
        _issue(db, issue_id)
        rows = repository.solution_page(db, issue_id, after=after, limit=limit + 1)
        page = rows[:limit]
        next_cursor = (
            encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
        )
        return CursorPage(items=_solutions(db, user.id, page), next_cursor=next_cursor)


def create_solution(
    db: Session, user: UserResponse, issue_id: uuid.UUID, data: SolutionCreate
) -> SolutionResponse:
    with _database(db):
        issue = _issue(db, issue_id, lock="share")
        _ensure_open(issue)
        solution = IssueSolution(issue_id=issue.id, author_id=user.id, body_md=data.body_md)
        db.add(solution)
        db.flush()
        (result,) = _solutions(db, user.id, [solution])
        db.commit()
        return result


def update_solution(
    db: Session, user: UserResponse, solution_id: uuid.UUID, data: SolutionUpdate
) -> SolutionResponse:
    with _database(db):
        issue, solution = _owned_solution(db, user, solution_id)
        _ensure_open(issue)
        if data.body_md != solution.body_md:
            solution.body_md = data.body_md
            solution.edited_at = _now()
            db.flush()
        (result,) = _solutions(db, user.id, [solution])
        db.commit()
        return result


def delete_solution(db: Session, user: UserResponse, solution_id: uuid.UUID) -> None:
    """Allowed while closed; deleting the accepted solution leaves none accepted (FR-39)."""
    with _database(db):
        _, solution = _owned_solution(db, user, solution_id)
        db.delete(solution)
        db.commit()


def accept_solution(
    db: Session, user: UserResponse, issue_id: uuid.UUID, solution_id: uuid.UUID
) -> tuple[AcceptedSolutionResponse, bool]:
    """Atomically replace the accepted solution; True when the issue had none (FR-34)."""
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        _ensure_open(issue)
        solution = repository.find_solution(db, solution_id, lock="update")
        if solution is None or solution.issue_id != issue.id:
            raise validation_error("solution_id", "Choose a proposed solution of this issue.")
        current = repository.accepted_solutions(db, [issue.id]).get(issue.id)
        if current is None or current.id != solution.id:
            repository.clear_acceptance(db, issue.id)
            solution.is_accepted = True
            solution.accepted_at = _now()
            db.flush()
        result = _accepted(db, user, issue)
        db.commit()
        return result, current is None


def clear_accepted_solution(
    db: Session, user: UserResponse, issue_id: uuid.UUID
) -> AcceptedSolutionResponse:
    """Unmark the accepted solution and keep it; a repeat is a no-op (FR-34)."""
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        _ensure_open(issue)
        repository.clear_acceptance(db, issue.id)
        result = AcceptedSolutionResponse(issue_id=issue.id, accepted_solution=None)
        db.commit()
        return result
