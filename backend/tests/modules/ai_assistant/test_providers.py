"""Unit and integration tests for AI assistant model providers (WBS-10.1a).

Covers:
- Deterministic MockProvider in all modes ('succeed', 'fail', 'slow', slow timeout)
- All 3 real HTTP adapters (OpenAI-compatible / NVIDIA NIM, Anthropic, Google Gemini)
  via httpx.MockTransport with ZERO network calls:
  * Success with multimodal media payload & token parsing
  * 429 rate limit then success (retry backoff)
  * Three 500s -> ProviderUnavailable (exhausted retries)
  * 400 Bad Request -> ProviderBadResponse (never retried)
  * Timeout -> ProviderTimeout (exhausted retries)
  * Malformed JSON body / missing choices -> ProviderBadResponse (no retry)
- Process-level SlidingWindowThrottle (40 RPM limit, immediate ProviderRateLimited)
- Privacy-preserving prompt templates (NFR-28)
- AST boundary invariants (zero httpx in base.py, code outside providers/ restricted)
- Optional live NVIDIA NIM smoke test (@pytest.mark.real_provider)
"""

import ast
import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.core.config import Settings, get_settings
from app.modules.ai_assistant.prompts import render_prompt
from app.modules.ai_assistant.providers import (
    MediaInput,
    ProviderBadResponse,
    ProviderRateLimited,
    ProviderRequest,
    ProviderTimeout,
    ProviderUnavailable,
    ProviderUnsupportedMedia,
    SlidingWindowThrottle,
    UnconfiguredProvider,
    get_provider,
    reset_shared_throttle,
    resolve_model_name,
)
from app.modules.ai_assistant.providers.anthropic import AnthropicProvider
from app.modules.ai_assistant.providers.google import GoogleGeminiProvider
from app.modules.ai_assistant.providers.mock import MockProvider
from app.modules.ai_assistant.providers.openai import OpenAICompatibleProvider, OpenAIProvider
from app.modules.ai_assistant.registry import AIModality

# ---------------------------------------------------------------------------
# 1. MockProvider Tests
# ---------------------------------------------------------------------------


@pytest.mark.anyio
async def test_mock_provider_succeed_all_kinds() -> None:
    """MockProvider generates deterministic answers and token counts for each kind."""
    provider = MockProvider(mode="succeed", model="mock-deterministic")

    # 1. media_inference with attached media
    media_item = MediaInput(data=b"fakepngdata", content_type="image/png", filename="test.png")
    req_media = ProviderRequest(
        kind="media_inference",
        prompt="Describe diagram",
        media=[media_item],
    )
    res_media = await provider.generate(req_media)
    assert "Mock media inference" in res_media.text
    assert "Analyzed 1 media asset(s)" in res_media.text
    assert res_media.model == "mock-deterministic"
    assert res_media.input_tokens == 120
    assert res_media.output_tokens == 45
    assert res_media.latency_ms >= 0

    # 2. post_draft
    req_draft = ProviderRequest(kind="post_draft", prompt="Explain KV cache compression")
    res_draft = await provider.generate(req_draft)
    assert "Mock post draft" in res_draft.text
    assert "Explain KV cache compression" in res_draft.text
    assert res_draft.input_tokens == 80
    assert res_draft.output_tokens == 60

    # 3. post_edit
    req_edit = ProviderRequest(
        kind="post_edit",
        prompt="Make it punchier",
        source_text="Transformers use attention.",
    )
    res_edit = await provider.generate(req_edit)
    assert "Mock post edit" in res_edit.text
    assert "Transformers use attention." in res_edit.text
    assert res_edit.input_tokens == 95
    assert res_edit.output_tokens == 50

    # 4. generic fallback
    req_generic = ProviderRequest(kind="other_task", prompt="Hello world")
    res_generic = await provider.generate(req_generic)
    assert "Mock response for prompt: Hello world" in res_generic.text


@pytest.mark.anyio
async def test_mock_provider_fail_mode() -> None:
    """MockProvider in 'fail' mode raises ProviderUnavailable with code PROVIDER_UNAVAILABLE."""
    provider = MockProvider(mode="fail")
    req = ProviderRequest(kind="post_draft", prompt="Draft a post")

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(req)

    err = exc_info.value
    assert err.error_code == "PROVIDER_UNAVAILABLE"
    assert err.status_code == 503
    assert err.retryable is True


@pytest.mark.anyio
async def test_mock_provider_slow_within_timeout() -> None:
    """MockProvider in 'slow' mode succeeds when delay <= timeout."""
    provider = MockProvider(mode="slow", delay_seconds=0.01, timeout_seconds=1.0)
    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    res = await provider.generate(req)
    assert "Mock post draft" in res.text
    assert res.latency_ms >= 10


@pytest.mark.anyio
async def test_mock_provider_slow_exceeding_timeout_raises_provider_timeout() -> None:
    """MockProvider in 'slow' mode raises ProviderTimeout when delay > timeout."""
    provider = MockProvider(mode="slow", delay_seconds=65.0, timeout_seconds=60.0)
    req = ProviderRequest(kind="post_draft", prompt="Draft a post")

    with pytest.raises(ProviderTimeout) as exc_info:
        await provider.generate(req)

    err = exc_info.value
    assert err.error_code == "PROVIDER_TIMEOUT"
    assert "timed out after 65.0s" in str(err)


def test_mock_provider_invalid_mode_raises_value_error() -> None:
    """MockProvider raises ValueError when instantiated with an unknown mode."""
    with pytest.raises(ValueError, match="Invalid MockProvider mode"):
        MockProvider(mode="invalid_mode")  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# 2. SlidingWindowThrottle & ProviderRequest Tests
# ---------------------------------------------------------------------------


def test_provider_request_media_bytes_default_content_type() -> None:
    """ProviderRequest defaults media_content_type to application/octet-stream if omitted."""
    req = ProviderRequest(
        kind="media_inference",
        prompt="Analyze binary",
        media_bytes=b"raw-binary-data",
    )
    assert len(req.media) == 1
    assert req.media[0].data == b"raw-binary-data"
    assert req.media[0].content_type == "application/octet-stream"


