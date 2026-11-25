"""FR-18/19/20 comments: threading, cursors, edit/delete, placeholders, XSS, archived 404."""

import uuid
from datetime import UTC, datetime
from pathlib import Path

from app.core.sanitize import clean_plain_text
from app.modules.community.models import CommunityStatus
from app.modules.post.models import Comment
from tests.factories import make_comment, make_community, make_post
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"

_XSS_PAYLOADS = [
    line
    for line in (Path(__file__).resolve().parents[2] / "security" / "xss_payloads.txt")
    .read_text(encoding="utf-8")
    .splitlines()
    if line.strip()
]


def comments_url(post_id) -> str:
    return f"{BASE}/posts/{post_id}/comments"


def replies_url(comment_id) -> str:
    return f"{BASE}/comments/{comment_id}/replies"


def comment_url(comment_id) -> str:
    return f"{BASE}/comments/{comment_id}"


def _create(client, post_id, headers, body="A comment", parent_id=None):
    payload = {"body": body}
    if parent_id is not None:
        payload["parent_id"] = str(parent_id)
    return client.post(comments_url(post_id), json=payload, headers=headers)


def test_create_comment_shape_and_counts(client, session, make_member, auth_headers):
    author = make_member()
    post = make_post(session, author)
    headers = auth_headers(author)
    response = _create(client, post.id, headers, "Hello thread")
    assert response.status_code == 201
    data = response.json()
    assert set(data) == {
        "id",
        "parent_id",
        "author",
        "body",
        "created_at",
        "edited_at",
        "deleted_at",
        "reply_count",
    }
    assert data["parent_id"] is None
    assert data["body"] == "Hello thread"
    assert data["edited_at"] is None and data["deleted_at"] is None
    assert data["reply_count"] == 0
    assert data["author"]["id"] == str(author.id)
    assert client.get(f"{BASE}/posts/{post.id}", headers=headers).json()["comment_count"] == 1


def test_roots_newest_first_replies_oldest_first_no_gaps(
    client, session, make_member, auth_headers
):
    author = make_member()
    post = make_post(session, author)
    headers = auth_headers(author)
    roots = [_create(client, post.id, headers, f"root {i}").json()["id"] for i in range(3)]
    parent_id = roots[0]
    replies = [
        _create(client, post.id, headers, f"reply {i}", parent_id=parent_id).json()["id"]
        for i in range(3)
    ]

    collected: list[str] = []
    page = client.get(comments_url(post.id), params={"limit": 2}, headers=headers).json()
    collected.extend(item["id"] for item in page["items"])
    while page["next_cursor"] is not None:
        page = client.get(
            comments_url(post.id),
            params={"limit": 2, "cursor": page["next_cursor"]},
            headers=headers,
        ).json()
        collected.extend(item["id"] for item in page["items"])
    assert collected == list(reversed(roots))

    roots_page = client.get(comments_url(post.id), headers=headers).json()["items"]
    assert next(i for i in roots_page if i["id"] == parent_id)["reply_count"] == 3

    reply_collected: list[str] = []
    rpage = client.get(replies_url(parent_id), params={"limit": 2}, headers=headers).json()
    reply_collected.extend(item["id"] for item in rpage["items"])
    while rpage["next_cursor"] is not None:
        rpage = client.get(
            replies_url(parent_id),
            params={"limit": 2, "cursor": rpage["next_cursor"]},
            headers=headers,
        ).json()
        reply_collected.extend(item["id"] for item in rpage["items"])
    assert reply_collected == replies


def test_reply_to_parent_on_another_post_is_422_parent_id(
    client, session, make_member, auth_headers
):
    author = make_member()
    post_a, post_b = make_post(session, author), make_post(session, author)
    headers = auth_headers(author)
    parent_on_a = _create(client, post_a.id, headers, "on A").json()["id"]
    response = _create(client, post_b.id, headers, "reply", parent_id=parent_on_a)
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "parent_id"


def test_edit_sets_edited_at_only_on_real_change_and_only_author(
    client, session, make_member, make_admin, auth_headers
):
    author, other, admin = make_member(), make_member(), make_admin()
    post = make_post(session, author)
    comment_id = _create(client, post.id, auth_headers(author), "first").json()["id"]

    # Same text after sanitization does not set edited_at.
    unchanged = client.patch(
        comment_url(comment_id), json={"body": "first"}, headers=auth_headers(author)
    )
    assert unchanged.status_code == 200 and unchanged.json()["edited_at"] is None

    changed = client.patch(
        comment_url(comment_id), json={"body": "second"}, headers=auth_headers(author)
    )
    assert changed.status_code == 200
    assert changed.json()["body"] == "second" and changed.json()["edited_at"] is not None

    for actor in (other, admin):
        refused = client.patch(
            comment_url(comment_id), json={"body": "nope"}, headers=auth_headers(actor)
        )
        assert refused.status_code == 403 and refused.json()["code"] == "forbidden"


