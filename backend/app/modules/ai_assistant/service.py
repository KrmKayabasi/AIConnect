"""Business rules and transaction boundaries for the ai_assistant module."""

from app.modules.ai_assistant.registry import (
    AIModality,
    ModelSpec,
    get_models_by_modality,
    validate_model_for_modality,
)
from app.modules.ai_assistant.schemas import (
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