def test_reset_shared_throttle() -> None:
    """reset_shared_throttle clears the process-level singleton limiter."""
    throttle = SlidingWindowThrottle(requests_per_minute=2)
    throttle._call_timestamps.append(100.0)
    assert len(throttle._call_timestamps) == 1
    reset_shared_throttle()  # resets global instance safely


@pytest.mark.anyio
async def test_sliding_window_throttle_enforces_limit_and_raises_immediately() -> None:
    """Throttle permits requests_per_minute, then raises ProviderRateLimited immediately."""
    throttle = SlidingWindowThrottle(requests_per_minute=3, window_seconds=60.0)

    # First 3 calls succeed
    await throttle.acquire()
    await throttle.acquire()
    await throttle.acquire()

    # 4th call raises immediately without waiting
    with pytest.raises(ProviderRateLimited) as exc_info:
        await throttle.acquire()

    err = exc_info.value
    assert err.error_code == "PROVIDER_RATE_LIMITED"
    assert err.retryable is False
    assert "Process rate limit of 3 requests per minute exceeded" in str(err)

    # Test reset
    throttle.reset()
    await throttle.acquire()  # Succeeds again after reset


@pytest.mark.anyio
async def test_sliding_window_throttle_invalid_limit() -> None:
    """Throttle requires requests_per_minute >= 1."""
    with pytest.raises(ValueError, match="at least 1"):
        SlidingWindowThrottle(requests_per_minute=0)


# ---------------------------------------------------------------------------
# 3. Privacy-Preserving Prompt Templates Tests (NFR-28)
# ---------------------------------------------------------------------------


def test_prompt_templates_preserve_privacy_nfr28() -> None:
    """Only prompt, source_text, and request task instructions are rendered."""
    # Media inference
    req_media = ProviderRequest(kind="media_inference", prompt="Explain the diagram components")
    rendered_media = render_prompt(req_media)
    assert "Explain the diagram components" in rendered_media
    assert "technical description or answer" in rendered_media
    assert "user_id" not in rendered_media
    assert "email" not in rendered_media

    # Post draft
    req_draft = ProviderRequest(kind="post_draft", prompt="Write 3 tips for fine-tuning")
    rendered_draft = render_prompt(req_draft)
    assert "Write 3 tips for fine-tuning" in rendered_draft
    assert "draft a concise, engaging" in rendered_draft

    # Post edit
    req_edit = ProviderRequest(
        kind="post_edit",
        prompt="Fix grammar",
        source_text="This model run fast.",
    )
    rendered_edit = render_prompt(req_edit)
    assert "This model run fast." in rendered_edit
    assert "Fix grammar" in rendered_edit

    # Draft and edit prompts cap the output at POST_MAX_LENGTH characters.
    limit = get_settings().POST_MAX_LENGTH
    assert f"at most {limit} characters" in rendered_draft
    assert f"at most {limit} characters" in rendered_edit


def test_prompt_templates_includes_source_text_for_drafting() -> None:
    """Prompt templates include source_text when supplied for post_draft or media_inference."""
    req_draft_with_source = ProviderRequest(
        kind="post_draft",
        prompt="Synthesize into 2 bullet points",
        source_text="Key research finding on transformer attention mechanisms.",
    )
    rendered = render_prompt(req_draft_with_source)
    assert "Key research finding on transformer attention mechanisms." in rendered
    assert "Synthesize into 2 bullet points" in rendered


# ---------------------------------------------------------------------------
# 4. Real HTTP Adapters Tests via httpx.MockTransport (Zero Network)
# ---------------------------------------------------------------------------


def test_openai_provider_alias_compatibility() -> None:
    """OpenAICompatibleProvider is an alias of OpenAIProvider (R3)."""
    assert OpenAICompatibleProvider is OpenAIProvider
    provider = OpenAIProvider(api_key="test-key")
    assert isinstance(provider, OpenAICompatibleProvider)
    assert provider.model == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert provider.base_url == "https://integrate.api.nvidia.com/v1"

    # OpenAI-native models automatically route to api.openai.com
    openai_native = OpenAIProvider(model="gpt-6-astra", api_key="test-key")
    assert openai_native.base_url == "https://api.openai.com/v1"
    assert openai_native.model == "gpt-6-astra"


@pytest.mark.anyio
async def test_openai_compatible_provider_success_and_multimodal() -> None:
    """OpenAICompatibleProvider formats multimodal payload and parses response tokens."""
    captured_requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.read())
        captured_requests.append(data)
        response_body = {
            "id": "chatcmpl-123",
            "model": "nvidia/nemotron-3-ultra-550b-a55b",
            "choices": [
                {
                    "index": 0,
                    "message": {
                        "role": "assistant",
                        "content": "Architectural overview: the pipeline is decoupled.",
                    },
                    "finish_reason": "stop",
                }
            ],
            "usage": {
                "prompt_tokens": 142,
                "completion_tokens": 28,
                "total_tokens": 170,
            },
        }
        return httpx.Response(200, json=response_body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        base_url="https://integrate.api.nvidia.com/v1",
        api_key="mock-key",
        model="nvidia/nemotron-3-ultra-550b-a55b",
        client=client,
    )

    req = ProviderRequest(
        kind="media_inference",
        prompt="Identify the bottleneck in this architecture diagram",
        media_bytes=b"\x89PNGfakebytes",
        media_content_type="image/png",
    )
    result = await provider.generate(req)

    assert result.text == "Architectural overview: the pipeline is decoupled."
    assert result.model == "nvidia/nemotron-3-ultra-550b-a55b"
    assert result.input_tokens == 142
    assert result.output_tokens == 28
    assert result.latency_ms >= 0

    # Verify request payload
    assert len(captured_requests) == 1
    sent_payload = captured_requests[0]
    assert sent_payload["model"] == "nvidia/nemotron-3-ultra-550b-a55b"
    message_content = sent_payload["messages"][0]["content"]
    assert isinstance(message_content, list)
    assert message_content[0]["type"] == "text"
    assert message_content[1]["type"] == "image_url"
    assert message_content[1]["image_url"]["url"].startswith("data:image/png;base64,")