def test_delete_leaf_removes_and_delete_with_replies_leaves_placeholder(
    client, session, make_member, auth_headers
):
    author, replier = make_member(), make_member()
    post = make_post(session, author)
    parent_id = _create(client, post.id, auth_headers(author), "parent").json()["id"]
    reply_id = _create(client, post.id, auth_headers(replier), "reply", parent_id=parent_id).json()[
        "id"
    ]

    # Parent has a reply -> becomes a [deleted] placeholder, replies kept.
    assert client.delete(comment_url(parent_id), headers=auth_headers(author)).status_code == 204
    placeholder = next(
        i
        for i in client.get(comments_url(post.id), headers=auth_headers(author)).json()["items"]
        if i["id"] == parent_id
    )
    assert placeholder["author"] is None and placeholder["body"] is None
    assert placeholder["deleted_at"] is not None and placeholder["reply_count"] == 1

    # Editing, re-deleting or replying to a placeholder is 409.
    assert (
        client.patch(
            comment_url(parent_id), json={"body": "x"}, headers=auth_headers(author)
        ).status_code
        == 409
    )
    assert client.delete(comment_url(parent_id), headers=auth_headers(author)).status_code == 409
    reply_to_placeholder = _create(client, post.id, auth_headers(replier), "y", parent_id=parent_id)
    assert reply_to_placeholder.status_code == 409

    # Deleting the leaf reply removes it entirely.
    assert client.delete(comment_url(reply_id), headers=auth_headers(replier)).status_code == 204
    assert session.get(Comment, uuid.UUID(reply_id)) is None


def test_comment_bodies_are_sanitized_through_clean_plain_text(
    client, session, make_member, auth_headers
):
    author = make_member()
    post = make_post(session, author)
    headers = auth_headers(author)
    for raw in _XSS_PAYLOADS:
        expected = clean_plain_text(raw)
        response = _create(client, post.id, headers, raw)
        if expected:
            assert response.status_code == 201, (raw, response.json())
            body = response.json()["body"]
            assert body == expected
            lowered = body.lower()
            assert "<script" not in lowered
            assert "onerror=" not in lowered and "onload=" not in lowered
            assert "javascript:" not in lowered
        else:
            assert response.status_code == 422
            assert response.json()["errors"][0]["field"] == "body"


def test_blank_and_missing_body_are_field_errors(client, session, make_member, auth_headers):
    author = make_member()
    post = make_post(session, author)
    headers = auth_headers(author)
    for body in ("", "   ", "<script></script>"):
        response = _create(client, post.id, headers, body)
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "body"
    missing = client.post(comments_url(post.id), json={}, headers=headers)
    assert missing.status_code == 422 and missing.json()["errors"][0]["field"] == "body"


def test_all_comment_ops_on_archived_community_post_are_404(
    client, session, make_member, auth_headers
):
    author = make_member()
    now = datetime.now(UTC)
    archived = make_community(
        session,
        name="Archived Comments",
        status=CommunityStatus.ARCHIVED,
        reviewed_at=now,
        archived_at=now,
    )
    post = make_post(session, author, body="hidden", community_id=archived.id)
    comment = make_comment(session, post, author)
    headers = auth_headers(author)
    assert client.get(comments_url(post.id), headers=headers).status_code == 404
    assert _create(client, post.id, headers, "new").status_code == 404
    assert client.get(replies_url(comment.id), headers=headers).status_code == 404
    assert (
        client.patch(comment_url(comment.id), json={"body": "x"}, headers=headers).status_code
        == 404
    )
    assert client.delete(comment_url(comment.id), headers=headers).status_code == 404


def test_missing_post_and_comment_are_404(client, session, make_member, auth_headers):
    headers = auth_headers(make_member())
    assert client.get(comments_url(uuid.uuid4()), headers=headers).status_code == 404
    assert _create(client, uuid.uuid4(), headers, "x").status_code == 404
    assert client.get(replies_url(uuid.uuid4()), headers=headers).status_code == 404
    assert (
        client.patch(comment_url(uuid.uuid4()), json={"body": "x"}, headers=headers).status_code
        == 404
    )
    assert client.delete(comment_url(uuid.uuid4()), headers=headers).status_code == 404


def test_comment_routes_require_bearer_auth(client, session, make_member):
    post = make_post(session, make_member())
    assert client.get(comments_url(post.id)).status_code == 401
    assert client.post(comments_url(post.id), json={"body": "x"}).status_code == 401
    assert client.get(replies_url(uuid.uuid4())).status_code == 401
    assert client.patch(comment_url(uuid.uuid4()), json={"body": "x"}).status_code == 401
    assert client.delete(comment_url(uuid.uuid4())).status_code == 401
