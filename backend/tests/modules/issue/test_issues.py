"""HTTP contracts for issues, solutions and acceptance (WBS-7.1, FR-30 – FR-37, FR-39, FR-40)."""

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.redis import get_redis
from app.main import create_app
from app.modules.account.models import Role, User
from app.modules.issue import repository
from app.modules.issue.models import Issue, IssueReply, IssueSolution, IssueStatus, IssueTag
from tests.factories import make_issue, make_solution, make_tag, make_user, seed_roles
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
ISSUES = BASE + "/issues"


def issue_url(issue_id) -> str:
    return f"{ISSUES}/{issue_id}"


def solution_url(solution_id) -> str:
    return f"{BASE}/issue-solutions/{solution_id}"


@pytest.fixture
def opening(session):
    return {
        "title": "  Why does\r\nrecall drop? ",
        "body_md": "## Context\n\nRecall drops on **long** queries.\r\n",
        "tag_ids": [str(make_tag(session).id)],
    }


def open_issue(client, headers, data) -> dict:
    response = client.post(ISSUES, headers=headers, json=data)
    assert response.status_code == 201, response.text
    return response.json()


def propose(client, headers, issue_id, body="Use a reranker.") -> dict:
    response = client.post(
        f"{issue_url(issue_id)}/solutions", headers=headers, json={"body_md": body}
    )
    assert response.status_code == 201, response.text
    return response.json()


def accept(client, headers, issue_id, solution_id):
    return client.put(
        f"{issue_url(issue_id)}/accepted-solution",
        headers=headers,
        json={"solution_id": str(solution_id)},
    )


def set_status(client, headers, issue_id, status):
    return client.put(f"{issue_url(issue_id)}/status", headers=headers, json={"status": status})


def test_open_read_edit_and_delete_an_issue(client, session, make_member, auth_headers, opening):
    author, other = make_member(), make_member()
    headers = auth_headers(author)
    created = open_issue(client, headers, opening)
    url = issue_url(created["id"])
    assert created["title"] == "Why does recall drop?"
    assert created["body_md"] == "## Context\n\nRecall drops on **long** queries."
    assert created["status"] == "open"
    assert created["closed_at"] is None and created["edited_at"] is None
    assert [tag["id"] for tag in created["tags"]] == opening["tag_ids"]
    assert created["author"]["id"] == str(author.id) and "email" not in created["author"]
    assert created["reply_count"] == created["solution_count"] == 0
    assert created["accepted_solution"] is None
    assert client.get(url, headers=auth_headers(other)).json() == created

    # Resubmitting the same values is not an edit; tag order does not matter.
    assert client.patch(url, headers=headers, json=opening).json()["edited_at"] is None
    second = str(make_tag(session).id)
    tags = [*opening["tag_ids"], second]
    edited = client.patch(url, headers=headers, json={"tag_ids": tags}).json()
    stamp = edited["edited_at"]
    assert stamp and {tag["id"] for tag in edited["tags"]} == set(tags)
    assert (
        client.patch(url, headers=headers, json={"tag_ids": tags[::-1]}).json()["edited_at"]
        == stamp
    )
    for patch in ({"title": "Edited"}, {"body_md": "*New* body"}):
        response = client.patch(url, headers=headers, json=patch)
        assert response.status_code == 200 and response.json()["edited_at"] > stamp
        stamp = response.json()["edited_at"]

    solution = make_solution(session, session.get(Issue, uuid.UUID(created["id"])), other)
    session.add(IssueReply(issue_id=solution.issue_id, author_id=other.id, body="Same here"))
    session.flush()
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(url, headers=headers).status_code == 404
    assert session.scalar(select(func.count()).select_from(IssueSolution)) == 0
    assert session.scalar(select(func.count()).select_from(IssueReply)) == 0
    assert session.scalar(select(func.count()).select_from(IssueTag)) == 0
    for path in (ISSUES, f"{BASE}/users/{author.id}/issues"):
        assert client.get(path, headers=headers).json()["items"] == []