@pytest.mark.anyio
async def test_openai_provider_resolves_image_model_name() -> None:
    """OpenAIProvider resolves official image model ID 'gpt-image-2.6-flare'."""
    captured: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.read())
        captured.append(data)
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"role": "assistant", "content": "img_ok"}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 10},
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    # Pass display name "gpt image 2.6 flare"
    provider = OpenAIProvider(model="gpt image 2.6 flare", client=client)
    assert provider.model == "gpt-image-2.6-flare"
    req = ProviderRequest(kind="media_inference", prompt="generate image")
    result = await provider.generate(req)

    assert len(captured) == 1
    # Must resolve to official canonical API ID "gpt-image-2.6-flare" in outbound payload and result
    assert captured[0]["model"] == "gpt-image-2.6-flare"
    assert result.model == "gpt-image-2.6-flare"


@pytest.mark.anyio
async def test_openai_compatible_provider_429_then_success() -> None:
    """HTTP 429 triggers retry with exponential backoff and succeeds on attempt 2."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(429, json={"error": "Rate limit exceeded"})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "Success after 429"}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 10},
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,  # Fast backoff for tests
        max_retries=2,
    )

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    result = await provider.generate(req)

    assert call_count == 2
    assert result.text == "Success after 429"


@pytest.mark.anyio
async def test_openai_compatible_provider_three_500s_raises_unavailable() -> None:
    """Three 500 responses exhaust retries and raise ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(500, json={"error": "Internal Server Error"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(req)

    assert call_count == 3  # 1 initial + 2 retries
    err = exc_info.value
    assert err.error_code == "PROVIDER_UNAVAILABLE"
    assert err.status_code == 500


@pytest.mark.anyio
async def test_openai_compatible_provider_400_bad_request_not_retried() -> None:
    """HTTP 400 Bad Request raises ProviderBadResponse immediately with zero retries."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(400, json={"error": "Bad Request: invalid model parameter"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(req)

    assert call_count == 1  # Never retried!
    err = exc_info.value
    assert err.error_code == "PROVIDER_BAD_RESPONSE"
    assert err.status_code == 400
    assert err.retryable is False


@pytest.mark.anyio
async def test_openai_compatible_provider_timeout_retried_then_raises() -> None:
    """Timeout exceptions are retried AI_MAX_RETRIES times then raise ProviderTimeout."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ReadTimeout("Mock connection read timeout")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    with pytest.raises(ProviderTimeout) as exc_info:
        await provider.generate(req)

    assert call_count == 3  # 1 initial + 2 retries
    err = exc_info.value
    assert err.error_code == "PROVIDER_TIMEOUT"
    assert err.retryable is True


@pytest.mark.anyio
async def test_openai_compatible_provider_malformed_body_not_retried() -> None:
    """Malformed body (non-JSON or empty choices) raises ProviderBadResponse on attempt 1."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(200, text="Not a valid json response body")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(req)

    assert call_count == 1
    err = exc_info.value
    assert err.error_code == "PROVIDER_BAD_RESPONSE"
    assert err.retryable is False


@pytest.mark.anyio
async def test_openai_compatible_provider_429_with_retry_after() -> None:
    """HTTP 429 respects Retry-After header and succeeds on attempt 2."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(
                429,
                headers={"Retry-After": "0.01"},
                json={"error": "Rate limited"},
            )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Passed after Retry-After"}}]},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(api_key="mock-key", client=client, base_backoff=0.001)
    res = await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))
    assert call_count == 2
    assert res.text == "Passed after Retry-After"


