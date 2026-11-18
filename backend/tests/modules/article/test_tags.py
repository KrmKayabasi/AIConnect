"""Tests for GET /tags and article.service.get_tags (WBS-4.3 / WBS-6.1 checkpoint)."""

import uuid

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.errors import ServiceUnavailableError
from app.modules.article import repository as article_repository
from app.modules.article import service as article_service
from app.modules.article.models import Tag
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"


def test_list_tags_requires_authentication(client, session) -> None:
    response = client.get(f"{BASE}/tags")
    assert response.status_code == 401
    assert response.json()["code"] == "token_invalid"


def test_list_tags_returns_empty_list_when_none_exist(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    response = client.get(f"{BASE}/tags", headers=auth_headers(member))
    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_list_tags_returns_complete_alphabetical_list_with_id_tiebreaker(
    client, session: Session, make_member, make_admin, auth_headers
) -> None:
    low_id = uuid.UUID("00000000-0000-4000-8000-000000000001")
    high_id = uuid.UUID("ffffffff-ffff-4fff-8fff-ffffffffffff")
    session.add_all(
        [
            Tag(name="transformers", slug="transformers"),
            Tag(name="Beta", slug="beta"),
            Tag(id=high_id, name="ai", slug="ai-high"),
            Tag(id=low_id, name="AI", slug="ai-low"),
            Tag(name="llm", slug="llm"),
        ]
    )
    session.flush()

    for actor in (make_member(), make_admin()):
        response = client.get(f"{BASE}/tags", headers=auth_headers(actor))
        assert response.status_code == 200
        items = response.json()["items"]
        assert [(item["name"], item["slug"]) for item in items] == [
            ("AI", "ai-low"),
            ("ai", "ai-high"),
            ("Beta", "beta"),
            ("llm", "llm"),
            ("transformers", "transformers"),
        ]
        assert all(set(item) == {"id", "name", "slug"} for item in items)


def test_get_tags_service_returns_dict_and_ignores_unknown_ids(session: Session) -> None:
    tag_b = Tag(name="PyTorch", slug="pytorch")
    tag_a = Tag(name="JAX", slug="jax")
    session.add_all([tag_b, tag_a])
    session.flush()

    assert article_service.get_tags(session, []) == {}

    found = article_service.get_tags(session, [tag_b.id, uuid.uuid4(), tag_a.id, tag_b.id])
    assert list(found.keys()) == [tag_a.id, tag_b.id]
    assert found[tag_a.id].slug == "jax"
    assert found[tag_b.id].name == "PyTorch"


def test_article_tag_service_maps_database_errors_to_503(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_args):
        raise OperationalError("SELECT", {}, RuntimeError("db down"))

    monkeypatch.setattr(article_repository, "list_tags", boom)
    monkeypatch.setattr(article_repository, "get_tags_by_ids", boom)

    with pytest.raises(ServiceUnavailableError):
        article_service.list_tags(session)
    with pytest.raises(ServiceUnavailableError):
        article_service.get_tags(session, [uuid.uuid4()])
