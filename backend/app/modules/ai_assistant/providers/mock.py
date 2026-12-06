"""Deterministic mock model provider for tests and local demonstrations (FR-61, R-06).

Supports modes:
- 'succeed': returns deterministic responses per AIRequestKind with token counts.
- 'fail': immediately raises ProviderUnavailable.
- 'slow': sleeps AI_MOCK_DELAY_SECONDS; raises ProviderTimeout if delay exceeds timeout.
"""

import asyncio
from typing import Literal

from .base import ModelProvider, ProviderRequest, ProviderResult, SlidingWindowThrottle
from .errors import ProviderTimeout, ProviderUnavailable


class MockProvider(ModelProvider):
    """Deterministic mock provider simulating success, failure, and slow latency."""

    def __init__(
        self,
        mode: Literal["succeed", "fail", "slow"] = "succeed",
        delay_seconds: float = 0.0,
        timeout_seconds: float = 60.0,
        model: str = "mock-model",
        throttle: SlidingWindowThrottle | None = None,
    ) -> None:
        super().__init__(throttle=throttle, timeout_seconds=timeout_seconds)
        normalized_mode = str(mode).strip().lower()
        if normalized_mode not in {"succeed", "fail", "slow"}:
            msg = f"Invalid MockProvider mode: '{mode}'. Must be 'succeed', 'fail', or 'slow'."
            raise ValueError(msg)
        self.mode: Literal["succeed", "fail", "slow"] = normalized_mode  # type: ignore[assignment]
        self.delay_seconds = delay_seconds
        self.model = model

    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        if self.mode == "fail":
            msg = "Mock provider failure triggered by AI_MOCK_MODE=fail"
            raise ProviderUnavailable(
                msg,
                error_code="PROVIDER_UNAVAILABLE",
                status_code=503,
            )

        if self.mode == "slow":
            if self.delay_seconds > self.timeout_seconds:
                msg = (
                    f"Mock request timed out after {self.delay_seconds:.1f}s "
                    f"(configured timeout: {self.timeout_seconds:.1f}s)"
                )
                raise ProviderTimeout(
                    msg,
                    error_code="PROVIDER_TIMEOUT",
                    status_code=408,
                )
            if self.delay_seconds > 0:
                await asyncio.sleep(self.delay_seconds)

        kind_str = str(request.kind).lower()
        if "media_inference" in kind_str:
            media_count = len(request.media)
            if request.has_video:
                video_types = ", ".join(
                    dict.fromkeys(
                        item.content_type
                        for item in request.media
                        if item.content_type.strip().lower().startswith("video/")
                    )
                )
                prompt_note = (
                    f" Answering prompt '{request.prompt}'." if request.prompt.strip() else ""
                )
                text = (
                    f"Mock video caption: Analyzed {media_count} video clip(s) ({video_types}). "
                    f"Sequence demonstrates key frames and technical transitions.{prompt_note}"
                )
                input_tokens = 320
                output_tokens = 65
            else:
                text = (
                    f"Mock media inference: Analyzed {media_count} media asset(s). "
                    f"Technical diagram showing architecture for '{request.prompt}'."
                )
                input_tokens = 120
                output_tokens = 45
        elif "post_draft" in kind_str:
            text = (
                f"Mock post draft: High-performance architecture overview. "
                f"Addressing '{request.prompt}' with modular boundaries and scalability."
            )
            input_tokens = 80
            output_tokens = 60
        elif "post_edit" in kind_str:
            source = request.source_text or ""
            text = f"Mock post edit: Refined '{source}' following instruction '{request.prompt}'."
            input_tokens = 95
            output_tokens = 50
        else:
            text = f"Mock response for prompt: {request.prompt}"
            input_tokens = 50
            output_tokens = 30

        return ProviderResult(
            text=text,
            model=self.model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
