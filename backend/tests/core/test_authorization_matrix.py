"""Write-route inventory and HTTP authorization contract (WBS-4.2 / NFR-03).

Add a row with each new write route. Factories must create a visible resource and
valid request as the supplied owner, so a 403 cannot be a masked 404/422.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any, Literal

import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.main import create_app
from app.modules.account.models import User
from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)
from app.modules.ai_assistant.queue import (
    FakeAIRequestQueue,
    reset_request_queue,
    set_request_queue,
)
from app.modules.community.models import (
    Community,
    CommunityMembership,
    CommunityRole,
    CommunityStatus,
)
from app.modules.issue.models import IssueSolution
from app.modules.post.models import Media, MediaKind, Post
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
    # Community post deletion (FR-85): the author or a community admin of the post's community.
    AUTHOR_OR_COMMUNITY_ADMIN = "author_or_community_admin"
    ADMIN = "admin"
    COMMUNITY_MEMBER = "community_member"
    COMMUNITY_ADMIN = "community_admin"
    # Community edits (FR-49): a community admin of that community or a platform admin.
    COMMUNITY_ADMIN_OR_ADMIN = "community_admin_or_admin"
    # Issue status and acceptance (FR-34, FR-35): the parent issue's author only.
    ISSUE_AUTHOR = "issue_author"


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
    # Enrolls an actor as community admin of the target community; author_or_community_admin.
    enroll_admin: CommunityActorFactory | None = None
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


def ai_request_create_request(session: Session, owner: User) -> Request:
    """Acknowledge the notice and attach an owned image, so admission reaches 201."""
    owner.ai_notice_acknowledged_at = datetime.now(UTC)
    media = Media(
        owner_id=owner.id,
        kind=MediaKind.IMAGE,
        object_key=f"media/{owner.id}/{uuid.uuid4().hex}.png",
        content_type="image/png",
        size_bytes=len(_PNG_PROBE),
    )
    session.add(media)
    session.flush()
    return Request(
        "/ai/requests",
        {"json": {"kind": "media_inference", "media_ids": [str(media.id)]}},
    )


def ai_request_cancel_request(session: Session, owner: User) -> Request:
    """A pending AI request owned by the caller, targeted for cancellation (FR-63)."""
    request = AIRequest(
        user_id=owner.id,
        kind=AIRequestKind.MEDIA_INFERENCE,
        status=AIRequestStatus.PENDING,
        prompt="",
        source_text=None,
        provider="mock",
    )
    session.add(request)
    session.flush()
    return Request(f"/ai/requests/{request.id}/status", {"json": {"status": "cancelled"}})


def ai_suggestion_decide_request(session: Session, owner: User) -> Request:
    """A pending suggestion on the caller's completed request, targeted for a decision (FR-64)."""
    now = datetime.now(UTC)
    request = AIRequest(
        user_id=owner.id,
        kind=AIRequestKind.POST_DRAFT,
        status=AIRequestStatus.COMPLETED,
        prompt="Draft a post about vector databases.",
        source_text=None,
        provider="mock",
        completed_at=now,
    )
    session.add(request)
    session.flush()
    suggestion = AISuggestion(
        request_id=request.id,
        content="Vector databases index embeddings for fast similarity search.",
        status=AISuggestionStatus.PENDING,
    )
    session.add(suggestion)
    session.flush()
    return Request(f"/ai/suggestions/{suggestion.id}", {"json": {"status": "accepted"}})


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


def _approved_community(session: Session) -> Community:
    from tests.factories import make_community

    return make_community(
        session,
        name=f"Matrix {uuid.uuid4().hex[:8]}",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )


def _enroll(session: Session, community_id: uuid.UUID, user: User, role: CommunityRole) -> None:
    session.add(CommunityMembership(community_id=community_id, user_id=user.id, role=role))
    session.flush()


def _community_id(session: Session, request: Request) -> uuid.UUID:
    """The ID after `/communities/`, or the community of the post after `/posts/`."""
    resource_id = uuid.UUID(request.path.split("/")[2])
    if request.path.startswith("/posts/"):
        return session.scalar(select(Post.community_id).where(Post.id == resource_id))
    return resource_id


def enroll_community_member(session: Session, request: Request, actor: User) -> None:
    _enroll(session, _community_id(session, request), actor, CommunityRole.MEMBER)


