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
)
from .factory import get_provider, get_shared_throttle, reset_shared_throttle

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
    "SlidingWindowThrottle",
    "get_provider",
    "get_shared_throttle",
    "reset_shared_throttle",
]
