"""HTTP route definitions for the search module (FR-51, FR-52, WBS-9.2a)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import AppSettings, DbSession
from app.core.errors import ErrorResponse
from app.core.pagination import Page
from app.modules.account import CurrentUser

from . import service
from .dependencies import SearchIndex
from .schemas import SearchHit, SearchType

router = APIRouter()


@router.get(
    "/search",
    response_model=Page[SearchHit],
    responses={code: {"model": ErrorResponse} for code in (401, 422, 503)},
    summary="Search posts, articles, issues, communities and users (FR-51, FR-52)",
)
def search(
    db: DbSession,
    _user: CurrentUser,
    index: SearchIndex,
    settings: AppSettings,
    q: Annotated[
        str,
        Query(
            description="Keyword(s); nonblank, at most SEARCH_QUERY_MAX_LENGTH characters "
            "(200 by default)."
        ),
    ],
    entity_type: Annotated[
        SearchType | None,
        Query(alias="type", description="Search one type only. Omit to search all five."),
    ] = None,
    tag_id: Annotated[
        uuid.UUID | None,
        Query(
            description="Only articles and issues with this tag. Without `type` it limits the "
            "results to articles and issues; with any other type it is a 422."
        ),
    ] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> Page[SearchHit]:
    """Hits by relevance, then newest first, with highlights as plain-text segments.

    `page x size` may not exceed SEARCH_MAX_RESULT_WINDOW (1000 by default). Returns 503
    `service_unavailable` while Elasticsearch is down; the rest of the API keeps working.
    """
    return service.search(
        db,
        index,
        settings,
        q=q,
        entity_type=entity_type,
        tag_id=tag_id,
        page=page,
        size=size,
    )
