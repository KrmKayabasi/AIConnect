"""ASGI middleware for X-Request-ID correlation and HTTP access logging."""

import logging
import re
import time
import uuid
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.logging import REQUEST_ID_HEADER, reset_request_id, set_request_id

logger = logging.getLogger("app.access")

_SAFE_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")
_REQUEST_ID_HEADER_BYTES = REQUEST_ID_HEADER.lower().encode("latin-1")


def _resolve_request_id(headers: list[tuple[bytes, bytes]]) -> str:
    for raw_name, raw_value in headers:
        if raw_name.lower() == _REQUEST_ID_HEADER_BYTES:
            candidate = raw_value.decode("latin-1", errors="ignore").strip()
            if _SAFE_REQUEST_ID_RE.fullmatch(candidate):
                return candidate
            break
    return str(uuid.uuid4())


class RequestContextMiddleware:
    """Attach X-Request-ID to every request/response and emit an access log entry."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers: list[tuple[bytes, bytes]] = list(scope.get("headers") or [])
        request_id = _resolve_request_id(headers)

        state: dict[str, Any] = scope.setdefault("state", {})
        state["request_id"] = request_id

        token = set_request_id(request_id)
        start_time = time.perf_counter()
        status_code = 500

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                raw_headers = [
                    (name, value)
                    for name, value in message.get("headers", [])
                    if name.lower() != _REQUEST_ID_HEADER_BYTES
                ]
                raw_headers.append(
                    (REQUEST_ID_HEADER.encode("latin-1"), request_id.encode("ascii")),
                )
                message = {**message, "headers": raw_headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
            method = scope.get("method", "UNKNOWN")
            path = scope.get("path", "")
            logger.info(
                "%s %s -> %d (%.2f ms)",
                method,
                path,
                status_code,
                duration_ms,
                extra={
                    "method": method,
                    "path": path,
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                },
            )
            reset_request_id(token)
