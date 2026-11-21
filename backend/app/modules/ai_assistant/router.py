"""HTTP route definitions for the ai_assistant module."""

from fastapi import APIRouter, HTTPException, Query, status

from app.core.errors import ErrorResponse
from app.modules.account import CurrentUser
from app.modules.ai_assistant import service
from app.modules.ai_assistant.registry import AIModality, InvalidModelModalityError
from app.modules.ai_assistant.schemas import (
    ModalityModelsResponse,
    ModelValidateRequest,
    ModelValidateResponse,
)

router = APIRouter(
    prefix="/ai",
    responses={401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)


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
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
