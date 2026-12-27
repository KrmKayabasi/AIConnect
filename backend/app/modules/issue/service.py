"""Business rules and transaction boundaries for the issue module (FR-30 – FR-40).

Every write locks the issue row before it touches a solution or a reply. Status
changes, edits, new solutions, new replies and acceptance on one issue are
therefore serialized, and all of them take the locks in the same order: the issue,
then the parent reply or the reply being changed.
"""

import uuid
from collections.abc import Iterable, Iterator, Sequence
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ServiceUnavailableError, validation_error
from app.core.markdown import markdown_to_text, media_image_ids
from app.core.outbox import record_event
from app.core.pagination import (
    CursorPage,
    KeysetCursor,
    decode_cursor,
    encode_cursor,
    iterate_by_id,
)
from app.modules.account import ensure_author
from app.modules.account.schemas import UserResponse
from app.modules.account.service import get_public_users
from app.modules.article import service as taxonomy
from app.modules.post import (
    MediaNotUsable,
    attach_document_media,
    build_user_summaries,
    document_media,
    document_media_keys,
)
from app.modules.post.schemas import MediaResponse
from app.modules.post.service import delete_media_objects

from . import repository
from .models import Issue, IssueReply, IssueSolution, IssueStatus
from .repository import Lock
from .schemas import (
    AcceptedSolutionResponse,
    IssueCreate,
    IssueReplyCreate,
    IssueReplyResponse,
    IssueReplyUpdate,
    IssueResponse,
    IssueSearchDocument,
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


def _replies(
    db: Session, viewer_id: uuid.UUID, rows: Sequence[tuple[IssueReply, int]]
) -> list[IssueReplyResponse]:
    """Placeholders have no author; a live reply always has one (`live_has_author`)."""
    authors = build_user_summaries(
        db, viewer_id, [reply.author_id for reply, _ in rows if reply.author_id]
    )
    return [
        IssueReplyResponse(
            id=reply.id,
            parent_id=reply.parent_id,
            author=authors.get(reply.author_id) if reply.author_id else None,
            body=reply.body,
            created_at=reply.created_at,
            edited_at=reply.edited_at,
            deleted_at=reply.deleted_at,
            reply_count=replies,
        )
        for reply, replies in rows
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
    images: dict[uuid.UUID, list[MediaResponse]] = {}
    if detail:
        images = document_media(db, "issue", ids)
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
                    **fields,
                    body_md=issue.body_md,
                    media=images.get(issue.id, []),
                    accepted_solution=accepted.get(issue.id),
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
    solution = repository.find_solution(db, solution_id, issue.id, lock="update") if issue else None
    if solution is None:
        raise NotFoundError("Solution not found.")
    ensure_author(solution.author_id, user)
    return issue, solution


def _owned_reply(db: Session, user: UserResponse, reply_id: uuid.UUID) -> tuple[Issue, IssueReply]:
    """Lock the parent issue (share) and then the reply; 404 → 409 placeholder → 403."""
    issue_id = repository.issue_id_of_reply(db, reply_id)
    issue = repository.find_issue(db, issue_id, lock="share") if issue_id else None
    reply = repository.find_reply(db, reply_id, issue.id, lock="update") if issue else None
    if reply is None:
        raise NotFoundError("Reply not found.")
    if reply.deleted_at is not None:
        raise ConflictError("This reply is deleted.")
    ensure_author(reply.author_id, user)
    return issue, reply


# --- Issues -------------------------------------------------------------------------------


def _use_images(db: Session, issue: Issue) -> list[str]:
    """Attach the uploads shown in the body; returns object keys to delete after the commit."""
    media_ids = media_image_ids(issue.body_md)
    limit = get_settings().ISSUE_MAX_IMAGES
    try:
        if len(media_ids) > limit:
            raise MediaNotUsable(f"An issue can have at most {limit} uploaded images.")
        return attach_document_media(
            db, "issue", issue.id, owner_id=issue.author_id, media_ids=media_ids
        )
    except MediaNotUsable as exc:
        db.rollback()  # the issue row is already flushed
        raise validation_error("body_md", str(exc)) from None


def create_issue(db: Session, user: UserResponse, data: IssueCreate) -> IssueResponse:
    with _database(db):
        taxonomy.validate_tag_ids(db, data.tag_ids)
        issue = Issue(
            author_id=user.id, title=data.title, body_md=data.body_md, status=IssueStatus.OPEN
        )
        db.add(issue)
        db.flush()
        repository.replace_tags(db, issue.id, data.tag_ids)
        _use_images(db, issue)
        record_event(db, event_type="issue.created", entity_type="issue", entity_id=issue.id)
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
        unused_keys: list[str] = []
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
        if data.body_md is not None and changed:
            unused_keys = _use_images(db, issue)
        if changed:
            issue.edited_at = _now()
            record_event(db, event_type="issue.updated", entity_type="issue", entity_id=issue.id)
        db.flush()
        result = _detail(db, user, issue)
        db.commit()
    delete_media_objects(unused_keys, context=f"editing issue {issue_id}")
    return result


def delete_issue(db: Session, user: UserResponse, issue_id: uuid.UUID) -> None:
    """Allowed while closed; the database cascades tags, replies and solutions (FR-37)."""
    with _database(db):
        issue = _issue(db, issue_id, lock="update")
        ensure_author(issue.author_id, user)
        deleted_id = issue.id
        object_keys = document_media_keys(db, "issue", deleted_id)
        db.delete(issue)
        record_event(db, event_type="issue.deleted", entity_type="issue", entity_id=deleted_id)
        db.commit()
    delete_media_objects(object_keys, context=f"deleting issue {issue_id}")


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
            record_event(
                db,
                event_type="issue.status_changed",
                entity_type="issue",
                entity_id=issue.id,
            )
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
        solution = repository.find_solution(db, solution_id, issue.id, lock="update")
        if solution is None:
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


# --- Replies (FR-32, FR-36, FR-38) --------------------------------------------------------


def _reply_page(
    db: Session,
    viewer: UserResponse,
    scope: str,
    cursor: str | None,
    limit: int,
    **where: uuid.UUID,
) -> CursorPage[IssueReplyResponse]:
    after = decode_cursor(cursor, scope)
    rows = repository.reply_page(db, after=after, limit=limit + 1, **where)
    page = rows[:limit]
    last = page[-1][0] if page else None
    next_cursor = encode_cursor(scope, last.created_at, last.id) if len(rows) > limit else None
    return CursorPage(items=_replies(db, viewer.id, page), next_cursor=next_cursor)


def list_replies(
    db: Session, user: UserResponse, issue_id: uuid.UUID, *, cursor: str | None, limit: int
) -> CursorPage[IssueReplyResponse]:
    """Root replies, newest first by `(created_at, id)`."""
    with _database(db):
        _issue(db, issue_id)
        return _reply_page(db, user, f"issue_replies:{issue_id}", cursor, limit, issue_id=issue_id)


def list_child_replies(
    db: Session, user: UserResponse, reply_id: uuid.UUID, *, cursor: str | None, limit: int
) -> CursorPage[IssueReplyResponse]:
    """Direct children of a reply, oldest first; the cursor moves forward (FR-32)."""
    with _database(db):
        if repository.issue_id_of_reply(db, reply_id) is None:
            raise NotFoundError("Reply not found.")
        scope = f"issue_reply_children:{reply_id}"
        return _reply_page(db, user, scope, cursor, limit, parent_id=reply_id)


def create_reply(
    db: Session, user: UserResponse, issue_id: uuid.UUID, data: IssueReplyCreate
) -> IssueReplyResponse:
    """The parent's row lock keeps its deletion from deciding without this reply."""
    with _database(db):
        issue = _issue(db, issue_id, lock="share")
        _ensure_open(issue)
        if data.parent_id is not None:
            parent = repository.find_reply(db, data.parent_id, issue.id, lock="update")
            if parent is None:
                raise validation_error("parent_id", "Choose a reply of this issue.")
            if parent.deleted_at is not None:
                raise ConflictError("Cannot reply to a deleted reply.")
        reply = IssueReply(
            issue_id=issue.id, author_id=user.id, parent_id=data.parent_id, body=data.body
        )
        db.add(reply)
        db.flush()
        (result,) = _replies(db, user.id, [(reply, 0)])
        db.commit()
        return result


def update_reply(
    db: Session, user: UserResponse, reply_id: uuid.UUID, data: IssueReplyUpdate
) -> IssueReplyResponse:
    """`edited_at` changes only when the normalized text does (FR-36)."""
    with _database(db):
        issue, reply = _owned_reply(db, user, reply_id)
        _ensure_open(issue)
        if data.body != reply.body:
            reply.body = data.body
            reply.edited_at = _now()
            db.flush()
        (result,) = _replies(db, user.id, [(reply, repository.child_count(db, reply.id))])
        db.commit()
        return result


def delete_reply(db: Session, user: UserResponse, reply_id: uuid.UUID) -> None:
    """Allowed while closed; a reply with children becomes `[deleted]` (FR-38)."""
    with _database(db):
        _, reply = _owned_reply(db, user, reply_id)
        repository.remove_reply(db, reply, _now())
        db.commit()


def delete_user_replies(db: Session, user_id: uuid.UUID) -> None:
    """Remove or anonymize a member's replies for account deletion; never commits.

    The caller deletes the user row in the same transaction. Issues and solutions of
    the user go with the database cascade.
    """
    repository.remove_user_replies(db, user_id, _now())


# --- Recommendations (WBS-9.3a, FR-54, FR-56) ---------------------------------------------


def recent_interaction_tag_ids(
    db: Session,
    user_id: uuid.UUID,
    *,
    since: datetime,
) -> set[uuid.UUID]:
    """Return distinct tag IDs from issues `user_id` opened, replied to, or solved since `since`."""
    try:
        return repository.recent_interaction_tag_ids(db, user_id, since=since)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Issue service is unavailable. Try again later.") from None


def recommend_candidates(
    db: Session,
    *,
    viewer_id: uuid.UUID,
    exclude_author_id: uuid.UUID,
    tag_ids: Iterable[uuid.UUID] | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[IssueSummary]:
    """Return newest issue candidates before `after` for recommendation merging."""
    unique_tags = list(dict.fromkeys(tag_ids)) if tag_ids is not None else None
    try:
        rows = repository.recommendation_candidates(
            db,
            exclude_author_id=exclude_author_id,
            tag_ids=unique_tags,
            after=after,
            limit=limit,
        )
        if not rows:
            return []
        return _issues(db, viewer_id, rows, detail=False)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Issue service is unavailable. Try again later.") from None


# --- Search documents (WBS-9.1) ----------------------------------------------


def _search_documents(db: Session, issues: Sequence[Issue]) -> list[IssueSearchDocument]:
    links = repository.tag_ids(db, [issue.id for issue in issues])
    return [
        IssueSearchDocument(
            id=issue.id,
            author_id=issue.author_id,
            tag_ids=sorted(links.get(issue.id, [])),
            title=issue.title,
            body=markdown_to_text(issue.body_md),
            status=issue.status,
            created_at=issue.created_at,
        )
        for issue in issues
    ]


def get_search_document(db: Session, issue_id: uuid.UUID) -> IssueSearchDocument | None:
    """The search document of an issue, open or closed; None when it is missing.

    Database errors reach the caller unchanged, so the search indexer can retry them.
    """
    issue = repository.find_issue(db, issue_id)
    return None if issue is None else _search_documents(db, [issue])[0]


def get_search_documents(
    db: Session, issue_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, IssueSearchDocument]:
    """Search documents of the existing issues among `issue_ids` in two queries.

    A missing issue is left out of the map. Database errors reach the caller.
    """
    issues = repository.find_issues(db, list(dict.fromkeys(issue_ids)))
    return {document.id: document for document in _search_documents(db, issues)}


def iter_search_documents(db: Session, *, batch_size: int = 500) -> Iterator[IssueSearchDocument]:
    """Every issue as a search document, read in id-ordered batches (reindex)."""
    yield from iterate_by_id(
        lambda after, limit: _search_documents(db, repository.issues_after(db, after, limit)),
        id_of=lambda document: document.id,
        batch_size=batch_size,
    )
