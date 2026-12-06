"""Provider factory selecting model client implementations based on configuration."""

import httpx

from app.core.config import Settings, get_settings
from app.modules.ai_assistant.registry import AIModality

from .anthropic import AnthropicProvider
from .base import ModelProvider, SlidingWindowThrottle
from .google import GoogleGeminiProvider
from .mock import MockProvider
from .openai import OpenAICompatibleProvider, OpenAIProvider
from .unconfigured import UnconfiguredProvider

__all__ = [
    "AnthropicProvider",
    "GoogleGeminiProvider",
    "MockProvider",
    "OpenAICompatibleProvider",
    "OpenAIProvider",
    "UnconfiguredProvider",
    "get_provider",
    "get_shared_throttle",
    "reset_shared_throttle",
    "resolve_model_name",
]

_shared_throttle: SlidingWindowThrottle | None = None


_NVIDIA_FALLBACK_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b"


def resolve_model_name(
    cfg: Settings,
    *,
    modality: AIModality | str | None = None,
    requested_model: str | None = None,
) -> str:
    """Return the model name the configured provider will be asked to use.

    AI_MODEL_NAME defaults to an NVIDIA model, so the other hosted providers fall back
    to their own default model when it still names one.
    """
    if requested_model and requested_model.strip():
        return requested_model.strip()

    provider_name = cfg.AI_PROVIDER.strip().lower()
    if provider_name == "mock":
        return cfg.AI_MODEL_NAME

    modality_val = (
        modality.value
        if isinstance(modality, AIModality)
        else (str(modality).strip().lower() if modality else None)
    )
    if provider_name in {"google", "gemini"} and modality_val == "video":
        if "nvidia/" not in cfg.AI_MODEL_NAME and cfg.AI_MODEL_NAME.strip():
            return cfg.AI_MODEL_NAME.strip()
        return cfg.AI_DEFAULT_VIDEO_MODEL

    if provider_name == "nvidia":
        return cfg.AI_MODEL_NAME or _NVIDIA_FALLBACK_MODEL
    if "nvidia/" not in cfg.AI_MODEL_NAME:
        return cfg.AI_MODEL_NAME
    if provider_name == "openai":
        return cfg.AI_OPENAI_DEFAULT_MODEL
    if provider_name == "anthropic":
        return cfg.AI_ANTHROPIC_DEFAULT_MODEL
    return cfg.AI_GOOGLE_DEFAULT_MODEL


def get_shared_throttle(requests_per_minute: int = 40) -> SlidingWindowThrottle:
    """Return the singleton process-level rate limiting throttle."""
    global _shared_throttle
    if _shared_throttle is None or _shared_throttle.requests_per_minute != requests_per_minute:
        _shared_throttle = SlidingWindowThrottle(requests_per_minute=requests_per_minute)
    return _shared_throttle


def reset_shared_throttle() -> None:
    """Reset the singleton throttle instance (useful in tests)."""
    global _shared_throttle
    if _shared_throttle is not None:
        _shared_throttle.reset()


def get_provider(
    settings: Settings | None = None,
    *,
    http_client: httpx.AsyncClient | None = None,
    throttle: SlidingWindowThrottle | None = None,
    model: str | None = None,
    modality: AIModality | str | None = None,
) -> ModelProvider:
    """Select and instantiate a ModelProvider implementation according to AI_PROVIDER."""
    cfg = settings or get_settings()
    provider_name = cfg.AI_PROVIDER.strip().lower()

    active_throttle = (
        throttle if throttle is not None else get_shared_throttle(cfg.AI_REQUESTS_PER_MINUTE)
    )

    if provider_name == "mock":
        return MockProvider(
            mode=cfg.AI_MOCK_MODE,
            delay_seconds=cfg.AI_MOCK_DELAY_SECONDS,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            model=model or cfg.AI_MODEL_NAME,
            throttle=active_throttle,
        )

    if provider_name not in {"openai", "nvidia", "anthropic", "google", "gemini"}:
        msg = f"Unsupported AI_PROVIDER: '{cfg.AI_PROVIDER}'"
        raise ValueError(msg)

    resolved_model = resolve_model_name(cfg, modality=modality, requested_model=model)
    secret = cfg.ai_api_key()
    if secret is None:
        # NFR-22: no key in local development is not fatal; calls fail, the API keeps working.
        return UnconfiguredProvider(provider=provider_name, model=resolved_model)
    api_key = secret.get_secret_value()
    on_nvidia_url = "integrate.api.nvidia.com" in cfg.AI_BASE_URL

    if provider_name == "openai":
        return OpenAIProvider(
            base_url="https://api.openai.com/v1" if on_nvidia_url else cfg.AI_BASE_URL,
            api_key=api_key,
            model=resolved_model,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    if provider_name == "nvidia":
        return OpenAIProvider(
            base_url=cfg.AI_BASE_URL,
            api_key=api_key,
            model=resolved_model,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    if provider_name == "anthropic":
        return AnthropicProvider(
            base_url="https://api.anthropic.com/v1" if on_nvidia_url else cfg.AI_BASE_URL,
            api_key=api_key,
            model=resolved_model,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    return GoogleGeminiProvider(
        base_url=(
            "https://generativelanguage.googleapis.com/v1beta" if on_nvidia_url else cfg.AI_BASE_URL
        ),
        api_key=api_key,
        model=resolved_model,
        timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
        max_retries=cfg.AI_MAX_RETRIES,
        throttle=active_throttle,
        client=http_client,
    )
