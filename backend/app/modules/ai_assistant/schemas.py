"""Pydantic request and response schemas for the ai_assistant module."""

from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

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
