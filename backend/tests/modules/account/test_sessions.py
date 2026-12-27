"""Redis sessions (WBS-4.1b): sign-out, refresh rotation, revoke-all, Redis outages, rate limit.

These tests run against a real Redis (the `redis_store` fixture) and real PostgreSQL.
"""

import time
import uuid

import pytest
from fastapi.testclient import TestClient
from redis import Redis

from app.core.config import get_settings
from app.core.redis import get_redis
from app.modules.account import security, service, sessions
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
PASSWORD = "SafePassword123!"
USERNAME = "Alperen_KARA"


@pytest.fixture(autouse=True)
def _account_setup(session, redis_store):
    """Seeded roles and an empty Redis for every test."""


@pytest.fixture
def user_id(client) -> uuid.UUID:
    body = {"username": USERNAME, "email": "alperen@example.com", "password": PASSWORD}
    response = client.post(f"{BASE}/auth/register", json=body)
    assert response.status_code == 201
    return uuid.UUID(response.json()["id"])


def sign_in(client: TestClient, identifier: str = USERNAME, password: str = PASSWORD):
    return client.post(f"{BASE}/auth/login", json={"identifier": identifier, "password": password})


def new_session(client: TestClient) -> tuple[str, str]:
    """Sign in and return (access token, refresh token) of the new session."""
    response = sign_in(client)
    assert response.status_code == 200, response.text
    return response.json()["access_token"], client.cookies.get("refresh_token")


def me(client: TestClient, access: str):
    return client.get(f"{BASE}/users/me", headers={"Authorization": f"Bearer {access}"})


def refresh_with(client: TestClient, refresh_token: str):
    client.cookies.clear()
    # Same domain the TestClient stores server cookies under, so a rotated cookie replaces it.
    client.cookies.set(
        "refresh_token", refresh_token, domain="testserver.local", path="/api/v1/auth"
    )
    return client.post(f"{BASE}/auth/refresh")


def logout(client: TestClient, access: str):
    return client.post(f"{BASE}/auth/logout", headers={"Authorization": f"Bearer {access}"})


def sid_of(token: str, token_type: security.TokenType = "access") -> str:
    return security.decode_token(token, expected_type=token_type)["sid"]


# --- Session store -------------------------------------------------------------------------


def test_sign_in_registers_session_with_refresh_lifetime(client, redis_store, user_id):
    access, refresh = new_session(client)
    sid = sid_of(access)
    assert sid == sid_of(refresh, "refresh")
    stored = redis_store.hgetall(sessions.session_key(sid))
    assert stored == {
        "user_id": str(user_id),
        "refresh_jti": security.decode_token(refresh, expected_type="refresh")["jti"],
    }
    lifetime = get_settings().REFRESH_TOKEN_DAYS * 24 * 60 * 60
    assert lifetime - 5 <= redis_store.ttl(sessions.session_key(sid)) <= lifetime
    assert redis_store.smembers(sessions.user_sessions_key(user_id)) == {sid}
    assert redis_store.ttl(sessions.user_sessions_key(user_id)) > 0


def test_access_token_without_live_session_is_rejected(client, user_id):
    token = security.create_access_token(user_id, uuid.uuid4(), "member")
    response = me(client, token)
    assert response.status_code == 401
    assert response.json()["code"] == "token_invalid"
    assert response.headers["www-authenticate"] == "Bearer"


def test_session_of_another_user_does_not_validate_a_forged_subject(
    client, redis_store, user_id, make_member
):
    other = make_member()
    other_sid = uuid.uuid4()
    sessions.create(redis_store, other_sid, other.id, str(uuid.uuid4()), 60)
    forged = security.create_access_token(user_id, other_sid, "member")
    assert me(client, forged).status_code == 401


def test_expired_session_ids_are_dropped_from_user_set_on_next_sign_in(
    client, redis_store, user_id
):
    stale_access, _ = new_session(client)
    redis_store.delete(sessions.session_key(sid_of(stale_access)))  # as if its TTL ran out
    fresh_access, _ = new_session(client)
    assert redis_store.smembers(sessions.user_sessions_key(user_id)) == {sid_of(fresh_access)}


# --- Sign-out (FR-04, US-02 criterion 3) ---------------------------------------------------


def test_logout_ends_only_the_current_session(client, user_id):
    access_a, refresh_a = new_session(client)
    access_b, refresh_b = new_session(client)

    client.cookies.set("refresh_token", refresh_a, path="/api/v1/auth")
    response = logout(client, access_a)
    assert response.status_code == 204
    assert response.content == b""
    cleared = response.headers["set-cookie"]
    assert cleared.startswith('refresh_token=""') and "Max-Age=0" in cleared
    assert "Path=/api/v1/auth" in cleared and "HttpOnly" in cleared

    assert me(client, access_a).json()["code"] == "token_invalid"
    assert refresh_with(client, refresh_a).status_code == 401

    assert me(client, access_b).status_code == 200
    assert refresh_with(client, refresh_b).status_code == 200


