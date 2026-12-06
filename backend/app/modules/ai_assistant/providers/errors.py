"""Stable exception hierarchy for external AI model providers.

Each exception carries an `error_code` matching `ai_requests.error_code`
and explicit `retryable` and `status_code` properties.
"""


class ProviderError(Exception):
    """Base exception for all AI model provider failures."""

    error_code: str = "PROVIDER_ERROR"
    retryable: bool = False
    status_code: int | None = None

    def __init__(
        self,
        message: str,
        *,
        error_code: str | None = None,
        status_code: int | None = None,
        retryable: bool | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if error_code is not None:
            self.error_code = error_code
        if status_code is not None:
            self.status_code = status_code
        if retryable is not None:
            self.retryable = retryable

    def __str__(self) -> str:
        code_str = f"[{self.error_code}] " if self.error_code else ""
        return f"{code_str}{self.message}"


class ProviderUnavailable(ProviderError):
    """Provider endpoint is unreachable, down, or returned a 5xx / connection error."""

    error_code: str = "PROVIDER_UNAVAILABLE"
    retryable: bool = True


class ProviderTimeout(ProviderError):
    """Provider call exceeded timeout limit (FR-62, NFR-13)."""

    error_code: str = "PROVIDER_TIMEOUT"
    retryable: bool = True


class ProviderRateLimited(ProviderError):
    """Provider rate limit or quota exceeded (429 or process-level throttle)."""

    error_code: str = "PROVIDER_RATE_LIMITED"
    retryable: bool = False


class ProviderBadResponse(ProviderError):
    """Provider returned a malformed response, client error (4xx), or unexpected schema."""

    error_code: str = "PROVIDER_BAD_RESPONSE"
    retryable: bool = False


class ProviderUnsupportedMedia(ProviderError):
    """Provider or model does not support one or more attached media types (e.g. video)."""

    error_code: str = "PROVIDER_UNSUPPORTED_MEDIA"
    retryable: bool = False