def test_invalid_issues_are_field_errors_and_leave_no_row(
    client, session, make_member, auth_headers, opening
):
    headers = auth_headers(make_member())
    settings = get_settings()
    invalid = [(field, {k: v for k, v in opening.items() if k != field}) for field in opening]
    for field, value in [
        ("title", "\n\t "),
        ("title", "a" * (settings.ISSUE_TITLE_MAX_LENGTH + 1)),
        ("body_md", " \r\n"),
        ("body_md", "x" * (settings.ISSUE_BODY_MAX_LENGTH + 1)),
        ("tag_ids", []),
        ("tag_ids", [str(uuid.uuid4())]),
        ("tag_ids", opening["tag_ids"] * 2),
        ("tag_ids", [str(make_tag(session).id) for _ in range(settings.ISSUE_MAX_TAGS + 1)]),
    ]:
        invalid.append((field, {**opening, field: value}))
    invalid.append(("status", {**opening, "status": "closed"}))
    for field, payload in invalid:
        response = client.post(ISSUES, headers=headers, json=payload)
        assert response.status_code == 422, (field, response.text)
        assert field in {error["field"] for error in response.json()["errors"]}, field
    assert session.scalar(select(Issue.id)) is None


def test_edit_rejects_empty_and_null_patches(client, session, make_member, auth_headers):
    author = make_member()
    url = issue_url(make_issue(session, author).id)
    headers = auth_headers(author)
    for payload in ({}, {"title": None}, {"tag_ids": []}, {"body_md": "  "}):
        assert client.patch(url, headers=headers, json=payload).status_code == 422, payload


def test_list_filters_newest_first_without_duplicates_or_gaps(
    client, session, make_member, auth_headers
):
    author, other = make_member(), make_member()
    headers = auth_headers(author)
    tags = [make_tag(session) for _ in range(2)]
    instant = datetime(2026, 11, 1, tzinfo=UTC)
    issues = []
    for index, (tag, closed) in enumerate(
        [(0, False), (1, True), (0, True), (1, False), (0, False)]
    ):
        issue = make_issue(
            session,
            other if index == 2 else author,
            # Two issues share a timestamp, so the ID tie-breaker decides their order.
            created_at=instant + timedelta(hours=min(index, 3)),
        )
        if closed:
            issue.status, issue.closed_at = IssueStatus.CLOSED, instant
        session.add(IssueTag(issue_id=issue.id, tag_id=tags[tag].id))
        issues.append(issue)
    session.flush()
    newest = sorted(issues, key=lambda row: (row.created_at, row.id), reverse=True)

    def collect(path, params):
        seen, query = [], dict(params, limit=2)
        while True:
            response = client.get(path, headers=headers, params=query)
            assert response.status_code == 200, response.text
            page = response.json()
            seen.extend(item["id"] for item in page["items"])
            if not page["next_cursor"]:
                return seen
            query["cursor"] = page["next_cursor"]

    def expect(predicate):
        return [str(row.id) for row in newest if predicate(row)]

    assert collect(ISSUES, {}) == expect(lambda row: True)
    assert collect(ISSUES, {"status": "open"}) == expect(lambda row: row.status == "open")
    assert collect(ISSUES, {"status": "closed"}) == expect(lambda row: row.status == "closed")
    for tag in tags:
        linked = {
            link.issue_id for link in session.scalars(select(IssueTag)) if link.tag_id == tag.id
        }
        assert collect(ISSUES, {"tag_id": str(tag.id)}) == expect(
            lambda row, linked=linked: row.id in linked
        )
        assert collect(ISSUES, {"tag_id": str(tag.id), "status": "closed"}) == expect(
            lambda row, linked=linked: row.id in linked and row.status == "closed"
        )
    profile = f"{BASE}/users/{author.id}/issues"
    assert collect(profile, {}) == expect(lambda row: row.author_id == author.id)

    first = client.get(ISSUES, headers=headers, params={"limit": 1}).json()
    assert set(first["items"][0]) == {
        "id", "author", "title", "tags", "status", "created_at", "edited_at", "closed_at",
        "reply_count", "solution_count",
    }  # fmt: skip
    for path, params in ((ISSUES, {"status": "open"}), (profile, {})):
        response = client.get(
            path, headers=headers, params={**params, "cursor": first["next_cursor"]}
        )
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "cursor"
    assert client.get(f"{BASE}/users/{uuid.uuid4()}/issues", headers=headers).status_code == 404
    assert client.get(ISSUES, headers=headers, params={"status": "solved"}).status_code == 422


