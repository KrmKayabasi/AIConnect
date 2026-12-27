"""Business rules and transaction boundaries for the community module (WBS-8.1).

Two kinds of role never mix here. The platform role (`UserResponse.role`) lets a
platform administrator review requests, edit a community (FR-49) and archive it (FR-50).
The community role (`community_memberships.role`) lets a community admin manage the
members of that one community (FR-83, FR-84). Every approved community keeps at least
one community admin (FR-86); the writes that could break the rule lock the community row
first, so two of them cannot both see "another admin remains".
"""

import re
import unicodedata
import uuid
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import TypeVar

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import (
    AppException,
    ConflictError,
    FieldError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
    validation_error,
)
from app.core.outbox import record_event
from app.core.pagination import CursorPage, Page, decode_cursor, encode_cursor, iterate_by_id
from app.modules.account.schemas import UserResponse
from app.modules.post import MediaNotUsable, community_cover_urls, set_community_cover
from app.modules.post import service as post_service

from . import repository, schemas
from .models import Community, CommunityMembership, CommunityRole, CommunityStatus

_T = TypeVar("_T")

_UNAVAILABLE = "Community service is unavailable. Try again later."
_NAME_INDEX = "ix_communities_name_lower_active"
_SLUG_INDEX = "ix_communities_slug_active"
_FOREIGN_KEY_VIOLATION = "23503"
_SLUG_MAX_BASE = 80
_SLUG_ATTEMPTS = 5


# --- Errors and transactions -------------------------------------------------------------


def _name_conflict() -> ConflictError:
    return ConflictError(
        "A pending or approved community already uses this name.",
        errors=[FieldError(field="name", message="This community name is already taken.")],
    )


def _requester_gone() -> ConflictError:
    return ConflictError(
        "The requester's account no longer exists, so the request cannot be approved."
    )


def _slug_conflict() -> ConflictError:
    return ConflictError("Another community took the same address at the same time. Try again.")


def _community_not_found() -> NotFoundError:
    return NotFoundError("Community not found.")


def _constraint_name(exc: IntegrityError) -> str | None:
    return getattr(getattr(exc.orig, "diag", None), "constraint_name", None)


def _integrity_error(exc: IntegrityError, missing_user: AppException) -> AppException:
    constraint = _constraint_name(exc)
    if constraint == _NAME_INDEX:
        # A parallel request with the same name won the unique index (FR-41).
        return _name_conflict()
    if constraint == _SLUG_INDEX:
        return _slug_conflict()
    if getattr(exc.orig, "pgcode", None) == _FOREIGN_KEY_VIOLATION:
        return missing_user
    return ServiceUnavailableError(_UNAVAILABLE)


@contextmanager
def _transaction(db: Session, *, missing_user: AppException | None = None) -> Iterator[None]:
    """Turn database errors into the shared envelope.

    Business errors are raised before any change is made; `get_db` rolls the request back
    and releases its row locks, as in the other modules.
    """
    try:
        yield
    except IntegrityError as exc:
        db.rollback()
        raise _integrity_error(exc, missing_user or NotFoundError("User not found.")) from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError(_UNAVAILABLE) from None


@contextmanager
def _reading() -> Iterator[None]:
    """Reads never roll back: public helpers run inside their caller's transaction."""
    try:
        yield
    except SQLAlchemyError:
        raise ServiceUnavailableError(_UNAVAILABLE) from None


def _check_limit(limit: int) -> None:
    if not 1 <= limit <= 50:
        raise validation_error("limit", "Limit must be between 1 and 50.")


# --- Public API for other modules ---------------------------------------------------------


def get_member_role(
    db: Session, community_id: uuid.UUID, user_id: uuid.UUID
) -> schemas.CommunityRoleValue | None:
    """The user's community role, or None when they have not joined."""
    with _reading():
        membership = repository.get_membership(db, community_id, user_id)
    return membership.role.value if membership else None


def ensure_member(
    db: Session, community_id: uuid.UUID, user_id: uuid.UUID
) -> schemas.CommunityRoleValue:
    """Require membership (FR-48); the platform role grants nothing. Returns the role."""
    role = get_member_role(db, community_id, user_id)
    if role is None:
        raise ForbiddenError("Only members of this community may do this.")
    return role


