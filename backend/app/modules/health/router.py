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

from app.core import storage
from app.core.deps import AppSettings, DbSession
from app.core.redis import RedisClient, is_redis_up
from app.modules.ai_assistant import service as ai_service
from app.modules.search import SearchIndex
from app.modules.search import service as search_service

logger = logging.getLogger("app.modules.health")

router = APIRouter()


class HealthResponse(BaseModel):
    """Dependency status payload returned by GET /health.

    `database` is required: when it is down the status is "unhealthy" with HTTP 503.
    `ai_provider` ("mock", "configured" or "unconfigured") is informational only (NFR-22).
    `redis` ("ok" or "down") is reported but not required: while it is down the API keeps
    serving, and only sign-in, refresh and authenticated requests return 503 (NFR-23).
    `storage` ("ok" or "down") is informational only: operations without attachments keep
    working while object storage is down (NFR-23).
    `elasticsearch` ("ok" or "down") is informational only: while it is down only
    `GET /api/v1/search` returns 503, and the rest of the platform keeps working (NFR-22).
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
def health_check(
    response: Response,
    db: DbSession,
    settings: AppSettings,
    redis: RedisClient,
    search_index: SearchIndex,
) -> HealthResponse:
    """Check PostgreSQL (required); report Redis, storage, Elasticsearch and the AI provider."""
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

    redis_status = "ok" if is_redis_up(redis) else "down"
    if redis_status == "down":
        logger.warning("Redis readiness check failed; sessions and sign-in are unavailable")

    storage_status = "ok" if storage.storage_ok() else "down"
    if storage_status == "down":
        logger.warning("Object storage readiness check failed; media uploads are unavailable")

    search_status = search_service.search_status(search_index, settings)
    if search_status == "down":
        logger.warning("Elasticsearch readiness check failed; search is unavailable")

    return HealthResponse(
        status=overall_status,
        timestamp=datetime.now(UTC),
        dependencies={
            "database": db_status,
            "redis": redis_status,
            "storage": storage_status,
            "elasticsearch": search_status,
            "ai_provider": ai_service.get_provider_status(settings),
        },
    )


@router.get("/ping", response_class=PlainTextResponse)
def ping() -> str:
    """Return a plain-text liveness response independent of external services."""
    return "pong"
