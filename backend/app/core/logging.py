"""Structured logging setup and request-id context management."""

import json
import logging
import sys
from contextvars import ContextVar, Token
from datetime import UTC, datetime
from typing import Any

REQUEST_ID_HEADER = "X-Request-ID"
DEFAULT_REQUEST_ID = "-"

request_id_ctx_var: ContextVar[str] = ContextVar("request_id", default=DEFAULT_REQUEST_ID)

_EXTRA_LOG_ATTRS = ("method", "path", "status_code", "duration_ms")
_RECORD_FACTORY_INSTALLED = False


def get_request_id() -> str:
    """Return the active request ID or '-' outside a request context."""
    return request_id_ctx_var.get()


def set_request_id(request_id: str) -> Token[str]:
    """Bind request_id into the current execution context."""
    return request_id_ctx_var.set(request_id)


def reset_request_id(token: Token[str]) -> None:
    """Restore the previous request_id value in the execution context."""
    request_id_ctx_var.reset(token)


def _resolve_record_request_id(record: logging.LogRecord) -> str:
    explicit = record.__dict__.get("request_id")
    if explicit:
        return str(explicit)
    saved = record.__dict__.get("_context_request_id")
    if saved and saved != DEFAULT_REQUEST_ID:
        return str(saved)
    return get_request_id()


class _ContextLogRecord(logging.LogRecord):
    """LogRecord resolving request_id from context without blocking extra={'request_id'}."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._context_request_id = get_request_id()

    def __getattr__(self, name: str) -> Any:
        if name == "request_id":
            return _resolve_record_request_id(self)
        msg = f"{type(self).__name__!r} object has no attribute {name!r}"
        raise AttributeError(msg)


def _install_record_factory() -> None:
    global _RECORD_FACTORY_INSTALLED
    if _RECORD_FACTORY_INSTALLED:
        return
    if logging.getLogRecordFactory() is logging.LogRecord:
        logging.setLogRecordFactory(_ContextLogRecord)
    _RECORD_FACTORY_INSTALLED = True


class RequestIdFilter(logging.Filter):
    """Attach the active request ID to every emitted LogRecord."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = _resolve_record_request_id(record)
        return True


class JsonLogFormatter(logging.Formatter):
    """Render log records as single-line JSON objects with request_id."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": _resolve_record_request_id(record),
        }
        for attr in _EXTRA_LOG_ATTRS:
            value = getattr(record, attr, None)
            if value is not None:
                payload[attr] = value
        # Structured event fields: logger.info("event", extra={"log_fields": {...}}).
        log_fields = getattr(record, "log_fields", None)
        if isinstance(log_fields, dict):
            for key, value in log_fields.items():
                payload.setdefault(str(key), value)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging(log_level: str = "INFO") -> None:
    """Configure root and Uvicorn loggers with JSON formatting and request IDs."""
    _install_record_factory()
    level = getattr(logging, log_level.upper(), logging.INFO)

    handler = logging.StreamHandler(sys.stdout)
    handler._aiconnect_handler = True  # type: ignore[attr-defined]
    handler.addFilter(RequestIdFilter())
    handler.setFormatter(JsonLogFormatter())

    root_logger = logging.getLogger()
    root_logger.setLevel(level)
    for existing in list(root_logger.handlers):
        if getattr(existing, "_aiconnect_handler", False):
            root_logger.removeHandler(existing)
    root_logger.addHandler(handler)

    for logger_name in ("uvicorn", "uvicorn.error"):
        uv_logger = logging.getLogger(logger_name)
        uv_logger.handlers.clear()
        uv_logger.propagate = True

    # Disable duplicate Uvicorn access logs because RequestContextMiddleware emits them.
    uvicorn_access = logging.getLogger("uvicorn.access")
    uvicorn_access.handlers.clear()
    uvicorn_access.propagate = False