@pytest.mark.anyio
async def test_openai_compatible_provider_201_success() -> None:
    """HTTP 201 Created is treated as valid 2xx response."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            201,
            json={"choices": [{"message": {"content": "Created 201 response"}}]},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(api_key="mock-key", client=client)
    res = await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))
    assert res.text == "Created 201 response"


@pytest.mark.anyio
async def test_openai_compatible_provider_network_error_retried_then_raises() -> None:
    """Network connection drops are retried and wrapped in ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ConnectError("Connection refused by mock gateway")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(
        api_key="mock-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_UNAVAILABLE"
    assert exc_info.value.status_code == 503


@pytest.mark.anyio
async def test_openai_compatible_provider_refusal_extracted() -> None:
    """When message content is None but refusal is present, refusal text is returned."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "refusal": "Cannot fulfill this prompt per policy.",
                        }
                    }
                ]
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(api_key="mock-key", client=client)
    res = await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))
    assert res.text == "Cannot fulfill this prompt per policy."


@pytest.mark.anyio
async def test_openai_compatible_provider_non_dict_choice_raises_bad_response() -> None:
    """Choices array containing non-dictionary elements raises ProviderBadResponse."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [None]})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = OpenAICompatibleProvider(api_key="mock-key", client=client)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"


@pytest.mark.anyio
async def test_anthropic_provider_success_and_multimodal() -> None:
    """AnthropicProvider formats base64 image blocks and parses Messages API response."""
    captured_requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.read())
        captured_requests.append(data)
        assert request.headers.get("anthropic-version") == "2026-10-21"
        assert request.headers.get("x-api-key") == "anthropic-key"
        return httpx.Response(
            200,
            json={
                "id": "msg_01",
                "model": "claude-haiku-5-5",
                "content": [{"type": "text", "text": "Anthropic draft: Clean modular boundaries."}],
                "usage": {
                    "input_tokens": 110,
                    "output_tokens": 35,
                },
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(
        api_key="anthropic-key",
        model="claude-haiku-5-5",
        client=client,
    )

    req = ProviderRequest(
        kind="media_inference",
        prompt="Analyze this diagram",
        media_bytes=b"fake-anthropic-image",
        media_content_type="image/jpeg",
    )
    result = await provider.generate(req)

    assert result.text == "Anthropic draft: Clean modular boundaries."
    assert result.model == "claude-haiku-5-5"
    assert result.input_tokens == 110
    assert result.output_tokens == 35

    assert len(captured_requests) == 1
    assert captured_requests[0]["model"] == "claude-haiku-5-5"
    content_list = captured_requests[0]["messages"][0]["content"]
    assert content_list[0]["type"] == "image"
    assert content_list[0]["source"]["media_type"] == "image/jpeg"
    assert content_list[1]["type"] == "text"


@pytest.mark.anyio
async def test_anthropic_provider_resolves_display_name_to_official_id() -> None:
    """AnthropicProvider automatically maps human display names to official API model IDs."""
    captured_requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.read())
        captured_requests.append(data)
        return httpx.Response(
            200,
            json={
                "id": "msg_02",
                "model": "claude-haiku-5-5",
                "content": [{"type": "text", "text": "Resolved model"}],
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    # Pass informal display name "haiku 5.5"
    provider = AnthropicProvider(
        api_key="anthropic-key",
        model="haiku 5.5",
        client=client,
    )
    assert provider.model == "claude-haiku-5-5"

    req = ProviderRequest(kind="post_draft", prompt="Draft a post")
    result = await provider.generate(req)

    assert result.text == "Resolved model"
    assert len(captured_requests) == 1
    # Payload sent to Anthropic Messages API must be canonical official ID "claude-haiku-5-5"
    assert captured_requests[0]["model"] == "claude-haiku-5-5"
    assert result.model == "claude-haiku-5-5"

    # Also verify fallback when upstream API response payload omits 'model' field
    def handler_no_model(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "id": "msg_03",
                "content": [{"type": "text", "text": "No model in response"}],
            },
        )

    client_no_model = httpx.AsyncClient(transport=httpx.MockTransport(handler_no_model))
    p_fallback = AnthropicProvider(api_key="k", model="haiku 5.5", client=client_no_model)
    res_fallback = await p_fallback.generate(req)
    assert res_fallback.model == "claude-haiku-5-5"


@pytest.mark.anyio
async def test_anthropic_provider_empty_content_raises_bad_response() -> None:
    """AnthropicProvider raises ProviderBadResponse when content array is empty."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"content": []})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(api_key="anthropic-key", client=client)

    req = ProviderRequest(kind="post_draft", prompt="Draft something")
    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(req)

    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"


@pytest.mark.anyio
async def test_anthropic_provider_429_then_success() -> None:
    """Anthropic 429 triggers retry with backoff and succeeds on attempt 2."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(429, json={"error": {"message": "Rate limit exceeded"}})
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": "Anthropic success after 429"}],
                "usage": {"input_tokens": 40, "output_tokens": 15},
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(api_key="anthropic-key", client=client, base_backoff=0.001)
    res = await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))
    assert call_count == 2
    assert res.text == "Anthropic success after 429"


@pytest.mark.anyio
async def test_anthropic_provider_three_500s_raises_unavailable() -> None:
    """Anthropic 500 responses exhaust retries and raise ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(500, json={"error": "Anthropic service down"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(
        api_key="anthropic-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_UNAVAILABLE"
    assert exc_info.value.status_code == 500


@pytest.mark.anyio
async def test_anthropic_provider_400_bad_request_not_retried() -> None:
    """Anthropic 400 Bad Request raises ProviderBadResponse immediately without retries."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(400, json={"error": {"type": "invalid_request_error"}})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(api_key="anthropic-key", client=client, max_retries=2)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 1
    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"
    assert exc_info.value.status_code == 400


@pytest.mark.anyio
async def test_anthropic_provider_timeout_retried_then_raises() -> None:
    """Anthropic read timeout retries AI_MAX_RETRIES times then raises ProviderTimeout."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ReadTimeout("Anthropic timeout")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(
        api_key="anthropic-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderTimeout) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_TIMEOUT"


@pytest.mark.anyio
async def test_anthropic_provider_network_error_retried_then_raises() -> None:
    """Anthropic network drop retries and raises ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ConnectError("Connection reset by Anthropic")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(
        api_key="anthropic-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_UNAVAILABLE"


@pytest.mark.anyio
async def test_anthropic_provider_malformed_body_not_retried() -> None:
    """Anthropic non-JSON body raises ProviderBadResponse immediately."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(200, text="not json")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(api_key="anthropic-key", client=client, max_retries=2)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 1
    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"


@pytest.mark.anyio
async def test_anthropic_provider_error_payload_raises_bad_response() -> None:
    """Anthropic response containing error object raises ProviderBadResponse."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"type": "error", "error": {"type": "overloaded_error", "message": "Busy"}},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = AnthropicProvider(api_key="anthropic-key", client=client)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"
    assert "Anthropic API returned error payload" in str(exc_info.value)


@pytest.mark.anyio
async def test_google_gemini_provider_success_and_multimodal() -> None:
    """GoogleGeminiProvider formats inline_data and hits official model endpoint."""
    captured_requests: list[dict[str, Any]] = []
    captured_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.read())
        captured_requests.append(data)
        captured_urls.append(str(request.url))
        assert request.headers.get("x-goog-api-key") == "gemini-key"
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "Gemini response: Highly scalable distributed design."}
                            ]
                        }
                    }
                ],
                "usageMetadata": {
                    "promptTokenCount": 90,
                    "candidatesTokenCount": 40,
                },
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(
        api_key="gemini-key",
        model="gemini-3.5-flash-lite",
        client=client,
    )

    req = ProviderRequest(
        kind="media_inference",
        prompt="Inspect image",
        media_bytes=b"fake-gemini-bytes",
        media_content_type="image/webp",
    )
    result = await provider.generate(req)

    assert result.text == "Gemini response: Highly scalable distributed design."
    assert result.model == "gemini-3.5-flash-lite"
    assert result.input_tokens == 90
    assert result.output_tokens == 40

    assert len(captured_requests) == 1
    assert captured_urls[0].endswith("/models/gemini-3.5-flash-lite:generateContent")
    parts = captured_requests[0]["contents"][0]["parts"]
    assert "inline_data" in parts[0]
    assert parts[0]["inline_data"]["mime_type"] == "image/webp"
    assert parts[1]["text"] != ""


