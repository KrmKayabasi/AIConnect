"""HTTP contracts for issue replies and the issue life cycle (WBS-7.1, FR-32, FR-35, FR-38)."""

import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.issue.models import IssueReply, IssueStatus
from tests.factories import make_issue, make_reply, make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
FIELDS = {
    "id", "parent_id", "author", "body", "created_at", "edited_at", "deleted_at", "reply_count",
}  # fmt: skip


def replies_url(issue_id) -> str:
    return f"{BASE}/issues/{issue_id}/replies"


def reply_url(reply_id) -> str:
    return f"{BASE}/issue-replies/{reply_id}"


def children_url(reply_id) -> str:
    return f"{reply_url(reply_id)}/replies"


def post_reply(client, headers, issue_id, body="Same here.", parent_id=None):
    payload = {"body": body} if parent_id is None else {"body": body, "parent_id": str(parent_id)}
    return client.post(replies_url(issue_id), headers=headers, json=payload)


def reply(client, headers, issue_id, body="Same here.", parent_id=None) -> dict:
    response = post_reply(client, headers, issue_id, body, parent_id)
    assert response.status_code == 201, response.text
    return response.json()


def collect(client, headers, url) -> list[str]:
    seen, query = [], {"limit": 2}
    while True:
        response = client.get(url, headers=headers, params=query)
        assert response.status_code == 200, response.text
        page = response.json()
        seen.extend(item["id"] for item in page["items"])
        if not page["next_cursor"]:
            return seen
        query["cursor"] = page["next_cursor"]


def listed(client, headers, url) -> dict[str, dict]:
    return {item["id"]: item for item in client.get(url, headers=headers).json()["items"]}


def test_reply_shape_and_markdown_normalization(client, session, make_member, auth_headers):
    author, helper = make_member(), make_member()
    issue = make_issue(session, author)
    created = reply(client, auth_headers(helper), issue.id, "  ## Repro\r\n\n```py\nx = 1\n```\r\n")
    assert set(created) == FIELDS
    assert created["body"] == "## Repro\n\n```py\nx = 1\n```"
    assert created["parent_id"] is None and created["reply_count"] == 0
    assert created["edited_at"] is None and created["deleted_at"] is None
    assert created["author"]["id"] == str(helper.id) and "email" not in created["author"]
    child = reply(client, auth_headers(author), issue.id, "Thanks", created["id"])
    assert child["parent_id"] == created["id"]
    headers = auth_headers(author)
    assert listed(client, headers, replies_url(issue.id))[created["id"]]["reply_count"] == 1
    assert client.get(f"{BASE}/issues/{issue.id}", headers=headers).json()["reply_count"] == 2


def test_roots_newest_first_and_children_oldest_first_without_gaps(
    client, session, make_member, auth_headers
):
    author = make_member()
    headers = auth_headers(author)
    issue, other = make_issue(session, author), make_issue(session, author)
    instant = datetime(2026, 11, 1, tzinfo=UTC)
    # Rows 1 – 4 of each list share a timestamp, so the ID tie-breaker decides their order.
    roots = [
        make_reply(session, issue, author, created_at=instant + timedelta(hours=min(n, 1)))
        for n in range(5)
    ]
    parent = roots[0]
    children = [
        make_reply(
            session, issue, author, parent=parent, created_at=instant + timedelta(hours=min(n, 1))
        )
        for n in range(5)
    ]
    make_reply(session, issue, author, parent=children[0])
    make_reply(session, other, author)
    key = lambda row: (row.created_at, row.id)  # noqa: E731

    assert collect(client, headers, replies_url(issue.id)) == [
        str(row.id) for row in sorted(roots, key=key, reverse=True)
    ]
    assert collect(client, headers, children_url(parent.id)) == [
        str(row.id) for row in sorted(children, key=key)
    ]
    assert listed(client, headers, replies_url(issue.id))[str(parent.id)]["reply_count"] == 5

    first = client.get(replies_url(issue.id), headers=headers, params={"limit": 1}).json()
    for url in (replies_url(other.id), children_url(parent.id)):
        response = client.get(url, headers=headers, params={"cursor": first["next_cursor"]})
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "cursor"
    for url in (replies_url(uuid.uuid4()), children_url(uuid.uuid4())):
        assert client.get(url, headers=headers).status_code == 404
    assert (
        client.get(replies_url(issue.id), headers=headers, params={"limit": 51}).status_code == 422
    )


