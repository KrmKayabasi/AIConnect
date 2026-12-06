"""OpenAI model provider adapter (supports OpenAI, NVIDIA NIM, Groq, OpenRouter).

Pre-configured to work out of the box with NVIDIA NIM endpoints:
- Base URL: https://integrate.api.nvidia.com/v1
- Default Model: nvidia/nemotron-3.5-super-vl-120b-a12b
"""

import base64
from typing import Any

import httpx

from app.modules.ai_assistant.prompts import render_prompt
from app.modules.ai_assistant.registry import find_model

from ._http import execute_http_request
from .base import ModelProvider, ProviderRequest, ProviderResult, SlidingWindowThrottle
from .errors import ProviderBadResponse, ProviderUnsupportedMedia


class OpenAIProvider(ModelProvider):
    """Adapter for OpenAI-compatible chat completion APIs, including NVIDIA NIM."""

    def __init__(
        self,
        base_url: str | None = None,
        api_key: str = "",
        model: str = "nvidia/nemotron-3.5-super-vl-120b-a12b",
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        base_backoff: float = 0.5,
        throttle: SlidingWindowThrottle | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(throttle=throttle, timeout_seconds=timeout_seconds)
        spec = find_model(model)
        self.model = spec.id if spec else model.strip()
        if base_url is not None:
            self.base_url = base_url.rstrip("/")
        elif spec and spec.provider == "openai":
            self.base_url = "https://api.openai.com/v1"
        else:
            self.base_url = "https://integrate.api.nvidia.com/v1"
        self.api_key = api_key
        self.max_retries = max_retries
        self.base_backoff = base_backoff
        self._client = client

    def _build_payload(self, request: ProviderRequest) -> dict[str, Any]:
        if request.has_video:
            msg = (
                f"Model '{self.model}' on OpenAI-compatible provider "
                "does not support video inference."
            )
            raise ProviderUnsupportedMedia(msg, retryable=False)

        prompt_text = render_prompt(request)

        if not request.media:
            messages = [{"role": "user", "content": prompt_text}]
        else:
            content: list[dict[str, Any]] = [{"type": "text", "text": prompt_text}]
            for media_item in request.media:
                b64_data = base64.b64encode(media_item.data).decode("utf-8")
                mime_type = media_item.content_type
                data_url = f"data:{mime_type};base64,{b64_data}"
                content.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": data_url},
                    }
                )
            messages = [{"role": "user", "content": content}]

        spec = find_model(self.model)
        model_id = spec.id if spec else self.model.strip()

        return {
            "model": model_id,
            "messages": messages,
        }

    async def _generate(self, request: ProviderRequest) -> ProviderResult:
        endpoint = f"{self.base_url}/chat/completions"
        headers = {
            "Content-Type": "application/json",
        }
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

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

        choices = data.get("choices")
        if not choices or not isinstance(choices, list):
            msg = "OpenAI response missing choices array"
            raise ProviderBadResponse(msg, status_code=200)

        first_choice = choices[0]
        if not isinstance(first_choice, dict):
            msg = "OpenAI choice element is not a dictionary"
            raise ProviderBadResponse(msg, status_code=200)

        message = first_choice.get("message")
        if isinstance(message, dict):
            content = message.get("content")
            if content is not None and (not isinstance(content, str) or content.strip()):
                if isinstance(content, str):
                    response_text = content
                elif isinstance(content, list):
                    response_text = "".join(
                        part.get("text", "")
                        for part in content
                        if isinstance(part, dict) and "text" in part
                    )
                else:
                    response_text = str(content)
            elif message.get("reasoning_content"):
                response_text = str(message.get("reasoning_content"))
            elif message.get("refusal"):
                response_text = str(message.get("refusal"))
            elif content is not None and isinstance(content, str):
                response_text = content
            else:
                response_text = ""
        elif "text" in first_choice and isinstance(first_choice["text"], str):
            response_text = first_choice["text"]
        else:
            msg = "OpenAI choice missing valid message or text payload"
            raise ProviderBadResponse(msg, status_code=200)

        usage = data.get("usage") if isinstance(data.get("usage"), dict) else {}
        input_tokens = int(usage.get("prompt_tokens") or 0)
        output_tokens = int(usage.get("completion_tokens") or 0)
        spec = find_model(self.model)
        model_id = spec.id if spec else self.model.strip()
        returned_model = str(data.get("model") or model_id)

        return ProviderResult(
            text=response_text,
            model=returned_model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )


# Backward-compatible alias
OpenAICompatibleProvider = OpenAIProvider
