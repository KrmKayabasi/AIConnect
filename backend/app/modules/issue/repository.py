"""SQLAlchemy 2.x database queries for the issue module."""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import datetime
from typing import Literal

from sqlalchemy import Select, delete, func, select, tuple_, union, update
from sqlalchemy.orm import Session, aliased

from app.core.pagination import KeysetCursor

from .models import Issue, IssueReply, IssueSolution, IssueStatus, IssueTag

# "share" blocks status changes and acceptance while a solution is written;
# "update" serializes status changes, edits and acceptance on one issue.
Lock = Literal["share", "update"] | None


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).where(IssueTag.tag_id == tag_id))


def _locked(stmt, lock: Lock):
    if lock == "update":
        return stmt.with_for_update()
    if lock == "share":
        return stmt.with_for_update(read=True)
    return stmt


def find_issue(db: Session, issue_id: uuid.UUID, *, lock: Lock = None) -> Issue | None:
    stmt = select(Issue).where(Issue.id == issue_id).execution_options(populate_existing=True)
    return db.scalar(_locked(stmt, lock))


def issue_id_of_solution(db: Session, solution_id: uuid.UUID) -> uuid.UUID | None:
    return db.scalar(select(IssueSolution.issue_id).where(IssueSolution.id == solution_id))


def find_solution(
    db: Session, solution_id: uuid.UUID, issue_id: uuid.UUID, *, lock: Lock = None
) -> IssueSolution | None:
    """A solution of `issue_id` only, so a lock never reaches another issue's solution."""
    stmt = (
        select(IssueSolution)
        .where(IssueSolution.id == solution_id, IssueSolution.issue_id == issue_id)
        .execution_options(populate_existing=True)
    )
    return db.scalar(_locked(stmt, lock))


def accepted_solutions(
    db: Session, issue_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, IssueSolution]:
    if not issue_ids:
        return {}
    stmt = (
        select(IssueSolution)
        .where(IssueSolution.issue_id.in_(issue_ids), IssueSolution.is_accepted)
        .execution_options(populate_existing=True)
    )
    return {solution.issue_id: solution for solution in db.scalars(stmt)}


def issues_after(db: Session, after_id: uuid.UUID | None, limit: int) -> list[Issue]:
    """Issues in ascending id order after `after_id` (search reindex)."""
    stmt = select(Issue).order_by(Issue.id.asc()).limit(limit)
    if after_id is not None:
        stmt = stmt.where(Issue.id > after_id)
    return list(db.scalars(stmt).all())


def find_issues(db: Session, issue_ids: Sequence[uuid.UUID]) -> list[Issue]:
    """The existing issues among `issue_ids` (search results); order unspecified."""
    if not issue_ids:
        return []
    stmt = select(Issue).where(Issue.id.in_(issue_ids)).execution_options(populate_existing=True)
    return list(db.scalars(stmt).all())


def tag_ids(db: Session, issue_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, list[uuid.UUID]]:
    links: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    if issue_ids:
        rows = db.execute(
            select(IssueTag.issue_id, IssueTag.tag_id).where(IssueTag.issue_id.in_(issue_ids))
        )
        for issue_id, tag_id in rows:
            links[issue_id].append(tag_id)
    return links


def replace_tags(db: Session, issue_id: uuid.UUID, ids: Sequence[uuid.UUID]) -> None:
    db.execute(delete(IssueTag).where(IssueTag.issue_id == issue_id))
    db.add_all(IssueTag(issue_id=issue_id, tag_id=tag_id) for tag_id in ids)
    db.flush()


def _counts(db: Session, column, issue_ids: Sequence[uuid.UUID], *where) -> dict[uuid.UUID, int]:
    if not issue_ids:
        return {}
    stmt = select(column, func.count()).where(column.in_(issue_ids), *where).group_by(column)
    return {issue_id: count for issue_id, count in db.execute(stmt)}


def reply_counts(db: Session, issue_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, int]:
    """Live replies only; `[deleted]` placeholders are not counted."""
    return _counts(db, IssueReply.issue_id, issue_ids, IssueReply.deleted_at.is_(None))


