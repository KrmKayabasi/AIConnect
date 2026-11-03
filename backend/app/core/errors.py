"""Standardized application exceptions and FastAPI exception handlers."""

import http
import logging
import uuid
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import (
    DEFAULT_REQUEST_ID,
    REQUEST_ID_HEADER,
    get_request_id,
    reset_request_id,
    set_request_id,
)

logger = logging.getLogger("app.errors")

_LOCATION_PREFIXES = frozenset({"body", "query", "path", "header", "cookie"})

_HTTP_STATUS_CODES: dict[int, tuple[str, str]] = {
    status.HTTP_400_BAD_REQUEST: ("Bad Request", "BAD_REQUEST"),
    status.HTTP_401_UNAUTHORIZED: ("Unauthorized", "UNAUTHORIZED"),
    status.HTTP_403_FORBIDDEN: ("Forbidden", "FORBIDDEN"),
    status.HTTP_404_NOT_FOUND: ("Not Found", "NOT_FOUND"),
    status.HTTP_405_METHOD_NOT_ALLOWED: ("Method Not Allowed", "METHOD_NOT_ALLOWED"),
    status.HTTP_409_CONFLICT: ("Conflict", "CONFLICT"),
    status.HTTP_422_UNPROCESSABLE_CONTENT: ("Validation Error", "VALIDATION_ERROR"),
    status.HTTP_429_TOO_MANY_REQUESTS: ("Too Many Requests", "RATE_LIMITED"),
    status.HTTP_500_INTERNAL_SERVER_ERROR: ("Internal Server Error", "INTERNAL_ERROR"),
    status.HTTP_503_SERVICE_UNAVAILABLE: ("Service Unavailable", "SERVICE_UNAVAILABLE"),
}


class FieldError(BaseModel):
    """Single field-level validation error."""

    field: str
    message: str


class ErrorResponse(BaseModel):
    """Standard error envelope returned by all backend error handlers."""

    error: str
    code: str
    detail: str
    errors: list[FieldError] | None = None
    request_id: str


class AppException(Exception):
    """Base domain exception translated into the standard error response."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    error: str = "Application Error"
    code: str = "APP_ERROR"

    def __init__(
        self,
        detail: str,
        *,
        code: str | None = None,
        error: str | None = None,
        status_code: int | None = None,
        errors: list[FieldError] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        if code is not None:
            self.code = code
        if error is not None:
            self.error = error
        if status_code is not None:
            self.status_code = status_code
        self.errors = errors
        self.headers = headers


class BadRequestError(AppException):
    """Raised when request input violates a domain rule (HTTP 400)."""

    status_code = status.HTTP_400_BAD_REQUEST
    error = "Bad Request"
    code = "BAD_REQUEST"


class UnauthorizedError(AppException):
    """Raised when authentication credentials are missing or invalid (HTTP 401)."""

    status_code = status.HTTP_401_UNAUTHORIZED
    error = "Unauthorized"
    code = "UNAUTHORIZED"


class ForbiddenError(AppException):
    """Raised when the caller lacks permission for the requested action (HTTP 403)."""

    status_code = status.HTTP_403_FORBIDDEN
    error = "Forbidden"
    code = "FORBIDDEN"


class NotFoundError(AppException):
    """Raised when a requested entity does not exist (HTTP 404)."""

    status_code = status.HTTP_404_NOT_FOUND
    error = "Not Found"
    code = "NOT_FOUND"


class ConflictError(AppException):
    """Raised when an operation conflicts with existing state (HTTP 409)."""

    status_code = status.HTTP_409_CONFLICT
    error = "Conflict"
    code = "CONFLICT"


# Short aliases matching concise class names used in task docs.
BadRequest = BadRequestError
Unauthorized = UnauthorizedError
Forbidden = ForbiddenError
NotFound = NotFoundError
Conflict = ConflictError


def _resolve_request_id(request: Request) -> str:
    state_id = getattr(request.state, "request_id", None)
    if isinstance(state_id, str) and state_id:
        return state_id
    ctx_id = get_request_id()
    if ctx_id != DEFAULT_REQUEST_ID:
        return ctx_id
    generated = str(uuid.uuid4())
    request.state.request_id = generated
    return generated


def _build_error_response(
    *,
    status_code: int,
    error: str,
    code: str,
    detail: str,
    request_id: str,
    errors: list[FieldError] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(
        error=error,
        code=code,
        detail=detail,
        errors=errors,
        request_id=request_id,
    )
    response_headers = dict(headers or {})
    response_headers.setdefault(REQUEST_ID_HEADER, request_id)
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(exclude_none=True),
        headers=response_headers,
    )


def _format_error_field(loc: tuple[Any, ...], error_type: str = "") -> str:
    if error_type == "json_invalid":
        return "body"
    parts = [str(part) for part in loc]
    if len(parts) > 1 and parts[0] in _LOCATION_PREFIXES:
        parts = parts[1:]
    return ".".join(parts) if parts else "body"


def _status_metadata(status_code: int) -> tuple[str, str]:
    if status_code in _HTTP_STATUS_CODES:
        return _HTTP_STATUS_CODES[status_code]
    try:
        phrase = http.HTTPStatus(status_code).phrase
    except ValueError:
        phrase = "HTTP Error"
    code = phrase.upper().replace(" ", "_").replace("-", "_")
    return phrase, code


async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    """Serialize AppException instances into the standard error envelope."""
    request_id = _resolve_request_id(request)
    return _build_error_response(
        status_code=exc.status_code,
        error=exc.error,
        code=exc.code,
        detail=exc.detail,
        errors=exc.errors,
        request_id=request_id,
        headers=exc.headers,
    )


async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Serialize Starlette and FastAPI HTTPExceptions into the standard envelope."""
    request_id = _resolve_request_id(request)
    error, code = _status_metadata(exc.status_code)
    detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
    raw_headers = dict(exc.headers) if exc.headers else None
    return _build_error_response(
        status_code=exc.status_code,
        error=error,
        code=code,
        detail=detail,
        request_id=request_id,
        headers=raw_headers,
    )


async def validation_exception_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """Serialize FastAPI request validation errors with per-field messages."""
    request_id = _resolve_request_id(request)
    field_errors = [
        FieldError(
            field=_format_error_field(
                tuple(item.get("loc", ())),
                str(item.get("type", "")),
            ),
            message=str(item.get("msg", "Invalid value")),
        )
        for item in exc.errors()
    ]
    return _build_error_response(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        error="Validation Error",
        code="VALIDATION_ERROR",
        detail="Request validation failed.",
        errors=field_errors,
        request_id=request_id,
    )


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Log unhandled exceptions with traceback and return a generic HTTP 500."""
    request_id = _resolve_request_id(request)
    token = set_request_id(request_id)
    try:
        logger.exception(
            "Unhandled exception during %s %s",
            request.method,
            request.url.path,
            exc_info=exc,
        )
    finally:
        reset_request_id(token)
    return _build_error_response(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        error="Internal Server Error",
        code="INTERNAL_ERROR",
        detail="An unexpected internal error occurred.",
        request_id=request_id,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register all standard error handlers on the FastAPI application."""
    app.add_exception_handler(
        AppException,
        app_exception_handler,  # type: ignore[arg-type]
    )
    app.add_exception_handler(
        StarletteHTTPException,
        http_exception_handler,  # type: ignore[arg-type]
    )
    app.add_exception_handler(
        RequestValidationError,
        validation_exception_handler,  # type: ignore[arg-type]
    )
    app.add_exception_handler(Exception, unhandled_exception_handler)