def test_invalid_replies_are_field_errors_and_leave_no_row(
    client, session, make_member, auth_headers
):
    author = make_member()
    headers = auth_headers(author)
    issue, elsewhere = make_issue(session, author), make_issue(session, author)
    foreign = make_reply(session, elsewhere, author)
    too_long = "x" * (get_settings().ISSUE_REPLY_MAX_LENGTH + 1)
    for field, payload in [
        ("body", {"body": " \r\n\t"}),
        ("body", {"body": too_long}),
        ("body", {}),
        ("body", {"body": None}),
        ("parent_id", {"body": "x", "parent_id": str(foreign.id)}),
        ("parent_id", {"body": "x", "parent_id": str(uuid.uuid4())}),
        ("parent_id", {"body": "x", "parent_id": "not-a-uuid"}),
        ("author_id", {"body": "x", "author_id": str(author.id)}),
    ]:
        response = client.post(replies_url(issue.id), headers=headers, json=payload)
        assert response.status_code == 422, (payload, response.text)
        assert field in {error["field"] for error in response.json()["errors"]}, payload
    assert session.scalar(select(IssueReply.id).where(IssueReply.issue_id == issue.id)) is None
    assert post_reply(client, headers, uuid.uuid4()).status_code == 404

    created = reply(client, headers, issue.id)
    for body in (" ", too_long):
        response = client.patch(reply_url(created["id"]), headers=headers, json={"body": body})
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "body"


def test_edit_sets_edited_at_only_on_real_change_and_only_for_the_author(
    client, session, make_member, make_admin, auth_headers
):
    author, issue_author = make_member(), make_member()
    issue = make_issue(session, issue_author)
    headers = auth_headers(author)
    url = reply_url(reply(client, headers, issue.id, "First **draft**")["id"])

    unchanged = client.patch(url, headers=headers, json={"body": " First **draft**\r\n"})
    assert unchanged.status_code == 200 and unchanged.json()["edited_at"] is None
    edited = client.patch(url, headers=headers, json={"body": "Second\r\ndraft"})
    assert edited.status_code == 200, edited.text
    assert edited.json()["body"] == "Second\ndraft" and edited.json()["edited_at"]
    # Neither the issue author nor a platform admin may change another member's reply.
    for actor in (issue_author, make_admin()):
        for response in (
            client.patch(url, headers=auth_headers(actor), json={"body": "Nope"}),
            client.delete(url, headers=auth_headers(actor)),
        ):
            assert response.status_code == 403 and response.json()["code"] == "forbidden"
    assert (
        client.patch(reply_url(uuid.uuid4()), headers=headers, json={"body": "x"}).status_code
        == 404
    )
    assert client.delete(reply_url(uuid.uuid4()), headers=headers).status_code == 404