def test_logout_requires_a_live_session(client, user_id):
    assert client.post(f"{BASE}/auth/logout").status_code == 401
    access, refresh = new_session(client)
    assert logout(client, access).status_code == 204
    second = logout(client, access)
    assert second.status_code == 401 and second.json()["code"] == "token_invalid"
    refresh_as_bearer = logout(client, refresh)
    assert refresh_as_bearer.status_code == 401


# --- Refresh rotation and reuse detection --------------------------------------------------


def test_each_refresh_rotates_the_stored_jti(client, redis_store, user_id):
    access, refresh = new_session(client)
    key = sessions.session_key(sid_of(access))
    for _ in range(3):
        response = refresh_with(client, refresh)
        assert response.status_code == 200
        rotated = client.cookies.get("refresh_token")
        assert rotated != refresh
        claims = security.decode_token(rotated, expected_type="refresh")
        assert redis_store.hget(key, "refresh_jti") == claims["jti"]
        assert me(client, response.json()["access_token"]).status_code == 200
        refresh = rotated


def test_reused_refresh_token_is_rejected_and_ends_its_session(
    client, redis_store, user_id, caplog
):
    access, first_refresh = new_session(client)
    other_access, other_refresh = new_session(client)
    assert refresh_with(client, first_refresh).status_code == 200
    second_refresh = client.cookies.get("refresh_token")

    reused = refresh_with(client, first_refresh)
    assert reused.status_code == 401
    assert reused.json()["code"] == "token_invalid"
    assert "set-cookie" not in reused.headers
    assert "Refresh token reuse detected" in caplog.text
    assert first_refresh not in caplog.text and second_refresh not in caplog.text

    # The whole session is gone: the legitimate holder's newer tokens stop working too.
    assert refresh_with(client, second_refresh).status_code == 401
    assert me(client, access).status_code == 401
    assert not redis_store.exists(sessions.session_key(sid_of(access)))

    # Other sessions of the same user are untouched.
    assert me(client, other_access).status_code == 200
    assert refresh_with(client, other_refresh).status_code == 200


def test_refresh_for_unknown_session_is_rejected(client, user_id):
    token = security.create_refresh_token(user_id, uuid.uuid4())
    response = refresh_with(client, token)
    assert response.status_code == 401 and response.json()["code"] == "token_invalid"


# --- revoke_all_sessions (WBS-4.3 account deletion, FR-10) --------------------------------


def test_revoke_all_sessions_rejects_every_session_of_the_user(
    client, redis_store, user_id, make_member, auth_headers
):
    tokens = [new_session(client) for _ in range(3)]
    other = make_member()
    other_headers = auth_headers(other)

    assert service.revoke_all_sessions(redis_store, user_id) == 3

    for access, refresh in tokens:
        assert me(client, access).status_code == 401
        assert refresh_with(client, refresh).status_code == 401
    assert not redis_store.exists(sessions.user_sessions_key(user_id))
    assert client.get(f"{BASE}/users/me", headers=other_headers).status_code == 200
    assert service.revoke_all_sessions(redis_store, user_id) == 0


# --- Redis unavailable (NFR-23) ------------------------------------------------------------


def test_redis_outage_refuses_sign_in_refresh_and_authenticated_requests(
    client, redis_store, user_id, unreachable_redis: Redis
):
    access, refresh = new_session(client)
    client.app.dependency_overrides[get_redis] = lambda: unreachable_redis

    responses = {
        "login": sign_in(client),
        "refresh": refresh_with(client, refresh),
        "me": me(client, access),
        "logout": logout(client, access),
    }
    for name, response in responses.items():
        assert response.status_code == 503, name
        assert response.json()["code"] == "service_unavailable", name
        assert "set-cookie" not in response.headers, name

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["dependencies"]["redis"] == "down"
    assert client.get("/ping").text == "pong"
    assert (
        client.post(
            f"{BASE}/auth/register",
            json={"username": "still_works", "email": "still@example.com", "password": PASSWORD},
        ).status_code
        == 201
    )

    # Once Redis is back the session issued before the outage still works.
    client.app.dependency_overrides[get_redis] = lambda: redis_store
    assert me(client, access).status_code == 200


# --- Sign-in rate limit (NFR-07) -----------------------------------------------------------


