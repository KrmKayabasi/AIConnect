"""Account HTTP/service integration against real PostgreSQL with rolled-back writes."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import jwt
import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import OperationalError

from app.core.config import get_settings
from app.modules.account import CurrentUser, get_current_user, repository, security, sessions
from app.modules.account.models import User
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
PASSWORD = "SafePassword123!"


@pytest.fixture(autouse=True)
def account_roles(session, redis_store):
    """Seed member/admin roles per test, as the baseline migration does, on an empty Redis."""


def register(client, **overrides):
    body = {"username": "Alperen_KARA", "email": "Alperen@Example.com", "password": PASSWORD}
    body.update(overrides)
    return client.post(f"{BASE}/auth/register", json=body)


def login(client, identifier="Alperen_KARA", password=PASSWORD):
    return client.post(f"{BASE}/auth/login", json={"identifier": identifier, "password": password})


def test_registration_login_and_current_user(client, db_session, caplog):
    created = register(client)
    assert created.status_code == 201
    body = created.json()
    assert body["username"] == body["display_name"] == "Alperen_KARA"
    assert body["email"] == "alperen@example.com"
    assert body["role"] == "member" and body["avatar_url"] is None
    assert set(body) == {"id", "username", "email", "display_name", "role", "avatar_url"}
    assert "set-cookie" not in created.headers
    user = db_session.scalar(select(User).where(User.id == uuid.UUID(body["id"])))
    assert user.password_hash.startswith("$argon2id$")
    assert security.verify_password(PASSWORD, user.password_hash)

    signed_in = login(client)
    assert signed_in.status_code == 200
    result = signed_in.json()
    assert result["user"] == body and result["token_type"] == "bearer"
    assert result["expires_in"] == 900
    assert "refresh_token" not in result
    assert signed_in.headers["cache-control"] == "no-store"
    cookie = signed_in.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie
    assert "Path=/api/v1/auth" in cookie and "Max-Age=604800" in cookie
    assert "Secure" not in cookie
    me = client.get(
        f"{BASE}/users/me", headers={"Authorization": f"Bearer {result['access_token']}"}
    )
    assert me.status_code == 200 and me.json() == body
    assert PASSWORD not in created.text + signed_in.text + me.text + caplog.text
    assert user.password_hash not in created.text + signed_in.text + me.text


@pytest.mark.parametrize(
    "identifier", ["alperen_kara", "ALPEREN_KARA", "alperen@example.com", "ALPEREN@EXAMPLE.COM"]
)
def test_login_accepts_case_insensitive_username_or_email(client, identifier):
    assert register(client).status_code == 201
    assert login(client, identifier).status_code == 200


@pytest.mark.parametrize(
    "overrides,field",
    [
        ({"username": "alperen_kara", "email": "different@example.com"}, "username"),
        ({"username": "someone_else", "email": "ALPEREN@EXAMPLE.COM"}, "email"),
    ],
)
def test_case_insensitive_duplicates_are_field_conflicts(client, db_session, overrides, field):
    assert register(client).status_code == 201
    duplicate = register(client, **overrides)
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "conflict"
    assert field in [item["field"] for item in duplicate.json()["errors"]]
    assert db_session.scalar(select(func.count()).select_from(User)) == 1


@pytest.mark.parametrize(
    "overrides,field",
    [
        ({"username": "ab"}, "username"),
        ({"username": "bad-name"}, "username"),
        ({"username": "has space"}, "username"),
        ({"username": "a" * 31}, "username"),
        ({"username": "name\n"}, "username"),
        ({"username": "ümit"}, "username"),
        ({"email": "invalid"}, "email"),
        ({"password": "short"}, "password"),
        ({"password": "a" * 129}, "password"),
        ({"password": "Alperen_KARA"}, "password"),
        ({"password": "alperen@example.com"}, "password"),
        ({"password": "ALPEREN@EXAMPLE.COM"}, "password"),
        ({"role": "admin"}, "role"),
    ],
)
def test_invalid_registration_does_not_create_an_account(client, db_session, overrides, field):
    response = register(client, **overrides)
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert field in [item["field"] for item in response.json()["errors"]]
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_unknown_user_and_wrong_password_have_identical_errors_and_one_hash(client):
    register(client)
    original = security.verify_password
    with patch.object(security, "verify_password", wraps=original) as verify:
        known = login(client, password="WrongPassword123")
        verify.assert_called_once()
    with patch.object(security, "verify_password", wraps=original) as verify:
        unknown = login(client, identifier="no_such_user", password="WrongPassword123")
        verify.assert_called_once_with("WrongPassword123", security.DUMMY_PASSWORD_HASH)
    assert known.status_code == unknown.status_code == 401
    for key in ("error", "code", "detail"):
        assert known.json()[key] == unknown.json()[key]
    assert known.json()["code"] == "invalid_credentials"
    assert "set-cookie" not in known.headers and "set-cookie" not in unknown.headers


def test_refresh_preserves_session_and_rotates_cookie(client):
    register(client)
    first = login(client).json()
    cookie = client.cookies.get("refresh_token")
    response = client.post(f"{BASE}/auth/refresh")
    assert response.status_code == 200
    second = response.json()
    a = security.decode_token(first["access_token"], expected_type="access")
    b = security.decode_token(second["access_token"], expected_type="access")
    assert a["sid"] == b["sid"] and a["jti"] != b["jti"]
    assert second["user"] == first["user"]
    assert response.headers["cache-control"] == "no-store"
    new_cookie = client.cookies.get("refresh_token")
    assert new_cookie and new_cookie != cookie
    old = security.decode_token(cookie, expected_type="refresh")
    new = security.decode_token(new_cookie, expected_type="refresh")
    assert old["sid"] == new["sid"] and old["jti"] != new["jti"]
    set_cookie = response.headers["set-cookie"]
    assert "HttpOnly" in set_cookie and "Path=/api/v1/auth" in set_cookie


def test_access_and_refresh_tokens_cannot_be_swapped(client):
    register(client)
    access = login(client).json()["access_token"]
    refresh = client.cookies.get("refresh_token")
    response = client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {refresh}"})
    assert response.status_code == 401 and response.json()["code"] == "token_invalid"
    client.cookies.clear()
    client.cookies.set("refresh_token", access, path="/api/v1/auth")
    response = client.post(f"{BASE}/auth/refresh")
    assert response.status_code == 401 and response.json()["code"] == "token_invalid"


@pytest.mark.parametrize("header", [None, "Basic abc", "Bearer malformed", "Bearer"])
def test_missing_or_malformed_bearer_uses_standard_error(client, header):
    response = client.get(f"{BASE}/users/me", headers={"Authorization": header} if header else {})
    assert response.status_code == 401
    assert response.json()["code"] == "token_invalid"
    assert response.json()["request_id"] == response.headers["x-request-id"]
    assert response.headers["www-authenticate"] == "Bearer"


def test_expired_access_is_rejected_with_shifted_clock(client, make_member):
    user = make_member()
    real_datetime = security.datetime

    class PastClock:
        @staticmethod
        def now(_tz):
            return datetime.now(UTC) - timedelta(minutes=16)

    with patch.object(security, "datetime", PastClock):
        token = security.create_access_token(user.id, uuid.uuid4(), "member")
    assert security.datetime is real_datetime
    response = client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401 and response.json()["code"] == "token_expired"


def test_refresh_requires_cookie_and_rejects_deleted_user(client, db_session):
    assert client.post(f"{BASE}/auth/refresh").json()["code"] == "token_invalid"
    register(client)
    access = login(client).json()["access_token"]
    db_session.execute(delete(User))
    db_session.commit()
    assert client.post(f"{BASE}/auth/refresh").status_code == 401
    assert (
        client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {access}"}).status_code
        == 401
    )


def test_current_user_fixtures_expose_public_dependency(
    client, make_member, make_admin, auth_headers
):
    assert CurrentUser is not None and callable(get_current_user)
    for factory, role in ((make_member, "member"), (make_admin, "admin")):
        user = factory()
        response = client.get(f"{BASE}/users/me", headers=auth_headers(user))
        assert response.status_code == 200 and response.json()["role"] == role


def test_production_cookie_is_secure(client, monkeypatch):
    register(client)
    monkeypatch.setattr(get_settings(), "ENVIRONMENT", "production")
    response = login(client)
    assert "Secure" in response.headers["set-cookie"]


def test_current_role_is_read_from_database_not_stale_claim(client, make_member, redis_store):
    user = make_member()
    session_id = uuid.uuid4()
    sessions.create(redis_store, session_id, user.id, str(uuid.uuid4()), 60)
    token = security.create_access_token(user.id, session_id, "admin")
    response = client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {token}"})
    assert response.json()["role"] == "member"


def test_openapi_exposes_account_routes_and_bearer_security(client):
    spec = client.get("/openapi.json").json()
    for path in ("/auth/register", "/auth/login", "/auth/refresh", "/auth/logout", "/users/me"):
        operation = next(iter(spec["paths"][BASE + path].values()))
        assert operation["tags"] == ["account"]
    assert spec["paths"][BASE + "/users/me"]["get"]["security"] == [{"BearerAuth": []}]
    assert spec["paths"][BASE + "/auth/logout"]["post"]["security"] == [{"BearerAuth": []}]
    assert "refresh_token" not in spec["components"]["schemas"]["AccessTokenResponse"]["properties"]


@pytest.mark.parametrize("field", ["username", "email"])
def test_unique_index_race_returns_field_conflict_and_rolls_back(
    client, db_session, monkeypatch, field
):
    assert register(client).status_code == 201
    # Emulate another transaction winning between preflight and INSERT. The
    # actual PostgreSQL unique index, not a mock exception, rejects this write.
    monkeypatch.setattr(repository, "conflicting_fields", lambda *_args: [])
    data = {"email": "other@example.com"} if field == "username" else {"username": "other_user"}
    response = register(client, **data)
    assert response.status_code == 409
    assert response.json()["errors"][0]["field"] == field
    assert db_session.scalar(select(func.count()).select_from(User)) == 1


@pytest.mark.parametrize("action", ["register", "login", "refresh", "me"])
def test_database_failures_are_sanitized_503s(
    client, make_member, auth_headers, monkeypatch, caplog, action
):
    user = make_member()
    headers = auth_headers(user)
    cookie = security.create_refresh_token(user.id, uuid.uuid4())
    client.cookies.set("refresh_token", cookie, path="/api/v1/auth")
    target = {
        "register": "conflicting_fields",
        "login": "get_by_identifier",
        "refresh": "get_by_id",
        "me": "get_by_id",
    }[action]

    def unavailable(*_args):
        raise OperationalError("query", {}, RuntimeError("SensitiveDatabaseCanary"))

    monkeypatch.setattr(repository, target, unavailable)
    if action == "register":
        response = register(client)
    elif action == "login":
        response = login(client)
    elif action == "refresh":
        response = client.post(f"{BASE}/auth/refresh")
    else:
        response = client.get(f"{BASE}/users/me", headers=headers)
    assert response.status_code == 503
    assert response.json()["code"] == "service_unavailable"
    assert "SensitiveDatabaseCanary" not in response.text + caplog.text


def test_missing_member_role_refuses_registration(client, db_session, monkeypatch):
    monkeypatch.setattr(repository, "get_role", lambda *_args: None)
    response = register(client)
    assert response.status_code == 503
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_multiple_logins_create_independent_sessions(client):
    register(client)
    first = login(client).json()["access_token"]
    second = login(client).json()["access_token"]
    a = security.decode_token(first, expected_type="access")
    b = security.decode_token(second, expected_type="access")
    assert a["sub"] == b["sub"]
    assert a["sid"] != b["sid"] and a["jti"] != b["jti"]


@pytest.mark.parametrize("length", [8, 128])
def test_password_policy_accepts_both_length_boundaries(client, length):
    password = "a" * length
    assert register(client, password=password).status_code == 201
    assert login(client, password=password).status_code == 200


def test_expired_refresh_cookie_returns_token_expired(client):
    register(client)
    login(client)
    raw = jwt.decode(client.cookies.get("refresh_token"), options={"verify_signature": False})
    raw.update(
        iat=int((datetime.now(UTC) - timedelta(days=8)).timestamp()),
        exp=int((datetime.now(UTC) - timedelta(seconds=1)).timestamp()),
    )
    cookie = jwt.encode(raw, get_settings().JWT_SECRET_KEY, algorithm="HS256")
    client.cookies.clear()
    client.cookies.set("refresh_token", cookie, path="/api/v1/auth")
    response = client.post(f"{BASE}/auth/refresh")
    assert response.status_code == 401 and response.json()["code"] == "token_expired"