def test_delete_leaf_removes_it_and_a_parent_becomes_a_placeholder(
    client, session, make_member, auth_headers
):
    author, helper = make_member(), make_member()
    headers, helper_headers = auth_headers(author), auth_headers(helper)
    issue = make_issue(session, author)
    parent = reply(client, headers, issue.id, "Parent")
    children = [
        reply(client, helper_headers, issue.id, f"Child {n}", parent["id"]) for n in range(2)
    ]

    assert client.delete(reply_url(parent["id"]), headers=headers).status_code == 204
    placeholder = listed(client, headers, replies_url(issue.id))[parent["id"]]
    assert placeholder["author"] is None and placeholder["body"] is None
    assert placeholder["deleted_at"] and placeholder["reply_count"] == 2
    assert collect(client, headers, children_url(parent["id"])) == [c["id"] for c in children]
    assert client.get(f"{BASE}/issues/{issue.id}", headers=headers).json()["reply_count"] == 2

    for response in (
        client.patch(reply_url(parent["id"]), headers=headers, json={"body": "Back"}),
        client.delete(reply_url(parent["id"]), headers=headers),
        post_reply(client, helper_headers, issue.id, "Late", parent["id"]),
    ):
        assert response.status_code == 409 and response.json()["code"] == "conflict"

    # Removing every child leaves the placeholder: `[deleted]` is permanent.
    for child in children:
        assert client.delete(reply_url(child["id"]), headers=helper_headers).status_code == 204
        assert session.get(IssueReply, uuid.UUID(child["id"])) is None
    assert listed(client, headers, replies_url(issue.id))[parent["id"]]["reply_count"] == 0
    assert client.delete(reply_url(children[0]["id"]), headers=helper_headers).status_code == 404


def test_closed_issue_rejects_new_replies_and_edits_but_allows_deletion(
    client, session, make_member, auth_headers
):
    author, helper = make_member(), make_member()
    helper_headers = auth_headers(helper)
    issue = make_issue(session, author)
    own = reply(client, helper_headers, issue.id, "Mine")
    other = reply(client, auth_headers(author), issue.id, "Theirs")
    issue.status, issue.closed_at = IssueStatus.CLOSED, datetime.now(UTC)
    session.flush()

    for response in (
        post_reply(client, helper_headers, issue.id),
        post_reply(client, helper_headers, issue.id, parent_id=own["id"]),
        client.patch(reply_url(own["id"]), headers=helper_headers, json={"body": "Edited"}),
    ):
        assert response.status_code == 409 and response.json()["code"] == "conflict"
    # Ownership is checked before the closed state.
    assert (
        client.patch(reply_url(other["id"]), headers=helper_headers, json={"body": "x"}).status_code
        == 403
    )
    assert client.delete(reply_url(own["id"]), headers=helper_headers).status_code == 204
    assert list(listed(client, helper_headers, replies_url(issue.id))) == [other["id"]]


def test_account_deletion_removes_leaves_and_leaves_placeholders(
    client, session, make_member, auth_headers
):
    """A member with live replies in another member's issue can delete the account (FR-38)."""
    owner, leaver = make_member(), make_member()
    headers, leaver_headers = auth_headers(owner), auth_headers(leaver)
    issue = make_issue(session, owner)
    own_issue = make_issue(session, leaver)
    own_issue_id = own_issue.id
    answered = reply(client, leaver_headers, issue.id, "Answered")
    answer = reply(client, headers, issue.id, "Answer", answered["id"])
    leaf = reply(client, leaver_headers, issue.id, "Leaf")
    # A chain of the leaver's own replies goes bottom-up.
    chain = reply(client, leaver_headers, issue.id, "Chain")
    reply(client, leaver_headers, issue.id, "Chain child", chain["id"])
    # A reply under the owner's reply keeps the owner's reply live.
    kept = reply(client, headers, issue.id, "Kept")
    reply(client, leaver_headers, issue.id, "Under kept", kept["id"])
    make_reply(session, own_issue, owner)

    response = client.post(
        f"{BASE}/users/me/deletion", headers=leaver_headers, json={"password": "Test_password_123"}
    )
    assert response.status_code == 204, response.text

    roots = listed(client, headers, replies_url(issue.id))
    assert set(roots) == {answered["id"], kept["id"]}
    assert roots[answered["id"]]["author"] is None and roots[answered["id"]]["body"] is None
    assert roots[answered["id"]]["deleted_at"] and roots[answered["id"]]["reply_count"] == 1
    assert roots[kept["id"]]["body"] == "Kept" and roots[kept["id"]]["reply_count"] == 0
    assert list(listed(client, headers, children_url(answered["id"]))) == [answer["id"]]
    for gone in (leaf, chain):
        assert session.get(IssueReply, uuid.UUID(gone["id"])) is None
    assert session.scalar(select(IssueReply.id).where(IssueReply.author_id == leaver.id)) is None
    assert client.get(f"{BASE}/issues/{own_issue_id}", headers=headers).status_code == 404
    assert client.get(f"{BASE}/issues/{issue.id}", headers=headers).json()["reply_count"] == 2