def enroll_community_admin(session: Session, request: Request, actor: User) -> None:
    _enroll(session, _community_id(session, request), actor, CommunityRole.ADMIN)


def enroll_other_community_admin(session: Session, request: Request, actor: User) -> None:
    _enroll(session, _approved_community(session).id, actor, CommunityRole.ADMIN)


def community_review_request(session: Session, owner: User) -> Request:
    """A pending request of another member; approval makes that member community admin."""
    from tests.factories import make_community, make_user

    pending = make_community(
        session, name=f"Matrix {uuid.uuid4().hex[:8]}", requested_by=make_user(session).id
    )
    return Request(f"/admin/community-requests/{pending.id}", {"json": {"status": "approved"}})


def community_archive_request(session: Session, owner: User) -> Request:
    community = _approved_community(session)
    return Request(f"/communities/{community.id}/status", {"json": {"status": "archived"}})


def community_join_request(session: Session, owner: User) -> Request:
    return Request(f"/communities/{_approved_community(session).id}/members/me")


def community_leave_request(session: Session, owner: User) -> Request:
    community = _approved_community(session)
    _enroll(session, community.id, owner, CommunityRole.MEMBER)
    return Request(f"/communities/{community.id}/members/me")


def community_edit_request(session: Session, owner: User) -> Request:
    community = _approved_community(session)
    _enroll(session, community.id, owner, CommunityRole.ADMIN)
    return Request(f"/communities/{community.id}", {"json": {"description": "Matrix edit"}})


def _managed_member(session: Session, owner: User) -> tuple[Community, User]:
    """An approved community administered by `owner`, with one plain member to manage."""
    from tests.factories import make_user

    community = _approved_community(session)
    target = make_user(session)
    _enroll(session, community.id, owner, CommunityRole.ADMIN)
    _enroll(session, community.id, target, CommunityRole.MEMBER)
    return community, target


def community_post_delete_request(session: Session, owner: User) -> Request:
    """A post by `owner`, a member of an approved community; FR-85 lets its admins delete it."""
    from tests.factories import make_post

    community = _approved_community(session)
    _enroll(session, community.id, owner, CommunityRole.MEMBER)
    post = make_post(session, owner, community_id=community.id)
    return Request(f"/posts/{post.id}")


def community_delete_request(session: Session, owner: User) -> Request:
    """An approved community with a member and a post, deleted by a platform admin (FR-87)."""
    from tests.factories import make_post, make_user

    community = _approved_community(session)
    member = make_user(session)
    _enroll(session, community.id, member, CommunityRole.ADMIN)
    make_post(session, member, community_id=community.id)
    return Request(f"/communities/{community.id}")


def member_role_request(session: Session, owner: User) -> Request:
    community, target = _managed_member(session, owner)
    return Request(
        f"/communities/{community.id}/members/{target.id}/role", {"json": {"role": "admin"}}
    )


def member_remove_request(session: Session, owner: User) -> Request:
    community, target = _managed_member(session, owner)
    return Request(f"/communities/{community.id}/members/{target.id}")


def post_like_request(session: Session, owner: User) -> Request:
    """A visible post owned by `owner`; the like relation is always the caller's own (FR-17)."""
    from tests.factories import make_post

    post = make_post(session, owner)
    return Request(f"/posts/{post.id}/likes/me")


def saved_item_request(session: Session, owner: User) -> Request:
    """A visible post owned by `owner`; the saved list is always the caller's own."""
    from tests.factories import make_post

    post = make_post(session, owner)
    return Request(f"/users/me/saved-items/post/{post.id}")


def comment_create_request(session: Session, owner: User) -> Request:
    """A visible post owned by `owner` and a valid comment body (FR-18)."""
    from tests.factories import make_post

    post = make_post(session, owner)
    return Request(f"/posts/{post.id}/comments", {"json": {"body": "Matrix comment"}})


def comment_update_request(session: Session, owner: User) -> Request:
    """A comment authored by `owner` on a visible post, with a valid PATCH body (FR-19)."""
    from tests.factories import make_comment, make_post

    post = make_post(session, owner)
    comment = make_comment(session, post, owner)
    return Request(f"/comments/{comment.id}", {"json": {"body": "Updated matrix comment"}})


def comment_delete_request(session: Session, owner: User) -> Request:
    """A comment authored by `owner` on a visible post (FR-20)."""
    from tests.factories import make_comment, make_post

    post = make_post(session, owner)
    comment = make_comment(session, post, owner)
    return Request(f"/comments/{comment.id}")


