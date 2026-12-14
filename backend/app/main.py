"""FastAPI application factory, lifespan hooks, middleware, and router wiring."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import Settings, get_settings
from app.core.database import engine
from app.core.errors import register_exception_handlers
from app.core.logging import REQUEST_ID_HEADER, configure_logging
from app.core.middleware import RequestContextMiddleware
from app.core.redis import close_redis
from app.modules import MODULES, ModuleInfo, get_openapi_tags, load_all_models
from app.modules.search import close_search_client


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    """Manage application startup and close database, Redis and search clients on shutdown."""
    yield
    engine.dispose()
    close_redis()
    close_search_client()


def create_app(
    settings: Settings | None = None,
    modules: tuple[ModuleInfo, ...] = MODULES,
) -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    active_settings = settings or get_settings()
    configure_logging(active_settings.LOG_LEVEL)

    # Register every module's tables on Base.metadata, not only those its router happens to
    # import: a cross-module foreign key (posts.community_id -> communities.id) cannot be
    # resolved at flush time otherwise, which turned every post insert into a 503.
    load_all_models()

    application = FastAPI(
        title=active_settings.APP_TITLE,
        version=active_settings.APP_VERSION,
        openapi_tags=get_openapi_tags(modules),
        lifespan=lifespan,
    )

    register_exception_handlers(application)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
    )
    application.add_middleware(RequestContextMiddleware)

    for module in modules:
        prefix = active_settings.API_V1_PREFIX if module.use_api_prefix else ""
        application.include_router(
            module.router,
            prefix=prefix,
            tags=[module.tag],
        )

    return application


app = create_app()
