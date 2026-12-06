"""Provider-agnostic interface and data models for AI external model providers.

This module exposes pure domain structures (ProviderRequest, ProviderResult, MediaInput)
and the ModelProvider abstract base class.
CRITICAL INVARIANT: Zero `httpx` imports or types may leak from or appear in this file.
"""

import asyncio
import time
from abc import ABC, abstractmethod
from collections import deque
from collections.abc import Sequence
from dataclasses import dataclass

from .errors import ProviderRateLimited


@dataclass(frozen=True)
class MediaInput:
    """One binary media asset attached to an inference request."""

    data: bytes
    content_type: str
    filename: str | None = None


@dataclass(frozen=True)
class ProviderRequest:
    """Typed input payload passed to a ModelProvider."""

    kind: str
    prompt: str
    source_text: str | None = None
    media: tuple[MediaInput, ...] = ()

    def __init__(
        self,
        kind: str,
        prompt: str,
        source_text: str | None = None,
        media: Sequence[MediaInput] | None = None,
        media_bytes: bytes | None = None,
        media_content_type: str | None = None,
        media_filename: str | None = None,
    ) -> None:
        media_list: list[MediaInput] = list(media) if media else []
        if media_bytes is not None:
            content_type = media_content_type or "application/octet-stream"
            media_list.append(
                MediaInput(
                    data=media_bytes,
                    content_type=content_type,
                    filename=media_filename,
                )
            )
        resolved_kind = kind.value if hasattr(kind, "value") else str(kind)
        object.__setattr__(self, "kind", str(resolved_kind))
        object.__setattr__(self, "prompt", prompt)
        object.__setattr__(self, "source_text", source_text)
        object.__setattr__(self, "media", tuple(media_list))

    @property
    def has_video(self) -> bool:
        """Return True when any attached media item has a video MIME type."""
        return any(item.content_type.strip().lower().startswith("video/") for item in self.media)


@dataclass(frozen=True)
class ProviderResult:
    """Typed response produced by a ModelProvider."""

    text: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: int = 0


class SlidingWindowThrottle:
    """Process-level sliding window rate limiter.

    Enforces that at most `requests_per_minute` calls occur within a rolling 60-second window.
    If the threshold is exceeded, raises ProviderRateLimited immediately without sleeping.
    """

    def __init__(self, requests_per_minute: int = 40, window_seconds: float = 60.0) -> None:
        if requests_per_minute < 1:
            msg = "requests_per_minute must be at least 1"
            raise ValueError(msg)
        self.requests_per_minute = requests_per_minute
        self.window_seconds = window_seconds
        self._lock = asyncio.Lock()
        self._call_timestamps: deque[float] = deque()

    async def acquire(self) -> None:
        """Record a call timestamp, or raise ProviderRateLimited if quota is exceeded."""
        async with self._lock:
            now = time.monotonic()
            threshold = now - self.window_seconds
            while self._call_timestamps and self._call_timestamps[0] <= threshold:
                self._call_timestamps.popleft()

            if len(self._call_timestamps) >= self.requests_per_minute:
                msg = (
                    f"Process rate limit of {self.requests_per_minute} requests per minute "
                    f"exceeded ({len(self._call_timestamps)} calls in window)."
                )
                raise ProviderRateLimited(
                    msg,
                    error_code="PROVIDER_RATE_LIMITED",
                    retryable=False,
                )

            self._call_timestamps.append(now)

    def reset(self) -> None:
        """Clear recorded timestamps (used by tests)."""
        self._call_timestamps.clear()


class ModelProvider(ABC):
    """Abstract base class for all external AI model providers."""

    def __init__(
        self,
        *,
        throttle: SlidingWindowThrottle | None = None,
        timeout_seconds: float = 60.0,
    ) -> None:
        self.throttle = throttle
        self.timeout_seconds = timeout_seconds

    async def generate(self, request: ProviderRequest) -> ProviderResult:
        """Execute model inference with process-level throttling and latency measurement."""
        if self.throttle is not None:
            await self.throttle.acquire()

        start_time = time.perf_counter()
        result = await self._generate(request)
        measured_latency_ms = int((time.perf_counter() - start_time) * 1000)

        # Attach measured latency if provider returned 0 or default
        if result.latency_ms <= 0:
            return ProviderResult(
                text=result.text,
                model=result.model,
                input_tokens=result.input_tokens,
                output_tokens=result.output_tokens,
                latency_ms=measured_latency_ms,
            )
        return result

    # Allow complete as alias for generate
    complete = generate

    @abstractmethod
    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        """Provider-specific implementation."""