def article_create_request(session: Session, owner: User) -> Request:
    from tests.factories import make_tag, make_topic

    return Request(
        "/articles",
        {
            "json": {
                "title": "Matrix",
                "body_md": "Text",
                "topic_id": str(make_topic(session).id),
                "tag_ids": [str(make_tag(session).id)],
            }
        },
    )


def article_edit_request(session: Session, owner: User) -> Request:
    from tests.factories import make_article

    return Request(f"/articles/{make_article(session, owner).id}", {"json": {"title": "Edited"}})


def article_delete_request(session: Session, owner: User) -> Request:
    from tests.factories import make_article

    return Request(f"/articles/{make_article(session, owner).id}")


def issue_create_request(session: Session, owner: User) -> Request:
    from tests.factories import make_tag

    return Request(
        "/issues",
        {"json": {"title": "Matrix", "body_md": "Text", "tag_ids": [str(make_tag(session).id)]}},
    )


def issue_edit_request(session: Session, owner: User) -> Request:
    from tests.factories import make_issue

    return Request(f"/issues/{make_issue(session, owner).id}", {"json": {"title": "Edited"}})


def issue_delete_request(session: Session, owner: User) -> Request:
    from tests.factories import make_issue

    return Request(f"/issues/{make_issue(session, owner).id}")


def _issue_with_solution(
    session: Session, owner: User, **fields: Any
) -> tuple[uuid.UUID, uuid.UUID]:
    """An open issue of `owner` with a solution proposed by another member."""
    from tests.factories import make_issue, make_solution, make_user

    issue = make_issue(session, owner)
    return issue.id, make_solution(session, issue, make_user(session), **fields).id


def issue_status_request(session: Session, owner: User) -> Request:
    issue_id, _ = _issue_with_solution(session, owner)
    return Request(f"/issues/{issue_id}/status", {"json": {"status": "closed"}})


def accept_solution_request(session: Session, owner: User) -> Request:
    issue_id, solution_id = _issue_with_solution(session, owner)
    return Request(
        f"/issues/{issue_id}/accepted-solution", {"json": {"solution_id": str(solution_id)}}
    )


def clear_acceptance_request(session: Session, owner: User) -> Request:
    issue_id, _ = _issue_with_solution(
        session, owner, is_accepted=True, accepted_at=datetime.now(UTC)
    )
    return Request(f"/issues/{issue_id}/accepted-solution")


def solution_create_request(session: Session, owner: User) -> Request:
    from tests.factories import make_issue

    issue = make_issue(session, owner)
    return Request(f"/issues/{issue.id}/solutions", {"json": {"body_md": "Matrix solution"}})


def _own_solution(session: Session, owner: User) -> uuid.UUID:
    """A solution of `owner` on another member's open issue: "author" is the solution's."""
    from tests.factories import make_issue, make_solution, make_user

    return make_solution(session, make_issue(session, make_user(session)), owner).id


def solution_edit_request(session: Session, owner: User) -> Request:
    return Request(
        f"/issue-solutions/{_own_solution(session, owner)}", {"json": {"body_md": "Edited"}}
    )


def solution_delete_request(session: Session, owner: User) -> Request:
    return Request(f"/issue-solutions/{_own_solution(session, owner)}")


def reply_create_request(session: Session, owner: User) -> Request:
    """A root reply to another member's open issue (FR-32)."""
    from tests.factories import make_issue, make_user

    issue = make_issue(session, make_user(session))
    return Request(f"/issues/{issue.id}/replies", {"json": {"body": "Matrix reply"}})


def _own_reply(session: Session, owner: User) -> uuid.UUID:
    """A reply of `owner` on another member's open issue: "author" is the reply's."""
    from tests.factories import make_issue, make_reply, make_user

    return make_reply(session, make_issue(session, make_user(session)), owner).id


def reply_edit_request(session: Session, owner: User) -> Request:
    return Request(f"/issue-replies/{_own_reply(session, owner)}", {"json": {"body": "Edited"}})


def reply_delete_request(session: Session, owner: User) -> Request:
    return Request(f"/issue-replies/{_own_reply(session, owner)}")


