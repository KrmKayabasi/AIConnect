"""HTTP route definitions for the article module."""

from fastapi import APIRouter

from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.modules.account import CurrentUser

from . import service
from .schemas import TagListResponse

router = APIRouter()
_ERRORS = {401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}


@router.get(
    "/tags",
    response_model=TagListResponse,
    responses=_ERRORS,
    summary="List all tags alphabetically (FR-06, FR-22, FR-29, FR-30)",
    description="Returns the complete unpaged tag taxonomy sorted alphabetically by name.",
)
def list_tags(user: CurrentUser, db: DbSession) -> TagListResponse:
    del user  # Bearer authentication required; tags are shared across all members.
    return service.list_tags(db)
