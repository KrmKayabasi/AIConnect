"""Central registry of all AI Connect backend modules."""

from dataclasses import dataclass
from importlib import import_module
from types import ModuleType

from fastapi import APIRouter


@dataclass(frozen=True, slots=True)
class ModuleInfo:
    """Metadata and lazy entrypoints for a registered backend module."""

    name: str
    tag: str
    description: str
    use_api_prefix: bool = True
    has_models: bool = True

    @property
    def router(self) -> APIRouter:
        """Import the module's router lazily, returning an empty router for stubs."""
        router_module = import_module(f"app.modules.{self.name}.router")
        router_obj = getattr(router_module, "router", None)
        if router_obj is None:
            return APIRouter()
        if not isinstance(router_obj, APIRouter):
            msg = f"app.modules.{self.name}.router.router must be an APIRouter instance."
            raise TypeError(msg)
        return router_obj

    def import_models(self) -> ModuleType | None:
        """Import the module's SQLAlchemy models so Base.metadata discovers them."""
        if not self.has_models:
            return None
        return import_module(f"app.modules.{self.name}.models")


MODULES: tuple[ModuleInfo, ...] = (
    ModuleInfo(
        name="health",
        tag="health",
        description="Service readiness and liveness probes.",
        use_api_prefix=False,
        has_models=False,
    ),
    ModuleInfo(
        name="account",
        tag="account",
        description="Accounts, authentication, authorization roles, and user profiles (D-05).",
    ),
    ModuleInfo(
        name="post",
        tag="post",
        description="Posts, media uploads, follows, likes, comments, and feed (D-06).",
    ),
    ModuleInfo(
        name="article",
        tag="article",
        description="Long-form Markdown articles, topics, and tag taxonomy (D-07).",
    ),
    ModuleInfo(
        name="issue",
        tag="issue",
        description="Technical AI discussions, replies, and accepted solutions (D-08).",
    ),
    ModuleInfo(
        name="community",
        tag="community",
        description="Admin-approved public communities, memberships, and community feeds (D-09).",
    ),
    ModuleInfo(
        name="search",
        tag="search",
        description="Full-text search indexing and query endpoints (D-10).",
        has_models=False,
    ),
    ModuleInfo(
        name="recommendation",
        tag="recommendation",
        description="Rule-based content and user recommendations (D-11).",
        has_models=False,
    ),
    ModuleInfo(
        name="ai_assistant",
        tag="ai_assistant",
        description="Human-reviewed AI inference and drafting suggestions (D-12).",
    ),
    ModuleInfo(
        name="notification",
        tag="notification",
        description="Event-driven notifications, WebSocket delivery, and unread counts (D-13).",
    ),
    ModuleInfo(
        name="saved",
        tag="saved",
        description="Posts, articles and issues a member saved for later.",
    ),
)


def get_openapi_tags(modules: tuple[ModuleInfo, ...] = MODULES) -> list[dict[str, str]]:
    """Build the OpenAPI tag metadata list from the module registry."""
    return [
        {
            "name": module.tag,
            "description": module.description,
        }
        for module in modules
    ]


def load_all_models(modules: tuple[ModuleInfo, ...] = MODULES) -> None:
    """Import SQLAlchemy model modules for registered modules and shared core tables."""
    import_module("app.core.outbox")
    for module in modules:
        module.import_models()
