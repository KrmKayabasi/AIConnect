"""Provider factory selecting model client implementations based on configuration."""

import httpx

from app.core.config import Settings, get_settings

from .anthropic import AnthropicProvider
from .base import ModelProvider, SlidingWindowThrottle
from .google import GoogleGeminiProvider
from .mock import MockProvider
from .openai_compat import OpenAICompatibleProvider

_shared_throttle: SlidingWindowThrottle | None = None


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
            model=cfg.AI_MODEL_NAME,
            throttle=active_throttle,
        )

    if provider_name in {"openai", "nvidia"}:
        return OpenAICompatibleProvider(
            base_url=cfg.AI_BASE_URL,
            api_key=cfg.AI_API_KEY,
            model=cfg.AI_MODEL_NAME,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    if provider_name == "anthropic":
        base_url = (
            cfg.AI_BASE_URL
            if "integrate.api.nvidia.com" not in cfg.AI_BASE_URL
            else "https://api.anthropic.com/v1"
        )
        model = (
            cfg.AI_MODEL_NAME
            if "nvidia/" not in cfg.AI_MODEL_NAME
            else "claude-3-5-sonnet-20241022"
        )
        return AnthropicProvider(
            base_url=base_url,
            api_key=cfg.AI_API_KEY,
            model=model,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    if provider_name in {"google", "gemini"}:
        base_url = (
            cfg.AI_BASE_URL
            if "integrate.api.nvidia.com" not in cfg.AI_BASE_URL
            else "https://generativelanguage.googleapis.com/v1beta"
        )
        model = cfg.AI_MODEL_NAME if "nvidia/" not in cfg.AI_MODEL_NAME else "gemini-1.5-flash"
        return GoogleGeminiProvider(
            base_url=base_url,
            api_key=cfg.AI_API_KEY,
            model=model,
            timeout_seconds=cfg.AI_TIMEOUT_SECONDS,
            max_retries=cfg.AI_MAX_RETRIES,
            throttle=active_throttle,
            client=http_client,
        )

    msg = f"Unsupported AI_PROVIDER: '{cfg.AI_PROVIDER}'"
    raise ValueError(msg)
