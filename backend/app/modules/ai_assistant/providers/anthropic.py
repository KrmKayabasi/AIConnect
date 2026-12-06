"""Anthropic Messages API model provider adapter.

Targets the Anthropic Messages API:
- Endpoint: POST https://api.anthropic.com/v1/messages
- Headers: x-api-key, anthropic-version: 2026-10-21
- Multimodal: image content blocks with base64 data
"""

import base64
from typing import Any

import httpx

from app.modules.ai_assistant.prompts import render_prompt
from app.modules.ai_assistant.registry import find_model

from ._http import execute_http_request
from .base import ModelProvider, ProviderRequest, ProviderResult, SlidingWindowThrottle
from .errors import ProviderBadResponse, ProviderUnsupportedMedia


class AnthropicProvider(ModelProvider):
    """Adapter for Anthropic Messages API."""

    def __init__(
        self,
        base_url: str = "https://api.anthropic.com/v1",
        api_key: str = "",
        model: str = "claude-haiku-5-5",
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        base_backoff: float = 0.5,
        max_tokens: int = 4096,
        throttle: SlidingWindowThrottle | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(throttle=throttle, timeout_seconds=timeout_seconds)
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        spec = find_model(model)
        self.model = spec.id if spec else model.strip()
        self.max_retries = max_retries
        self.base_backoff = base_backoff
        self.max_tokens = max_tokens
        self._client = client

    def _build_payload(self, request: ProviderRequest) -> dict[str, Any]:
        if request.has_video:
            msg = f"Model '{self.model}' on Anthropic provider does not support video inference."
            raise ProviderUnsupportedMedia(msg, retryable=False)

        prompt_text = render_prompt(request)

        if not request.media:
            messages = [{"role": "user", "content": prompt_text}]
        else:
            content: list[dict[str, Any]] = []
            for media_item in request.media:
                b64_data = base64.b64encode(media_item.data).decode("utf-8")
                content.append(
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": media_item.content_type,
                            "data": b64_data,
                        },
                    }
                )
            content.append({"type": "text", "text": prompt_text})
            messages = [{"role": "user", "content": content}]

        spec = find_model(self.model)
        model_id = spec.id if spec else self.model.strip()

        return {
            "model": model_id,
            "max_tokens": self.max_tokens,
            "messages": messages,
        }

    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        endpoint = (
            self.base_url if self.base_url.endswith("/messages") else f"{self.base_url}/messages"
        )
        headers = {
            "Content-Type": "application/json",
            "anthropic-version": "2026-10-21",
        }
        if self.api_key:
            headers["x-api-key"] = self.api_key

        payload = self._build_payload(request)

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_seconds)

        try:
            data = await execute_http_request(
                client=client,
                method="POST",
                url=endpoint,
                headers=headers,
                json_data=payload,
                timeout_seconds=self.timeout_seconds,
                max_retries=self.max_retries,
                base_backoff=self.base_backoff,
            )
        finally:
            if owns_client:
                await client.aclose()

        if data.get("type") == "error" or "error" in data:
            error_detail = data.get("error")
            msg = f"Anthropic API returned error payload: {error_detail}"
            raise ProviderBadResponse(msg, status_code=200)

        content_blocks = data.get("content")
        if not content_blocks or not isinstance(content_blocks, list):
            msg = "Anthropic response missing content array"
            raise ProviderBadResponse(msg, status_code=200)

        text_parts = [
            block.get("text", "")
            for block in content_blocks
            if isinstance(block, dict) and block.get("type") == "text"
        ]
        response_text = "".join(text_parts)

        usage = data.get("usage") if isinstance(data.get("usage"), dict) else {}
        input_tokens = int(usage.get("input_tokens") or 0)
        output_tokens = int(usage.get("output_tokens") or 0)
        spec = find_model(self.model)
        model_id = spec.id if spec else self.model.strip()
        returned_model = str(data.get("model") or model_id)

        return ProviderResult(
            text=response_text,
            model=returned_model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
