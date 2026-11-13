"""Cost logging of model calls on ai_requests and the weekly usage report (WBS-10.1, R-10)."""

import json
import logging
from contextlib import nullcontext
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import NotFoundError
from app.core.logging import JsonLogFormatter
from app.modules.ai_assistant.models import AIRequest
from app.modules.ai_assistant.providers import ProviderResult, ProviderTimeout
from app.modules.ai_assistant.service import (
    UNEXPECTED_ERROR_CODE,
    AIUsageService,
    compute_cost_usd,
    get_usage_summary,
)
from scripts.ai_usage_report import main as ai_usage_main
from scripts.ai_usage_report import render_report
from tests.factories import make_ai_request, make_user
from tests.postgres import requires_postgres

PROMPT_TEXT = "Private prompt: summarize my unpublished paper on sparse attention"
NOW = datetime(2026, 11, 12, 15, 30, tzinfo=UTC)


def _settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "_env_file": None,
        "AI_PROVIDER": "anthropic",
        "AI_API_KEY": "sk-ant-test-key",
        "AI_MODEL_NAME": "nvidia/nemotron-3-ultra-550b-a55b",
        "AI_ANTHROPIC_DEFAULT_MODEL": "claude-haiku-5-5",
        "AI_PRICE_PER_1K_INPUT_TOKENS": Decimal("0.8"),
        "AI_PRICE_PER_1K_OUTPUT_TOKENS": Decimal("4"),
        **overrides,
    }
    return Settings(**values)  # type: ignore[arg-type]


def _reload(session: Session, row: AIRequest) -> AIRequest:
    session.expire_all()
    fresh = session.get(AIRequest, row.id)
    assert fresh is not None
    return fresh