def taxonomy_request(kind: str, rename: bool) -> ResourceFactory:
    from tests.factories import make_tag, make_topic

    def prepare(session: Session, owner: User) -> Request:
        entry = (make_topic if kind == "topics" else make_tag)(session)
        return Request(f"/{kind}/{entry.id}", {"json": {"name": "Renamed"}} if rename else {})

    return prepare


AUTHORIZATION_MATRIX = (
    AuthorizationRow(
        "POST", "/articles", Rule.MEMBER, factory=article_create_request, success_status=201
    ),
    AuthorizationRow("PATCH", "/articles/{article_id}", Rule.AUTHOR, factory=article_edit_request),
    AuthorizationRow(
        "DELETE",
        "/articles/{article_id}",
        Rule.AUTHOR,
        factory=article_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST", "/issues", Rule.MEMBER, factory=issue_create_request, success_status=201
    ),
    AuthorizationRow("PATCH", "/issues/{issue_id}", Rule.AUTHOR, factory=issue_edit_request),
    AuthorizationRow(
        "DELETE",
        "/issues/{issue_id}",
        Rule.AUTHOR,
        factory=issue_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "PUT", "/issues/{issue_id}/status", Rule.ISSUE_AUTHOR, factory=issue_status_request
    ),
    AuthorizationRow(
        "PUT",
        "/issues/{issue_id}/accepted-solution",
        Rule.ISSUE_AUTHOR,
        factory=accept_solution_request,
        success_status=201,
    ),
    AuthorizationRow(
        "DELETE",
        "/issues/{issue_id}/accepted-solution",
        Rule.ISSUE_AUTHOR,
        factory=clear_acceptance_request,
    ),
    AuthorizationRow(
        "POST",
        "/issues/{issue_id}/solutions",
        Rule.MEMBER,
        factory=solution_create_request,
        success_status=201,
    ),
    AuthorizationRow(
        "PATCH", "/issue-solutions/{solution_id}", Rule.AUTHOR, factory=solution_edit_request
    ),
    AuthorizationRow(
        "DELETE",
        "/issue-solutions/{solution_id}",
        Rule.AUTHOR,
        factory=solution_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST",
        "/issues/{issue_id}/replies",
        Rule.MEMBER,
        factory=reply_create_request,
        success_status=201,
    ),
    AuthorizationRow("PATCH", "/issue-replies/{reply_id}", Rule.AUTHOR, factory=reply_edit_request),
    AuthorizationRow(
        "DELETE",
        "/issue-replies/{reply_id}",
        Rule.AUTHOR,
        factory=reply_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST", "/topics", Rule.ADMIN, kwargs={"json": {"name": "Matrix"}}, success_status=201
    ),
    AuthorizationRow(
        "PATCH", "/topics/{topic_id}", Rule.ADMIN, factory=taxonomy_request("topics", True)
    ),
    AuthorizationRow(
        "DELETE",
        "/topics/{topic_id}",
        Rule.ADMIN,
        factory=taxonomy_request("topics", False),
        success_status=204,
    ),
    AuthorizationRow(
        "POST", "/tags", Rule.ADMIN, kwargs={"json": {"name": "Matrix"}}, success_status=201
    ),
    AuthorizationRow("PATCH", "/tags/{tag_id}", Rule.ADMIN, factory=taxonomy_request("tags", True)),
    AuthorizationRow(
        "DELETE",
        "/tags/{tag_id}",
        Rule.ADMIN,
        factory=taxonomy_request("tags", False),
        success_status=204,
    ),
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
        Rule.AUTHOR_OR_COMMUNITY_ADMIN,
        factory=community_post_delete_request,
        enroll_member=enroll_community_member,
        enroll_other_admin=enroll_other_community_admin,
        enroll_admin=enroll_community_admin,
        success_status=204,
    ),
    AuthorizationRow(
        "DELETE",
        "/communities/{community_id}",
        Rule.ADMIN,
        factory=community_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST",
        "/community-requests",
        Rule.MEMBER,
        success_status=201,
        kwargs={"json": {"name": "Matrix Community", "description": "Matrix probe"}},
    ),
    AuthorizationRow(
        "PATCH",
        "/admin/community-requests/{request_id}",
        Rule.ADMIN,
        factory=community_review_request,
    ),
    AuthorizationRow(
        "PUT",
        "/communities/{community_id}/status",
        Rule.ADMIN,
        factory=community_archive_request,
    ),
    AuthorizationRow(
        "PATCH",
        "/communities/{community_id}",
        Rule.COMMUNITY_ADMIN_OR_ADMIN,
        factory=community_edit_request,
        enroll_member=enroll_community_member,
        enroll_other_admin=enroll_other_community_admin,
    ),
    AuthorizationRow(
        "PUT",
        "/communities/{community_id}/members/me",
        Rule.SELF,
        factory=community_join_request,
        success_status=201,
    ),
    AuthorizationRow(
        "DELETE",
        "/communities/{community_id}/members/me",
        Rule.SELF,
        factory=community_leave_request,
        success_status=204,
    ),
    AuthorizationRow(
        "PUT",
        "/communities/{community_id}/members/{user_id}/role",
        Rule.COMMUNITY_ADMIN,
        factory=member_role_request,
        enroll_member=enroll_community_member,
        enroll_other_admin=enroll_other_community_admin,
    ),
    AuthorizationRow(
        "DELETE",
        "/communities/{community_id}/members/{user_id}",
        Rule.COMMUNITY_ADMIN,
        factory=member_remove_request,
        enroll_member=enroll_community_member,
        enroll_other_admin=enroll_other_community_admin,
        success_status=204,
    ),
    AuthorizationRow(
        "PUT",
        "/posts/{post_id}/likes/me",
        Rule.MEMBER,
        factory=post_like_request,
        success_status=201,
    ),
    AuthorizationRow(
        "DELETE",
        "/posts/{post_id}/likes/me",
        Rule.MEMBER,
        factory=post_like_request,
        success_status=200,
    ),
    AuthorizationRow(
        "PUT",
        "/users/me/saved-items/{kind}/{item_id}",
        Rule.MEMBER,
        factory=saved_item_request,
        success_status=201,
    ),
    AuthorizationRow(
        "DELETE",
        "/users/me/saved-items/{kind}/{item_id}",
        Rule.MEMBER,
        factory=saved_item_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST",
        "/posts/{post_id}/comments",
        Rule.MEMBER,
        factory=comment_create_request,
        success_status=201,
    ),
    AuthorizationRow(
        "PATCH",
        "/comments/{comment_id}",
        Rule.AUTHOR,
        factory=comment_update_request,
        success_status=200,
    ),
    AuthorizationRow(
        "DELETE",
        "/comments/{comment_id}",
        Rule.AUTHOR,
        factory=comment_delete_request,
        success_status=204,
    ),
    AuthorizationRow(
        "POST",
        "/ai/requests",
        Rule.MEMBER,
        factory=ai_request_create_request,
        success_status=201,
    ),
    AuthorizationRow(
        "PUT",
        "/ai/requests/{request_id}/status",
        Rule.MEMBER,
        factory=ai_request_cancel_request,
        success_status=200,
    ),
    AuthorizationRow(
        "PATCH",
        "/ai/suggestions/{suggestion_id}",
        Rule.MEMBER,
        factory=ai_suggestion_decide_request,
        success_status=200,
    ),
    AuthorizationRow(
        "PUT",
        "/users/me/ai-notice",
        Rule.SELF,
        kwargs={"json": {"acknowledged": True}},
        success_status=200,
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
            Rule.AUTHOR_OR_COMMUNITY_ADMIN,
            Rule.ISSUE_AUTHOR,
            Rule.COMMUNITY_MEMBER,
            Rule.COMMUNITY_ADMIN,
            Rule.COMMUNITY_ADMIN_OR_ADMIN,
        }:
            assert row.factory is not None, f"Resource factory required: {row.id}"
        if row.rule in {
            Rule.COMMUNITY_ADMIN,
            Rule.COMMUNITY_ADMIN_OR_ADMIN,
            Rule.AUTHOR_OR_COMMUNITY_ADMIN,
        }:
            assert row.enroll_member and row.enroll_other_admin, row.id
        if row.rule == Rule.AUTHOR_OR_COMMUNITY_ADMIN:
            assert row.enroll_admin, row.id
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


