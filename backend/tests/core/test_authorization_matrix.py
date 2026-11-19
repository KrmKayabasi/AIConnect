"""Write-route inventory and HTTP authorization contract (WBS-4.2 / NFR-03).

Add a row with each new write route. Factories must create a visible resource and
valid request as the supplied owner, so a 403 cannot be a masked 404/422.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Literal

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.main import create_app
from app.modules.account.models import User
from app.modules.post.models import Media, MediaKind
from tests.postgres import requires_postgres

WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

# A minimal valid 1x1 RGB PNG so both magic-byte sniffing and Pillow decoding succeed.
_PNG_PROBE = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
    b"\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82"
)


class Rule(StrEnum):
    GUEST = "guest"
    MEMBER = "member"
    SELF = "self"
    AUTHOR = "author"
    ADMIN = "admin"
    COMMUNITY_MEMBER = "community_member"
    # Retained by the decision in issue #29; implementation belongs to WBS-8.1.
    COMMUNITY_ADMIN = "community_admin"


@dataclass(frozen=True)
class Request:
    """Concrete path (relative to API_V1_PREFIX) and TestClient request kwargs."""

    path: str
    kwargs: dict[str, Any] = field(default_factory=dict)


ResourceFactory = Callable[[Session, User], Request]
CommunityActorFactory = Callable[[Session, Request, User], None]


@dataclass(frozen=True)
class AuthorizationRow:
    method: str
    path: str
    rule: Rule
    kwargs: dict[str, Any] = field(default_factory=dict)
    factory: ResourceFactory | None = None
    # Community factories enroll an actor in the target community or as admin
    # of another community. Neither may grant a platform role.
    enroll_member: CommunityActorFactory | None = None
    enroll_other_admin: CommunityActorFactory | None = None
    success_status: int = 200
    authentication: Literal["bearer", "refresh_cookie"] = "bearer"

    @property
    def id(self) -> str:
        return f"{self.method} {self.path} [{self.rule}]"


# Only implemented routes belong here; add real resource factories with new routes.
# Refresh is self/session-scoped, authenticated by its cookie, never by bearer.
def login_request(session: Session, owner: User) -> Request:
    return Request(
        "/auth/login",
        {"json": {"identifier": owner.username, "password": "Test_password_123"}},
    )


def media_delete_request(session: Session, owner: User) -> Request:
    """Create an unattached media owned by `owner` and target it for deletion (WBS-5.1b)."""
    media = Media(
        owner_id=owner.id,
        kind=MediaKind.IMAGE,
        object_key=f"media/{owner.id}/{uuid.uuid4().hex}.png",
        content_type="image/png",
        size_bytes=len(_PNG_PROBE),
    )
    session.add(media)
    session.flush()
    return Request(f"/media/{media.id}")


def follow_request(session: Session, owner: User) -> Request:
    """A visible target distinct from the authenticated caller; relation is always self."""
    from tests.factories import make_user

    target = make_user(session)
    return Request(f"/users/{target.id}/followers/me")


def post_update_request(session: Session, owner: User) -> Request:
    """Create a visible post owned by `owner` and a valid PATCH body (WBS-5.1a)."""
    from tests.factories import make_post

    post = make_post(session, owner)
    return Request(f"/posts/{post.id}", {"json": {"body": "Updated post text"}})


def post_delete_request(session: Session, owner: User) -> Request:
    """Create a visible post owned by `owner` and target it for deletion (WBS-5.1a)."""
    from tests.factories import make_post

    post = make_post(session, owner)
    return Request(f"/posts/{post.id}")


AUTHORIZATION_MATRIX = (
    AuthorizationRow(
        "POST",
        "/auth/register",
        Rule.GUEST,
        success_status=201,
        kwargs={
            "json": {
                "username": "matrix_registration",
                "email": "matrix@example.com",
                "password": "Test_password_123",
            }
        },
    ),
    AuthorizationRow("POST", "/auth/login", Rule.GUEST, factory=login_request),
    AuthorizationRow("POST", "/auth/refresh", Rule.SELF, authentication="refresh_cookie"),
    AuthorizationRow("POST", "/auth/logout", Rule.SELF, success_status=204),
    AuthorizationRow(
        "PATCH",
        "/users/me",
        Rule.SELF,
        kwargs={"json": {"display_name": "Updated Matrix User"}},
    ),
    AuthorizationRow(
        "PUT",
        "/users/me/avatar",
        Rule.SELF,
        success_status=201,
        kwargs={"files": {"file": ("probe.png", _PNG_PROBE, "image/png")}},
    ),
    AuthorizationRow("DELETE", "/users/me/avatar", Rule.SELF, success_status=204),
    AuthorizationRow(
        "POST",
        "/users/me/deletion",
        Rule.SELF,
        success_status=204,
        kwargs={"json": {"password": "Test_password_123"}},
    ),
    AuthorizationRow(
        "POST",
        "/ai/models/validate",
        Rule.MEMBER,
        kwargs={"json": {"model_id": "claude-haiku-5-5", "expected_modality": "text"}},
    ),
    AuthorizationRow(
        "POST",
        "/media",
        Rule.MEMBER,
        success_status=201,
        kwargs={"files": {"file": ("probe.png", _PNG_PROBE, "image/png")}},
    ),
    AuthorizationRow(
        "DELETE",
        "/media/{media_id}",
        Rule.AUTHOR,
        success_status=204,
        factory=media_delete_request,
    ),
    AuthorizationRow(
        "PUT",
        "/users/{user_id}/followers/me",
        Rule.SELF,
        factory=follow_request,
        success_status=201,
    ),
    AuthorizationRow(
        "DELETE",
        "/users/{user_id}/followers/me",
        Rule.SELF,
        factory=follow_request,
    ),
    AuthorizationRow(
        "POST",
        "/posts",
        Rule.MEMBER,
        success_status=201,
        kwargs={"json": {"body": "Matrix probe post"}},
    ),
    AuthorizationRow(
        "PATCH",
        "/posts/{post_id}",
        Rule.AUTHOR,
        factory=post_update_request,
        success_status=200,
    ),
    AuthorizationRow(
        "DELETE",
        "/posts/{post_id}",
        Rule.AUTHOR,
        factory=post_delete_request,
        success_status=204,
    ),
)


def assert_write_route_coverage(
    application: FastAPI, rows: tuple[AuthorizationRow, ...] = AUTHORIZATION_MATRIX
) -> None:
    """Fail on missing, stale, duplicated or incomplete rows, including hidden routes."""
    prefix = get_settings().API_V1_PREFIX
    routes = [
        (method, route.path.removeprefix(prefix))
        for route in application.routes
        if isinstance(route, APIRoute)
        and (route.path == prefix or route.path.startswith(f"{prefix}/"))
        for method in route.methods & WRITE_METHODS
    ]
    keys = [(row.method, row.path) for row in rows]
    assert len(keys) == len(set(keys)), "Duplicate authorization matrix rows"
    assert len(routes) == len(set(routes)), "Duplicate API write routes"
    missing, stale = set(routes) - set(keys), set(keys) - set(routes)
    assert not missing and not stale, f"Missing authorization rows: {missing}; stale rows: {stale}"
    for row in rows:
        assert isinstance(row.rule, Rule), f"Unknown rule: {row.id}"
        if "{" in row.path or row.rule in {
            Rule.AUTHOR,
            Rule.COMMUNITY_MEMBER,
            Rule.COMMUNITY_ADMIN,
        }:
            assert row.factory is not None, f"Resource factory required: {row.id}"
        if row.rule == Rule.COMMUNITY_ADMIN:
            assert row.enroll_member and row.enroll_other_admin, row.id
        assert row.authentication != "refresh_cookie" or row.rule == Rule.SELF, row.id


def prepared(row: AuthorizationRow, session: Session, owner: User) -> Request:
    return row.factory(session, owner) if row.factory else Request(row.path, row.kwargs)


def send(client: TestClient, row: AuthorizationRow, request: Request, **kwargs):
    return client.request(
        row.method,
        f"{get_settings().API_V1_PREFIX}{request.path}",
        **request.kwargs,
        **kwargs,
    )


def assert_denied(response, status: int) -> None:
    assert response.status_code == status, response.text
    assert response.json()["code"] == ("token_invalid" if status == 401 else "forbidden")


def rows_for(*rules: Rule) -> list[AuthorizationRow]:
    return [row for row in AUTHORIZATION_MATRIX if row.rule in rules]


def test_every_write_route_has_an_authorization_rule():
    assert_write_route_coverage(create_app())


@pytest.mark.parametrize("method", sorted(WRITE_METHODS))
@pytest.mark.parametrize("suffix", ["", "/_unlisted_authorization_probe"])
def test_unlisted_write_route_fails_the_gate(method, suffix):
    """The requested temporary-route proof is executable and never ships an endpoint."""
    application = create_app()
    path = f"{get_settings().API_V1_PREFIX}{suffix}"
    application.add_api_route(path, lambda: {}, methods=[method], include_in_schema=False)
    with pytest.raises(AssertionError, match="Missing authorization rows"):
        assert_write_route_coverage(application)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(*(r for r in Rule if r != Rule.GUEST)), ids=lambda r: r.id)
def test_protected_writes_require_authentication(row, client, session, make_member):
    request = prepared(row, session, make_member())
    client.cookies.clear()
    assert_denied(send(client, row, request), 401)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.GUEST), ids=lambda r: r.id)
def test_guest_writes_work_without_a_token(row, client, session, make_member, redis_store):
    request = prepared(row, session, make_member())
    client.cookies.clear()
    assert send(client, row, request).status_code == row.success_status


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.MEMBER, Rule.SELF), ids=lambda r: r.id)
def test_members_can_call_their_own_protected_writes(
    row, client, session, make_member, auth_headers
):
    user = make_member()
    request = prepared(row, session, user)
    if row.authentication == "refresh_cookie":
        login_row = next(r for r in AUTHORIZATION_MATRIX if r.path == "/auth/login")
        login = send(client, login_row, login_request(session, user))
        assert login.status_code == 200
        response = send(client, row, request)
    else:
        response = send(client, row, request, headers=auth_headers(user))
    assert response.status_code == row.success_status, response.text


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.AUTHOR), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["other_member", "platform_admin"])
def test_author_writes_deny_other_users(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    owner = make_member()
    request = prepared(row, session, owner)
    actor = make_admin() if actor_kind == "platform_admin" else make_member()
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.ADMIN), ids=lambda r: r.id)
def test_admin_writes_deny_members_and_allow_platform_admins(
    row, client, session, make_member, make_admin, auth_headers
):
    admin = make_admin()
    request = prepared(row, session, admin)
    assert_denied(send(client, row, request, headers=auth_headers(make_member())), 403)
    assert send(client, row, request, headers=auth_headers(admin)).status_code == row.success_status


@requires_postgres
@pytest.mark.parametrize(
    "row", rows_for(Rule.COMMUNITY_MEMBER, Rule.COMMUNITY_ADMIN), ids=lambda r: r.id
)
@pytest.mark.parametrize("actor_kind", ["non_member", "non_member_platform_admin"])
def test_community_writes_deny_non_members_even_platform_admins(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    request = prepared(row, session, make_member())
    actor = make_admin() if actor_kind == "non_member_platform_admin" else make_member()
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.COMMUNITY_ADMIN), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["plain_member", "admin_of_other_community"])
def test_community_admin_writes_require_admin_of_that_community(
    row, actor_kind, client, session, make_member, auth_headers
):
    request = prepared(row, session, make_member())
    actor = make_member()
    enroll = row.enroll_member if actor_kind == "plain_member" else row.enroll_other_admin
    assert enroll is not None
    enroll(session, request, actor)
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)
