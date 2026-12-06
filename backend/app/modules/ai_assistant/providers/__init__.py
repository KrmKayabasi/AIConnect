"""AI Assistant Model Provider Package (WBS-10.1a).

Exposes provider interfaces, typed requests/results, errors, and the factory function.
"""

from .base import (
    MediaInput,
    ModelProvider,
    ProviderRequest,
    ProviderResult,
    SlidingWindowThrottle,
)
from .errors import (
    ProviderBadResponse,
    ProviderError,
    ProviderRateLimited,
    ProviderTimeout,
    ProviderUnavailable,
    ProviderUnsupportedMedia,
)
from .factory import get_provider, get_shared_throttle, reset_shared_throttle, resolve_model_name
from .unconfigured import UNCONFIGURED_ERROR_CODE, UnconfiguredProvider

__all__ = [
    "MediaInput",
    "ModelProvider",
    "ProviderBadResponse",
    "ProviderError",
    "ProviderRateLimited",
    "ProviderRequest",
    "ProviderResult",
    "ProviderTimeout",
    "ProviderUnavailable",
    "ProviderUnsupportedMedia",
    "SlidingWindowThrottle",
    "UNCONFIGURED_ERROR_CODE",
    "UnconfiguredProvider",
    "get_provider",
    "get_shared_throttle",
    "reset_shared_throttle",
    "resolve_model_name",
]
