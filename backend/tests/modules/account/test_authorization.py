"""Public guards, real authentication and migration role invariants (WBS-4.2)."""

import ast
import uuid
from pathlib import Path

import jwt
import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select, text

from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import ConflictError, ForbiddenError, NotFoundError
from app.main import create_app
from app.modules.account import AdminUser, CurrentUser, ensure_author
from app.modules.account.models import Role
from app.modules.account.schemas import UserResponse
from app.modules.post.models import Post
from tests.core.test_authorization_matrix import (
    AuthorizationRow,
    Request,
    Rule,
    assert_denied,
    assert_write_route_coverage,
)
from tests.core.test_authorization_matrix import (
    test_author_writes_deny_other_users as check_author_denial,
)
from tests.factories import make_post
from tests.postgres import requires_postgres


def public_user(role: str = "member") -> UserResponse:
    return UserResponse(
        id=uuid.uuid4(),
        username="Alperen_KARA",
        email="alperen@example.com",
        display_name="Alperen KARA",
        role=role,
    )


@pytest.mark.parametrize("role", ["member", "admin"])
def test_authors_may_change_their_own_content(role):
    user = public_user(role)
    assert ensure_author(user.id, user) is None


@pytest.mark.parametrize("role", ["member", "admin"])
def test_other_users_are_forbidden_even_when_platform_admins(role):
    with pytest.raises(ForbiddenError):
        ensure_author(uuid.uuid4(), public_user(role))


@pytest.fixture
def admin_probe(client):
    """Test-only endpoint: production has no platform-administrator route yet."""

    def endpoint(user: AdminUser):
        return {"id": str(user.id), "role": user.role}

    client.app.add_api_route("/api/v1/_admin_probe", endpoint, methods=["POST"])
    return "/api/v1/_admin_probe"


@requires_postgres
def test_admin_dependency_requires_authentication(client, admin_probe):
    assert_denied(client.post(admin_probe), 401)


@requires_postgres
def test_admin_dependency_denies_members_and_allows_admins(
    client, admin_probe, make_member, make_admin, auth_headers
):
    assert_denied(client.post(admin_probe, headers=auth_headers(make_member())), 403)
    admin = make_admin()
    response = client.post(admin_probe, headers=auth_headers(admin))
    assert response.status_code == 200
    assert response.json() == {"id": str(admin.id), "role": "admin"}


@requires_postgres
def test_admin_dependency_uses_database_role_not_admin_token_claim(
    client, admin_probe, make_member, auth_headers
):
    member = make_member()
    header = auth_headers(member)
    settings = get_settings()
    claims = jwt.decode(
        header["Authorization"].split()[1],
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )
    claims["role"] = "admin"
    stale_admin_token = jwt.encode(
        claims, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM
    )
    assert_denied(
        client.post(admin_probe, headers={"Authorization": f"Bearer {stale_admin_token}"}), 403
    )


@requires_postgres
def test_admin_demotion_takes_effect_with_existing_token(
    client, admin_probe, make_admin, auth_headers, session
):
    admin = make_admin()
    headers = auth_headers(admin)
    assert client.post(admin_probe, headers=headers).status_code == 200
    admin.role = session.get(Role, 1)
    session.flush()
    session.expire_all()
    assert_denied(client.post(admin_probe, headers=headers), 403)


AI_HELPERS = [
    ("GET", "/api/v1/ai/models", {}),
    (
        "POST",
        "/api/v1/ai/models/validate",
        {"json": {"model_id": "claude-haiku-5-5", "expected_modality": "text"}},
    ),
]


@requires_postgres
@pytest.mark.parametrize("method,path,kwargs", AI_HELPERS)
def test_ai_helpers_reject_missing_bearer_tokens(method, path, kwargs, client):
    response = client.request(method, path, **kwargs)
    assert_denied(response, 401)
    assert response.headers["WWW-Authenticate"] == "Bearer"


@requires_postgres
@pytest.mark.parametrize("method,path,kwargs", AI_HELPERS)
@pytest.mark.parametrize("role", ["member", "admin"])
def test_ai_helpers_allow_authenticated_members_and_admins(
    method, path, kwargs, role, client, make_member, make_admin, auth_headers
):
    user = make_admin() if role == "admin" else make_member()
    response = client.request(method, path, headers=auth_headers(user), **kwargs)
    assert response.status_code == 200, response.text


