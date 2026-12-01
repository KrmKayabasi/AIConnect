"""Business rules and transaction boundaries for the ai_assistant module."""

import logging
import uuid
from datetime import UTC, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.errors import NotFoundError
from app.modules.ai_assistant import repository
from app.modules.ai_assistant.models import AIRequest
from app.modules.ai_assistant.providers import ProviderError, ProviderResult, resolve_model_name
from app.modules.ai_assistant.registry import (
    AIModality,
    ModelSpec,
    get_models_by_modality,
    validate_model_for_modality,
)
from app.modules.ai_assistant.schemas import (
    AIUsageDay,
    ModalityModelsResponse,
    ModelSpecResponse,
    ModelValidateResponse,
)


def _to_spec_response(spec: ModelSpec) -> ModelSpecResponse:
    return ModelSpecResponse(
        id=spec.id,
        name=spec.name,
        provider=spec.provider,
        modality=spec.modality,
        is_default=spec.is_default,
        description=spec.description,
    )


def get_selectable_models(
    modality: AIModality | str | None = None,
    provider: str | None = None,
) -> ModalityModelsResponse:
    """Return all selectable models grouped by modality, optionally filtered."""
    text_specs = get_models_by_modality(modality=AIModality.TEXT, provider=provider)
    image_specs = get_models_by_modality(modality=AIModality.IMAGE, provider=provider)
    video_specs = get_models_by_modality(modality=AIModality.VIDEO, provider=provider)

    target_modality = (
        (modality.value if isinstance(modality, AIModality) else str(modality).strip().lower())
        if modality
        else None
    )

    text_list = (
        [_to_spec_response(s) for s in text_specs]
        if not target_modality or target_modality == "text"
        else []
    )
    image_list = (
        [_to_spec_response(s) for s in image_specs]
        if not target_modality or target_modality == "image"
        else []
    )
    video_list = (
        [_to_spec_response(s) for s in video_specs]
        if not target_modality or target_modality == "video"
        else []
    )

    return ModalityModelsResponse(
        text=text_list,
        image=image_list,
        video=video_list,
    )


def validate_model_selection(
    model_id: str,
    expected_modality: AIModality | str,
    provider: str | None = None,
) -> ModelValidateResponse:
    """Validate model compatibility with a given modality and optional provider.

    Raises:
        ValueError: If model is unknown or provider does not match.
        InvalidModelModalityError: If model is incompatible with expected modality.
    """
    spec = validate_model_for_modality(model_id, expected_modality)

    if provider:
        norm_provider = provider.strip().lower()
        if norm_provider == "gemini":
            norm_provider = "google"

        spec_provider = spec.provider.lower()
        # Allow OpenAI-compatible interoperability (OpenAI and NVIDIA NIM
        # both use the OpenAIProvider endpoint)
        provider_matches = spec_provider == norm_provider or (
            norm_provider in {"openai", "nvidia"} and spec_provider in {"openai", "nvidia"}
        )
        if not provider_matches:
            msg = (
                f"Model '{model_id}' belongs to provider '{spec.provider}', "
                f"which does not match requested provider '{provider}'."
            )
            raise ValueError(msg)

    return ModelValidateResponse(
        valid=True,
        model=_to_spec_response(spec),
        message=f"Model '{spec.name}' is valid for {spec.modality.value} inference.",
    )


usage_logger = logging.getLogger("app.modules.ai_assistant.usage")

ProviderStatus = Literal["mock", "configured", "unconfigured"]

_COST_QUANTUM = Decimal("0.000001")  # ai_requests.cost_usd is numeric(10, 6)
_ERROR_CODE_MAX_LENGTH = 50  # ai_requests.error_code is varchar(50)
UNEXPECTED_ERROR_CODE = "UNEXPECTED_ERROR"

PUBLIC_ERROR_DETAILS: dict[str, str] = {
    "provider_unavailable": "The AI service is currently unavailable. Please try again later.",
    "timeout": "The AI request timed out before the model responded. Please try again.",
    "rate_limited": "The AI service is temporarily rate-limited. Please wait and try again.",
    "invalid_response": "The AI service returned an invalid response. Please try again.",
    "input_unavailable": "The requested input media or context could not be loaded.",
    "unsupported_kind": "This AI request type is not supported yet.",
    "worker_lost": "The background worker stopped before completing this request. Please retry.",
    "queue_lost": "The queued request did not start in time and expired. Please retry.",
}


