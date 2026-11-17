"""API key management of the model provider (WBS-10.1, NFR-06, NFR-22)."""

import asyncio
import json
import logging
from collections.abc import Generator

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from redis import Redis
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.logging import JsonLogFormatter
from app.core.redis import get_redis
from app.main import create_app
from app.modules.ai_assistant.providers import (
    UNCONFIGURED_ERROR_CODE,
    ProviderBadResponse,
    ProviderRequest,
    ProviderUnavailable,
    UnconfiguredProvider,
    get_provider,
)
from app.modules.ai_assistant.providers.openai import OpenAIProvider
from app.modules.ai_assistant.service import AIUsageService
from tests.factories import make_ai_request, make_user
from tests.postgres import requires_postgres

SENTINEL_KEY = "sk-sentinel-key-must-never-leak-0123456789"
_PRODUCTION_BASE = {
    "_env_file": None,
    "ENVIRONMENT": "production",
    "POSTGRES_PASSWORD": "9fK!3xPq#7vLm2$zR8wN",
    "JWT_SECRET_KEY": "test-only-strong-jwt-key-not-for-production-12345",
    "POSTGRES_USER": "aiconnect_prod",
}


def _local_settings(**overrides: object) -> Settings:
    """Local settings with every AI key cleared, so the developer's .env cannot leak in."""
    values: dict[str, object] = {
        "_env_file": None,
        "ENVIRONMENT": "local",
        "AI_API_KEY": "",
        "AI_OPENAI_API_KEY": "",
        "AI_ANTHROPIC_API_KEY": "",
        "AI_GOOGLE_API_KEY": "",
        **overrides,
    }
    return Settings(**values)  # type: ignore[arg-type]


@pytest.fixture
def app_client(
    db_session: Session, test_redis: Redis
) -> Generator[tuple[TestClient, list[Settings]], None, None]:
    """TestClient whose get_settings dependency returns the first item of the yielded list."""
    holder: list[Settings] = [_local_settings()]
    application = create_app(holder[0])
    application.dependency_overrides[get_db] = lambda: db_session
    application.dependency_overrides[get_redis] = lambda: test_redis
    application.dependency_overrides[get_settings] = lambda: holder[0]
    with TestClient(application) as test_client:
        yield test_client, holder
    application.dependency_overrides.clear()


@pytest.mark.parametrize(
    "keys",
    [
        {},
        {"AI_API_KEY": "your_api_key_here"},
        {"AI_OPENAI_API_KEY": "your_openai_api_key_here", "AI_API_KEY": "CHANGE_ME"},
        {"AI_API_KEY": "   "},
    ],
)
def test_production_refuses_to_start_with_real_provider_and_placeholder_key(
    keys: dict[str, str],
) -> None:
    values = {"AI_API_KEY": "", "AI_OPENAI_API_KEY": "", **keys}
    with pytest.raises(ValidationError) as exc_info:
        Settings(**_PRODUCTION_BASE, AI_PROVIDER="nvidia", **values)  # type: ignore[arg-type]

    message = str(exc_info.value)
    assert "ENVIRONMENT=production" in message
    assert "AI_OPENAI_API_KEY or AI_API_KEY" in message


def test_production_starts_with_real_key_or_mock_provider() -> None:
    real = Settings(
        **_PRODUCTION_BASE,  # type: ignore[arg-type]
        AI_PROVIDER="anthropic",
        AI_ANTHROPIC_API_KEY="",
        AI_API_KEY=SENTINEL_KEY,
    )
    assert real.ai_api_key() is not None
    assert real.ai_api_key().get_secret_value() == SENTINEL_KEY  # type: ignore[union-attr]

    mock = Settings(**_PRODUCTION_BASE, AI_PROVIDER="mock", AI_API_KEY="")  # type: ignore[arg-type]
    assert mock.ai_api_key() is None