def test_counts_include_live_replies_and_all_solutions(client, session, make_member, auth_headers):
    author = make_member()
    issue = make_issue(session, author)
    parent = IssueReply(issue_id=issue.id, author_id=author.id, body="Parent")
    session.add(parent)
    session.flush()
    session.add_all(
        [
            IssueReply(issue_id=issue.id, author_id=author.id, parent_id=parent.id, body="Child"),
            IssueReply(issue_id=issue.id, deleted_at=datetime.now(UTC)),
        ]
    )
    make_solution(session, issue, author)
    make_solution(session, issue, make_member())
    session.flush()
    headers = auth_headers(author)
    detail = client.get(issue_url(issue.id), headers=headers).json()
    (summary,) = client.get(ISSUES, headers=headers).json()["items"]
    for item in (detail, summary):
        assert (item["reply_count"], item["solution_count"]) == (2, 2)


def test_solutions_list_edit_and_delete(client, session, make_member, auth_headers):
    author, helper = make_member(), make_member()
    issue = make_issue(session, author)
    helper_headers = auth_headers(helper)
    ids = [propose(client, helper_headers, issue.id, f"Idea {n}")["id"] for n in range(3)]
    created = client.get(f"{issue_url(issue.id)}/solutions", headers=helper_headers).json()
    assert [item["id"] for item in created["items"]] == ids[::-1]
    first = created["items"][-1]
    assert first["issue_id"] == str(issue.id) and first["author"]["id"] == str(helper.id)
    assert first["is_accepted"] is False and first["edited_at"] is None

    pages, query = [], {"limit": 2}
    while True:
        page = client.get(f"{issue_url(issue.id)}/solutions", headers=helper_headers, params=query)
        pages.extend(item["id"] for item in page.json()["items"])
        if not page.json()["next_cursor"]:
            break
        query["cursor"] = page.json()["next_cursor"]
    assert pages == ids[::-1]

    url = solution_url(ids[0])
    unchanged = client.patch(url, headers=helper_headers, json={"body_md": "Idea 0"})
    assert unchanged.status_code == 200 and unchanged.json()["edited_at"] is None
    edited = client.patch(url, headers=helper_headers, json={"body_md": " Idea\r\nzero "})
    assert edited.json()["body_md"] == "Idea\nzero" and edited.json()["edited_at"]
    too_long = "x" * (get_settings().ISSUE_SOLUTION_MAX_LENGTH + 1)
    for body in ("  ", too_long):
        response = client.patch(url, headers=helper_headers, json={"body_md": body})
        assert response.status_code == 422 and response.json()["errors"][0]["field"] == "body_md"
    # The issue author has no right over another member's solution.
    assert client.delete(url, headers=auth_headers(author)).status_code == 403
    assert client.delete(url, headers=helper_headers).status_code == 204
    assert client.delete(url, headers=helper_headers).status_code == 404
    assert client.get(issue_url(issue.id), headers=helper_headers).json()["solution_count"] == 2
    missing = issue_url(uuid.uuid4())
    assert client.get(f"{missing}/solutions", headers=helper_headers).status_code == 404
    assert (
        client.post(
            f"{missing}/solutions", headers=helper_headers, json={"body_md": "x"}
        ).status_code
        == 404
    )