@pytest.fixture
def post_probe(client):
    """Exercise the author matrix with a real post before WBS-5.1 adds its routes.

    This is deliberately a test-only handler, not a production Post implementation.
    """

    def endpoint(post_id: uuid.UUID, db: DbSession, user: CurrentUser):
        post = db.get(Post, post_id)
        if post is None:
            raise NotFoundError("Post not found.")
        ensure_author(post.author_id, user)
        if post.body == "locked":
            raise ConflictError("Post is locked.")
        return {"id": str(post.id)}

    client.app.add_api_route("/api/v1/_posts/{post_id}", endpoint, methods=["PATCH", "DELETE"])


@requires_postgres
@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
@pytest.mark.parametrize("actor_kind", ["other_member", "platform_admin"])
def test_post_author_matrix_denies_other_members_and_platform_admins(
    method, actor_kind, client, post_probe, session, make_member, make_admin, auth_headers
):
    def factory(db, owner):
        post = make_post(db, owner)
        return Request(f"/_posts/{post.id}")

    row = AuthorizationRow(method, "/_posts/{post_id}", Rule.AUTHOR, factory=factory)
    check_author_denial(row, actor_kind, client, session, make_member, make_admin, auth_headers)


@requires_postgres
@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
def test_post_author_probe_allows_owner_and_orders_errors(
    method, client, post_probe, session, make_member, make_admin, auth_headers
):
    author = make_member()
    post = make_post(session, author)
    url = f"/api/v1/_posts/{post.id}"
    owner_headers = auth_headers(author)
    assert client.request(method, url, headers=owner_headers).status_code == 200
    post.body = "locked"
    session.flush()
    other_headers = auth_headers(make_admin())
    assert_denied(client.request(method, url, headers=other_headers), 403)
    missing = client.request(method, f"/api/v1/_posts/{uuid.uuid4()}", headers=other_headers)
    assert missing.status_code == 404 and missing.json()["code"] == "not_found"
    locked = client.request(method, url, headers=owner_headers)
    assert locked.status_code == 409 and locked.json()["code"] == "conflict"


@requires_postgres
def test_admin_rule_matrix_against_test_only_route(
    client, admin_probe, session, make_member, make_admin, auth_headers
):
    from tests.core.test_authorization_matrix import (
        AUTHORIZATION_MATRIX,
    )
    from tests.core.test_authorization_matrix import (
        test_admin_writes_deny_members_and_allow_platform_admins as check_admin,
    )

    row = AuthorizationRow("POST", "/_admin_probe", Rule.ADMIN)
    assert_write_route_coverage(client.app, (*AUTHORIZATION_MATRIX, row))
    check_admin(row, client, session, make_member, make_admin, auth_headers)


@requires_postgres
def test_migration_seeds_exactly_the_two_platform_roles(test_engine):
    """Upgrade a fresh isolated schema; do not confuse fixture seeds with migrations."""
    schema = f"auth_roles_{uuid.uuid4().hex}"
    config = Config(str(Path(__file__).resolve().parents[3] / "alembic.ini"))
    config.set_main_option("script_location", str(Path(__file__).resolve().parents[3] / "alembic"))
    config.attributes["configure_logger"] = False
    with test_engine.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        try:
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
            roles = connection.execute(select(Role.name)).scalars().all()
            assert sorted(roles) == ["admin", "member"]
        finally:
            connection.execute(text("SET LOCAL search_path TO public"))
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))


def test_legacy_platform_roles_are_absent_from_code_and_openapi_enums():
    root = Path(__file__).resolve().parents[3]
    forbidden = {"group_owner", "owner"}
    for directory in (root / "app", root / "alembic" / "versions"):
        for path in directory.rglob("*.py"):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    assert node.value not in forbidden, (path, node.lineno)
    schema = create_app().openapi()
    assert schema["components"]["schemas"]["UserResponse"]["properties"]["role"]["enum"] == [
        "member",
        "admin",
    ]

    def check_enums(value):
        if isinstance(value, dict):
            assert not forbidden.intersection(value.get("enum", []))
            for child in value.values():
                check_enums(child)
        elif isinstance(value, list):
            for child in value:
                check_enums(child)

    check_enums(schema)
