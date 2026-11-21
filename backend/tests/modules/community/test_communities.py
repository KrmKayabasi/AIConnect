"""Community requests, review, directory, membership and community admins (WBS-8.1)."""

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.errors import ForbiddenError, ServiceUnavailableError
from app.core.redis import get_redis
from app.main import create_app
from app.modules import community as community_api
from app.modules.account.models import Role, User
from app.modules.community import repository, service
from app.modules.community.models import (
    Community,
    CommunityMembership,
    CommunityRole,
    CommunityStatus,
)
from tests.factories import make_community, make_post, make_user, seed_roles
from tests.postgres import requires_postgres

pytestmark = requires_postgres

BASE = "/api/v1"


def _community(
    session: Session,
    *,
    status: CommunityStatus = CommunityStatus.APPROVED,
    name: str | None = None,
    requester: User | None = None,
    created_at: datetime | None = None,
) -> Community:
    now = datetime.now(UTC)
    fields: dict[str, object] = {"status": status}
    if status != CommunityStatus.PENDING:
        fields["reviewed_at"] = now
    if status == CommunityStatus.ARCHIVED:
        fields["archived_at"] = now
    if status == CommunityStatus.REJECTED:
        fields["rejection_reason"] = "Out of scope"
    if requester is not None:
        fields["requested_by"] = requester.id
    if created_at is not None:
        fields["created_at"] = created_at
    return make_community(session, name=name or f"Lab {uuid.uuid4().hex[:8]}", **fields)


def _join(
    session: Session,
    community: Community,
    user: User,
    role: CommunityRole = CommunityRole.MEMBER,
    *,
    joined_at: datetime | None = None,
) -> None:
    membership = CommunityMembership(community_id=community.id, user_id=user.id, role=role)
    if joined_at is not None:
        membership.created_at = joined_at
    session.add(membership)
    session.flush()


def _role_in(session: Session, community: Community, user: User) -> CommunityRole | None:
    return session.scalar(
        select(CommunityMembership.role)
        .where(
            CommunityMembership.community_id == community.id,
            CommunityMembership.user_id == user.id,
        )
        .execution_options(populate_existing=True)
    )


# --- Requests (FR-41, FR-42) ----------------------------------------------------------------


def test_request_is_stored_pending_with_normalized_text(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    member = make_member()

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "  Computer\tVision  ", "description": " Images\r\nand\x00 video\r "},
        headers=auth_headers(member),
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["name"] == "Computer Vision"
    assert body["slug"] == "computer-vision"
    assert body["description"] == "Images\nand video"
    assert body["status"] == "pending"
    assert body["requester"]["id"] == str(member.id)
    assert body["reviewer"] is None and body["rejection_reason"] is None
    stored = session.get(Community, uuid.UUID(body["id"]))
    assert stored is not None and stored.status == CommunityStatus.PENDING


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"name": "  ab  ", "description": ""}, "name"),
        ({"name": "x" * 81, "description": ""}, "name"),
        ({"name": "\x00\x01 \x02", "description": ""}, "name"),
        ({"name": None, "description": ""}, "name"),
        ({"name": "Valid name", "description": "d" * 501}, "description"),
        ({"name": "Valid name"}, "description"),
        ({"name": "Valid name", "description": "", "status": "approved"}, "status"),
    ],
    ids=[
        "short",
        "long",
        "control-only",
        "null-name",
        "long-description",
        "no-description",
        "extra",
    ],
)
def test_request_validates_name_and_description(
    client: TestClient, make_member, auth_headers, payload: dict, field: str
) -> None:
    response = client.post(
        f"{BASE}/community-requests", json=payload, headers=auth_headers(make_member())
    )

    assert response.status_code == 422, response.text
    assert field in {error["field"] for error in response.json()["errors"]}


@pytest.mark.parametrize("existing", [CommunityStatus.PENDING, CommunityStatus.APPROVED])
def test_active_name_is_reserved_ignoring_case(
    client: TestClient, session: Session, make_member, auth_headers, existing
) -> None:
    _community(session, status=existing, name="Robot Learning")

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "ROBOT learning", "description": ""},
        headers=auth_headers(make_member()),
    )

    assert response.status_code == 409, response.text
    assert response.json()["errors"][0]["field"] == "name"