def test_acceptance_replaces_repeats_and_clears(client, session, make_member, auth_headers):
    author, helper = make_member(), make_member()
    headers, helper_headers = auth_headers(author), auth_headers(helper)
    issue = make_issue(session, author)
    first, second = (propose(client, helper_headers, issue.id)["id"] for _ in range(2))
    elsewhere = make_solution(session, make_issue(session, author), helper)

    response = accept(client, headers, issue.id, first)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["issue_id"] == str(issue.id)
    assert body["accepted_solution"]["id"] == first and body["accepted_solution"]["is_accepted"]
    accepted_at = body["accepted_solution"]["accepted_at"]
    repeat = accept(client, headers, issue.id, first)
    assert repeat.status_code == 200 and repeat.json() == body
    assert accepted_at == repeat.json()["accepted_solution"]["accepted_at"]

    replaced = accept(client, headers, issue.id, second)
    assert replaced.status_code == 200 and replaced.json()["accepted_solution"]["id"] == second
    accepted = session.scalars(
        select(IssueSolution.id).where(
            IssueSolution.issue_id == issue.id, IssueSolution.is_accepted
        )
    ).all()
    assert [str(row) for row in accepted] == [second]
    listed = client.get(f"{issue_url(issue.id)}/solutions", headers=headers).json()["items"]
    assert {item["id"]: item["is_accepted"] for item in listed} == {first: False, second: True}
    detail = client.get(issue_url(issue.id), headers=helper_headers).json()
    assert detail["accepted_solution"]["id"] == second and detail["edited_at"] is None

    for solution_id in (elsewhere.id, uuid.uuid4()):
        wrong = accept(client, headers, issue.id, solution_id)
        assert wrong.status_code == 422 and wrong.json()["errors"][0]["field"] == "solution_id"
    assert accept(client, helper_headers, issue.id, second).status_code == 403
    assert accept(client, headers, uuid.uuid4(), second).status_code == 404

    url = f"{issue_url(issue.id)}/accepted-solution"
    assert client.delete(url, headers=helper_headers).status_code == 403
    for _ in range(2):
        cleared = client.delete(url, headers=headers)
        assert cleared.status_code == 200
        assert cleared.json() == {"issue_id": str(issue.id), "accepted_solution": None}
    kept = client.get(f"{issue_url(issue.id)}/solutions", headers=headers).json()["items"]
    assert len(kept) == 2 and not any(item["is_accepted"] for item in kept)
    assert all(item["accepted_at"] is None for item in kept)
    assert accept(client, headers, issue.id, first).status_code == 201


def test_close_reopen_and_closed_issue_rules(client, session, make_member, auth_headers, opening):
    author, helper = make_member(), make_member()
    headers, helper_headers = auth_headers(author), auth_headers(helper)
    created = open_issue(client, headers, opening)
    issue_id = created["id"]
    kept, other = (propose(client, helper_headers, issue_id)["id"] for _ in range(2))
    own = propose(client, headers, issue_id)["id"]
    assert accept(client, headers, issue_id, kept).status_code == 201

    assert set_status(client, helper_headers, issue_id, "closed").status_code == 403
    closed = set_status(client, headers, issue_id, "closed")
    assert closed.status_code == 200, closed.text
    closed = closed.json()
    assert closed["status"] == "closed" and closed["closed_at"]
    assert closed["accepted_solution"]["id"] == kept and closed["edited_at"] is None
    repeat = set_status(client, headers, issue_id, "closed").json()
    assert repeat["closed_at"] == closed["closed_at"]

    url = issue_url(issue_id)
    for response in (
        client.patch(url, headers=headers, json={"title": "Edited"}),
        client.post(f"{url}/solutions", headers=helper_headers, json={"body_md": "Late"}),
        client.patch(solution_url(other), headers=helper_headers, json={"body_md": "Edited"}),
        accept(client, headers, issue_id, other),
        client.delete(f"{url}/accepted-solution", headers=headers),
    ):
        assert response.status_code == 409, response.text
        assert response.json()["code"] == "conflict"
    # Ownership is checked before the closed state: another member gets 403, not 409.
    assert client.patch(url, headers=helper_headers, json={"title": "x"}).status_code == 403
    assert (
        client.patch(solution_url(own), headers=helper_headers, json={"body_md": "x"}).status_code
        == 403
    )
    assert client.delete(solution_url(other), headers=helper_headers).status_code == 204

    reopened = set_status(client, headers, issue_id, "open").json()
    assert reopened["status"] == "open" and reopened["closed_at"] is None
    assert reopened["accepted_solution"]["id"] == kept
    assert reopened["edited_at"] is None and reopened["solution_count"] == 2

    # Deleting the accepted solution on a closed issue leaves none accepted (FR-39).
    set_status(client, headers, issue_id, "closed")
    assert client.delete(solution_url(kept), headers=helper_headers).status_code == 204
    after = client.get(url, headers=headers).json()
    assert after["accepted_solution"] is None and after["solution_count"] == 1
    assert client.delete(url, headers=headers).status_code == 204
    assert session.scalar(select(func.count()).select_from(IssueSolution)) == 0
    assert set_status(client, headers, uuid.uuid4(), "open").status_code == 404
    assert set_status(client, headers, issue_id, "open").status_code == 404