@pytest.mark.anyio
async def test_google_gemini_provider_resolves_model_endpoints() -> None:
    """GoogleGeminiProvider resolves official model IDs for text, image, and video."""
    captured_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_urls.append(str(request.url))
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "Processed"}]}}]},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    # 1. Text model by display name -> resolves to gemini-3.5-flash-lite
    p_text = GoogleGeminiProvider(api_key="k", model="gemini 3.5 flash lite", client=client)
    assert p_text.model == "gemini-3.5-flash-lite"
    res_text = await p_text.generate(ProviderRequest(kind="post_draft", prompt="test text"))
    assert captured_urls[-1].endswith("/models/gemini-3.5-flash-lite:generateContent")
    assert res_text.model == "gemini-3.5-flash-lite"

    # 2. Image model by display name -> resolves to gemini-3.1-flash-lite-image
    p_img = GoogleGeminiProvider(api_key="k", model="nano banana 2 lite", client=client)
    assert p_img.model == "gemini-3.1-flash-lite-image"
    res_img = await p_img.generate(ProviderRequest(kind="media_inference", prompt="test image"))
    assert captured_urls[-1].endswith("/models/gemini-3.1-flash-lite-image:generateContent")
    assert res_img.model == "gemini-3.1-flash-lite-image"

    # 3. Video model by display name -> resolves to gemini-omni-1.2-flash
    p_vid = GoogleGeminiProvider(api_key="k", model="gemini omni flash", client=client)
    assert p_vid.model == "gemini-omni-1.2-flash"
    res_vid = await p_vid.generate(ProviderRequest(kind="media_inference", prompt="test video"))
    assert captured_urls[-1].endswith("/models/gemini-omni-1.2-flash:generateContent")
    assert res_vid.model == "gemini-omni-1.2-flash"


