"""HTTP route definitions for the saved module; the list is always the caller's own."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import CursorPage
from app.modules.account import CurrentUser

from . import service
from .schemas import SavedItemResponse, SavedKind

router = APIRouter(
    prefix="/users/me/saved-items",
    responses={code: {"model": ErrorResponse} for code in (401, 422, 503)},
)


@router.get("", summary="List the caller's saved items, newest first")
def list_saved_items(
    db: DbSession,
    user: CurrentUser,
    cursor: str | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CursorPage[SavedItemResponse]:
    return service.list_saved(db, user_id=user.id, cursor=cursor, limit=limit)


@router.put(
    "/{kind}/{item_id}",
    status_code=201,
    responses={200: {"model": SavedItemResponse}, 404: {"model": ErrorResponse}},
    summary="Save a post, article or issue for later",
)
def save_item(
    kind: SavedKind, item_id: uuid.UUID, db: DbSession, user: CurrentUser, response: Response
) -> SavedItemResponse:
    result, created = service.save(db, user_id=user.id, kind=kind, item_id=item_id)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return result


@router.delete("/{kind}/{item_id}", status_code=204, summary="Remove a saved item")
def remove_saved_item(
    kind: SavedKind, item_id: uuid.UUID, db: DbSession, user: CurrentUser
) -> Response:
    service.remove(db, user_id=user.id, kind=kind, item_id=item_id)
    return Response(status_code=204)