def test_platform_admin_has_no_rights_on_member_issues(
    client, session, make_member, make_admin, auth_headers
):
    author = make_member()
    issue = make_issue(session, author)
    solution = make_solution(session, issue, author)
    admin = auth_headers(make_admin())
    url = issue_url(issue.id)
    for response in (
        client.patch(url, headers=admin, json={"title": "Admin"}),
        client.delete(url, headers=admin),
        set_status(client, admin, issue.id, "closed"),
        accept(client, admin, issue.id, solution.id),
        client.delete(f"{url}/accepted-solution", headers=admin),
        client.patch(solution_url(solution.id), headers=admin, json={"body_md": "Admin"}),
        client.delete(solution_url(solution.id), headers=admin),
    ):
        assert response.status_code == 403, response.text


def test_shared_inputs_round_trip_as_json(
    client, make_member, auth_headers, opening, shared_text_inputs
):
    headers = auth_headers(make_member())
    for source in shared_text_inputs:
        if not source.strip():
            continue
        created = open_issue(client, headers, {**opening, "body_md": source})
        solution = propose(client, headers, created["id"], source)
        read = client.get(issue_url(created["id"]), headers=headers)
        assert read.headers["content-type"].startswith("application/json")
        assert read.json()["body_md"] == source.strip()
        assert solution["body_md"] == source.strip()


@pytest.fixture
def committed(test_engine, test_redis):
    """An app whose requests use their own sessions and transactions, and committed rows.

    Each request session waits at most 5 s for a row lock, so a wrong lock fails
    the request instead of hanging the test.
    """
    rows: dict[str, list] = {"issues": [], "users": []}
    created_roles = False
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                db.commit()
                created_roles = True
        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                db.execute(text("SET LOCAL lock_timeout = '5s'"))
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis
        yield application, rows
    finally:
        with Session(test_engine) as db:
            db.execute(delete(Issue).where(Issue.id.in_(rows["issues"])))
            db.execute(delete(User).where(User.id.in_(rows["users"])))
            if created_roles:
                db.execute(delete(Role))
            db.commit()


def seed_issue(test_engine, rows, auth_headers, solutions: int):
    """Commit an issue with `solutions` proposals by another member; return its author's headers."""
    with Session(test_engine) as db:
        author, helper = make_user(db), make_user(db)
        issue = make_issue(db, author)
        solution_ids = [make_solution(db, issue, helper).id for _ in range(solutions)]
        db.commit()
        rows["users"] += [author.id, helper.id]
        rows["issues"].append(issue.id)
        return auth_headers(author), issue.id, solution_ids


def test_parallel_acceptances_leave_exactly_one_accepted(
    committed, test_engine, auth_headers, monkeypatch
):
    """The issue row lock serializes two acceptances that start together."""
    application, rows = committed
    headers, issue_id, solutions = seed_issue(test_engine, rows, auth_headers, 2)
    barrier = threading.Barrier(2)
    original = repository.find_issue

    def simultaneous(db, issue_id, *, lock=None):
        if lock == "update":
            barrier.wait(timeout=15)
        return original(db, issue_id, lock=lock)

    monkeypatch.setattr(repository, "find_issue", simultaneous)

    def accept_one(solution_id):
        with TestClient(application) as client:
            return accept(client, headers, issue_id, solution_id)

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(accept_one, solutions))
    assert sorted(response.status_code for response in responses) == [200, 201]
    with Session(test_engine) as db:
        accepted = db.scalars(
            select(IssueSolution.id).where(
                IssueSolution.issue_id == issue_id, IssueSolution.is_accepted
            )
        ).all()
    assert len(accepted) == 1
    # The request that ran second replaced the first one's acceptance.
    last = next(r for r in responses if r.status_code == 200)
    assert last.json()["accepted_solution"]["id"] == str(accepted[0])


def test_accepting_another_issues_solution_does_not_lock_it(committed, test_engine, auth_headers):
    """Only the target issue's solutions are locked, so a held lock elsewhere never blocks."""
    application, rows = committed
    headers, issue_id, _ = seed_issue(test_engine, rows, auth_headers, 0)
    _, _, (foreign,) = seed_issue(test_engine, rows, auth_headers, 1)
    with Session(test_engine) as holder:
        holder.execute(
            select(IssueSolution.id).where(IssueSolution.id == foreign).with_for_update()
        )
        with TestClient(application) as client:
            response = accept(client, headers, issue_id, foreign)
        holder.rollback()
    assert response.status_code == 422, response.text
    assert response.json()["errors"][0]["field"] == "solution_id"