@pytest.mark.parametrize("previous", [CommunityStatus.REJECTED, CommunityStatus.ARCHIVED])
def test_rejected_or_archived_name_can_be_requested_again(
    client: TestClient, session: Session, make_member, auth_headers, previous
) -> None:
    old = _community(session, status=previous, name="Speech AI")

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "speech ai", "description": "Second try"},
        headers=auth_headers(make_member()),
    )

    assert response.status_code == 201, response.text
    assert response.json()["id"] != str(old.id)


def test_slug_gets_a_suffix_when_another_name_has_the_same_slug(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    headers = auth_headers(make_member())
    first = client.post(
        f"{BASE}/community-requests", json={"name": "AI Lab", "description": ""}, headers=headers
    )
    second = client.post(
        f"{BASE}/community-requests", json={"name": "AI-Lab", "description": ""}, headers=headers
    )

    assert first.json()["slug"] == "ai-lab"
    assert second.status_code == 201
    assert second.json()["slug"].startswith("ai-lab-")


def _hold_slug(session: Session, name: str, slug: str) -> Community:
    community = Community(name=name, slug=slug)
    session.add(community)
    session.flush()
    return community


def test_lost_slug_race_retries_with_a_suffix(
    client: TestClient, session: Session, make_member, auth_headers, monkeypatch
) -> None:
    """The pre-check misses a parallel insert, so the slug index rejects the first try."""
    _hold_slug(session, "AI Lab", "ai-lab")
    monkeypatch.setattr(repository, "slug_taken", lambda *_args, **_kwargs: False)

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "AI-Lab", "description": ""},
        headers=auth_headers(make_member()),
    )

    assert response.status_code == 201, response.text
    assert response.json()["name"] == "AI-Lab"
    assert response.json()["slug"].startswith("ai-lab-")


def test_lost_slug_race_on_rename_keeps_every_change(
    client: TestClient, session: Session, make_member, auth_headers, monkeypatch
) -> None:
    admin = make_member()
    community = _community(session, name="Vision Lab")
    _join(session, community, admin, CommunityRole.ADMIN)
    _hold_slug(session, "AI Lab", "ai-lab")
    monkeypatch.setattr(repository, "slug_taken", lambda *_args, **_kwargs: False)

    response = client.patch(
        f"{BASE}/communities/{community.id}",
        json={"name": "AI-Lab", "description": "Renamed"},
        headers=auth_headers(admin),
    )

    assert response.status_code == 200, response.text
    assert response.json()["slug"].startswith("ai-lab-")
    assert response.json()["name"] == "AI-Lab"
    assert response.json()["description"] == "Renamed"


def test_slug_race_that_never_settles_is_a_slug_conflict_not_a_name_conflict(
    client: TestClient, session: Session, make_member, auth_headers, monkeypatch
) -> None:
    _hold_slug(session, "AI Lab", "ai-lab")
    _hold_slug(session, "AI.Lab", "ai-lab-000000")
    monkeypatch.setattr(repository, "slug_taken", lambda *_args, **_kwargs: False)
    monkeypatch.setattr(service, "_suffixed_slug", lambda _name: "ai-lab-000000")

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "AI-Lab", "description": ""},
        headers=auth_headers(make_member()),
    )

    assert response.status_code == 409, response.text
    assert "address" in response.json()["detail"]
    assert "errors" not in response.json()


@pytest.mark.parametrize(
    ("name", "slug"),
    [("Yapay Zekâ Işık", "yapay-zeka-isik"), ("🤖🤖🤖", "community"), ("C++ & Rust", "c-rust")],
)
def test_slugify(name: str, slug: str) -> None:
    assert service._slugify(name) == slug