def test_sixth_attempt_in_window_is_rate_limited(client, user_id):
    for _ in range(5):
        assert sign_in(client, password="WrongPassword123").status_code == 401
    limited = sign_in(client)  # even with the right password
    assert limited.status_code == 429
    body = limited.json()
    assert body["code"] == "rate_limited"
    assert "set-cookie" not in limited.headers
    retry_after = int(limited.headers["retry-after"])
    assert 0 < retry_after <= get_settings().LOGIN_RATE_LIMIT_WINDOW_SECONDS


def test_successful_sign_ins_do_not_use_up_attempts(client, user_id):
    for _ in range(8):
        assert sign_in(client).status_code == 200
    for _ in range(4):
        assert sign_in(client, password="WrongPassword123").status_code == 401
    assert sign_in(client).status_code == 200  # fifth attempt, only four failures counted


def test_identifier_limit_ignores_case_and_ip_limit_spans_identifiers(client, user_id):
    for identifier in ("alperen_kara", "ALPEREN_KARA", "Alperen_KARA", "alperen_kara", USERNAME):
        sign_in(client, identifier=identifier, password="WrongPassword123")
    assert sign_in(client, identifier="alperen_KARA").status_code == 429

    assert service.login_rate_limit_keys(" Alperen_KARA ", "203.0.113.7") == [
        "ip:203.0.113.7",
        "identifier:alperen_kara",
    ]


def test_ip_limit_applies_across_different_identifiers(client, redis_store, user_id):
    for i in range(5):
        sign_in(client, identifier=f"nobody_{i}", password="WrongPassword123")
    response = sign_in(client)
    assert response.status_code == 429


def test_attempts_work_again_after_the_window(client, redis_store, user_id):
    for _ in range(5):
        assert sign_in(client, password="WrongPassword123").status_code == 401
    assert sign_in(client).status_code == 429

    # End the window in Redis rather than waiting it out: with a short real window the five
    # password checks above can outlast it on a slow runner, and the sixth attempt passes.
    keys = redis_store.keys("rate:login:*")
    assert len(keys) == 2
    for key in keys:
        redis_store.pexpire(key, 1)
    time.sleep(0.05)
    assert redis_store.exists(*keys) == 0
    assert sign_in(client).status_code == 200


def register(client: TestClient, username: str):
    body = {"username": username, "email": f"{username}@example.com", "password": PASSWORD}
    return client.post(f"{BASE}/auth/register", json=body)


def test_registration_is_refused_while_the_ip_is_locked_out_of_sign_in(client, user_id):
    for i in range(5):
        sign_in(client, identifier=f"nobody_{i}", password="WrongPassword123")
    refused = register(client, "late_member")
    assert refused.status_code == 429
    assert refused.json()["code"] == "rate_limited"
    assert 0 < int(refused.headers["retry-after"]) <= get_settings().LOGIN_RATE_LIMIT_WINDOW_SECONDS


def test_registering_does_not_use_up_sign_in_attempts(client, user_id):
    for i in range(6):
        assert register(client, f"member_{i}").status_code == 201
    for _ in range(4):
        assert sign_in(client, password="WrongPassword123").status_code == 401
    assert sign_in(client).status_code == 200  # fifth attempt in the window


def test_registration_works_again_after_the_window(client, redis_store, user_id):
    for _ in range(5):
        assert sign_in(client, password="WrongPassword123").status_code == 401
    assert register(client, "late_member").status_code == 429

    # End the window in Redis rather than waiting it out, as in
    # test_attempts_work_again_after_the_window: a 1 s window ran out during the five
    # password checks on a slow runner, and the first registration was not refused.
    keys = redis_store.keys("rate:login:*")
    assert len(keys) == 2
    for key in keys:
        redis_store.pexpire(key, 1)
    time.sleep(0.05)
    assert redis_store.exists(*keys) == 0
    assert register(client, "late_member").status_code == 201


def test_rate_limit_keys_do_not_store_identifiers_in_plain_text(client, redis_store, user_id):
    sign_in(client, identifier="alperen@example.com", password="WrongPassword123")
    keys = redis_store.keys("rate:*")
    assert len(keys) == 2
    assert all("alperen" not in key and "testclient" not in key for key in keys)


# --- Public platform figures ---------------------------------------------------------------


def test_platform_stats_are_public_and_count_real_rows(client, user_id):
    response = client.get(f"{BASE}/auth/stats")
    assert response.status_code == 200
    body = response.json()
    assert body["members"] >= 1
    assert body["communities"] >= 0

    register(client, "stats_newcomer")
    assert client.get(f"{BASE}/auth/stats").json()["members"] == body["members"] + 1