def ensure_community_admin(db: Session, community_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """Require community admin of this community; a platform admin does not qualify."""
    if get_member_role(db, community_id, user_id) != CommunityRole.ADMIN.value:
        raise ForbiddenError("Only a community admin of this community may do this.")


def handle_user_deletion(db: Session, user_id: uuid.UUID) -> None:
    """Keep a community admin in every approved community the user administers (FR-86).

    Account deletion calls this in its transaction, before it deletes the user row. Where
    the user is the last community admin, the longest-standing remaining member becomes
    community admin; with no member left, the community is archived. Never commits, and
    database errors reach the caller unchanged so that its transaction rolls back.
    """
    for community in repository.lock_administered_approved(db, user_id):
        if repository.count_admins(db, community.id) > 1:
            continue
        successor = repository.earliest_other_member(db, community.id, user_id)
        if successor is not None:
            successor.role = CommunityRole.ADMIN
        else:
            community.status = CommunityStatus.ARCHIVED
            community.archived_at = datetime.now(UTC)
            record_event(
                db,
                event_type="community.archived",
                entity_type="community",
                entity_id=community.id,
            )
    db.flush()


def count_approved(db: Session) -> int:
    """Number of approved communities (public sign-in page figures)."""
    with _reading():
        return repository.count_approved(db)


def is_available(db: Session, community_id: uuid.UUID) -> bool:
    """True for approved communities; pending, rejected, archived and missing are not."""
    with _reading():
        community = repository.get_community(db, community_id)
    return community is not None and community.status == CommunityStatus.APPROVED


def approved_names(db: Session, community_ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Names of the approved communities among `community_ids` (post cards)."""
    with _reading():
        communities = repository.approved_by_ids(db, list(dict.fromkeys(community_ids)))
    return {community.id: community.name for community in communities}


# --- Search documents (WBS-9.1) ----------------------------------------------------------


def _search_document(community: Community) -> schemas.CommunitySearchDocument:
    return schemas.CommunitySearchDocument(
        id=community.id,
        name=community.name,
        slug=community.slug,
        description=community.description,
        created_at=community.created_at,
    )


def get_search_document(
    db: Session, community_id: uuid.UUID
) -> schemas.CommunitySearchDocument | None:
    """The search document of an approved community; None for any other status or none.

    Pending, rejected and archived communities are never searchable. Database errors reach
    the caller unchanged, so the search indexer can retry them.
    """
    community = repository.get_community(db, community_id)
    if community is None or community.status != CommunityStatus.APPROVED:
        return None
    return _search_document(community)


def get_search_documents(
    db: Session, community_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, schemas.CommunitySearchDocument]:
    """Search documents of the approved communities among `community_ids` (search results).

    Pending, rejected, archived and missing communities are left out of the map.
    Database errors reach the caller.
    """
    communities = repository.approved_by_ids(db, list(dict.fromkeys(community_ids)))
    return {community.id: _search_document(community) for community in communities}


def iter_search_documents(
    db: Session, *, batch_size: int = 500
) -> Iterator[schemas.CommunitySearchDocument]:
    """Every approved community as a search document, in id-ordered batches (reindex)."""
    for community in iterate_by_id(
        lambda after, limit: repository.approved_after(db, after, limit),
        id_of=lambda row: row.id,
        batch_size=batch_size,
    ):
        yield _search_document(community)


# --- Helpers ------------------------------------------------------------------------------


def _ensure_platform_admin(user: UserResponse) -> None:
    if user.role != "admin":
        raise ForbiddenError("A platform administrator is required.")


def _slugify(name: str) -> str:
    ascii_name = (
        unicodedata.normalize("NFKD", name.replace("ı", "i").replace("İ", "I"))
        .encode("ascii", "ignore")
        .decode()
    )
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")
    return slug[:_SLUG_MAX_BASE].strip("-") or "community"


def _suffixed_slug(name: str) -> str:
    return f"{_slugify(name)}-{uuid.uuid4().hex[:6]}"


def _unique_slug(db: Session, name: str, *, exclude_id: uuid.UUID | None = None) -> str:
    """The name's slug, with a short suffix when another active community holds it."""
    candidate = _slugify(name)
    for _ in range(_SLUG_ATTEMPTS):
        if not repository.slug_taken(db, candidate, exclude_id=exclude_id):
            return candidate
        candidate = _suffixed_slug(name)
    return candidate


def _write_with_unique_slug(
    db: Session,
    name: str,
    write: Callable[[str], _T],
    *,
    exclude_id: uuid.UUID | None = None,
) -> _T:
    """Run `write(slug)` in a savepoint until the slug index accepts the slug.

    The check in `_unique_slug` can lose a race: a parallel request whose different name
    has the same slug ("AI Lab" and "AI-Lab") may insert first. Only the savepoint is
    rolled back, and the write is retried with a suffixed slug. A clash on the name index
    is not retried; it stays a name conflict.
    """
    slug = _unique_slug(db, name, exclude_id=exclude_id)
    for _ in range(_SLUG_ATTEMPTS):
        try:
            with db.begin_nested():
                result = write(slug)
                db.flush()
            return result
        except IntegrityError as exc:
            if _constraint_name(exc) != _SLUG_INDEX:
                raise
            slug = _suffixed_slug(name)
    raise _slug_conflict()


def _approved_community(db: Session, community_id: uuid.UUID, *, lock: bool = False) -> Community:
    community = repository.get_community(db, community_id, lock=lock)
    if community is None or community.status != CommunityStatus.APPROVED:
        raise _community_not_found()
    return community


def _require_community_admin(db: Session, community_id: uuid.UUID, user_id: uuid.UUID) -> None:
    membership = repository.get_membership(db, community_id, user_id)
    if membership is None or membership.role != CommunityRole.ADMIN:
        raise ForbiddenError("Only a community admin of this community may do this.")


def _target_membership(
    db: Session, community_id: uuid.UUID, user_id: uuid.UUID
) -> CommunityMembership:
    membership = repository.get_membership(db, community_id, user_id)
    if membership is None:
        raise NotFoundError("Member not found.")
    return membership


def _is_last_admin(db: Session, membership: CommunityMembership) -> bool:
    return (
        membership.role == CommunityRole.ADMIN
        and repository.count_admins(db, membership.community_id) <= 1
    )


def _membership_response(membership: CommunityMembership) -> schemas.MembershipResponse:
    return schemas.MembershipResponse(
        community_id=membership.community_id,
        user_id=membership.user_id,
        role=membership.role.value,
        joined_at=membership.created_at,
    )


def _community_responses(
    db: Session, communities: list[Community], viewer_id: uuid.UUID
) -> list[schemas.CommunityResponse]:
    ids = [community.id for community in communities]
    with _reading():
        counts = repository.member_counts(db, ids)
        roles = repository.roles_of(db, ids, viewer_id)
        covers = community_cover_urls(db, ids)
    return [
        schemas.CommunityResponse(
            id=community.id,
            name=community.name,
            slug=community.slug,
            description=community.description,
            cover_image_url=covers.get(community.id),
            status=community.status.value,
            member_count=counts.get(community.id, 0),
            joined_by_me=community.id in roles,
            my_role=roles[community.id].value if community.id in roles else None,
            created_at=community.created_at,
        )
        for community in communities
    ]


def _community_response(
    db: Session, community: Community, viewer_id: uuid.UUID
) -> schemas.CommunityResponse:
    return _community_responses(db, [community], viewer_id)[0]


def _request_responses(
    db: Session, communities: list[Community], viewer_id: uuid.UUID
) -> list[schemas.CommunityRequestResponse]:
    user_ids: Iterable[uuid.UUID] = (
        user_id
        for community in communities
        for user_id in (community.requested_by, community.reviewed_by)
        if user_id is not None
    )
    users = post_service.build_user_summaries(db, viewer_id, user_ids)
    return [
        schemas.CommunityRequestResponse(
            id=community.id,
            name=community.name,
            slug=community.slug,
            description=community.description,
            status=community.status.value,
            requester=users.get(community.requested_by) if community.requested_by else None,
            reviewer=users.get(community.reviewed_by) if community.reviewed_by else None,
            reviewed_at=community.reviewed_at,
            rejection_reason=community.rejection_reason,
            created_at=community.created_at,
        )
        for community in communities
    ]


def _request_response(
    db: Session, community: Community, viewer_id: uuid.UUID
) -> schemas.CommunityRequestResponse:
    return _request_responses(db, [community], viewer_id)[0]


# --- Community requests and review (FR-41 - FR-44) ----------------------------------------


def create_request(
    db: Session, *, user: UserResponse, data: schemas.CommunityRequestCreate
) -> schemas.CommunityRequestResponse:
    """Store a pending request; its name is reserved until it is rejected (FR-41)."""
    with _transaction(db):
        if repository.name_taken(db, data.name):
            raise _name_conflict()
        community = _write_with_unique_slug(
            db,
            data.name,
            lambda slug: repository.create_request(
                db,
                name=data.name,
                slug=slug,
                description=data.description,
                requested_by=user.id,
            ),
        )
        db.commit()
    return _request_response(db, community, user.id)


def list_my_requests(
    db: Session, *, user: UserResponse, cursor: str | None, limit: int
) -> CursorPage[schemas.CommunityRequestResponse]:
    """The caller's requests in every state, newest first (FR-42)."""
    _check_limit(limit)
    scope = f"community_requests:{user.id}"
    marker = decode_cursor(cursor, scope)
    with _reading():
        rows = repository.list_user_requests(db, user.id, marker, limit)
    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    return CursorPage(items=_request_responses(db, page, user.id), next_cursor=next_cursor)


def get_request(
    db: Session, *, user: UserResponse, request_id: uuid.UUID
) -> schemas.CommunityRequestResponse:
    """Visible to its requester and platform administrators only; others get 404 (FR-42)."""
    with _reading():
        community = repository.get_community(db, request_id)
    if community is None or (community.requested_by != user.id and user.role != "admin"):
        raise NotFoundError("Community request not found.")
    return _request_response(db, community, user.id)


def list_requests(
    db: Session,
    *,
    user: UserResponse,
    status: schemas.CommunityStatusValue | None,
    page: int,
    size: int,
) -> Page[schemas.CommunityRequestResponse]:
    """The platform administrators' review queue, oldest first (FR-43)."""
    if page < 1:
        raise validation_error("page", "Page must be 1 or more.")
    if not 1 <= size <= 50:
        raise validation_error("size", "Size must be between 1 and 50.")
    with _reading():
        rows, total = repository.list_requests_page(
            db,
            CommunityStatus(status) if status else None,
            (page - 1) * size,
            size,
        )
    return Page(
        items=_request_responses(db, rows, user.id),
        total=total,
        page=page,
        size=size,
    )


def review_request(
    db: Session,
    *,
    user: UserResponse,
    request_id: uuid.UUID,
    data: schemas.CommunityReview,
) -> schemas.CommunityRequestResponse:
    """Approve or reject a pending request (FR-43, FR-44).

    Approval makes the requester the first member and community admin in the same
    transaction; a deleted requester makes approval a conflict, never a membership for
    somebody else.
    """
    with _transaction(db, missing_user=_requester_gone()):
        community = repository.get_community(db, request_id, lock=True)
        if community is None:
            raise NotFoundError("Community request not found.")
        _ensure_platform_admin(user)
        if community.status != CommunityStatus.PENDING:
            raise ConflictError("Only a pending request can be reviewed.")

        if data.status == "rejected":
            if data.rejection_reason is None:
                raise validation_error("rejection_reason", "A rejection needs a reason.")
            community.status = CommunityStatus.REJECTED
            community.rejection_reason = data.rejection_reason
        else:
            if data.rejection_reason is not None:
                raise validation_error("rejection_reason", "Only a rejection can carry a reason.")
            if community.requested_by is None:
                raise _requester_gone()
            community.status = CommunityStatus.APPROVED
        community.reviewed_by = user.id
        community.reviewed_at = datetime.now(UTC)
        db.flush()
        if community.status == CommunityStatus.APPROVED and community.requested_by:
            repository.add_membership(db, community.id, community.requested_by, CommunityRole.ADMIN)
            record_event(
                db,
                event_type="community.approved",
                entity_type="community",
                entity_id=community.id,
            )
        db.commit()
    return _request_response(db, community, user.id)


# --- Directory, detail, edit and archive (FR-45, FR-46, FR-49, FR-50) ---------------------


def list_communities(
    db: Session, *, user: UserResponse, cursor: str | None, limit: int
) -> CursorPage[schemas.CommunityResponse]:
    """Approved communities only, newest first (FR-45, FR-50)."""
    _check_limit(limit)
    scope = "communities"
    marker = decode_cursor(cursor, scope)
    with _reading():
        rows = repository.list_approved(db, marker, limit)
    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    return CursorPage(items=_community_responses(db, page, user.id), next_cursor=next_cursor)


def get_community(
    db: Session, *, user: UserResponse, community_id: uuid.UUID
) -> schemas.CommunityResponse:
    """Any signed-in member reads an approved community; other states are 404 (FR-46)."""
    with _reading():
        community = _approved_community(db, community_id)
    return _community_response(db, community, user.id)


def update_community(
    db: Session,
    *,
    user: UserResponse,
    community_id: uuid.UUID,
    data: schemas.CommunityUpdate,
) -> schemas.CommunityResponse:
    """A community admin of this community or a platform administrator edits it (FR-49)."""
    unused_keys: list[str] = []
    with _transaction(db):
        community = _approved_community(db, community_id, lock=True)
        if user.role != "admin":
            _require_community_admin(db, community.id, user.id)
        rename = "name" in data.model_fields_set and data.name != community.name
        if rename and repository.name_taken(db, data.name, exclude_id=community.id):
            raise _name_conflict()
        if "cover_media_id" in data.model_fields_set:
            try:
                unused_keys = set_community_cover(
                    db, owner_id=user.id, community_id=community.id, media_id=data.cover_media_id
                )
            except MediaNotUsable as exc:
                raise validation_error("cover_media_id", str(exc)) from None

        def write(slug: str | None) -> None:
            # A rolled-back savepoint expires the row, so every change is applied again.
            if rename:
                community.name = data.name
            if slug is not None:
                community.slug = slug
            if "description" in data.model_fields_set:
                community.description = data.description

        # A change of case or punctuation keeps the slug; a new name gets a new one.
        if rename and _slugify(data.name) != _slugify(community.name):
            _write_with_unique_slug(db, data.name, write, exclude_id=community.id)
        else:
            write(None)
            db.flush()
        record_event(
            db,
            event_type="community.updated",
            entity_type="community",
            entity_id=community.id,
        )
        db.commit()
    post_service.delete_media_objects(unused_keys, context=f"editing community {community_id}")
    return _community_response(db, community, user.id)


def archive_community(
    db: Session,
    *,
    user: UserResponse,
    community_id: uuid.UUID,
    data: schemas.CommunityArchive,
) -> schemas.CommunityResponse:
    """Hide an approved community and its posts, keeping the rows (FR-50)."""
    with _transaction(db):
        community = repository.get_community(db, community_id, lock=True)
        if community is None:
            raise _community_not_found()
        _ensure_platform_admin(user)
        if community.status == CommunityStatus.APPROVED:
            community.status = CommunityStatus(data.status)
            community.archived_at = datetime.now(UTC)
            record_event(
                db,
                event_type="community.archived",
                entity_type="community",
                entity_id=community.id,
            )
            db.flush()
            post_service.schedule_community_feed_refresh(db, community.id)
        elif community.status != CommunityStatus.ARCHIVED:
            raise ConflictError("Only an approved community can be archived.")
        db.commit()
    return _community_response(db, community, user.id)


# --- Membership (FR-47, FR-83, FR-84, FR-86) -----------------------------------------------


def join_community(
    db: Session, *, user: UserResponse, community_id: uuid.UUID
) -> tuple[schemas.MembershipResponse, bool]:
    """Join with the `member` role; repeating it returns the existing membership."""
    with _transaction(db):
        community = repository.get_community(db, community_id, shared=True)
        if community is None or community.status != CommunityStatus.APPROVED:
            raise _community_not_found()
        created = repository.add_membership(db, community.id, user.id)
        membership = repository.get_membership(db, community.id, user.id)
        if membership is None:  # pragma: no cover - the insert or the conflict row exists
            raise ServiceUnavailableError(_UNAVAILABLE)
        result = _membership_response(membership)
        if created:
            post_service.schedule_feed_refresh(db, [user.id])
        db.commit()
    return result, created


def leave_community(db: Session, *, user: UserResponse, community_id: uuid.UUID) -> None:
    """Leave; leaving twice has no effect, and the last community admin cannot leave."""
    with _transaction(db):
        community = repository.get_community(db, community_id, lock=True)
        if community is None or community.status in {
            CommunityStatus.PENDING,
            CommunityStatus.REJECTED,
        }:
            raise _community_not_found()
        membership = repository.get_membership(db, community.id, user.id)
        if membership is not None:
            if community.status == CommunityStatus.APPROVED and _is_last_admin(db, membership):
                raise ConflictError(
                    "The last community admin cannot leave. Promote another member first."
                )
            repository.delete_membership(db, community.id, user.id)
            post_service.schedule_feed_refresh(db, [user.id])
        db.commit()


def list_members(
    db: Session,
    *,
    user: UserResponse,
    community_id: uuid.UUID,
    cursor: str | None,
    limit: int,
) -> CursorPage[schemas.MemberResponse]:
    """Members of an approved community, newest joined first (FR-84)."""
    _check_limit(limit)
    scope = f"community_members:{community_id}"
    marker = decode_cursor(cursor, scope)
    with _reading():
        _approved_community(db, community_id)
        rows = repository.list_members(db, community_id, marker, limit)
    page = rows[:limit]
    users = post_service.build_user_summaries(db, user.id, (row.user_id for row in page))
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].user_id) if len(rows) > limit else None
    )
    return CursorPage(
        items=[
            schemas.MemberResponse(
                **users[row.user_id].model_dump(),
                role=row.role.value,
                joined_at=row.created_at,
            )
            for row in page
            if row.user_id in users
        ],
        next_cursor=next_cursor,
    )