def test_requester_sees_own_requests_newest_first_with_reason(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    member = make_member()
    start = datetime.now(UTC) - timedelta(hours=3)
    rejected = _community(
        session, status=CommunityStatus.REJECTED, requester=member, created_at=start
    )
    approved = _community(
        session,
        status=CommunityStatus.APPROVED,
        requester=member,
        created_at=start + timedelta(hours=1),
    )
    pending = _community(session, requester=member, created_at=start + timedelta(hours=2))
    pending.status = CommunityStatus.PENDING
    pending.reviewed_at = None
    _community(session, requester=make_member())
    session.flush()
    headers = auth_headers(member)

    first = client.get(f"{BASE}/users/me/community-requests?limit=2", headers=headers).json()
    second = client.get(
        f"{BASE}/users/me/community-requests",
        params={"limit": 2, "cursor": first["next_cursor"]},
        headers=headers,
    ).json()

    assert [item["id"] for item in first["items"]] == [str(pending.id), str(approved.id)]
    assert [item["id"] for item in second["items"]] == [str(rejected.id)]
    assert second["next_cursor"] is None
    assert second["items"][0]["status"] == "rejected"
    assert second["items"][0]["rejection_reason"] == "Out of scope"


def test_request_detail_is_visible_to_requester_and_platform_admins_only(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    requester = make_member()
    request = _community(session, status=CommunityStatus.PENDING, requester=requester)
    path = f"{BASE}/community-requests/{request.id}"

    assert client.get(path, headers=auth_headers(requester)).status_code == 200
    assert client.get(path, headers=auth_headers(make_admin())).status_code == 200
    other = client.get(path, headers=auth_headers(make_member()))
    assert other.status_code == 404
    assert other.json()["code"] == "not_found"
    missing = client.get(
        f"{BASE}/community-requests/{uuid.uuid4()}", headers=auth_headers(requester)
    )
    assert missing.status_code == 404


# --- Review (FR-43, FR-44) ------------------------------------------------------------------


def test_review_queue_is_oldest_first_paged_and_filtered(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    start = datetime.now(UTC) - timedelta(days=1)
    pending = [
        _community(session, status=CommunityStatus.PENDING, created_at=start + timedelta(minutes=i))
        for i in range(3)
    ]
    _community(session, status=CommunityStatus.APPROVED, created_at=start)
    headers = auth_headers(make_admin())

    page_one = client.get(
        f"{BASE}/admin/community-requests",
        params={"status": "pending", "size": 2},
        headers=headers,
    ).json()
    page_two = client.get(
        f"{BASE}/admin/community-requests",
        params={"status": "pending", "size": 2, "page": 2},
        headers=headers,
    ).json()
    everything = client.get(f"{BASE}/admin/community-requests", headers=headers).json()

    assert page_one["total"] == 3 and page_one["page"] == 1 and page_one["size"] == 2
    assert [item["id"] for item in page_one["items"] + page_two["items"]] == [
        str(item.id) for item in pending
    ]
    assert everything["total"] >= 4
    member_view = client.get(
        f"{BASE}/admin/community-requests", headers=auth_headers(make_member())
    )
    assert member_view.status_code == 403
    bad_filter = client.get(f"{BASE}/admin/community-requests?status=open", headers=headers)
    assert bad_filter.status_code == 422


def test_approval_makes_the_requester_member_and_community_admin(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    requester, admin = make_member(), make_admin()
    request = _community(session, status=CommunityStatus.PENDING, requester=requester)

    response = client.patch(
        f"{BASE}/admin/community-requests/{request.id}",
        json={"status": "approved"},
        headers=auth_headers(admin),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "approved"
    assert body["reviewer"]["id"] == str(admin.id)
    assert body["reviewed_at"] is not None
    assert _role_in(session, request, requester) == CommunityRole.ADMIN
    detail = client.get(f"{BASE}/communities/{request.id}", headers=auth_headers(requester)).json()
    assert detail["member_count"] == 1
    assert detail["joined_by_me"] is True and detail["my_role"] == "admin"
    assert _role_in(session, request, admin) is None


def test_approval_of_a_deleted_requesters_request_is_a_conflict(
    client: TestClient, session: Session, make_admin, auth_headers
) -> None:
    requester = make_user(session)
    request = _community(session, status=CommunityStatus.PENDING, requester=requester)
    session.execute(delete(User).where(User.id == requester.id))
    session.expire_all()
    headers = auth_headers(make_admin())
    path = f"{BASE}/admin/community-requests/{request.id}"

    approve = client.patch(path, json={"status": "approved"}, headers=headers)
    reject = client.patch(
        path, json={"status": "rejected", "rejection_reason": "Requester left"}, headers=headers
    )

    assert approve.status_code == 409, approve.text
    assert reject.status_code == 200, reject.text
    assert session.scalar(select(CommunityMembership).limit(1)) is None


def test_rejection_needs_a_reason_and_shows_it_to_the_requester(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    requester = make_member()
    request = _community(session, status=CommunityStatus.PENDING, requester=requester)
    headers = auth_headers(make_admin())
    path = f"{BASE}/admin/community-requests/{request.id}"

    for body in (
        {"status": "rejected"},
        {"status": "rejected", "rejection_reason": "   "},
        {"status": "rejected", "rejection_reason": "r" * 501},
        {"status": "approved", "rejection_reason": "Not needed"},
    ):
        response = client.patch(path, json=body, headers=headers)
        assert response.status_code == 422, (body, response.text)
        assert response.json()["errors"][0]["field"] == "rejection_reason"

    rejected = client.patch(
        path,
        json={"status": "rejected", "rejection_reason": " Duplicate of NLP\r\n "},
        headers=headers,
    )
    assert rejected.status_code == 200, rejected.text
    own = client.get(f"{BASE}/community-requests/{request.id}", headers=auth_headers(requester))
    assert own.json()["status"] == "rejected"
    assert own.json()["rejection_reason"] == "Duplicate of NLP"
    assert _role_in(session, request, requester) is None


def test_only_pending_requests_can_be_reviewed(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    admin_headers = auth_headers(make_admin())
    for status in (CommunityStatus.APPROVED, CommunityStatus.REJECTED, CommunityStatus.ARCHIVED):
        community = _community(session, status=status)
        response = client.patch(
            f"{BASE}/admin/community-requests/{community.id}",
            json={"status": "approved"},
            headers=admin_headers,
        )
        assert response.status_code == 409, response.text

    missing = client.patch(
        f"{BASE}/admin/community-requests/{uuid.uuid4()}",
        json={"status": "approved"},
        headers=auth_headers(make_member()),
    )
    assert missing.status_code == 404


# --- Directory and detail (FR-45, FR-46, FR-50) -------------------------------------------


def test_directory_lists_exactly_approved_communities_with_counts(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    viewer = make_member()
    start = datetime.now(UTC) - timedelta(hours=1)
    older = _community(session, created_at=start)
    newer = _community(session, created_at=start + timedelta(minutes=5))
    hidden = [
        _community(session, status=status)
        for status in (
            CommunityStatus.PENDING,
            CommunityStatus.REJECTED,
            CommunityStatus.ARCHIVED,
        )
    ]
    for user in (make_user(session), make_user(session)):
        _join(session, older, user)
    _join(session, newer, viewer, CommunityRole.ADMIN)
    headers = auth_headers(viewer)

    items: list[dict] = []
    cursor = None
    while True:
        params = {"limit": 1, **({"cursor": cursor} if cursor else {})}
        page = client.get(f"{BASE}/communities", params=params, headers=headers).json()
        items.extend(page["items"])
        cursor = page["next_cursor"]
        if cursor is None:
            break

    by_id = {item["id"]: item for item in items}
    assert len(by_id) == len(items)
    assert not {str(item.id) for item in hidden} & set(by_id)
    assert list(by_id).index(str(newer.id)) < list(by_id).index(str(older.id))
    assert by_id[str(older.id)]["member_count"] == 2
    assert by_id[str(older.id)]["joined_by_me"] is False
    assert by_id[str(older.id)]["my_role"] is None
    assert by_id[str(newer.id)]["member_count"] == 1
    assert by_id[str(newer.id)]["my_role"] == "admin"
    for community in hidden:
        detail = client.get(f"{BASE}/communities/{community.id}", headers=headers)
        assert detail.status_code == 404


def test_lists_reject_bad_cursors_and_limits(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    headers = auth_headers(make_member())
    community = _community(session)
    foreign = client.get(f"{BASE}/users/me/community-requests", headers=headers)
    assert foreign.status_code == 200

    for path in (
        "/communities",
        "/users/me/community-requests",
        f"/communities/{community.id}/members",
    ):
        assert client.get(f"{BASE}{path}?cursor=abc", headers=headers).status_code == 422
        assert client.get(f"{BASE}{path}?limit=51", headers=headers).status_code == 422


# --- Membership (FR-47, FR-50) --------------------------------------------------------------


def test_join_gives_member_role_and_is_idempotent(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    member = make_member()
    community = _community(session)
    path = f"{BASE}/communities/{community.id}/members/me"

    first = client.put(path, headers=auth_headers(member))
    again = client.put(path, headers=auth_headers(member))

    assert first.status_code == 201, first.text
    assert again.status_code == 200
    assert first.json()["role"] == "member"
    assert first.json()["user_id"] == str(member.id)
    assert again.json()["joined_at"] == first.json()["joined_at"]


@pytest.mark.parametrize(
    "status", [CommunityStatus.ARCHIVED, CommunityStatus.PENDING, CommunityStatus.REJECTED]
)
def test_join_of_an_unavailable_community_is_not_found(
    client: TestClient, session: Session, make_member, auth_headers, status
) -> None:
    community = _community(session, status=status)

    response = client.put(
        f"{BASE}/communities/{community.id}/members/me", headers=auth_headers(make_member())
    )

    assert response.status_code == 404


def test_leave_twice_has_no_effect_and_rejoin_is_a_member(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    member = make_member()
    community = _community(session)
    _join(session, community, member)
    headers = auth_headers(member)
    path = f"{BASE}/communities/{community.id}/members/me"

    assert client.delete(path, headers=headers).status_code == 204
    assert client.delete(path, headers=headers).status_code == 204
    assert _role_in(session, community, member) is None
    assert client.put(path, headers=headers).status_code == 201
    missing = client.delete(f"{BASE}/communities/{uuid.uuid4()}/members/me", headers=headers)
    assert missing.status_code == 404


def test_last_community_admin_cannot_leave_until_another_admin_exists(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin, member = make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, member)
    headers = auth_headers(admin)
    leave = f"{BASE}/communities/{community.id}/members/me"

    blocked = client.delete(leave, headers=headers)
    promote = client.put(
        f"{BASE}/communities/{community.id}/members/{member.id}/role",
        json={"role": "admin"},
        headers=headers,
    )
    allowed = client.delete(leave, headers=headers)

    assert blocked.status_code == 409, blocked.text
    assert promote.status_code == 200
    assert allowed.status_code == 204
    assert _role_in(session, community, member) == CommunityRole.ADMIN


def test_members_of_an_archived_community_can_still_leave(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin = make_member()
    community = _community(session, status=CommunityStatus.ARCHIVED)
    _join(session, community, admin, CommunityRole.ADMIN)

    response = client.delete(
        f"{BASE}/communities/{community.id}/members/me", headers=auth_headers(admin)
    )

    assert response.status_code == 204


def test_member_list_is_newest_joined_first_with_roles(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    viewer = make_member()
    community = _community(session)
    start = datetime.now(UTC) - timedelta(hours=1)
    first, second, third = make_user(session), make_user(session), make_user(session)
    _join(session, community, first, CommunityRole.ADMIN, joined_at=start)
    _join(session, community, second, joined_at=start + timedelta(minutes=1))
    _join(session, community, third, joined_at=start + timedelta(minutes=2))
    headers = auth_headers(viewer)
    path = f"{BASE}/communities/{community.id}/members"

    page_one = client.get(path, params={"limit": 2}, headers=headers).json()
    page_two = client.get(
        path, params={"limit": 2, "cursor": page_one["next_cursor"]}, headers=headers
    ).json()

    items = page_one["items"] + page_two["items"]
    assert [item["id"] for item in items] == [str(third.id), str(second.id), str(first.id)]
    assert [item["role"] for item in items] == ["member", "member", "admin"]
    assert items[0]["followed_by_me"] is False and "email" not in items[0]
    assert page_two["next_cursor"] is None
    archived = _community(session, status=CommunityStatus.ARCHIVED)
    hidden = client.get(f"{BASE}/communities/{archived.id}/members", headers=headers)
    assert hidden.status_code == 404


# --- Community admins (FR-83, FR-84, FR-86) -----------------------------------------------


def test_promote_and_demote_inside_one_community(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin, member = make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, member)
    headers = auth_headers(admin)
    role_path = f"{BASE}/communities/{community.id}/members/{member.id}/role"

    promoted = client.put(role_path, json={"role": "admin"}, headers=headers)
    repeated = client.put(role_path, json={"role": "admin"}, headers=headers)
    demoted = client.put(role_path, json={"role": "member"}, headers=headers)

    assert promoted.status_code == 200, promoted.text
    assert promoted.json()["role"] == "admin"
    assert repeated.status_code == 200 and repeated.json()["role"] == "admin"
    assert demoted.json()["role"] == "member"
    assert _role_in(session, community, member) == CommunityRole.MEMBER
    bad_role = client.put(role_path, json={"role": "moderator"}, headers=headers)
    assert bad_role.status_code == 422


def test_last_community_admin_cannot_be_demoted_but_can_demote_self_with_another_admin(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin, other = make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, other)
    headers = auth_headers(admin)
    self_path = f"{BASE}/communities/{community.id}/members/{admin.id}/role"

    blocked = client.put(self_path, json={"role": "member"}, headers=headers)
    client.put(
        f"{BASE}/communities/{community.id}/members/{other.id}/role",
        json={"role": "admin"},
        headers=headers,
    )
    allowed = client.put(self_path, json={"role": "member"}, headers=headers)

    assert blocked.status_code == 409, blocked.text
    assert allowed.status_code == 200, allowed.text
    assert _role_in(session, community, admin) == CommunityRole.MEMBER


def test_admin_must_be_demoted_before_removal_and_removed_member_can_rejoin(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin, co_admin, member = make_member(), make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, co_admin, CommunityRole.ADMIN)
    _join(session, community, member)
    headers = auth_headers(admin)
    members = f"{BASE}/communities/{community.id}/members"

    assert client.delete(f"{members}/{co_admin.id}", headers=headers).status_code == 409
    assert client.delete(f"{members}/{admin.id}", headers=headers).status_code == 409
    assert client.delete(f"{members}/{member.id}", headers=headers).status_code == 204
    assert client.delete(f"{members}/{member.id}", headers=headers).status_code == 404
    client.put(f"{members}/{co_admin.id}/role", json={"role": "member"}, headers=headers)
    assert client.delete(f"{members}/{co_admin.id}", headers=headers).status_code == 204

    rejoin = client.put(f"{members}/me", headers=auth_headers(member))
    assert rejoin.status_code == 201 and rejoin.json()["role"] == "member"


def test_member_management_checks_community_then_permission_then_target(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    admin, member = make_member(), make_member()
    community = _community(session)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, member)
    archived = _community(session, status=CommunityStatus.ARCHIVED)
    _join(session, archived, admin, CommunityRole.ADMIN)
    stranger = make_user(session)

    def role(community_id, user_id, headers):
        return client.put(
            f"{BASE}/communities/{community_id}/members/{user_id}/role",
            json={"role": "admin"},
            headers=headers,
        )

    admin_headers = auth_headers(admin)
    assert role(archived.id, admin.id, admin_headers).status_code == 404
    assert role(uuid.uuid4(), member.id, admin_headers).status_code == 404
    assert role(community.id, stranger.id, admin_headers).status_code == 404
    assert role(community.id, member.id, auth_headers(make_admin())).status_code == 403
    assert role(community.id, admin.id, auth_headers(member)).status_code == 403
    removal = client.delete(
        f"{BASE}/communities/{community.id}/members/{stranger.id}", headers=admin_headers
    )
    assert removal.status_code == 404


# --- Edit and archive (FR-49, FR-50) --------------------------------------------------------


def test_community_admin_and_platform_admin_edit_name_and_description(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    admin = make_member()
    community = _community(session, name="Vision Lab")
    _join(session, community, admin, CommunityRole.ADMIN)
    path = f"{BASE}/communities/{community.id}"
    old_slug = community.slug

    case_only = client.patch(path, json={"name": "VISION lab"}, headers=auth_headers(admin))
    renamed = client.patch(
        path,
        json={"name": "  Robotics\tLab ", "description": "Arms\r\nand legs"},
        headers=auth_headers(admin),
    )
    cleared = client.patch(path, json={"description": ""}, headers=auth_headers(make_admin()))

    assert case_only.status_code == 200, case_only.text
    assert case_only.json()["slug"] == old_slug
    assert renamed.json()["name"] == "Robotics Lab"
    assert renamed.json()["slug"] == "robotics-lab"
    assert renamed.json()["description"] == "Arms\nand legs"
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["description"] is None
    assert cleared.json()["my_role"] is None


def test_edit_validates_and_keeps_names_unique(
    client: TestClient, session: Session, make_member, auth_headers
) -> None:
    admin = make_member()
    community = _community(session)
    _community(session, status=CommunityStatus.PENDING, name="Taken Name")
    _join(session, community, admin, CommunityRole.ADMIN)
    headers = auth_headers(admin)
    path = f"{BASE}/communities/{community.id}"

    assert client.patch(path, json={"name": "taken name"}, headers=headers).status_code == 409
    assert client.patch(path, json={}, headers=headers).status_code == 422
    assert client.patch(path, json={"name": None}, headers=headers).status_code == 422
    assert client.patch(path, json={"description": None}, headers=headers).status_code == 422
    archived = _community(session, status=CommunityStatus.ARCHIVED)
    _join(session, archived, admin, CommunityRole.ADMIN)
    hidden = client.patch(
        f"{BASE}/communities/{archived.id}", json={"description": "x"}, headers=headers
    )
    assert hidden.status_code == 404


def test_archive_hides_community_and_its_posts(
    client: TestClient, session: Session, make_member, make_admin, auth_headers
) -> None:
    author = make_member()
    community = _community(session)
    _join(session, community, author, CommunityRole.ADMIN)
    post = make_post(session, author, community_id=community.id)
    author_headers = auth_headers(author)
    admin_headers = auth_headers(make_admin())
    status_path = f"{BASE}/communities/{community.id}/status"
    assert client.get(f"{BASE}/posts/{post.id}", headers=author_headers).status_code == 200

    by_member = client.put(status_path, json={"status": "archived"}, headers=author_headers)
    archived = client.put(status_path, json={"status": "archived"}, headers=admin_headers)
    repeated = client.put(status_path, json={"status": "archived"}, headers=admin_headers)

    assert by_member.status_code == 403
    assert archived.status_code == 200, archived.text
    assert archived.json()["status"] == "archived"
    assert repeated.status_code == 200
    assert (
        client.get(f"{BASE}/communities/{community.id}", headers=author_headers).status_code == 404
    )
    assert client.get(f"{BASE}/posts/{post.id}", headers=author_headers).status_code == 404
    listed = client.get(f"{BASE}/communities", headers=author_headers).json()["items"]
    assert str(community.id) not in {item["id"] for item in listed}
    join = client.put(f"{BASE}/communities/{community.id}/members/me", headers=admin_headers)
    assert join.status_code == 404


def test_archive_needs_an_approved_community(
    client: TestClient, session: Session, make_admin, auth_headers
) -> None:
    headers = auth_headers(make_admin())
    for status in (CommunityStatus.PENDING, CommunityStatus.REJECTED):
        community = _community(session, status=status)
        response = client.put(
            f"{BASE}/communities/{community.id}/status",
            json={"status": "archived"},
            headers=headers,
        )
        assert response.status_code == 409, response.text
    missing = client.put(
        f"{BASE}/communities/{uuid.uuid4()}/status", json={"status": "archived"}, headers=headers
    )
    assert missing.status_code == 404
    community = _community(session)
    approve = client.put(
        f"{BASE}/communities/{community.id}/status", json={"status": "approved"}, headers=headers
    )
    assert approve.status_code == 422


# --- Public API for other modules -----------------------------------------------------------


def test_public_api_reports_roles_and_availability(session: Session) -> None:
    admin, member, outsider = make_user(session), make_user(session), make_user(session)
    community = _community(session)
    archived = _community(session, status=CommunityStatus.ARCHIVED)
    _join(session, community, admin, CommunityRole.ADMIN)
    _join(session, community, member)

    assert community_api.get_member_role(session, community.id, admin.id) == "admin"
    assert community_api.get_member_role(session, community.id, member.id) == "member"
    assert community_api.get_member_role(session, community.id, outsider.id) is None
    assert community_api.ensure_member(session, community.id, member.id) == "member"
    community_api.ensure_community_admin(session, community.id, admin.id)
    with pytest.raises(ForbiddenError):
        community_api.ensure_member(session, community.id, outsider.id)
    with pytest.raises(ForbiddenError):
        community_api.ensure_community_admin(session, community.id, member.id)
    assert community_api.is_available(session, community.id) is True
    assert community_api.is_available(session, archived.id) is False
    assert community_api.is_available(session, uuid.uuid4()) is False


def test_database_errors_become_service_unavailable(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_args, **_kwargs):
        raise OperationalError("SELECT 1", {}, Exception("database is down"))

    monkeypatch.setattr(repository, "get_community", broken)
    monkeypatch.setattr(repository, "get_membership", broken)

    with pytest.raises(ServiceUnavailableError):
        community_api.is_available(session, uuid.uuid4())
    with pytest.raises(ServiceUnavailableError):
        community_api.get_member_role(session, uuid.uuid4(), uuid.uuid4())


def test_database_errors_on_writes_return_503(
    client: TestClient, session: Session, make_member, auth_headers, monkeypatch
) -> None:
    def broken(*_args, **_kwargs):
        raise OperationalError("INSERT", {}, Exception("database is down"))

    monkeypatch.setattr(repository, "create_request", broken)

    response = client.post(
        f"{BASE}/community-requests",
        json={"name": "Down Lab", "description": ""},
        headers=auth_headers(make_member()),
    )

    assert response.status_code == 503
    assert response.json()["code"] == "service_unavailable"


# --- Concurrency ----------------------------------------------------------------------------


def test_parallel_requests_with_the_same_name_return_one_conflict(
    test_engine, test_redis, auth_headers, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Both requests pass the pre-check; the unique index decides, and the loser gets 409."""
    created_roles = False
    user_id: uuid.UUID | None = None
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                created_roles = True
            user = make_user(db)
            db.commit()
            user_id = user.id
            headers = auth_headers(user)

        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis

        barrier = threading.Barrier(2)
        waited = threading.local()
        original_create = repository.create_request

        def synchronized_create(db: Session, **kwargs):
            # Only the first insert of each request waits. The names also share a slug,
            # and PostgreSQL may report the slug index first; the retry must not wait again.
            if not getattr(waited, "done", False):
                waited.done = True
                barrier.wait(timeout=15)
            return original_create(db, **kwargs)

        monkeypatch.setattr(repository, "create_request", synchronized_create)

        def submit(name: str):
            with TestClient(application) as local_client:
                return local_client.post(
                    f"{BASE}/community-requests",
                    json={"name": name, "description": ""},
                    headers=headers,
                )

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(submit, name) for name in ("Parallel Lab", "parallel lab")]
            responses = [future.result(timeout=30) for future in futures]

        assert sorted(r.status_code for r in responses) == [201, 409], [r.text for r in responses]
        loser = next(r for r in responses if r.status_code == 409)
        assert loser.json()["errors"][0]["field"] == "name"
    finally:
        with Session(test_engine) as db:
            if user_id is not None:
                db.execute(delete(Community).where(Community.requested_by == user_id))
                db.execute(delete(User).where(User.id == user_id))
            if created_roles:
                db.execute(delete(Role))
            db.commit()