@pytest.fixture(autouse=True)
def _ai_request_queue_fake():
    """Keep AI admission off real Kafka during matrix checks (backend-test has no broker)."""
    set_request_queue(FakeAIRequestQueue())
    yield
    reset_request_queue()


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


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.COMMUNITY_ADMIN), ids=lambda r: r.id)
def test_community_admin_writes_allow_the_community_admin(
    row, client, session, make_member, auth_headers
):
    """The factory's owner is the community admin, so the denials above are not masked 404s."""
    owner = make_member()
    request = prepared(row, session, owner)
    response = send(client, row, request, headers=auth_headers(owner))
    assert response.status_code == row.success_status, response.text


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.COMMUNITY_ADMIN_OR_ADMIN), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["non_member", "plain_member", "admin_of_other_community"])
def test_community_edits_deny_members_without_either_admin_role(
    row, actor_kind, client, session, make_member, auth_headers
):
    request = prepared(row, session, make_member())
    actor = make_member()
    if actor_kind == "plain_member":
        row.enroll_member(session, request, actor)
    elif actor_kind == "admin_of_other_community":
        row.enroll_other_admin(session, request, actor)
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.COMMUNITY_ADMIN_OR_ADMIN), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["community_admin", "non_member_platform_admin"])
def test_community_edits_allow_the_community_admin_and_platform_admins(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    owner = make_member()
    request = prepared(row, session, owner)
    actor = owner if actor_kind == "community_admin" else make_admin()
    response = send(client, row, request, headers=auth_headers(actor))
    assert response.status_code == row.success_status, response.text


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.AUTHOR_OR_COMMUNITY_ADMIN), ids=lambda r: r.id)
@pytest.mark.parametrize(
    "actor_kind",
    ["other_member", "platform_admin", "plain_member", "admin_of_other_community"],
)
def test_community_post_writes_deny_everyone_but_author_and_its_admins(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    request = prepared(row, session, make_member())
    actor = make_admin() if actor_kind == "platform_admin" else make_member()
    if actor_kind == "plain_member":
        row.enroll_member(session, request, actor)
    elif actor_kind == "admin_of_other_community":
        row.enroll_other_admin(session, request, actor)
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.AUTHOR_OR_COMMUNITY_ADMIN), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["author", "community_admin"])
def test_community_post_writes_allow_author_and_community_admin(
    row, actor_kind, client, session, make_member, auth_headers
):
    owner = make_member()
    request = prepared(row, session, owner)
    actor = owner
    if actor_kind == "community_admin":
        actor = make_member()
        row.enroll_admin(session, request, actor)
    response = send(client, row, request, headers=auth_headers(actor))
    assert response.status_code == row.success_status, response.text


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.ISSUE_AUTHOR), ids=lambda r: r.id)
@pytest.mark.parametrize("actor_kind", ["other_member", "platform_admin", "solution_author"])
def test_issue_author_writes_deny_everyone_else(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    """A solution author or a platform admin gains no status or acceptance right."""
    request = prepared(row, session, make_member())
    if actor_kind == "solution_author":
        issue_id = uuid.UUID(request.path.split("/")[2])
        author_id = session.scalar(
            select(IssueSolution.author_id).where(IssueSolution.issue_id == issue_id)
        )
        actor = session.get(User, author_id)
    else:
        actor = make_admin() if actor_kind == "platform_admin" else make_member()
    assert_denied(send(client, row, request, headers=auth_headers(actor)), 403)


@requires_postgres
@pytest.mark.parametrize("row", rows_for(Rule.ISSUE_AUTHOR), ids=lambda r: r.id)
def test_issue_author_writes_allow_the_issue_author(
    row, client, session, make_member, auth_headers
):
    """The factory's owner is the issue author, so the denials above are not masked 404s."""
    owner = make_member()
    request = prepared(row, session, owner)
    response = send(client, row, request, headers=auth_headers(owner))
    assert response.status_code == row.success_status, response.text


@requires_postgres
@pytest.mark.parametrize(
    "row",
    [
        r
        for r in AUTHORIZATION_MATRIX
        if r.path in {"/ai/requests/{request_id}/status", "/ai/suggestions/{suggestion_id}"}
    ],
    ids=lambda r: r.id,
)
@pytest.mark.parametrize("actor_kind", ["other_member", "platform_admin"])
def test_private_ai_writes_deny_other_users(
    row, actor_kind, client, session, make_member, make_admin, auth_headers
):
    """AI request cancellation and suggestion decisions must stay isolated from non-owners (404)."""
    owner = make_member()
    request = prepared(row, session, owner)
    actor = make_admin() if actor_kind == "platform_admin" else make_member()
    response = send(client, row, request, headers=auth_headers(actor))
    assert response.status_code == 404, response.text
