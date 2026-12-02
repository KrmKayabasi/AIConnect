"""HTTP route definitions for the issue module."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import CurrentUser

from . import service
from .schemas import (
    AcceptedSolutionResponse,
    AcceptedSolutionUpdate,
    IssueCreate,
    IssueReplyCreate,
    IssueReplyResponse,
    IssueReplyUpdate,
    IssueResponse,
    IssueStatus,
    IssueStatusUpdate,
    IssueSummary,
    IssueUpdate,
    SolutionCreate,
    SolutionResponse,
    SolutionUpdate,
)

router = APIRouter()


def _errors(*codes: int) -> dict[int | str, dict]:
    return {code: {"model": ErrorResponse} for code in (401, 422, 503, *codes)}


Limit = Annotated[int, Query(ge=1, le=50)]
_READ = _errors(404)
_WRITE = _errors(403, 404, 409)


@router.post("/issues", status_code=201, responses=_errors(), summary="Open an issue (FR-30)")
def create_issue(data: IssueCreate, user: CurrentUser, db: DbSession) -> IssueResponse:
    return service.create_issue(db, user, data)


@router.get("/issues", responses=_errors(), summary="List issues newest first (FR-40)")
def list_issues(
    user: CurrentUser,
    db: DbSession,
    tag_id: uuid.UUID | None = None,
    status: IssueStatus | None = None,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[IssueSummary]:
    return service.list_issues(db, user, tag_id=tag_id, status=status, cursor=cursor, limit=limit)


@router.get("/issues/{issue_id}", responses=_READ, summary="Show an issue (FR-31)")
def get_issue(issue_id: uuid.UUID, user: CurrentUser, db: DbSession) -> IssueResponse:
    return service.get_issue(db, user, issue_id)


@router.patch("/issues/{issue_id}", responses=_WRITE, summary="Edit an open issue (FR-36)")
def update_issue(
    issue_id: uuid.UUID, data: IssueUpdate, user: CurrentUser, db: DbSession
) -> IssueResponse:
    return service.update_issue(db, user, issue_id, data)


@router.delete(
    "/issues/{issue_id}",
    status_code=204,
    responses=_errors(403, 404),
    summary="Delete an issue with its replies and solutions (FR-37)",
)
def delete_issue(issue_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    service.delete_issue(db, user, issue_id)
    return Response(status_code=204)


@router.put(
    "/issues/{issue_id}/status",
    responses=_errors(403, 404),
    summary="Close or reopen an issue (FR-35)",
)
def set_issue_status(
    issue_id: uuid.UUID, data: IssueStatusUpdate, user: CurrentUser, db: DbSession
) -> IssueResponse:
    return service.set_status(db, user, issue_id, data.status)


@router.get(
    "/users/{user_id}/issues", responses=_READ, summary="List a member's issues (FR-05, FR-31)"
)
def user_issues(
    user_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[IssueSummary]:
    return service.list_issues(db, user, author_id=user_id, cursor=cursor, limit=limit)


@router.get(
    "/issues/{issue_id}/replies",
    responses=_READ,
    summary="List an issue's root replies newest first (FR-31, FR-32)",
)
def list_replies(
    issue_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[IssueReplyResponse]:
    return service.list_replies(db, user, issue_id, cursor=cursor, limit=limit)


@router.post(
    "/issues/{issue_id}/replies",
    status_code=201,
    responses=_errors(404, 409),
    summary="Reply to an open issue or to one of its replies (FR-32)",
)
def create_reply(
    issue_id: uuid.UUID, data: IssueReplyCreate, user: CurrentUser, db: DbSession
) -> IssueReplyResponse:
    return service.create_reply(db, user, issue_id, data)


@router.get(
    "/issue-replies/{reply_id}/replies",
    responses=_READ,
    summary="List a reply's replies oldest first (FR-32, FR-38)",
)
def list_child_replies(
    reply_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[IssueReplyResponse]:
    return service.list_child_replies(db, user, reply_id, cursor=cursor, limit=limit)


@router.patch(
    "/issue-replies/{reply_id}",
    responses=_WRITE,
    summary="Edit a reply of an open issue (FR-36)",
)
def update_reply(
    reply_id: uuid.UUID, data: IssueReplyUpdate, user: CurrentUser, db: DbSession
) -> IssueReplyResponse:
    return service.update_reply(db, user, reply_id, data)


@router.delete(
    "/issue-replies/{reply_id}",
    status_code=204,
    responses=_errors(403, 404, 409),
    summary="Delete a reply, or leave [deleted] if it has replies (FR-38)",
)
def delete_reply(reply_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    service.delete_reply(db, user, reply_id)
    return Response(status_code=204)


@router.get(
    "/issues/{issue_id}/solutions",
    responses=_READ,
    summary="List proposed solutions newest first (FR-31, FR-33)",
)
def list_solutions(
    issue_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[SolutionResponse]:
    return service.list_solutions(db, user, issue_id, cursor=cursor, limit=limit)


@router.post(
    "/issues/{issue_id}/solutions",
    status_code=201,
    responses=_errors(404, 409),
    summary="Propose a solution to an open issue (FR-33)",
)
def create_solution(
    issue_id: uuid.UUID, data: SolutionCreate, user: CurrentUser, db: DbSession
) -> SolutionResponse:
    return service.create_solution(db, user, issue_id, data)


@router.patch(
    "/issue-solutions/{solution_id}",
    responses=_WRITE,
    summary="Edit a solution of an open issue (FR-36)",
)
def update_solution(
    solution_id: uuid.UUID, data: SolutionUpdate, user: CurrentUser, db: DbSession
) -> SolutionResponse:
    return service.update_solution(db, user, solution_id, data)


@router.delete(
    "/issue-solutions/{solution_id}",
    status_code=204,
    responses=_errors(403, 404),
    summary="Delete a solution (FR-39)",
)
def delete_solution(solution_id: uuid.UUID, user: CurrentUser, db: DbSession) -> Response:
    service.delete_solution(db, user, solution_id)
    return Response(status_code=204)


@router.put(
    "/issues/{issue_id}/accepted-solution",
    status_code=201,
    responses={200: {"model": AcceptedSolutionResponse}, **_WRITE},
    summary="Accept a solution; 201 first, 200 replacement or repeat (FR-34)",
)
def accept_solution(
    issue_id: uuid.UUID,
    data: AcceptedSolutionUpdate,
    user: CurrentUser,
    db: DbSession,
    response: Response,
) -> AcceptedSolutionResponse:
    result, created = service.accept_solution(db, user, issue_id, data.solution_id)
    response.status_code = 201 if created else 200
    return result


@router.delete(
    "/issues/{issue_id}/accepted-solution",
    responses=_WRITE,
    summary="Clear the accepted solution (FR-34)",
)
def clear_accepted_solution(
    issue_id: uuid.UUID, user: CurrentUser, db: DbSession
) -> AcceptedSolutionResponse:
    return service.clear_accepted_solution(db, user, issue_id)
