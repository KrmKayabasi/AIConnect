"""Saved items: idempotent saves, private newest-first lists, visibility and cascades."""

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, select

from app.modules.account.models import User
from app.modules.article.models import Article, ArticleStatus
from app.modules.community.models import CommunityStatus
from app.modules.issue.models import Issue
from app.modules.post.models import Post
from app.modules.saved.models import SavedItem
from tests.factories import make_article, make_community, make_issue, make_post, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres
URL = "/api/v1/users/me/saved-items"


def _listed(client, headers) -> list[tuple[str, str]]:
    items = client.get(URL, headers=headers).json()["items"]
    return [(item["kind"], item["id"]) for item in items]


def test_save_list_and_remove_every_kind(client, session, make_member, auth_headers):
    author, reader, other = make_member(), make_member(), make_member()
    headers = auth_headers(reader)
    items = [
        ("post", str(make_post(session, author).id)),
        ("article", str(make_article(session, author).id)),
        ("issue", str(make_issue(session, author).id)),
    ]
    for kind, item_id in items:
        first = client.put(f"{URL}/{kind}/{item_id}", headers=headers)
        again = client.put(f"{URL}/{kind}/{item_id}", headers=headers)
        assert (first.status_code, again.status_code) == (201, 200)
        assert first.json() == again.json()
        assert (first.json()["kind"], first.json()["id"]) == (kind, item_id)

    assert _listed(client, headers) == items[::-1]
    assert _listed(client, auth_headers(other)) == []

    # Somebody else removing the same item leaves this list alone.
    assert (
        client.delete(f"{URL}/post/{items[0][1]}", headers=auth_headers(other)).status_code == 204
    )
    assert len(_listed(client, headers)) == 3

    for _ in range(2):
        assert client.delete(f"{URL}/article/{items[1][1]}", headers=headers).status_code == 204
    assert _listed(client, headers) == [items[2], items[0]]


def test_list_pages_with_a_cursor_of_the_callers_own_list(
    client, session, make_member, auth_headers
):
    author, reader, other = make_member(), make_member(), make_member()
    headers = auth_headers(reader)
    ids = [str(make_post(session, author).id) for _ in range(5)]
    for item_id in ids:
        client.put(f"{URL}/post/{item_id}", headers=headers)

    seen, cursor = [], None
    for expected in (2, 2, 1):
        params = {"limit": 2, **({"cursor": cursor} if cursor else {})}
        page = client.get(URL, headers=headers, params=params).json()
        assert len(page["items"]) == expected
        seen += [item["id"] for item in page["items"]]
        first_cursor = cursor or page["next_cursor"]
        cursor = page["next_cursor"]
    assert seen == ids[::-1] and cursor is None

    foreign = client.get(URL, headers=auth_headers(other), params={"cursor": first_cursor})
    assert foreign.status_code == 422


def test_hidden_or_missing_content_cannot_be_saved_but_can_be_removed(
    client, session, make_member, auth_headers
):
    author, reader = make_member(), make_member()
    headers = auth_headers(reader)
    community = make_community(
        session, name="Saved", status=CommunityStatus.APPROVED, reviewed_at=datetime.now(UTC)
    )
    post = make_post(session, author, community_id=community.id)
    assert client.put(f"{URL}/post/{post.id}", headers=headers).status_code == 201

    community.status = CommunityStatus.ARCHIVED
    community.archived_at = datetime.now(UTC)
    draft = make_article(session, author)
    draft.status, draft.published_at = ArticleStatus.DRAFT, None
    session.flush()
    for path in (
        f"post/{post.id}",
        f"article/{draft.id}",
        f"issue/{uuid.uuid4()}",
        f"article/{post.id}",
    ):
        response = client.put(f"{URL}/{path}", headers=headers)
        assert response.status_code == 404 and response.json()["code"] == "not_found", path

    assert client.delete(f"{URL}/post/{post.id}", headers=headers).status_code == 204
    assert _listed(client, headers) == []


def test_unknown_kind_is_rejected_and_every_route_needs_a_token(client, make_member, auth_headers):
    path = f"{URL}/comment/{uuid.uuid4()}"
    assert client.put(path, headers=auth_headers(make_member())).status_code == 422
    path = f"{URL}/post/{uuid.uuid4()}"
    assert client.get(URL).status_code == 401
    assert client.put(path).status_code == 401
    assert client.delete(path).status_code == 401


@pytest.mark.parametrize("target", ["content", "user"])
def test_rows_go_with_their_content_and_their_user(session, make_member, target):
    author, reader = make_member(), make_member()
    post, article, issue = (
        make_post(session, author),
        make_article(session, author),
        make_issue(session, author),
    )
    session.add_all(
        [
            SavedItem(user_id=reader.id, post_id=post.id),
            SavedItem(user_id=reader.id, article_id=article.id),
            SavedItem(user_id=reader.id, issue_id=issue.id),
        ]
    )
    session.flush()
    if target == "user":
        session.execute(delete(User).where(User.id == reader.id))
    else:
        for model, row in ((Post, post), (Article, article), (Issue, issue)):
            session.execute(delete(model).where(model.id == row.id))
    assert session.scalar(select(func.count()).select_from(SavedItem)) == 0


def test_a_row_points_at_exactly_one_item(session, make_member):
    user = make_member()
    post, issue = make_post(session, user), make_issue(session, user)
    for fields in ({}, {"post_id": post.id, "issue_id": issue.id}):
        with violates(session, "ck_saved_items_one_item"):
            session.add(SavedItem(user_id=user.id, **fields))
            session.flush()