def test_local_start_without_key_gives_provider_that_raises_unavailable() -> None:
    settings = _local_settings(AI_PROVIDER="nvidia")

    provider = get_provider(settings)

    assert isinstance(provider, UnconfiguredProvider)
    with pytest.raises(ProviderUnavailable) as exc_info:
        asyncio.run(provider.generate(ProviderRequest(kind="post_draft", prompt="Hello")))
    assert exc_info.value.error_code == UNCONFIGURED_ERROR_CODE
    assert exc_info.value.retryable is False


@requires_postgres
def test_health_reports_unconfigured_provider_and_rest_of_api_works(
    app_client: tuple[TestClient, list[Settings]],
    make_member,
    auth_headers,
) -> None:
    client, holder = app_client
    holder[0] = _local_settings(AI_PROVIDER="anthropic")

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    dependencies = health.json()["dependencies"]
    assert dependencies["database"] == "ok"
    assert dependencies["ai_provider"] == "unconfigured"

    assert client.get("/ping").status_code == 200
    models = client.get("/api/v1/ai/models", headers=auth_headers(make_member()))
    assert models.status_code == 200
    assert models.json()["text"]

    holder[0] = _local_settings(AI_PROVIDER="anthropic", AI_API_KEY=SENTINEL_KEY)
    assert client.get("/health").json()["dependencies"]["ai_provider"] == "configured"


@requires_postgres
def test_api_key_never_appears_in_logs_errors_health_or_openapi(
    app_client: tuple[TestClient, list[Settings]],
    session: Session,
    caplog: pytest.LogCaptureFixture,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """NFR-06: the key reaches the provider's HTTP header and nothing else."""
    client, holder = app_client
    settings = _local_settings(AI_PROVIDER="openai", AI_API_KEY=SENTINEL_KEY, LOG_LEVEL="DEBUG")
    holder[0] = settings
    seen_auth_headers: list[str] = []
    responses = iter(
        [
            httpx.Response(401, json={"error": {"message": "Incorrect API key provided"}}),
            httpx.Response(
                200,
                json={
                    "model": "gpt-6-luna",
                    "choices": [{"message": {"content": "A draft"}}],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 5},
                },
            ),
        ]
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen_auth_headers.append(request.headers["Authorization"])
        return next(responses)

    async def call_provider() -> object:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http_client:
            provider = get_provider(settings, http_client=http_client)
            assert isinstance(provider, OpenAIProvider)
            request = ProviderRequest(kind="post_draft", prompt="Write about transformers")
            try:
                await provider.generate(request)
            except ProviderBadResponse as exc:
                error: ProviderBadResponse = exc
            return error, await provider.generate(request)

    user = make_user(session)
    failed_row = make_ai_request(session, user)
    ok_row = make_ai_request(session, user)

    with caplog.at_level(logging.DEBUG):
        error, result = asyncio.run(call_provider())  # type: ignore[misc]
        usage = AIUsageService(session, settings)
        usage.record(failed_row.id, error)
        usage.record(ok_row.id, result)  # type: ignore[arg-type]
        logging.getLogger("app.test").info("settings loaded: %r", settings)
        health = client.get("/health")
        openapi = client.get("/openapi.json")
        with pytest.raises(ValidationError) as validation_error:
            Settings(_env_file=None, AI_API_KEY=SENTINEL_KEY, AI_PRICE_PER_1K_INPUT_TOKENS=-1)

    # The key was really used, so a leak would have had something to leak.
    assert seen_auth_headers == [f"Bearer {SENTINEL_KEY}"] * 2

    formatter = JsonLogFormatter()
    log_output = "\n".join(
        [capsys.readouterr().out, caplog.text, *(formatter.format(r) for r in caplog.records)]
    )
    assert '"message": "ai_call"' in log_output
    assert SENTINEL_KEY not in log_output

    assert SENTINEL_KEY not in str(error)
    assert SENTINEL_KEY not in str(validation_error.value)
    assert health.json()["dependencies"]["ai_provider"] == "configured"
    assert SENTINEL_KEY not in health.text
    assert SENTINEL_KEY not in openapi.text
    assert SENTINEL_KEY not in json.dumps(openapi.json())
