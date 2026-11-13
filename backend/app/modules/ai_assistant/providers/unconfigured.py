"""Stand-in provider used when AI_PROVIDER needs an API key that is not set (NFR-22).

The application still starts without a key in local development; only model calls fail,
with ProviderUnavailable, so the rest of the API keeps working.
"""

from .base import ModelProvider, ProviderRequest, ProviderResult
from .errors import ProviderUnavailable

UNCONFIGURED_ERROR_CODE = "PROVIDER_UNCONFIGURED"


class UnconfiguredProvider(ModelProvider):
    """Provider whose every call raises ProviderUnavailable without contacting anyone."""

    def __init__(self, provider: str, model: str = "") -> None:
        super().__init__(throttle=None)
        self.provider = provider
        self.model = model

    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        msg = f"AI provider '{self.provider}' is not configured: no API key is set."
        raise ProviderUnavailable(
            msg,
            error_code=UNCONFIGURED_ERROR_CODE,
            status_code=503,
            retryable=False,
        )