def set_member_role(
    db: Session,
    *,
    user: UserResponse,
    community_id: uuid.UUID,
    member_id: uuid.UUID,
    data: schemas.CommunityRoleUpdate,
) -> schemas.MembershipResponse:
    """Promote or demote inside one community; the last admin cannot be demoted (FR-86)."""
    with _transaction(db):
        community = _approved_community(db, community_id, lock=True)
        _require_community_admin(db, community.id, user.id)
        membership = _target_membership(db, community.id, member_id)
        role = CommunityRole(data.role)
        if membership.role != role:
            if role == CommunityRole.MEMBER and _is_last_admin(db, membership):
                raise ConflictError(
                    "The last community admin cannot be demoted. Promote another member first."
                )
            membership.role = role
            db.flush()
        result = _membership_response(membership)
        db.commit()
    return result


def remove_member(
    db: Session, *, user: UserResponse, community_id: uuid.UUID, member_id: uuid.UUID
) -> None:
    """Remove a member; a community admin must be demoted first (FR-84, FR-86)."""
    with _transaction(db):
        community = _approved_community(db, community_id, lock=True)
        _require_community_admin(db, community.id, user.id)
        membership = _target_membership(db, community.id, member_id)
        if membership.role == CommunityRole.ADMIN:
            raise ConflictError("Demote a community admin before removing them.")
        repository.delete_membership(db, community.id, member_id)
        post_service.schedule_feed_refresh(db, [member_id])
        db.commit()


def delete_community(db: Session, *, user: UserResponse, community_id: uuid.UUID) -> None:
    """Delete a community with its memberships and posts, then their media objects (FR-87).

    The lock on the community row makes a concurrent post insert wait and then fail its
    foreign key, so no media can be attached after the object keys are read.
    """
    with _transaction(db):
        community = repository.get_community(db, community_id, lock=True)
        if community is None:
            raise _community_not_found()
        _ensure_platform_admin(user)
        object_keys = post_service.community_media_keys(db, community.id)
        should_emit_delete = community.status in {
            CommunityStatus.APPROVED,
            CommunityStatus.ARCHIVED,
        }
        deleted_id = community.id
        post_service.schedule_community_feed_refresh(db, deleted_id)
        repository.delete_community(db, deleted_id)
        if should_emit_delete:
            record_event(
                db,
                event_type="community.deleted",
                entity_type="community",
                entity_id=deleted_id,
            )
        db.commit()
    post_service.delete_media_objects(object_keys, context=f"deleting community {community_id}")
