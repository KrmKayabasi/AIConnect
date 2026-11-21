"""HTTP route definitions for the community module (D-09, WBS-8.1)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage, Page
from app.modules.account import AdminUser, CurrentUser

from . import service
from .schemas import (
    CommunityArchive,
    CommunityRequestCreate,
    CommunityRequestResponse,
    CommunityResponse,
    CommunityReview,
    CommunityRoleUpdate,
    CommunityStatusValue,
    CommunityUpdate,
    MemberResponse,
    MembershipResponse,
)

router = APIRouter()

Cursor = Annotated[str | None, Query(max_length=1024)]
Limit = Annotated[int, Query(ge=1, le=50)]


def _errors(*codes: int) -> dict[int | str, dict[str, object]]:
    return {code: {"model": ErrorResponse} for code in (401, 422, 503, *codes)}


@router.post(
    "/community-requests",
    response_model=CommunityRequestResponse,
    status_code=status.HTTP_201_CREATED,
    responses=_errors(409),
    summary="Request a new community (FR-41)",
)
def create_request(
    data: CommunityRequestCreate, db: DbSession, user: CurrentUser
) -> CommunityRequestResponse:
    return service.create_request(db, user=user, data=data)


@router.get(
    "/users/me/community-requests",
    response_model=CursorPage[CommunityRequestResponse],
    responses=_errors(),
    summary="List my community requests newest first (FR-42)",
)
def list_my_requests(
    db: DbSession, user: CurrentUser, cursor: Cursor = None, limit: Limit = 20
) -> CursorPage[CommunityRequestResponse]:
    return service.list_my_requests(db, user=user, cursor=cursor, limit=limit)


@router.get(
    "/community-requests/{request_id}",
    response_model=CommunityRequestResponse,
    responses=_errors(404),
    summary="Get a community request as its requester or a platform administrator (FR-42)",
)
def get_request(
    request_id: uuid.UUID, db: DbSession, user: CurrentUser
) -> CommunityRequestResponse:
    return service.get_request(db, user=user, request_id=request_id)


@router.get(
    "/admin/community-requests",
    response_model=Page[CommunityRequestResponse],
    responses=_errors(403),
    summary="List community requests oldest first for review (FR-09, FR-43)",
)
def list_requests(
    db: DbSession,
    user: AdminUser,
    status_filter: Annotated[CommunityStatusValue | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> Page[CommunityRequestResponse]:
    return service.list_requests(db, user=user, status=status_filter, page=page, size=size)


@router.patch(
    "/admin/community-requests/{request_id}",
    response_model=CommunityRequestResponse,
    responses=_errors(403, 404, 409),
    summary="Approve or reject a pending community request (FR-09, FR-43, FR-44)",
)
def review_request(
    request_id: uuid.UUID, data: CommunityReview, db: DbSession, user: CurrentUser
) -> CommunityRequestResponse:
    return service.review_request(db, user=user, request_id=request_id, data=data)


@router.get(
    "/communities",
    response_model=CursorPage[CommunityResponse],
    responses=_errors(),
    summary="List approved communities newest first (FR-45, FR-50)",
)
def list_communities(
    db: DbSession, user: CurrentUser, cursor: Cursor = None, limit: Limit = 20
) -> CursorPage[CommunityResponse]:
    return service.list_communities(db, user=user, cursor=cursor, limit=limit)


@router.get(
    "/communities/{community_id}",
    response_model=CommunityResponse,
    responses=_errors(404),
    summary="Get an approved community (FR-46, FR-50)",
)
def get_community(community_id: uuid.UUID, db: DbSession, user: CurrentUser) -> CommunityResponse:
    return service.get_community(db, user=user, community_id=community_id)


@router.patch(
    "/communities/{community_id}",
    response_model=CommunityResponse,
    responses=_errors(403, 404, 409),
    summary="Edit a community as its community admin or a platform administrator (FR-49)",
)
def update_community(
    community_id: uuid.UUID, data: CommunityUpdate, db: DbSession, user: CurrentUser
) -> CommunityResponse:
    return service.update_community(db, user=user, community_id=community_id, data=data)


@router.delete(
    "/communities/{community_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_errors(403, 404),
    summary="Delete a community with its memberships and posts (FR-09, FR-87)",
)
def delete_community(community_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Response:
    service.delete_community(db, user=user, community_id=community_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/communities/{community_id}/status",
    response_model=CommunityResponse,
    responses=_errors(403, 404, 409),
    summary="Archive an approved community (FR-09, FR-50)",
)
def archive_community(
    community_id: uuid.UUID, data: CommunityArchive, db: DbSession, user: CurrentUser
) -> CommunityResponse:
    return service.archive_community(db, user=user, community_id=community_id, data=data)


@router.put(
    "/communities/{community_id}/members/me",
    response_model=MembershipResponse,
    status_code=status.HTTP_201_CREATED,
    responses={200: {"model": MembershipResponse}, **_errors(404)},
    summary="Join a community as a member (FR-47)",
)
def join_community(
    community_id: uuid.UUID, db: DbSession, user: CurrentUser, response: Response
) -> MembershipResponse:
    result, created = service.join_community(db, user=user, community_id=community_id)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return result


@router.delete(
    "/communities/{community_id}/members/me",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_errors(404, 409),
    summary="Leave a community (FR-47, FR-86)",
)
def leave_community(community_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Response:
    service.leave_community(db, user=user, community_id=community_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/communities/{community_id}/members",
    response_model=CursorPage[MemberResponse],
    responses=_errors(404),
    summary="List a community's members newest joined first (FR-84)",
)
def list_members(
    community_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    cursor: Cursor = None,
    limit: Limit = 20,
) -> CursorPage[MemberResponse]:
    return service.list_members(
        db, user=user, community_id=community_id, cursor=cursor, limit=limit
    )


@router.put(
    "/communities/{community_id}/members/{user_id}/role",
    response_model=MembershipResponse,
    responses=_errors(403, 404, 409),
    summary="Promote or demote a member as a community admin (FR-83, FR-86)",
)
def set_member_role(
    community_id: uuid.UUID,
    user_id: uuid.UUID,
    data: CommunityRoleUpdate,
    db: DbSession,
    user: CurrentUser,
) -> MembershipResponse:
    return service.set_member_role(
        db, user=user, community_id=community_id, member_id=user_id, data=data
    )


@router.delete(
    "/communities/{community_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_errors(403, 404, 409),
    summary="Remove a member as a community admin (FR-84, FR-86)",
)
def remove_member(
    community_id: uuid.UUID, user_id: uuid.UUID, db: DbSession, user: CurrentUser
) -> Response:
    service.remove_member(db, user=user, community_id=community_id, member_id=user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