def test_issue_life_cycle(client, session, make_member, auth_headers, opening):
    """D-08: open → reply → propose → accept → close → reopen (FR-30 – FR-35)."""
    author, helper = make_member(), make_member()
    headers, helper_headers = auth_headers(author), auth_headers(helper)
    created = client.post(f"{BASE}/issues", headers=headers, json=opening)
    assert created.status_code == 201, created.text
    issue_id = created.json()["id"]
    issue = f"{BASE}/issues/{issue_id}"

    question = reply(client, helper_headers, issue_id, "Which **model**?")
    reply(client, headers, issue_id, "A bi-encoder.", question["id"])
    proposed = client.post(
        f"{issue}/solutions", headers=helper_headers, json={"body_md": "Add a reranker."}
    )
    assert proposed.status_code == 201, proposed.text
    solution_id = proposed.json()["id"]
    accepted = client.put(
        f"{issue}/accepted-solution", headers=headers, json={"solution_id": solution_id}
    )
    assert accepted.status_code == 201, accepted.text

    closed = client.put(f"{issue}/status", headers=headers, json={"status": "closed"})
    assert closed.status_code == 200 and closed.json()["status"] == "closed"
    assert post_reply(client, helper_headers, issue_id, "Late").status_code == 409
    body = closed.json()
    assert (body["reply_count"], body["solution_count"]) == (2, 1)
    assert body["accepted_solution"]["id"] == solution_id

    reopened = client.put(f"{issue}/status", headers=headers, json={"status": "open"})
    assert reopened.status_code == 200, reopened.text
    body = reopened.json()
    assert body["status"] == "open" and body["closed_at"] is None and body["edited_at"] is None
    assert body["accepted_solution"]["id"] == solution_id
    follow_up = reply(client, helper_headers, issue_id, "Works now.", question["id"])
    assert collect(client, headers, children_url(question["id"]))[-1] == follow_up["id"]
    assert client.get(issue, headers=headers).json()["reply_count"] == 3


def test_reply_racing_its_parents_deletion_keeps_the_thread(committed, test_engine, auth_headers):
    """A child added under a locked parent makes the parent's deletion leave `[deleted]`.

    Without the parent lock, the deletion would see no child, remove the parent and
    cascade the new child away.
    """
    application, rows = committed
    with Session(test_engine) as db:
        author = make_user(db)
        issue = make_issue(db, author)
        parent = make_reply(db, issue, author)
        db.commit()
        rows["users"].append(author.id)
        rows["issues"].append(issue.id)
        issue_id, parent_id, author_id = issue.id, parent.id, author.id
        headers = auth_headers(author)
    result = {}

    def delete_parent():
        with TestClient(application) as client:
            result["response"] = client.delete(reply_url(parent_id), headers=headers)

    with Session(test_engine) as writer:
        # What create_reply does for a child, held open while the deletion starts.
        writer.execute(select(IssueReply).where(IssueReply.id == parent_id).with_for_update())
        child = IssueReply(issue_id=issue_id, author_id=author_id, parent_id=parent_id, body="Hi")
        writer.add(child)
        writer.flush()
        child_id = child.id
        deleter = threading.Thread(target=delete_parent)
        deleter.start()
        time.sleep(0.5)
        assert deleter.is_alive(), "The deletion did not wait for the parent's lock."
        writer.commit()
    deleter.join(timeout=15)

    assert result["response"].status_code == 204, result["response"].text
    with Session(test_engine) as db:
        kept = db.get(IssueReply, parent_id)
        assert kept is not None and kept.deleted_at is not None and kept.body is None
        assert db.get(IssueReply, child_id) is not None