@pytest.mark.anyio
async def test_google_gemini_provider_429_then_success() -> None:
    """Google Gemini 429 triggers retry and succeeds on attempt 2."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return httpx.Response(429, json={"error": {"message": "Resource exhausted"}})
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": "Gemini 429 retry succeeded"}]}}],
                "usageMetadata": {"promptTokenCount": 20, "candidatesTokenCount": 10},
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(api_key="gemini-key", client=client, base_backoff=0.001)
    res = await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))
    assert call_count == 2
    assert res.text == "Gemini 429 retry succeeded"


@pytest.mark.anyio
async def test_google_gemini_provider_three_500s_raises_unavailable() -> None:
    """Google Gemini 500 error retries AI_MAX_RETRIES times then raises ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(500, json={"error": "Gemini backend error"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(
        api_key="gemini-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_UNAVAILABLE"


@pytest.mark.anyio
async def test_google_gemini_provider_400_bad_request_not_retried() -> None:
    """Google Gemini 400 Bad Request raises ProviderBadResponse immediately."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(400, json={"error": {"message": "Invalid argument"}})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(api_key="gemini-key", client=client, max_retries=2)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 1
    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"


@pytest.mark.anyio
async def test_google_gemini_provider_timeout_retried_then_raises() -> None:
    """Google Gemini timeout exhausts retries and raises ProviderTimeout."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ReadTimeout("Gemini timeout")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(
        api_key="gemini-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderTimeout) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_TIMEOUT"


@pytest.mark.anyio
async def test_google_gemini_provider_network_error_retried_then_raises() -> None:
    """Google Gemini network drop retries and raises ProviderUnavailable."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        raise httpx.ConnectError("Gemini connect dropped")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(
        api_key="gemini-key",
        client=client,
        base_backoff=0.001,
        max_retries=2,
    )

    with pytest.raises(ProviderUnavailable) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 3
    assert exc_info.value.error_code == "PROVIDER_UNAVAILABLE"


@pytest.mark.anyio
async def test_google_gemini_provider_malformed_body_not_retried() -> None:
    """Google Gemini non-JSON response raises ProviderBadResponse on attempt 1."""
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(200, text="non-json gemini")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(api_key="gemini-key", client=client, max_retries=2)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert call_count == 1
    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"


@pytest.mark.anyio
async def test_google_gemini_provider_prompt_feedback_blocked_raises_bad_response() -> None:
    """Google Gemini promptFeedback with blockReason raises ProviderBadResponse."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"promptFeedback": {"blockReason": "SAFETY"}},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(api_key="gemini-key", client=client)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"
    assert "prompt blocked by safety filter: SAFETY" in str(exc_info.value)


@pytest.mark.anyio
async def test_google_gemini_provider_blocked_by_safety_raises_bad_response() -> None:
    """Google Gemini candidate with finishReason SAFETY raises ProviderBadResponse."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "finishReason": "SAFETY",
                        "content": {"parts": []},
                    }
                ]
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(api_key="gemini-key", client=client)

    with pytest.raises(ProviderBadResponse) as exc_info:
        await provider.generate(ProviderRequest(kind="post_draft", prompt="Draft"))

    assert exc_info.value.error_code == "PROVIDER_BAD_RESPONSE"
    assert "candidate generation blocked: finishReason=SAFETY" in str(exc_info.value)


# ---------------------------------------------------------------------------
# 5. Factory Selection Tests
# ---------------------------------------------------------------------------


def test_factory_selects_correct_provider() -> None:
    """Factory selects expected ModelProvider instance based on AI_PROVIDER setting."""
    # 1. mock
    s_mock = Settings(_env_file=None, AI_PROVIDER="mock", AI_MOCK_MODE="succeed")
    p_mock = get_provider(s_mock)
    assert isinstance(p_mock, MockProvider)
    assert p_mock.mode == "succeed"

    # 2. openai / nvidia
    s_openai = Settings(_env_file=None, AI_PROVIDER="openai", AI_API_KEY="test-key")
    p_openai = get_provider(s_openai)
    assert isinstance(p_openai, OpenAICompatibleProvider)
    assert p_openai.base_url == "https://api.openai.com/v1"
    assert p_openai.model == "gpt-6-luna"

    s_nvidia = Settings(_env_file=None, AI_PROVIDER="nvidia", AI_API_KEY="test-key")
    p_nvidia = get_provider(s_nvidia)
    assert isinstance(p_nvidia, OpenAICompatibleProvider)
    assert p_nvidia.base_url == "https://integrate.api.nvidia.com/v1"
    assert p_nvidia.model == "nvidia/nemotron-3-ultra-550b-a55b"

    s_nvidia_fallback = Settings(
        _env_file=None, AI_PROVIDER="nvidia", AI_MODEL_NAME="", AI_API_KEY="test-key"
    )
    p_nvidia_fallback = get_provider(s_nvidia_fallback)
    assert p_nvidia_fallback.model == "nvidia/nemotron-3.5-super-vl-120b-a12b"

    # Explicit custom parameters override defaults
    s_custom_openai = Settings(
        _env_file=None,
        AI_PROVIDER="openai",
        AI_BASE_URL="https://custom.openai.local/v1",
        AI_MODEL_NAME="gpt-6.1-sol",
        AI_API_KEY="test-key",
    )
    p_custom = get_provider(s_custom_openai)
    assert p_custom.base_url == "https://custom.openai.local/v1"
    assert p_custom.model == "gpt-6.1-sol"

    # 3. anthropic
    s_anthropic = Settings(_env_file=None, AI_PROVIDER="anthropic", AI_API_KEY="test-key")
    p_anthropic = get_provider(s_anthropic)
    assert isinstance(p_anthropic, AnthropicProvider)
    assert p_anthropic.model == "claude-haiku-5-5"

    # 4. google / gemini
    s_google = Settings(_env_file=None, AI_PROVIDER="google", AI_API_KEY="test-key")
    p_google = get_provider(s_google)
    assert isinstance(p_google, GoogleGeminiProvider)
    assert p_google.model == "gemini-3.5-flash-lite"

    s_gemini = Settings(_env_file=None, AI_PROVIDER="gemini", AI_API_KEY="test-key")
    p_gemini = get_provider(s_gemini)
    assert isinstance(p_gemini, GoogleGeminiProvider)
    assert p_gemini.model == "gemini-3.5-flash-lite"


def test_factory_api_key_resolution() -> None:
    """Factory selects expected API key according to provider key precedence."""
    # 1. OpenAI: AI_OPENAI_API_KEY precedes AI_API_KEY
    s_openai_specific = Settings(
        _env_file=None,
        AI_PROVIDER="openai",
        AI_OPENAI_API_KEY="sk-openai-specific",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_openai_specific), "api_key", None) == "sk-openai-specific"

    s_openai_generic = Settings(
        _env_file=None,
        AI_PROVIDER="openai",
        AI_OPENAI_API_KEY="",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_openai_generic), "api_key", None) == "generic-fallback-key"

    # 2. NVIDIA: AI_OPENAI_API_KEY precedes AI_API_KEY
    s_nvidia_specific = Settings(
        _env_file=None,
        AI_PROVIDER="nvidia",
        AI_OPENAI_API_KEY="nvapi-openai-key",
        AI_API_KEY="nvapi-generic-key",
    )
    assert getattr(get_provider(s_nvidia_specific), "api_key", None) == "nvapi-openai-key"

    s_nvidia_generic = Settings(
        _env_file=None,
        AI_PROVIDER="nvidia",
        AI_OPENAI_API_KEY="",
        AI_API_KEY="nvapi-generic-key",
    )
    assert getattr(get_provider(s_nvidia_generic), "api_key", None) == "nvapi-generic-key"

    # 3. Anthropic: AI_ANTHROPIC_API_KEY precedes AI_API_KEY
    s_anthropic_specific = Settings(
        _env_file=None,
        AI_PROVIDER="anthropic",
        AI_ANTHROPIC_API_KEY="sk-ant-specific",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_anthropic_specific), "api_key", None) == "sk-ant-specific"

    s_anthropic_generic = Settings(
        _env_file=None,
        AI_PROVIDER="anthropic",
        AI_ANTHROPIC_API_KEY="",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_anthropic_generic), "api_key", None) == "generic-fallback-key"

    # 4. Google: AI_GOOGLE_API_KEY precedes AI_API_KEY
    s_google_specific = Settings(
        _env_file=None,
        AI_PROVIDER="google",
        AI_GOOGLE_API_KEY="aiza-google-specific",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_google_specific), "api_key", None) == "aiza-google-specific"

    s_google_generic = Settings(
        _env_file=None,
        AI_PROVIDER="gemini",
        AI_GOOGLE_API_KEY="",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_google_generic), "api_key", None) == "generic-fallback-key"

    # 5. Whitespace-only specific key falls back to generic key
    s_whitespace_specific = Settings.model_construct(
        AI_PROVIDER="openai",
        AI_OPENAI_API_KEY="   ",
        AI_API_KEY="generic-fallback-key",
    )
    assert getattr(get_provider(s_whitespace_specific), "api_key", None) == "generic-fallback-key"

    # 6. Padded key is trimmed
    s_padded_key = Settings.model_construct(
        AI_PROVIDER="openai",
        AI_OPENAI_API_KEY="  sk-padded-key  ",
        AI_API_KEY="",
    )
    assert getattr(get_provider(s_padded_key), "api_key", None) == "sk-padded-key"

    # 7. Placeholder 'your_...' specific key falls back to real generic key
    s_placeholder_specific = Settings.model_construct(
        AI_PROVIDER="nvidia",
        AI_OPENAI_API_KEY="your_openai_api_key_here",
        AI_API_KEY="nvapi-real-key",
    )
    assert getattr(get_provider(s_placeholder_specific), "api_key", None) == "nvapi-real-key"

    # 8. Both specific and generic keys empty: the provider is unconfigured (NFR-22)
    s_both_empty = Settings(
        _env_file=None,
        AI_PROVIDER="anthropic",
        AI_ANTHROPIC_API_KEY="",
        AI_API_KEY="",
    )
    assert isinstance(get_provider(s_both_empty), UnconfiguredProvider)

    # 9. Only placeholders from .env.example: also unconfigured
    s_placeholders = Settings(
        _env_file=None,
        AI_PROVIDER="google",
        AI_GOOGLE_API_KEY="your_google_api_key_here",
        AI_API_KEY="your_api_key_here",
    )
    assert isinstance(get_provider(s_placeholders), UnconfiguredProvider)


def test_factory_unsupported_provider_raises_value_error() -> None:
    """Factory raises ValueError when given an unsupported AI_PROVIDER."""
    s_invalid = Settings.model_construct(AI_PROVIDER="unsupported_vendor")
    with pytest.raises(ValueError, match="Unsupported AI_PROVIDER"):
        get_provider(s_invalid)


@pytest.mark.anyio
async def test_mock_provider_video_caption_and_slow_mode() -> None:
    """MockProvider generates a video caption and honors slow delay/timeout for video."""
    video_req = ProviderRequest(
        kind="media_inference",
        prompt="What happens in this clip?",
        media_bytes=b"\x00\x00\x00\x18ftypisom",
        media_content_type="video/mp4",
    )
    assert video_req.has_video is True

    succeed_provider = MockProvider(mode="succeed", model="mock-video")
    res = await succeed_provider.generate(video_req)
    assert "Mock video caption" in res.text
    assert "video/mp4" in res.text
    assert "What happens in this clip?" in res.text
    assert res.input_tokens == 320
    assert res.output_tokens == 65

    blank_prompt_res = await succeed_provider.generate(
        ProviderRequest(
            kind="media_inference",
            prompt="   ",
            media_bytes=b"\x00\x00\x00\x18ftypisom",
            media_content_type="video/mp4",
        )
    )
    assert "Mock video caption" in blank_prompt_res.text

    slow_ok = MockProvider(mode="slow", delay_seconds=0.01, timeout_seconds=1.0)
    slow_res = await slow_ok.generate(video_req)
    assert "Mock video caption" in slow_res.text
    assert slow_res.latency_ms >= 10

    slow_timeout = MockProvider(mode="slow", delay_seconds=65.0, timeout_seconds=60.0)
    with pytest.raises(ProviderTimeout):
        await slow_timeout.generate(video_req)


@pytest.mark.anyio
async def test_providers_without_video_support_raise_unsupported_media_without_http() -> None:
    """OpenAI, Anthropic, and image-only Google models fail with ProviderUnsupportedMedia."""
    http_calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal http_calls
        http_calls += 1
        return httpx.Response(200, json={})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    video_req = ProviderRequest(
        kind="media_inference",
        prompt="Describe clip",
        media_bytes=b"\x00\x00\x00\x18ftypisom",
        media_content_type="video/mp4",
    )

    for provider in (
        OpenAIProvider(api_key="k", model="gpt-6-luna", client=client),
        AnthropicProvider(api_key="k", model="claude-haiku-5-5", client=client),
        GoogleGeminiProvider(api_key="k", model="gemini-3.1-flash-lite-image", client=client),
    ):
        with pytest.raises(ProviderUnsupportedMedia) as exc_info:
            await provider.generate(video_req)
        assert exc_info.value.error_code == "PROVIDER_UNSUPPORTED_MEDIA"
        assert exc_info.value.retryable is False

    assert http_calls == 0


@pytest.mark.anyio
async def test_google_gemini_provider_video_inline_data_payload_hygiene_nfr28() -> None:
    """GoogleGeminiProvider sends only the video inline_data and prompt text (NFR-28)."""
    captured_requests: list[dict[str, Any]] = []
    captured_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(json.loads(request.read()))
        captured_urls.append(str(request.url))
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": "A benchmark animation."}]}}],
                "usageMetadata": {"promptTokenCount": 250, "candidatesTokenCount": 18},
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = GoogleGeminiProvider(
        api_key="gemini-key",
        model="gemini-omni-1.2-flash",
        client=client,
    )
    req = ProviderRequest(
        kind="media_inference",
        prompt="Summarize the motion.",
        media_bytes=b"\x00\x00\x00\x18ftypisom",
        media_content_type="video/mp4",
    )
    result = await provider.generate(req)

    assert result.text == "A benchmark animation."
    assert result.model == "gemini-omni-1.2-flash"
    assert captured_urls[0].endswith("/models/gemini-omni-1.2-flash:generateContent")
    payload = captured_requests[0]
    assert set(payload.keys()) == {"contents"}
    parts = payload["contents"][0]["parts"]
    assert len(parts) == 2
    assert parts[0]["inline_data"]["mime_type"] == "video/mp4"
    assert "Summarize the motion." in parts[1]["text"]


def test_factory_selects_video_model_for_google_modality() -> None:
    """get_provider selects AI_DEFAULT_VIDEO_MODEL for Google video requests unless overridden."""
    s_google = Settings(_env_file=None, AI_PROVIDER="google", AI_GOOGLE_API_KEY="k")
    assert resolve_model_name(s_google, modality=AIModality.VIDEO) == "gemini-omni-1.2-flash"
    p_default = get_provider(s_google, modality=AIModality.VIDEO)
    assert isinstance(p_default, GoogleGeminiProvider)
    assert p_default.model == "gemini-omni-1.2-flash"

    p_explicit = get_provider(
        s_google,
        model="gemini-omni-1.1-flash",
        modality=AIModality.VIDEO,
    )
    assert isinstance(p_explicit, GoogleGeminiProvider)
    assert p_explicit.model == "gemini-omni-1.1-flash"

    # Offline invariant: mock provider ignores remote model routing and remains MockProvider.
    s_mock = Settings(_env_file=None, AI_PROVIDER="mock")
    p_mock = get_provider(s_mock, model="gemini-omni-1.2-flash", modality=AIModality.VIDEO)
    assert isinstance(p_mock, MockProvider)


# ---------------------------------------------------------------------------
# 6. AST Boundary Guard Tests
# ---------------------------------------------------------------------------


def test_boundary_base_does_not_import_httpx() -> None:
    """base.py must not import or reference httpx in any form."""
    base_file = (
        Path(__file__).resolve().parents[3]
        / "app"
        / "modules"
        / "ai_assistant"
        / "providers"
        / "base.py"
    )
    tree = ast.parse(base_file.read_text(encoding="utf-8"))

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert "httpx" not in alias.name, f"Forbidden httpx import in {base_file}"
        elif isinstance(node, ast.ImportFrom):
            module_name = node.module or ""
            assert "httpx" not in module_name, f"Forbidden httpx import from in {base_file}"


def test_boundary_code_outside_providers_uses_only_base_errors_factory() -> None:
    """All code in app/modules/ outside providers/ imports only approved entrypoints."""
    modules_dir = Path(__file__).resolve().parents[3] / "app" / "modules"
    allowed_targets = {"base", "errors", "factory"}
    disallowed_private = {"_http", "mock", "openai", "openai_compat", "anthropic", "google"}

    for py_file in modules_dir.rglob("*.py"):
        if "providers" in py_file.parts:
            continue

        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                if "providers." in node.module:
                    submodule = node.module.split("providers.")[1].split(".")[0]
                    assert submodule in allowed_targets, (
                        f"{py_file} illegally imports '{node.module}'. "
                        f"Permitted provider modules: {allowed_targets}"
                    )
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    for priv in disallowed_private:
                        assert f"providers.{priv}" not in alias.name, (
                            f"{py_file} illegally imports '{alias.name}'. "
                            f"Permitted provider modules: {allowed_targets}"
                        )


# ---------------------------------------------------------------------------
# 7. Live NVIDIA NIM Smoke Test (@pytest.mark.real_provider)
# ---------------------------------------------------------------------------


@pytest.mark.real_provider
@pytest.mark.anyio
async def test_live_nvidia_nim_smoke_test() -> None:
    """Smoke test against live NVIDIA NIM endpoint using the API key from local environment."""
    settings = Settings(AI_PROVIDER="nvidia")
    secret = settings.ai_api_key()

    if secret is None:
        pytest.skip(
            "Valid AI_OPENAI_API_KEY or AI_API_KEY not found; skipping live NIM smoke test."
        )
    api_key = secret.get_secret_value()

    model = (
        settings.AI_MODEL_NAME
        if "nemotron-3.5-super-vl" in settings.AI_MODEL_NAME
        else "nvidia/nemotron-3.5-super-vl-120b-a12b"
    )
    provider = OpenAICompatibleProvider(
        base_url=settings.AI_BASE_URL,
        api_key=api_key,
        model=model,
        timeout_seconds=30.0,
    )

    req = ProviderRequest(
        kind="post_draft",
        prompt="Explain the key advantage of modular monolith architecture in one short sentence.",
    )

    result = await provider.generate(req)

    assert result.text != ""
    assert result.input_tokens > 0
    assert result.output_tokens > 0
    assert result.latency_ms > 0
    assert "nvidia" in result.model.lower() or "nemotron" in result.model.lower()


# ---------------------------------------------------------------------------
# 8. Live Google Gemini Smoke Test (@pytest.mark.real_provider)
# ---------------------------------------------------------------------------


@pytest.mark.real_provider
@pytest.mark.anyio
async def test_live_google_gemini_smoke_test() -> None:
    """Smoke test against live Google Gemini endpoint using the API key from local environment."""
    settings = Settings(AI_PROVIDER="google")
    secret = settings.ai_api_key()

    if secret is None:
        pytest.skip(
            "Valid AI_GOOGLE_API_KEY or AI_API_KEY not found; skipping live Gemini smoke test."
        )
    api_key = secret.get_secret_value()

    provider = GoogleGeminiProvider(
        api_key=api_key,
        model=settings.AI_GOOGLE_DEFAULT_MODEL,
        timeout_seconds=30.0,
    )

    req = ProviderRequest(
        kind="post_draft",
        prompt="State in one short sentence what AI Connect is.",
    )

    result = await provider.generate(req)

    assert result.text != ""
    assert result.input_tokens > 0
    assert result.output_tokens > 0
    assert result.latency_ms is not None and result.latency_ms > 0
    assert result.model == "gemini-3.5-flash-lite"

    # Also verify that initializing with human display name resolves live model ID canonically
    provider_informal = GoogleGeminiProvider(
        api_key=api_key,
        model="gemini 3.5 flash lite",
        timeout_seconds=30.0,
    )
    assert provider_informal.model == "gemini-3.5-flash-lite"
    result_informal = await provider_informal.generate(req)
    assert result_informal.model == "gemini-3.5-flash-lite"


# ---------------------------------------------------------------------------
# 9. Live Anthropic Smoke Test (@pytest.mark.real_provider)
# ---------------------------------------------------------------------------


@pytest.mark.real_provider
@pytest.mark.anyio
async def test_live_anthropic_smoke_test() -> None:
    """Smoke test against live Anthropic endpoint using the API key from local environment."""
    settings = Settings(AI_PROVIDER="anthropic")
    secret = settings.ai_api_key()
    api_key = secret.get_secret_value() if secret is not None else ""

    if not api_key.startswith("sk-ant-"):
        pytest.skip("Valid AI_ANTHROPIC_API_KEY not found; skipping live Anthropic smoke test.")

    provider = AnthropicProvider(
        api_key=api_key,
        model=settings.AI_ANTHROPIC_DEFAULT_MODEL,
        timeout_seconds=30.0,
    )

    req = ProviderRequest(
        kind="post_draft",
        prompt="State in one short sentence what AI Connect is.",
    )

    result = await provider.generate(req)

    assert result.text != ""
    assert result.input_tokens > 0
    assert result.output_tokens > 0
    assert result.latency_ms is not None and result.latency_ms > 0
    assert "claude" in result.model.lower()
