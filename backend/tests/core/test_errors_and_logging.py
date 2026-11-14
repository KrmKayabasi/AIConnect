"""Tests for standardized error responses (404, 422, 500, AppException) and request IDs."""

import json
import logging
import re
import uuid
from pathlib import Path

import pytest
from fastapi import Query
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

from app.core.errors import (
    _HTTP_STATUS_CODES,
    AppException,
    BadRequestError,
    ConflictError,
    FieldError,
    ForbiddenError,
    InvalidCredentialsError,
    NotFoundError,
    RateLimitedError,
    ServiceUnavailableError,
    TokenExpiredError,
    TokenInvalidError,
    UnauthorizedError,
)
from app.core.logging import REQUEST_ID_HEADER, JsonLogFormatter, get_request_id
from app.main import create_app


class _SamplePayload(BaseModel):
    title: str = Field(min_length=3)
    count: int = Field(ge=1)


def test_unknown_url_returns_standard_404_envelope(client: TestClient) -> None:
    """Unknown paths return HTTP 404 in the standard error format."""
    response = client.get("/api/v1/nonexistent-endpoint")

    assert response.status_code == 404
    body = response.json()
    assert body["error"] == "Not Found"
    assert body["code"] == "not_found"
    assert body["detail"] == "Not Found"
    assert "errors" not in body
    assert body["request_id"] == response.headers[REQUEST_ID_HEADER]


def test_validation_error_returns_422_with_field_errors() -> None:
    """Invalid request inputs and malformed JSON return 422 with {field, message} items."""
    application = create_app()

    @application.post("/api/v1/_test-validate")
    def _validate_endpoint(
        payload: _SamplePayload,
        limit: int = Query(default=10, ge=1),
    ) -> dict[str, int]:
        return {"count": payload.count + limit}

    with TestClient(application) as test_client:
        response = test_client.post(
            "/api/v1/_test-validate?limit=0",
            json={"title": "ab", "count": 0},
        )
        malformed_resp = test_client.post(
            "/api/v1/_test-validate",
            content=b"{malformed json",
            headers={"Content-Type": "application/json"},
        )

    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "Validation Error"
    assert body["code"] == "validation_error"
    assert body["detail"] == "Request validation failed."
    assert body["request_id"] == response.headers[REQUEST_ID_HEADER]

    fields = {item["field"] for item in body["errors"]}
    assert {"title", "count", "limit"} <= fields
    assert all(isinstance(item["message"], str) and item["message"] for item in body["errors"])

    assert malformed_resp.status_code == 422
    malformed_body = malformed_resp.json()
    assert malformed_body["errors"]
    assert malformed_body["errors"][0]["field"] == "body"