def _ai_call_records(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [
        r
        for r in caplog.records
        if r.name == "app.modules.ai_assistant.usage" and r.getMessage() == "ai_call"
    ]


# Cost computation ----------------------------------------------------------


def test_cost_uses_configured_prices_per_1000_tokens() -> None:
    settings = _settings()

    # 1,200 * 0.8 / 1000 + 300 * 4 / 1000 = 0.96 + 1.2
    assert compute_cost_usd(1200, 300, settings) == Decimal("2.160000")


def test_cost_is_zero_for_a_free_tier() -> None:
    free = _settings(AI_PRICE_PER_1K_INPUT_TOKENS=0, AI_PRICE_PER_1K_OUTPUT_TOKENS=0)

    assert compute_cost_usd(250_000, 80_000, free) == Decimal("0")


def test_cost_is_rounded_to_the_cost_usd_column_scale() -> None:
    settings = _settings(
        AI_PRICE_PER_1K_INPUT_TOKENS=Decimal("0.0015"), AI_PRICE_PER_1K_OUTPUT_TOKENS=0
    )

    # 1 * 0.0015 / 1000 = 0.0000015, rounded half up to 6 places
    assert compute_cost_usd(1, 0, settings) == Decimal("0.000002")


def test_negative_prices_are_rejected() -> None:
    with pytest.raises(ValueError):
        _settings(AI_PRICE_PER_1K_OUTPUT_TOKENS=Decimal("-0.1"))


# AIUsageService.record ------------------------------------------------------


@requires_postgres
def test_recorded_call_stores_tokens_cost_latency_and_model(
    session: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    row = make_ai_request(session, make_user(session), prompt=PROMPT_TEXT, provider="pending")
    result = ProviderResult(
        text="A draft about sparse attention",
        model="claude-haiku-5-5",
        input_tokens=1200,
        output_tokens=300,
        latency_ms=850,
    )

    with caplog.at_level(logging.INFO):
        AIUsageService(session, _settings()).record(row.id, result)

    stored = _reload(session, row)
    assert stored.provider == "anthropic"
    assert stored.model == "claude-haiku-5-5"
    assert stored.input_tokens == 1200
    assert stored.output_tokens == 300
    assert stored.cost_usd == Decimal("2.160000")
    assert stored.latency_ms == 850
    assert stored.error_code is None

    [record] = _ai_call_records(caplog)
    assert record.levelno == logging.INFO
    line = json.loads(JsonLogFormatter().format(record))
    assert line["event"] == "ai_call"
    assert line["outcome"] == "success"
    assert line["ai_request_id"] == str(row.id)
    assert line["provider"] == "anthropic"
    assert line["model"] == "claude-haiku-5-5"
    assert line["input_tokens"] == 1200
    assert line["output_tokens"] == 300
    assert line["cost_usd"] == "2.160000"
    assert line["latency_ms"] == 850
    assert line["error_code"] is None
    assert PROMPT_TEXT not in json.dumps(line)
    assert "sparse attention" not in json.dumps(line)


@requires_postgres
def test_free_tier_call_is_stored_with_zero_cost(session: Session) -> None:
    row = make_ai_request(session, make_user(session))
    free = _settings(AI_PRICE_PER_1K_INPUT_TOKENS=0, AI_PRICE_PER_1K_OUTPUT_TOKENS=0)
    result = ProviderResult(text="ok", model="claude-haiku-5-5", input_tokens=90, output_tokens=40)

    AIUsageService(session, free).record(row.id, result, latency_ms=120)

    stored = _reload(session, row)
    assert stored.cost_usd == Decimal("0")
    assert stored.latency_ms == 120


@requires_postgres
def test_failed_call_stores_its_error_code(
    session: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    row = make_ai_request(session, make_user(session), prompt=PROMPT_TEXT)
    error = ProviderTimeout(f"Provider request timed out; prompt was {PROMPT_TEXT}")

    with caplog.at_level(logging.INFO):
        AIUsageService(session, _settings()).record(row.id, error, latency_ms=60_000)

    stored = _reload(session, row)
    assert stored.error_code == "PROVIDER_TIMEOUT"
    assert stored.provider == "anthropic"
    # AI_MODEL_NAME names an NVIDIA model, so Anthropic falls back to its default model.
    assert stored.model == "claude-haiku-5-5"
    assert stored.latency_ms == 60_000
    assert stored.input_tokens is None
    assert stored.output_tokens is None
    assert stored.cost_usd is None

    [record] = _ai_call_records(caplog)
    assert record.levelno == logging.WARNING
    formatted = JsonLogFormatter().format(record)
    line = json.loads(formatted)
    assert line["outcome"] == "failure"
    assert line["error_code"] == "PROVIDER_TIMEOUT"
    assert PROMPT_TEXT not in formatted


@requires_postgres
def test_unexpected_exception_is_stored_with_generic_error_code(session: Session) -> None:
    row = make_ai_request(session, make_user(session))

    AIUsageService(session, _settings()).record(row.id, RuntimeError("boom"))

    assert _reload(session, row).error_code == UNEXPECTED_ERROR_CODE


@requires_postgres
def test_recording_an_unknown_request_raises_not_found(session: Session) -> None:
    import uuid

    with pytest.raises(NotFoundError):
        AIUsageService(session, _settings()).record(
            uuid.uuid4(),
            ProviderResult(text="", model="m", input_tokens=0, output_tokens=0),
        )


# Weekly usage report ----------------------------------------------------------


def _seed_week(session: Session) -> None:
    """Rows for the report window 2026-11-06 .. 2026-11-12 plus rows that must be left out."""
    user = make_user(session)

    def seed(days_ago: int, **fields: object) -> None:
        created = NOW - timedelta(days=days_ago)
        make_ai_request(session, user, created_at=created, updated_at=created, **fields)

    usage = {"input_tokens": 1000, "output_tokens": 200}
    seed(0, provider="anthropic", model="claude-haiku-5-5", cost_usd=Decimal("1.6"), **usage)
    seed(0, provider="anthropic", model="claude-haiku-5-5", error_code="PROVIDER_TIMEOUT")
    seed(0, provider="nvidia", model="nvidia/nemotron", cost_usd=Decimal("0"), **usage)
    seed(2, provider="anthropic", model="claude-haiku-5-5", cost_usd=Decimal("0.25"), **usage)
    seed(6, provider="mock", model="mock-model", cost_usd=Decimal("0"), **usage)
    # Left out: before the 7-day window, and a request whose call is not recorded yet.
    seed(7, provider="anthropic", model="claude-haiku-5-5", cost_usd=Decimal("9"), **usage)
    seed(0, provider="anthropic")


@requires_postgres
def test_usage_summary_groups_last_seven_days_by_day_and_provider(session: Session) -> None:
    _seed_week(session)

    rows = get_usage_summary(session, days=7, now=NOW)

    summary = [
        (r.day, r.provider, r.calls, r.failures, r.input_tokens, r.output_tokens, r.cost_usd)
        for r in rows
    ]
    assert summary == [
        (date(2026, 11, 6), "mock", 1, 0, 1000, 200, Decimal("0")),
        (date(2026, 11, 10), "anthropic", 1, 0, 1000, 200, Decimal("0.25")),
        (date(2026, 11, 12), "anthropic", 2, 1, 1000, 200, Decimal("1.6")),
        (date(2026, 11, 12), "nvidia", 1, 0, 1000, 200, Decimal("0")),
    ]


def test_usage_summary_rejects_an_empty_window() -> None:
    with pytest.raises(ValueError):
        get_usage_summary(None, days=0)  # type: ignore[arg-type]


@requires_postgres
def test_ai_usage_report_prints_the_seven_day_summary(
    session: Session,
    capsys: pytest.CaptureFixture[str],
) -> None:
    _seed_week(session)

    exit_code = ai_usage_main([], session_factory=lambda: nullcontext(session), now=NOW)

    assert exit_code == 0
    output = capsys.readouterr().out
    lines = output.splitlines()
    assert lines[0] == "AI usage, last 7 days (2026-11-06 to 2026-11-12, UTC)"
    assert lines[2].split() == [
        "Day",
        "Provider",
        "Calls",
        "Failures",
        "Input",
        "tokens",
        "Output",
        "tokens",
        "Cost",
        "(USD)",
    ]
    data = [line.split() for line in lines[4:-2]]
    assert data == [
        ["2026-11-06", "mock", "1", "0", "1000", "200", "0.000000"],
        ["2026-11-10", "anthropic", "1", "0", "1000", "200", "0.250000"],
        ["2026-11-12", "anthropic", "2", "1", "1000", "200", "1.600000"],
        ["2026-11-12", "nvidia", "1", "0", "1000", "200", "0.000000"],
    ]
    assert lines[-1].split() == ["Total", "5", "1", "4000", "800", "1.850000"]


def test_ai_usage_report_says_when_nothing_was_recorded() -> None:
    output = render_report([], days=7, now=NOW)

    assert output.endswith("No AI calls recorded in this period.")