def solution_counts(db: Session, issue_ids: Sequence[uuid.UUID]) -> dict[uuid.UUID, int]:
    return _counts(db, IssueSolution.issue_id, issue_ids)


def issue_page(
    db: Session,
    *,
    author_id: uuid.UUID | None,
    tag_id: uuid.UUID | None,
    status: IssueStatus | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[Issue]:
    stmt = select(Issue)
    if author_id is not None:
        stmt = stmt.where(Issue.author_id == author_id)
    if status is not None:
        stmt = stmt.where(Issue.status == status)
    if tag_id is not None:
        stmt = stmt.where(
            select(IssueTag.issue_id)
            .where(IssueTag.issue_id == Issue.id, IssueTag.tag_id == tag_id)
            .exists()
        )
    if after:
        stmt = stmt.where(tuple_(Issue.created_at, Issue.id) < (after.created_at, after.id))
    return list(db.scalars(stmt.order_by(Issue.created_at.desc(), Issue.id.desc()).limit(limit)))


def recent_interaction_tag_ids(
    db: Session,
    user_id: uuid.UUID,
    *,
    since: datetime,
) -> set[uuid.UUID]:
    """Return distinct tag IDs from issues `user_id` opened, replied to, or solved since `since`."""
    own_issues = select(Issue.id.label("issue_id")).where(
        Issue.author_id == user_id,
        Issue.created_at >= since,
    )
    replied_issues = select(IssueReply.issue_id.label("issue_id")).where(
        IssueReply.author_id == user_id,
        IssueReply.deleted_at.is_(None),
        IssueReply.created_at >= since,
    )
    solved_issues = select(IssueSolution.issue_id.label("issue_id")).where(
        IssueSolution.author_id == user_id,
        IssueSolution.created_at >= since,
    )
    interacted = union(own_issues, replied_issues, solved_issues).subquery()
    stmt = (
        select(IssueTag.tag_id)
        .distinct()
        .where(IssueTag.issue_id.in_(select(interacted.c.issue_id)))
    )
    return set(db.scalars(stmt).all())


def recommendation_candidates(
    db: Session,
    *,
    exclude_author_id: uuid.UUID,
    tag_ids: Sequence[uuid.UUID] | None,
    after: KeysetCursor | None,
    limit: int,
) -> list[Issue]:
    """Return issues not authored by `exclude_author_id`, newest first by (created_at, id).

    When `tag_ids` is provided, only issues carrying at least one of those tags are returned
    without duplicates. When `tag_ids` is None, all eligible issues are returned for the
    FR-56 newest-content fallback.
    """
    if limit <= 0 or (tag_ids is not None and not tag_ids):
        return []
    stmt = select(Issue).where(Issue.author_id != exclude_author_id)
    if tag_ids is not None:
        stmt = stmt.where(
            select(IssueTag.issue_id)
            .where(IssueTag.issue_id == Issue.id, IssueTag.tag_id.in_(tag_ids))
            .exists()
        )
    if after is not None:
        stmt = stmt.where(tuple_(Issue.created_at, Issue.id) < (after.created_at, after.id))
    return list(db.scalars(stmt.order_by(Issue.created_at.desc(), Issue.id.desc()).limit(limit)))


def solution_page(
    db: Session, issue_id: uuid.UUID, *, after: KeysetCursor | None, limit: int
) -> list[IssueSolution]:
    stmt = select(IssueSolution).where(IssueSolution.issue_id == issue_id)
    if after:
        stmt = stmt.where(
            tuple_(IssueSolution.created_at, IssueSolution.id) < (after.created_at, after.id)
        )
    order = (IssueSolution.created_at.desc(), IssueSolution.id.desc())
    return list(db.scalars(stmt.order_by(*order).limit(limit)))


def clear_acceptance(db: Session, issue_id: uuid.UUID) -> None:
    """Unset the accepted solution of an issue; the caller holds the issue row lock."""
    db.execute(
        update(IssueSolution)
        .where(IssueSolution.issue_id == issue_id, IssueSolution.is_accepted)
        .values(is_accepted=False, accepted_at=None)
        .execution_options(synchronize_session="fetch")
    )
    db.flush()


# --- Replies ------------------------------------------------------------------------------


def issue_id_of_reply(db: Session, reply_id: uuid.UUID) -> uuid.UUID | None:
    return db.scalar(select(IssueReply.issue_id).where(IssueReply.id == reply_id))


def find_reply(
    db: Session, reply_id: uuid.UUID, issue_id: uuid.UUID, *, lock: Lock = None
) -> IssueReply | None:
    """A reply of `issue_id` only, so a lock never reaches another issue's reply."""
    stmt = (
        select(IssueReply)
        .where(IssueReply.id == reply_id, IssueReply.issue_id == issue_id)
        .execution_options(populate_existing=True)
    )
    return db.scalar(_locked(stmt, lock))


def _child_count(parent_id) -> Select:
    child = aliased(IssueReply)
    return select(func.count()).select_from(child).where(child.parent_id == parent_id)


def child_count(db: Session, reply_id: uuid.UUID) -> int:
    """All direct children, placeholders included, as `reply_count` reports them."""
    return db.scalar(_child_count(reply_id))


def reply_page(
    db: Session,
    *,
    issue_id: uuid.UUID | None = None,
    parent_id: uuid.UUID | None = None,
    after: KeysetCursor | None,
    limit: int,
) -> list[tuple[IssueReply, int]]:
    """Root replies of `issue_id` newest first, or children of `parent_id` oldest first.

    Each row carries the reply's direct child count.
    """
    count = _child_count(IssueReply.id).scalar_subquery().label("reply_count")
    stmt = select(IssueReply, count)
    key = tuple_(IssueReply.created_at, IssueReply.id)
    if parent_id is None:
        stmt = stmt.where(IssueReply.issue_id == issue_id, IssueReply.parent_id.is_(None))
        if after:
            stmt = stmt.where(key < (after.created_at, after.id))
        order = (IssueReply.created_at.desc(), IssueReply.id.desc())
    else:
        stmt = stmt.where(IssueReply.parent_id == parent_id)
        if after:
            stmt = stmt.where(key > (after.created_at, after.id))
        order = (IssueReply.created_at.asc(), IssueReply.id.asc())
    rows = db.execute(stmt.order_by(*order).limit(limit))
    return [(reply, int(replies)) for reply, replies in rows]


def remove_reply(db: Session, reply: IssueReply, deleted_at: datetime) -> None:
    """Delete a leaf or turn a reply with children into a `[deleted]` placeholder (FR-38).

    The caller holds the reply's row lock, so no child can be added meanwhile.
    """
    if child_count(db, reply.id):
        reply.author_id = None
        reply.body = None
        reply.deleted_at = deleted_at
    else:
        db.delete(reply)
    db.flush()


def remove_user_replies(db: Session, user_id: uuid.UUID, deleted_at: datetime) -> None:
    """Apply FR-38 to every reply of `user_id` before the user row is deleted.

    The user's replies are locked first. A reply being added under one of them holds
    its parent's lock, so it is committed and seen here, or it waits and then finds
    its parent removed (422) or a placeholder (409), never a parent deleted under it.
    Leaves go repeatedly, so a chain of the user's own replies is removed bottom-up.
    """
    own = select(IssueReply.id).where(IssueReply.author_id == user_id)
    db.execute(own.order_by(IssueReply.id).with_for_update())
    child = aliased(IssueReply)
    has_child = select(child.id).where(child.parent_id == IssueReply.id).exists()
    while db.execute(
        delete(IssueReply).where(IssueReply.author_id == user_id, ~has_child)
    ).rowcount:
        pass
    db.execute(
        update(IssueReply)
        .where(IssueReply.author_id == user_id)
        .values(author_id=None, body=None, deleted_at=deleted_at)
    )
    db.flush()