def public_error_detail(error_code: str | None) -> str | None:
    """Return safe explanatory detail derived strictly from a public error code (FR-62)."""
    if not error_code:
        return None
    normalized = error_code.strip().lower()
    return PUBLIC_ERROR_DETAILS.get(
        normalized,
        "The AI request could not be completed. Please try again.",
    )


def get_provider_status(settings: Settings | None = None) -> ProviderStatus:
    """Report whether the model provider can be called, without calling it (NFR-22).

    The provider is a non-required dependency: "unconfigured" never makes /health fail.
    """
    cfg = settings or get_settings()
    if cfg.AI_PROVIDER == "mock":
        return "mock"
    return "configured" if cfg.ai_api_key() is not None else "unconfigured"


def compute_cost_usd(input_tokens: int, output_tokens: int, settings: Settings) -> Decimal:
    """Price a call from the configured USD prices per 1,000 tokens (0 for a free tier)."""
    cost = (
        Decimal(input_tokens) * settings.AI_PRICE_PER_1K_INPUT_TOKENS
        + Decimal(output_tokens) * settings.AI_PRICE_PER_1K_OUTPUT_TOKENS
    ) / Decimal(1000)
    return cost.quantize(_COST_QUANTUM, rounding=ROUND_HALF_UP)


def _error_code_for(error: BaseException) -> str:
    code = error.error_code if isinstance(error, ProviderError) else UNEXPECTED_ERROR_CODE
    return (code or UNEXPECTED_ERROR_CODE)[:_ERROR_CODE_MAX_LENGTH]


class AIUsageService:
    """Cost log of model calls on ai_requests (WBS-10.1, R-10).

    The caller owns the transaction: record() flushes but does not commit, so the usage
    and the request's status change (WBS-10.2) are committed together.
    """

    def __init__(self, session: Session, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()

    def record(
        self,
        request_id: uuid.UUID,
        result_or_error: ProviderResult | BaseException,
        *,
        latency_ms: int | None = None,
    ) -> AIRequest:
        """Write provider, model, tokens, cost, latency and error_code onto the request row.

        Also emits one structured `ai_call` log line. Neither the prompt nor the error
        message is logged, because provider error messages can echo the request.

        Raises:
            NotFoundError: If no ai_requests row has this id.
        """
        row = repository.get_request(self.session, request_id)
        if row is None:
            msg = f"AI request {request_id} does not exist."
            raise NotFoundError(msg)

        row.provider = self.settings.AI_PROVIDER
        if isinstance(result_or_error, ProviderResult):
            result = result_or_error
            row.model = result.model or row.model or resolve_model_name(self.settings)
            row.input_tokens = result.input_tokens
            row.output_tokens = result.output_tokens
            row.cost_usd = compute_cost_usd(
                result.input_tokens, result.output_tokens, self.settings
            )
            row.latency_ms = latency_ms if latency_ms is not None else result.latency_ms
            row.error_code = None
        else:
            row.model = row.model or resolve_model_name(self.settings)
            row.input_tokens = None
            row.output_tokens = None
            row.cost_usd = None
            row.latency_ms = latency_ms
            row.error_code = _error_code_for(result_or_error)
        self.session.flush()

        failed = row.error_code is not None
        usage_logger.log(
            logging.WARNING if failed else logging.INFO,
            "ai_call",
            extra={
                "log_fields": {
                    "event": "ai_call",
                    "outcome": "failure" if failed else "success",
                    "ai_request_id": str(row.id),
                    "provider": row.provider,
                    "model": row.model,
                    "input_tokens": row.input_tokens,
                    "output_tokens": row.output_tokens,
                    "cost_usd": None if row.cost_usd is None else str(row.cost_usd),
                    "latency_ms": row.latency_ms,
                    "error_code": row.error_code,
                },
            },
        )
        return row


UsageRecorder = AIUsageService


def get_usage_summary(
    session: Session,
    *,
    days: int = 7,
    now: datetime | None = None,
) -> list[AIUsageDay]:
    """Calls, failures, tokens and cost per UTC day and provider for the last `days` days.

    The window covers today and the `days - 1` days before it, in UTC.
    """
    if days < 1:
        msg = "days must be at least 1"
        raise ValueError(msg)
    today = (now or datetime.now(UTC)).astimezone(UTC).date()
    since = datetime.combine(today - timedelta(days=days - 1), time.min, tzinfo=UTC)
    return [
        AIUsageDay(
            day=row.day,
            provider=row.provider,
            calls=row.calls,
            failures=row.failures,
            input_tokens=row.input_tokens,
            output_tokens=row.output_tokens,
            cost_usd=Decimal(row.cost_usd),
        )
        for row in repository.usage_by_day_and_provider(session, since)
    ]
