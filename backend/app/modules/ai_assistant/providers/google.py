"""Google Gemini model provider adapter.

Targets the Gemini REST API:
- Endpoint: POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
- Header: x-goog-api-key
- Multimodal: inline_data with mime_type and base64 data
"""

import base64
from typing import Any

import httpx

from app.modules.ai_assistant.prompts import render_prompt
from app.modules.ai_assistant.registry import AIModality, find_model

from ._http import execute_http_request
from .base import ModelProvider, ProviderRequest, ProviderResult, SlidingWindowThrottle
from .errors import ProviderBadResponse, ProviderUnsupportedMedia


class GoogleGeminiProvider(ModelProvider):
    """Adapter for Google Gemini generateContent API."""

    def __init__(
        self,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        api_key: str = "",
        model: str = "gemini-3.5-flash-lite",
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        base_backoff: float = 0.5,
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
        self._client = client

    def _build_payload(self, request: ProviderRequest) -> dict[str, Any]:
        if request.has_video:
            spec = find_model(self.model)
            if spec is not None and spec.modality == AIModality.IMAGE:
                msg = f"Model '{self.model}' does not support video inference."
                raise ProviderUnsupportedMedia(msg, retryable=False)

        prompt_text = render_prompt(request)

        parts: list[dict[str, Any]] = []
        for media_item in request.media:
            b64_data = base64.b64encode(media_item.data).decode("utf-8")
            parts.append(
                {
                    "inline_data": {
                        "mime_type": media_item.content_type,
                        "data": b64_data,
                    }
                }
            )
        parts.append({"text": prompt_text})

        return {
            "contents": [
                {
                    "role": "user",
                    "parts": parts,
                }
            ]
        }

    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        spec = find_model(self.model)
        model_slug = spec.id if spec else self.model.strip().replace(" ", "-")
        endpoint = f"{self.base_url}/models/{model_slug}:generateContent"
        headers = {
            "Content-Type": "application/json",
        }
        if self.api_key:
            headers["x-goog-api-key"] = self.api_key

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

        prompt_feedback = data.get("promptFeedback")
        if isinstance(prompt_feedback, dict) and prompt_feedback.get("blockReason"):
            block_reason = prompt_feedback.get("blockReason")
            msg = f"Google Gemini prompt blocked by safety filter: {block_reason}"
            raise ProviderBadResponse(msg, status_code=200)

        candidates = data.get("candidates")
        if not candidates or not isinstance(candidates, list):
            msg = "Google Gemini response missing candidates array"
            raise ProviderBadResponse(msg, status_code=200)

        first_candidate = candidates[0]
        if not isinstance(first_candidate, dict):
            msg = "Google Gemini candidate element is not a dictionary"
            raise ProviderBadResponse(msg, status_code=200)

        finish_reason = first_candidate.get("finishReason")
        if finish_reason in {"SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT"}:
            msg = f"Google Gemini candidate generation blocked: finishReason={finish_reason}"
            raise ProviderBadResponse(msg, status_code=200)

        candidate_content = first_candidate.get("content")
        content = candidate_content if isinstance(candidate_content, dict) else {}
        parts = content.get("parts") if isinstance(content.get("parts"), list) else []
        text_parts = [
            part.get("text", "") for part in parts if isinstance(part, dict) and "text" in part
        ]
        response_text = "".join(text_parts)

        usage = data.get("usageMetadata") if isinstance(data.get("usageMetadata"), dict) else {}
        input_tokens = int(usage.get("promptTokenCount") or 0)
        output_tokens = int(usage.get("candidatesTokenCount") or 0)

        returned_model = str(data.get("modelVersion") or model_slug)

        return ProviderResult(
            text=response_text,
            model=returned_model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
