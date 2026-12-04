"""Business rules and transaction boundaries for the ai_assistant module."""

import logging
import uuid
from datetime import UTC, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from redis import Redis
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.config import Settings, get_settings
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError,
    validation_error,
)
from app.core.pagination import CursorPage, decode_cursor, encode_cursor
from app.core.rate_limit import RateLimit
from app.modules.account import service as account_service
from app.modules.ai_assistant import repository
from app.modules.ai_assistant.models import AIRequest, AIRequestKind, AIRequestStatus
from app.modules.ai_assistant.providers import (
    MediaInput,
    ProviderError,
    ProviderRequest,
    ProviderResult,
    resolve_model_name,
)
from app.modules.ai_assistant.queue import QueueUnavailableError, enqueue
from app.modules.ai_assistant.registry import (
    AIModality,
    InvalidModelModalityError,
    ModelSpec,
    get_models_by_modality,
    validate_model_for_modality,
)
from app.modules.ai_assistant.schemas import (
    AIRequestCreate,
    AIRequestResponse,
    AIUsageDay,
    ModalityModelsResponse,
    ModelSpecResponse,
    ModelValidateResponse,
)
from app.modules.post import get_owned_media, load_media_bytes, post_belongs_to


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
    "queue_unavailable": "AI suggestions are temporarily unavailable. Please try again later.",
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


# --------------------------------------------------------------------------- request lifecycle

_KNOWN_PROVIDERS = {"openai", "nvidia", "anthropic", "google"}
_PROMPT_KINDS = {AIRequestKind.POST_DRAFT, AIRequestKind.POST_EDIT}


def _ai_request_rate_limit(settings: Settings) -> RateLimit:
    return RateLimit(
        name="ai_request",
        limit=settings.AI_USER_REQUEST_LIMIT,
        window_seconds=settings.AI_USER_REQUEST_WINDOW_SECONDS,
    )


def _request_response(row: AIRequest) -> AIRequestResponse:
    return AIRequestResponse(
        id=row.id,
        kind=row.kind,
        status=row.status,
        created_at=row.created_at,
        completed_at=row.completed_at,
        error_code=row.error_code,
        error_detail=public_error_detail(row.error_code),
        suggestion_ids=[suggestion.id for suggestion in row.suggestions],
    )


def _resolve_model(data: AIRequestCreate, modality: AIModality) -> tuple[str | None, str | None]:
    """Validate the requested model/provider, returning (model_id, provider) to store.

    Unknown model, wrong modality, or mismatched provider raise a field-level 422 (FR-57).
    """
    if data.model_id:
        try:
            spec = validate_model_for_modality(data.model_id, modality)
        except InvalidModelModalityError as exc:
            raise validation_error("model_id", str(exc)) from exc
        except ValueError as exc:
            raise validation_error("model_id", str(exc)) from exc
        if data.provider:
            try:
                validate_model_selection(data.model_id, modality, provider=data.provider)
            except ValueError as exc:
                raise validation_error("provider", str(exc)) from exc
        return spec.id, spec.provider
    if data.provider:
        norm = data.provider.strip().lower()
        if norm == "gemini":
            norm = "google"
        if norm not in _KNOWN_PROVIDERS:
            raise validation_error("provider", f"Unknown provider '{data.provider}'.")
        return None, norm
    return None, None


def _validate_request(
    db: Session,
    user_id: uuid.UUID,
    data: AIRequestCreate,
    kind: AIRequestKind,
    media_ids: list[uuid.UUID],
    settings: Settings,
) -> tuple[str, str | None, str | None, str | None]:
    """Apply the catalogue's admission rules; returns (prompt, source_text, model, provider)."""
    prompt = (data.prompt or "").strip()
    if data.prompt is not None and len(data.prompt) > settings.AI_PROMPT_MAX_LENGTH:
        raise validation_error(
            "prompt", f"Prompt must be at most {settings.AI_PROMPT_MAX_LENGTH} characters."
        )

    if kind == AIRequestKind.MEDIA_INFERENCE:
        if not media_ids:
            raise validation_error(
                "media_ids", "At least one image is required for media inference."
            )
        if len(media_ids) > settings.AI_MAX_MEDIA_PER_REQUEST:
            raise validation_error(
                "media_ids",
                f"At most {settings.AI_MAX_MEDIA_PER_REQUEST} images are allowed per request.",
            )
        # Ownership: another member's or an unknown media id is a 404 (never leaks existence).
        for ref in get_owned_media(db, owner_id=user_id, media_ids=media_ids):
            if ref.kind != "image":
                raise validation_error("media_ids", "video inference is not available yet")
        model, provider = _resolve_model(data, AIModality.IMAGE)
        return prompt, None, model, provider

    # post_draft / post_edit (provider input is built later, WBS-10.3)
    if media_ids:
        raise validation_error(
            "media_ids", "media_ids are only allowed for media inference requests."
        )
    if not prompt:
        raise validation_error("prompt", "A prompt is required for this request.")
    if kind == AIRequestKind.POST_EDIT and not (data.source_text and data.source_text.strip()):
        raise validation_error("source_text", "source_text is required to edit a post.")
    if data.source_post_id is not None and not post_belongs_to(db, data.source_post_id, user_id):
        raise NotFoundError("Post not found.")
    model, provider = _resolve_model(data, AIModality.TEXT)
    return prompt, data.source_text, model, provider


