"""Tests for /health, /ping, OpenAPI module tags, and template registration."""

import json
import logging
import shutil
import sqlite3
import sys
from collections.abc import Generator
from contextlib import suppress
from datetime import datetime
from pathlib import Path

import pytest
from fastapi import APIRouter
from fastapi.testclient import TestClient
from redis import Redis
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.logging import REQUEST_ID_HEADER
from app.core.redis import get_redis
from app.main import create_app
from app.modules import MODULES, ModuleInfo
from app.modules.search import get_search_repository
from app.modules.search.repository import SearchRepository
from scripts.export_openapi import export_openapi


def test_ping_returns_plain_text_pong(client: TestClient) -> None:
    """GET /ping returns plain-text 'pong' and includes X-Request-ID."""
    response = client.get("/ping")

    assert response.status_code == 200
    assert response.text == "pong"
    assert response.headers["content-type"].startswith("text/plain")
    assert response.headers.get(REQUEST_ID_HEADER)


def test_health_returns_200_when_database_is_up(
    client: TestClient, redis_store: Redis, monkeypatch: pytest.MonkeyPatch
) -> None:
    """GET /health returns 200 with dependencies.database, redis and storage == 'ok'."""
    monkeypatch.setattr("app.core.storage.storage_ok", lambda: True)
    client.app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, AI_PROVIDER="mock"
    )
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["dependencies"] == {
        "database": "ok",
        "redis": "ok",
        "storage": "ok",
        "elasticsearch": "ok",
        "ai_provider": "mock",
    }
    parsed_ts = datetime.fromisoformat(body["timestamp"])
    assert parsed_ts.tzinfo is not None
    assert response.headers.get(REQUEST_ID_HEADER)


def test_health_names_redis_when_it_is_down_without_failing_the_probe(
    client: TestClient, unreachable_redis: Redis, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Redis is not a required dependency (NFR-23): /health stays 200 and reports it down."""
    monkeypatch.setattr("app.core.storage.storage_ok", lambda: True)
    client.app.dependency_overrides[get_redis] = lambda: unreachable_redis
    client.app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, AI_PROVIDER="mock"
    )
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["dependencies"] == {
        "database": "ok",
        "redis": "down",
        "storage": "ok",
        "elasticsearch": "ok",
        "ai_provider": "mock",
    }
    assert client.get("/ping").text == "pong"


def test_health_names_elasticsearch_when_it_is_down_without_failing_the_probe(
    client: TestClient, redis_store: Redis, es, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Search is not a required dependency (NFR-22): /health stays 200 and reports it down."""
    monkeypatch.setattr("app.core.storage.storage_ok", lambda: True)
    client.app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, AI_PROVIDER="mock"
    )
    es.state.down = True

    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["dependencies"]["elasticsearch"] == "down"
    assert body["dependencies"]["database"] == "ok"