def test_explicit_extra_request_id_and_cors_expose_headers(
    client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Logging with extra={'request_id': ...} does not raise KeyError and CORS exposes header."""
    custom_logger = logging.getLogger("app.test.extra")
    with caplog.at_level(logging.INFO):
        custom_logger.info("background event", extra={"request_id": "manual-req-42"})

    matching = [rec for rec in caplog.records if rec.name == "app.test.extra"]
    assert len(matching) == 1
    assert matching[0].request_id == "manual-req-42"  # type: ignore[attr-defined]
    rendered = json.loads(JsonLogFormatter().format(matching[0]))
    assert rendered["request_id"] == "manual-req-42"

    cors_resp = client.get("/ping", headers={"Origin": "http://localhost:5173"})
    assert cors_resp.status_code == 200
    assert cors_resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
    exposed = cors_resp.headers.get("access-control-expose-headers", "")
    assert REQUEST_ID_HEADER.lower() in exposed.lower()
    assert "retry-after" in exposed.lower()


@pytest.mark.parametrize(
    ("exc_factory", "expected_status", "expected_code", "expected_headers"),
    [
        (lambda: BadRequestError("Invalid filter"), 400, "bad_request", None),
        (
            lambda: UnauthorizedError(
                "Not authenticated",
                headers={"WWW-Authenticate": "Bearer"},
            ),
            401,
            "unauthorized",
            {"WWW-Authenticate": "Bearer"},
        ),
        (
            lambda: InvalidCredentialsError("Email or password is wrong."),
            401,
            "invalid_credentials",
            None,
        ),
        (lambda: TokenExpiredError("Access token expired."), 401, "token_expired", None),
        (lambda: TokenInvalidError("Access token is invalid."), 401, "token_invalid", None),
        (lambda: ForbiddenError("Insufficient role"), 403, "forbidden", None),
        (lambda: NotFoundError("Post not found"), 404, "not_found", None),
        (lambda: ConflictError("Username already taken"), 409, "conflict", None),
        (
            lambda: RateLimitedError("Too many sign-in attempts.", retry_after=30),
            429,
            "rate_limited",
            {"Retry-After": "30"},
        ),
        (
            lambda: ServiceUnavailableError("Search is unavailable."),
            503,
            "service_unavailable",
            None,
        ),
    ],
)
def test_app_exception_subclasses_render_standard_envelope(
    exc_factory: object,
    expected_status: int,
    expected_code: str,
    expected_headers: dict[str, str] | None,
) -> None:
    """Every AppException subclass maps to its status code, code, and optional headers."""
    application = create_app()

    @application.get("/api/v1/_test-domain-error")
    def _raise_domain_error() -> None:
        raise exc_factory()  # type: ignore[operator]

    with TestClient(application) as test_client:
        response = test_client.get("/api/v1/_test-domain-error")

    assert response.status_code == expected_status
    body = response.json()
    assert body["code"] == expected_code
    assert body["request_id"] == response.headers[REQUEST_ID_HEADER]
    assert "errors" not in body
    if expected_headers:
        for header_name, header_value in expected_headers.items():
            assert response.headers.get(header_name) == header_value


def test_unhandled_exception_logs_traceback_with_request_id_and_returns_generic_500(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Unhandled exceptions log traceback with request_id and return a safe 500 body."""
    application = create_app()
    route_logger = logging.getLogger("app.test.boom")

    @application.get("/api/v1/_test-boom")
    def _boom() -> None:
        route_logger.info("Executing route prior to failure")
        raise RuntimeError("sensitive internal db trace")

    custom_request_id = "trace-500-correlation-id"
    with (
        caplog.at_level(logging.INFO),
        TestClient(application, raise_server_exceptions=False) as test_client,
    ):
        response = test_client.get(
            "/api/v1/_test-boom",
            headers={REQUEST_ID_HEADER: custom_request_id},
        )

    assert response.status_code == 500
    assert response.headers.get(REQUEST_ID_HEADER) == custom_request_id

    body = response.json()
    assert body == {
        "error": "Internal Server Error",
        "code": "internal_error",
        "detail": "An unexpected internal error occurred.",
        "request_id": custom_request_id,
    }
    assert "sensitive internal db trace" not in response.text

    # Every server-side app.* log record emitted during this request carries custom_request_id
    app_records = [rec for rec in caplog.records if rec.name.startswith("app.")]
    assert len(app_records) >= 3
    for record in app_records:
        assert getattr(record, "request_id", None) == custom_request_id

    formatter = JsonLogFormatter()
    formatted_lines = [json.loads(formatter.format(rec)) for rec in app_records]
    error_logs = [entry for entry in formatted_lines if entry["level"] == "ERROR"]
    assert len(error_logs) == 1
    assert error_logs[0]["request_id"] == custom_request_id
    assert "RuntimeError: sensitive internal db trace" in error_logs[0]["exception"]

    access_logs = [entry for entry in formatted_lines if entry["logger"] == "app.access"]
    assert len(access_logs) == 1
    assert access_logs[0]["status_code"] == 500
    assert access_logs[0]["path"] == "/api/v1/_test-boom"
    assert access_logs[0]["request_id"] == custom_request_id

    # ContextVar must be reset outside the request
    assert get_request_id() == "-"


@pytest.mark.parametrize(
    "unsafe_header",
    [
        "",
        "   ",
        "a" * 200,
        "bad id with spaces",
        "bad\nheader",
    ],
)
def test_invalid_or_unsafe_request_id_header_is_replaced_with_uuid(
    client: TestClient,
    unsafe_header: str,
) -> None:
    """Empty, oversized, or unsafe X-Request-ID headers are replaced with a fresh UUID."""
    response = client.get("/ping", headers={REQUEST_ID_HEADER: unsafe_header})

    assert response.status_code == 200
    returned_id = response.headers[REQUEST_ID_HEADER]
    parsed_uuid = uuid.UUID(returned_id)
    assert str(parsed_uuid) == returned_id


def test_conflict_error_names_the_field() -> None:
    """A 409 can carry an errors list that names the conflicting field."""
    application = create_app()

    @application.post("/api/v1/_test-conflict")
    def _raise_conflict() -> None:
        raise ConflictError(
            "Username already taken.",
            errors=[FieldError(field="username", message="This username is already taken.")],
        )

    with TestClient(application) as test_client:
        response = test_client.post("/api/v1/_test-conflict")

    assert response.status_code == 409
    body = response.json()
    assert body["code"] == "conflict"
    assert body["errors"] == [{"field": "username", "message": "This username is already taken."}]


def test_method_not_allowed_uses_snake_case_code(client: TestClient) -> None:
    """Framework-raised HTTP errors use the same lowercase snake_case codes."""
    response = client.post("/ping")

    assert response.status_code == 405
    assert response.json()["code"] == "method_not_allowed"


_API_README = Path(__file__).resolve().parents[3] / "docs" / "api" / "README.md"
_CODE_ROW = re.compile(r"^\|\s*`([a-z_]+)`\s*\|\s*(\d{3})\s*\|", re.MULTILINE)


def _all_subclasses(cls: type[AppException]) -> list[type[AppException]]:
    found: list[type[AppException]] = []
    for sub in cls.__subclasses__():
        found.append(sub)
        found.extend(_all_subclasses(sub))
    return found


def test_error_codes_match_api_readme() -> None:
    """Every code the backend can return is listed in docs/api/README.md with its status."""
    if not _API_README.is_file():
        pytest.skip("docs/api/README.md is not mounted (backend container)")

    documented = {code: int(status) for code, status in _CODE_ROW.findall(_API_README.read_text())}

    returned = {code: status for status, (_, code) in _HTTP_STATUS_CODES.items()}
    returned.update({sub.code: sub.status_code for sub in _all_subclasses(AppException)})

    assert documented == returned
