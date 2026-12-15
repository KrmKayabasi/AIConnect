"""Pydantic request and response schemas for the ai_assistant module."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.modules.ai_assistant.models import AIRequestKind, AIRequestStatus, AISuggestionStatus
from app.modules.ai_assistant.registry import AIModality


class ModelSpecResponse(BaseModel):
    """Information about an AI model."""

    model_config = ConfigDict(from_attributes=True)

    id: str = Field(..., description="Unique model identifier or slug")
    name: str = Field(..., description="Display name of the model")
    provider: str = Field(..., description="Provider name (anthropic, openai, google, nvidia)")
    modality: AIModality = Field(
        ...,
        description="Supported inference modality (text, image, video)",
    )
    is_default: bool = Field(
        default=False,
        description="Whether this is the default model for the modality",
    )
    description: str = Field(default="", description="Brief description of the model capability")


class ModalityModelsResponse(BaseModel):
    """Categorized selectable AI models grouped by modality."""

    text: list[ModelSpecResponse] = Field(
        default_factory=list,
        description="Text editing/drafting models",
    )
    image: list[ModelSpecResponse] = Field(
        default_factory=list,
        description="Image generation models",
    )
    video: list[ModelSpecResponse] = Field(
        default_factory=list,
        description="Video generation models",
    )


class ModelValidateRequest(BaseModel):
    """Request payload to validate model compatibility with a given modality."""

    model_id: str = Field(..., min_length=1, description="Model ID or name to validate")
    expected_modality: AIModality = Field(..., description="Requested inference modality")
    provider: str | None = Field(default=None, description="Optional expected provider")


class ModelValidateResponse(BaseModel):
    """Validation response indicating whether model is compatible with modality."""

    valid: bool = Field(..., description="True if model supports requested modality")
    model: ModelSpecResponse = Field(..., description="Validated model specification")
    message: str = Field(default="", description="Validation message")


class AIUsageDay(BaseModel):
    """Model calls of one provider on one UTC day (weekly quota check, R-10)."""

    day: date
    provider: str
    calls: int
    failures: int
    input_tokens: int
    output_tokens: int
    cost_usd: Decimal


class AIRequestCreate(BaseModel):
    """Request to start an asynchronous AI call (WBS-10.2a, FR-57/60/69)."""

    model_config = ConfigDict(extra="forbid", protected_namespaces=())

    kind: AIRequestKind = Field(..., description="What the model is asked to do.")
    prompt: str | None = Field(
        default=None, description="Instruction for the model; required for drafts and edits."
    )
    media_ids: list[uuid.UUID] | None = Field(
        default=None,
        description=(
            "Caller-owned image ids (1-4) or a single video id for media inference; never mixed."
        ),
    )
    source_text: str | None = Field(default=None, description="Existing text to edit (post_edit).")
    source_post_id: uuid.UUID | None = Field(
        default=None, description="Caller's post the request relates to."
    )
    model_id: str | None = Field(default=None, description="Preferred model id or slug.")
    provider: str | None = Field(default=None, description="Preferred provider.")


class AIRequestResponse(BaseModel):
    """State of one asynchronous AI call (FR-61/62)."""

    model_config = ConfigDict(from_attributes=True, protected_namespaces=())

    id: uuid.UUID
    kind: AIRequestKind
    status: AIRequestStatus
    created_at: datetime
    completed_at: datetime | None = None
    error_code: str | None = None
    error_detail: str | None = Field(
        default=None, description="Safe explanation derived from error_code (FR-62)."
    )
    suggestion_ids: list[uuid.UUID] = Field(default_factory=list)


class AIRequestStatusUpdate(BaseModel):
    """Client-settable status change; only cancellation is allowed (FR-63)."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["cancelled"] = Field(..., description="Must be 'cancelled'.")


class DiffSegment(BaseModel):
    """One word-level segment of an edit diff computed against the stored source text.

    `op` is `equal` (unchanged), `insert` (present only in the edited text), or `delete`
    (present only in the source text). Concatenating the `text` of `equal`+`insert`
    segments reproduces the suggestion; `equal`+`delete` reproduces the source.
    """

    op: Literal["equal", "insert", "delete"] = Field(..., description="Segment operation.")
    text: str = Field(..., description="Verbatim text of this segment, whitespace preserved.")


class AISuggestionResponse(BaseModel):
    """A stored AI suggestion the member can review, decide, and later publish (FR-59/64-68)."""

    model_config = ConfigDict(protected_namespaces=())

    id: uuid.UUID
    request_id: uuid.UUID
    kind: AIRequestKind = Field(
        ...,
        description=(
            "Kind of the originating AI request (media_inference, post_draft, or post_edit)."
        ),
    )
    content: str
    status: AISuggestionStatus
    created_at: datetime
    decided_at: datetime | None = None
    resulting_post_id: uuid.UUID | None = None
    source_post_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "Post id this edit suggestion is bound to (post_edit on an existing post only; "
            "null for drafts, media inference, and new-post edits)."
        ),
    )
    ai_generated: Literal[True] = Field(
        default=True, description="Always true: suggestions are produced by an AI model."
    )
    source_text: str | None = Field(
        default=None, description="The edited post's original text (post_edit only)."
    )
    diff: list[DiffSegment] | None = Field(
        default=None, description="Word-level diff of source_text vs content (post_edit only)."
    )


class AISuggestionDecision(BaseModel):
    """The member's decision on a suggestion; `edited` requires non-blank `content` (FR-64-66)."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["accepted", "edited", "rejected"] = Field(
        ..., description="accepted (use as-is), edited (use amended content), or rejected."
    )
    content: str | None = Field(
        default=None, description="Amended composer text; required and non-blank when edited."
    )