def test_health_returns_503_when_database_dies_mid_session_while_ping_stays_up(
    caplog: pytest.LogCaptureFixture,
    unreachable_redis: Redis,
    search_repository: SearchRepository,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When DB socket dies mid-session (including rollback/close), /health cleanly returns 503."""
    monkeypatch.setattr("app.core.storage.storage_ok", lambda: True)

    class _DyingConnection:
        def __init__(self) -> None:
            self._conn = sqlite3.connect(":memory:", check_same_thread=False)
            self.dead = False

        def cursor(self) -> sqlite3.Cursor:
            if self.dead:
                raise sqlite3.OperationalError("server closed connection unexpectedly")
            return self._conn.cursor()

        def rollback(self) -> None:
            if self.dead:
                raise sqlite3.OperationalError("rollback on dead socket")
            self._conn.rollback()

        def close(self) -> None:
            if self.dead:
                raise sqlite3.OperationalError("close on dead socket")
            self._conn.close()

        def __getattr__(self, name: str) -> object:
            return getattr(self._conn, name)

    dying = _DyingConnection()
    dying_engine = create_engine("sqlite+pysqlite://", creator=lambda: dying)
    dying_session_factory = sessionmaker(
        bind=dying_engine,
        class_=Session,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )

    def _dying_get_db() -> Generator[Session, None, None]:
        db = dying_session_factory()
        db.execute(text("SELECT 1"))
        dying.dead = True
        try:
            yield db
        except Exception:
            with suppress(SQLAlchemyError):
                db.rollback()
            raise
        finally:
            with suppress(SQLAlchemyError):
                db.close()

    application = create_app()
    application.dependency_overrides[get_db] = _dying_get_db
    application.dependency_overrides[get_redis] = lambda: unreachable_redis
    application.dependency_overrides[get_search_repository] = lambda: search_repository
    application.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, AI_PROVIDER="mock"
    )

    try:
        with (
            caplog.at_level(logging.INFO),
            TestClient(application, raise_server_exceptions=False) as broken_client,
        ):
            health_resp = broken_client.get("/health")
            ping_resp = broken_client.get("/ping")
    finally:
        dying._conn.close()

    assert health_resp.status_code == 503
    body = health_resp.json()
    assert body["status"] == "unhealthy"
    assert body["dependencies"] == {
        "database": "down",
        "redis": "down",
        "storage": "ok",
        "elasticsearch": "ok",
        "ai_provider": "mock",
    }
    assert "timestamp" in body
    assert health_resp.headers.get(REQUEST_ID_HEADER)

    app_error_records = [rec for rec in caplog.records if rec.name == "app.errors"]
    assert app_error_records == []

    assert ping_resp.status_code == 200
    assert ping_resp.text == "pong"


def test_openapi_docs_expose_one_tag_per_registered_module(
    client: TestClient,
    tmp_path: Path,
) -> None:
    """OpenAPI schema, /docs, and export_openapi.py expose registered module tags cleanly."""
    docs_response = client.get("/docs")
    assert docs_response.status_code == 200

    openapi_response = client.get("/openapi.json")
    assert openapi_response.status_code == 200
    spec = openapi_response.json()

    tag_names = [tag["name"] for tag in spec["tags"]]
    expected_tags = [module.tag for module in MODULES]
    assert tag_names == expected_tags
    assert len(tag_names) == len(set(tag_names))

    registered_set = set(expected_tags)
    for path_item in spec.get("paths", {}).values():
        for operation in path_item.values():
            if isinstance(operation, dict) and "tags" in operation:
                assert len(operation["tags"]) == 1
                assert operation["tags"][0] in registered_set

    exported_file = export_openapi(tmp_path / "openapi.json")
    exported_spec = json.loads(exported_file.read_text(encoding="utf-8"))
    assert exported_spec["tags"] == spec["tags"]
    assert exported_spec["paths"] == spec["paths"]


def test_throwaway_module_from_template_registers_without_editing_main(
    tmp_path: Path,
) -> None:
    """Copying _template and adding a ModuleInfo entry exposes the module in OpenAPI."""
    modules_root = Path(__file__).resolve().parents[2] / "app" / "modules"
    template_dir = modules_root / "_template"

    sandbox_pkg = tmp_path / "sandbox_pkg" / "app" / "modules"
    sandbox_pkg.mkdir(parents=True)
    throwaway_name = "_throwaway_demo_mod"
    target_dir = modules_root / throwaway_name

    # Verify both with a copied _template package in sys.modules without touching disk app/modules:
    copied_dir = sandbox_pkg / throwaway_name
    shutil.copytree(template_dir, copied_dir)
    assert not target_dir.exists()

    # Load the copied _template submodules under app.modules.<throwaway_name>
    import importlib.util

    loaded_names: list[str] = []
    try:
        pkg_fqn = f"app.modules.{throwaway_name}"
        spec = importlib.util.spec_from_file_location(
            pkg_fqn,
            copied_dir / "__init__.py",
            submodule_search_locations=[str(copied_dir)],
        )
        assert spec is not None and spec.loader is not None
        pkg_mod = importlib.util.module_from_spec(spec)
        sys.modules[pkg_fqn] = pkg_mod
        loaded_names.append(pkg_fqn)
        spec.loader.exec_module(pkg_mod)

        # Confirm empty _template router works immediately in create_app()
        extra_info = ModuleInfo(
            name=throwaway_name,
            tag="throwaway_demo",
            description="Temporary module created from _template.",
        )
        custom_app = create_app(modules=(*MODULES, extra_info))
        schema = custom_app.openapi()
        assert "throwaway_demo" in [t["name"] for t in schema["tags"]]

        # Also confirm adding a route to router.py exposes it under /api/v1
        router_mod = sys.modules.get(f"{pkg_fqn}.router")
        if router_mod is None:
            r_spec = importlib.util.spec_from_file_location(
                f"{pkg_fqn}.router",
                copied_dir / "router.py",
            )
            assert r_spec is not None and r_spec.loader is not None
            router_mod = importlib.util.module_from_spec(r_spec)
            sys.modules[f"{pkg_fqn}.router"] = router_mod
            loaded_names.append(f"{pkg_fqn}.router")
            r_spec.loader.exec_module(router_mod)

        demo_router = APIRouter(prefix="/throwaway")
        demo_router.get("")(lambda: {"ok": True})
        router_mod.router = demo_router  # type: ignore[attr-defined]

        routed_app = create_app(modules=(*MODULES, extra_info))
        with TestClient(routed_app) as temp_client:
            res = temp_client.get("/api/v1/throwaway")
            assert res.status_code == 200
            assert res.json() == {"ok": True}
        routed_schema = routed_app.openapi()
        op = routed_schema["paths"]["/api/v1/throwaway"]["get"]
        assert op["tags"] == ["throwaway_demo"]
    finally:
        mod_prefix = f"app.modules.{throwaway_name}"
        for mod_name in list(sys.modules):
            if mod_name == mod_prefix or mod_name.startswith(f"{mod_prefix}."):
                sys.modules.pop(mod_name, None)