def _fail_unqueued(db: Session, request_id: uuid.UUID) -> None:
    """Mark a committed pending request as failed because it could not be queued (NFR-22)."""
    locked = repository.lock_request_for_update(db, request_id)
    if locked is not None and locked.status == AIRequestStatus.PENDING:
        now = datetime.now(UTC)
        locked.status = AIRequestStatus.FAILED
        locked.completed_at = now
        locked.error_code = "queue_unavailable"
        locked.updated_at = now
    db.commit()


def create_request(
    db: Session, redis: Redis, *, user_id: uuid.UUID, data: AIRequestCreate
) -> AIRequestResponse:
    """Accept an AI request as pending and hand its id to the queue (WBS-10.2a).

    Order of checks: notice (403), per-member limit (429/503), media and model rules
    (404/422). The provider is never called here; only the request id reaches Kafka (NFR-28).
    """
    settings = get_settings()

    if account_service.get_ai_notice_acknowledged_at(db, user_id) is None:
        raise ForbiddenError("Acknowledge the AI usage notice before using AI features.")

    rule = _ai_request_rate_limit(settings)
    keys = [f"ai_request:{user_id}"]
    rate_limit.enforce(
        redis,
        rule,
        keys,
        detail="You have reached your AI request limit. Try again later.",
    )

    kind = data.kind
    media_ids = list(dict.fromkeys(data.media_ids or []))
    prompt, source_text, model, provider = _validate_request(
        db, user_id, data, kind, media_ids, settings
    )

    row = repository.create_request(
        db,
        user_id=user_id,
        kind=kind,
        prompt=prompt,
        source_text=source_text,
        provider=provider or settings.AI_PROVIDER,
        model=model,
        media_ids=media_ids,
    )
    db.commit()

    try:
        enqueue(row.id)
    except QueueUnavailableError:
        _fail_unqueued(db, row.id)
        # A request we could not queue must not consume the member's quota.
        rate_limit.refund(redis, rule, keys)
        raise ServiceUnavailableError("AI suggestions are temporarily unavailable.") from None

    db.refresh(row)
    return _request_response(row)


def list_requests(
    db: Session,
    *,
    user_id: uuid.UUID,
    cursor: str | None,
    limit: int,
    status: AIRequestStatus | None = None,
    kind: AIRequestKind | None = None,
) -> CursorPage[AIRequestResponse]:
    """Return the caller's own requests, newest first, filtered by status and kind (FR-61)."""
    scope = f"ai_requests:{user_id}:{status or ''}:{kind or ''}"
    after = decode_cursor(cursor, scope)
    rows = repository.request_page(
        db, user_id=user_id, status=status, kind=kind, after=after, limit=limit + 1
    )
    page = rows[:limit]
    next_cursor = (
        encode_cursor(scope, page[-1].created_at, page[-1].id) if len(rows) > limit else None
    )
    return CursorPage(items=[_request_response(row) for row in page], next_cursor=next_cursor)


def get_request_detail(
    db: Session, *, user_id: uuid.UUID, request_id: uuid.UUID
) -> AIRequestResponse:
    """Return one of the caller's requests; 404 when it is missing or owned by someone else."""
    row = repository.get_request(db, request_id)
    if row is None or row.user_id != user_id:
        raise NotFoundError("AI request not found.")
    return _request_response(row)


def cancel_request(db: Session, *, user_id: uuid.UUID, request_id: uuid.UUID) -> AIRequestResponse:
    """Cancel a pending or running request (FR-63); 409 if it has already finished."""
    row = repository.lock_request_for_update(db, request_id)
    if row is None or row.user_id != user_id:
        raise NotFoundError("AI request not found.")
    if row.status in (AIRequestStatus.PENDING, AIRequestStatus.RUNNING):
        now = datetime.now(UTC)
        row.status = AIRequestStatus.CANCELLED
        row.completed_at = now
        row.updated_at = now
        db.commit()
    elif row.status == AIRequestStatus.CANCELLED:
        db.commit()
    else:
        raise ConflictError("This AI request has already finished and cannot be cancelled.")
    db.refresh(row)
    return _request_response(row)


def build_provider_request(db: Session, ai_request: AIRequest) -> ProviderRequest:
    """Build the image-inference provider input: only the prompt and image bytes (NFR-28).

    Raises InputUnavailableError when the attached media can no longer be loaded, which the
    worker maps to the public `input_unavailable` error code (FR-62).
    """
    from app.modules.ai_assistant.worker import InputUnavailableError

    media_ids = repository.media_ids_for_request(db, ai_request.id)
    if not media_ids:
        raise InputUnavailableError("No media attached to the inference request.")
    media: list[MediaInput] = []
    for media_id in media_ids:
        try:
            data, content_type = load_media_bytes(
                db, owner_id=ai_request.user_id, media_id=media_id
            )
        except NotFoundError as exc:
            raise InputUnavailableError("Request media is no longer available.") from exc
        media.append(MediaInput(data=data, content_type=content_type))
    return ProviderRequest(
        kind=ai_request.kind.value,
        prompt=ai_request.prompt or "",
        media=media,
    )


def media_inference_input_builder(ai_request: AIRequest) -> ProviderRequest:
    """Worker-side adapter: resolve the row's Session, then build the provider request."""
    from app.modules.ai_assistant.worker import InputUnavailableError

    db = Session.object_session(ai_request)
    if db is None:
        raise InputUnavailableError("No database session bound to the AI request.")
    return build_provider_request(db, ai_request)
