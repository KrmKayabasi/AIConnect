"""HTTP route definitions for the ai_assistant module."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.core.deps import DbSession
from app.core.errors import ErrorResponse, validation_error
from app.core.pagination import CursorPage
from app.core.redis import RedisClient
from app.modules.account import CurrentUser
from app.modules.ai_assistant import service
from app.modules.ai_assistant.registry import AIModality, InvalidModelModalityError
from app.modules.ai_assistant.schemas import (
    AIRequestCreate,
    AIRequestKind,
    AIRequestResponse,
    AIRequestStatus,
    AIRequestStatusUpdate,
    AISuggestionDecision,
    AISuggestionResponse,
    AISuggestionStatus,
    ModalityModelsResponse,
    ModelValidateRequest,
    ModelValidateResponse,
)

router = APIRouter(
    prefix="/ai",
    responses={401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)

Limit = Annotated[int, Query(ge=1, le=50)]


@router.get(
    "/models",
    response_model=ModalityModelsResponse,
    summary="List selectable AI models categorized by modality",
)
def list_models(
    user: CurrentUser,
    modality: AIModality | None = Query(default=None, description="Filter by modality"),
    provider: str | None = Query(default=None, description="Filter by provider"),
) -> ModalityModelsResponse:
    """Return selectable AI models categorized by modality (text, image, video)."""
    return service.get_selectable_models(modality=modality, provider=provider)


@router.post(
    "/models/validate",
    response_model=ModelValidateResponse,
    responses={422: {"model": ErrorResponse}},
    summary="Validate model compatibility for a given modality",
)
def validate_model(
    payload: ModelValidateRequest,
    user: CurrentUser,
) -> ModelValidateResponse:
    """Validate whether an AI model can be selected for the requested modality."""
    try:
        return service.validate_model_selection(
            model_id=payload.model_id,
            expected_modality=payload.expected_modality,
            provider=payload.provider,
        )
    except (InvalidModelModalityError, ValueError) as exc:
        raise validation_error("model_id", str(exc)) from exc


@router.post(
    "/requests",
    status_code=status.HTTP_201_CREATED,
    response_model=AIRequestResponse,
    responses={
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
    },
    summary="Create an AI request (FR-57, FR-60, FR-69)",
    description=(
        "Accepts the request as pending and queues it for the background worker. The provider "
        "is never called here. Requires the AI notice acknowledged; per-member rate limited."
    ),
)
def create_ai_request(
    data: AIRequestCreate,
    user: CurrentUser,
    db: DbSession,
    redis: RedisClient,
) -> AIRequestResponse:
    return service.create_request(db, redis, user_id=user.id, data=data)


@router.get(
    "/requests",
    response_model=CursorPage[AIRequestResponse],
    summary="List the caller's AI requests, newest first (FR-61)",
)
def list_ai_requests(
    user: CurrentUser,
    db: DbSession,
    status: AIRequestStatus | None = Query(default=None, description="Filter by status"),
    kind: AIRequestKind | None = Query(default=None, description="Filter by kind"),
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[AIRequestResponse]:
    return service.list_requests(
        db, user_id=user.id, status=status, kind=kind, cursor=cursor, limit=limit
    )


@router.get(
    "/requests/{request_id}",
    response_model=AIRequestResponse,
    responses={404: {"model": ErrorResponse}},
    summary="Show one of the caller's AI requests (FR-61)",
)
def get_ai_request(
    request_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
) -> AIRequestResponse:
    return service.get_request_detail(db, user_id=user.id, request_id=request_id)


@router.put(
    "/requests/{request_id}/status",
    response_model=AIRequestResponse,
    responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    summary="Cancel a pending or running AI request (FR-63)",
)
def update_ai_request_status(
    request_id: uuid.UUID,
    data: AIRequestStatusUpdate,
    user: CurrentUser,
    db: DbSession,
) -> AIRequestResponse:
    return service.cancel_request(db, user_id=user.id, request_id=request_id)


@router.get(
    "/suggestions",
    response_model=CursorPage[AISuggestionResponse],
    responses={422: {"model": ErrorResponse}},
    summary="List the caller's AI suggestions, newest first (FR-59, FR-67)",
)
def list_ai_suggestions(
    user: CurrentUser,
    db: DbSession,
    status: AISuggestionStatus | None = Query(default=None, description="Filter by status"),
    request_id: uuid.UUID | None = Query(default=None, description="Filter by request id"),
    for_post_id: uuid.UUID | None = Query(
        default=None,
        description=(
            "Scope to suggestions usable when editing this post "
            "(keeps drafts/inference and edits bound to this post)."
        ),
    ),
    for_new_post: bool = Query(
        default=False,
        description=(
            "Scope to suggestions usable when creating a new post "
            "(keeps drafts/inference and unbound edits)."
        ),
    ),
    cursor: str | None = None,
    limit: Limit = 20,
) -> CursorPage[AISuggestionResponse]:
    return service.list_suggestions(
        db,
        user_id=user.id,
        status=status,
        request_id=request_id,
        for_post_id=for_post_id,
        for_new_post=for_new_post,
        cursor=cursor,
        limit=limit,
    )


@router.get(
    "/suggestions/{suggestion_id}",
    response_model=AISuggestionResponse,
    responses={404: {"model": ErrorResponse}},
    summary="Show one of the caller's AI suggestions (FR-59, FR-67)",
)
def get_ai_suggestion(
    suggestion_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
) -> AISuggestionResponse:
    return service.get_suggestion_detail(db, user_id=user.id, suggestion_id=suggestion_id)


@router.patch(
    "/suggestions/{suggestion_id}",
    response_model=AISuggestionResponse,
    responses={
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
    summary="Accept, edit, or reject an AI suggestion (FR-64, FR-65, FR-66)",
)
def decide_ai_suggestion(
    suggestion_id: uuid.UUID,
    data: AISuggestionDecision,
    user: CurrentUser,
    db: DbSession,
) -> AISuggestionResponse:
    return service.decide_suggestion(db, user_id=user.id, suggestion_id=suggestion_id, data=data)
