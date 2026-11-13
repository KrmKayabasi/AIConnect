"""Readiness (/health) and liveness (/ping) HTTP probes."""

import logging
from contextlib import suppress
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Response, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.deps import AppSettings, DbSession
from app.modules.ai_assistant import service as ai_service

logger = logging.getLogger("app.modules.health")

router = APIRouter()


class HealthResponse(BaseModel):
    """Dependency status payload returned by GET /health.

    `database` is required: when it is down the status is "unhealthy" with HTTP 503.
    `ai_provider` ("mock", "configured" or "unconfigured") is informational only (NFR-22).
    """

    status: Literal["ok", "unhealthy"]
    timestamp: datetime
    dependencies: dict[str, str]


@router.get(
    "/health",
    response_model=HealthResponse,
    responses={
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "model": HealthResponse,
            "description": "One or more required dependencies are unavailable.",
        },
    },
)
def health_check(response: Response, db: DbSession, settings: AppSettings) -> HealthResponse:
    """Check PostgreSQL (required) and report the AI provider configuration (not required)."""
    try:
        db.execute(text("SELECT 1"))
        db_status = "ok"
        overall_status: Literal["ok", "unhealthy"] = "ok"
    except Exception as exc:
        with suppress(SQLAlchemyError):
            db.rollback()
        logger.warning("Database readiness check failed: %s", exc)
        db_status = "down"
        overall_status = "unhealthy"
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthResponse(
        status=overall_status,
        timestamp=datetime.now(UTC),
        dependencies={
            "database": db_status,
            "ai_provider": ai_service.get_provider_status(settings),
        },
    )


@router.get("/ping", response_class=PlainTextResponse)
def ping() -> str:
    """Return a plain-text liveness response independent of external services."""
    return "pong"
