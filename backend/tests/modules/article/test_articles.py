"""HTTP contracts for publication, editing, taxonomy and shared text handling."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.modules.account.models import UserInterest
from app.modules.article.models import Article, ArticleTag
from app.modules.issue.models import IssueTag
from tests.factories import make_issue, make_tag, make_topic
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
ARTICLES = BASE + "/articles"


@pytest.fixture
def publication(session):
    return {
        "title": "  A\r\nTitle ",
        "body_md": "## Section\n\nA **plain** excerpt.",
        "topic_id": str(make_topic(session).id),
        "tag_ids": [str(make_tag(session).id)],
    }


def publish(client, headers, data):
    response = client.post(ARTICLES, headers=headers, json=data)
    assert response.status_code == 201, response.text
    return response.json()


def test_first_body_image_is_the_cover_in_lists(client, make_member, auth_headers, publication):
    author = make_member()
    headers = auth_headers(author)
    created = publish(client, headers, publication)
    article = ARTICLES + "/" + created["id"]
    lists = (ARTICLES, f"{BASE}/users/{author.id}/articles")
    for body, cover in (
        ("Intro\n\n![Chart](https://x.test/a.png)", "https://x.test/a.png"),
        ("Intro without a picture", None),
    ):
        assert client.patch(article, headers=headers, json={"body_md": body}).status_code == 200
        for path in lists:
            (item,) = client.get(path, headers=headers).json()["items"]
            assert item["cover_image_url"] == cover


def test_publication_edit_delete_and_author_list(
    client, session, make_member, auth_headers, publication
):
    author = make_member()
    headers = auth_headers(author)
    other = make_member()
    created = publish(client, headers, publication)
    article = ARTICLES + "/" + created["id"]
    profile = f"{BASE}/users/{author.id}/articles"
    assert created["title"] == "A Title"
    assert created["author"]["id"] == str(author.id)
    assert "email" not in created["author"]
    assert created["topic"]["id"] == publication["topic_id"]
    assert [t["id"] for t in created["tags"]] == publication["tag_ids"]
    assert created["status"] == "published" and created["published_at"]
    assert created["edited_at"] is None
    assert client.get(article, headers=auth_headers(other)).json() == created
    assert client.patch(article, headers=headers, json=publication).json()["edited_at"] is None
    tags = publication["tag_ids"] + [str(make_tag(session).id)]
    updated = client.patch(article, headers=headers, json={"tag_ids": tags}).json()
    timestamp = updated["edited_at"]
    assert timestamp and updated["published_at"] == created["published_at"]
    assert (
        client.patch(article, headers=headers, json={"tag_ids": tags[::-1]}).json()["edited_at"]
        == timestamp
    )
    for patch in (
        {"topic_id": str(make_topic(session).id)},
        {"title": "Edited"},
        {"body_md": "*New* body"},
    ):
        response = client.patch(article, headers=headers, json=patch)
        assert response.status_code == 200 and response.json()["edited_at"] > timestamp
        timestamp = response.json()["edited_at"]
    for path in (ARTICLES, profile):
        (item,) = client.get(path, headers=headers).json()["items"]
        assert (
            item["id"] == created["id"] and item["excerpt"] == "New body" and "body_md" not in item
        )
    assert client.delete(article, headers=headers).status_code == 204
    assert client.get(article, headers=headers).status_code == 404
    assert client.delete(article, headers=auth_headers(other)).status_code == 404
    for path in (ARTICLES, profile):
        assert client.get(path, headers=headers).json()["items"] == []
    assert client.get(f"{BASE}/users/{uuid.uuid4()}/articles", headers=headers).status_code == 404


def test_invalid_publications_are_field_errors_and_leave_no_row(
    client, session, make_member, auth_headers, publication
):
    headers = auth_headers(make_member())
    invalid = [
        (field, {k: v for k, v in publication.items() if k != field}) for field in publication
    ]
    for field, value in [
        ("title", "\n\t"),
        ("title", "a" * (get_settings().ARTICLE_TITLE_MAX_LENGTH + 1)),
        ("body_md", " \r\n"),
        ("body_md", "x" * (get_settings().ARTICLE_BODY_MAX_LENGTH + 1)),
        ("topic_id", str(uuid.uuid4())),
        ("tag_ids", [str(uuid.uuid4())]),
        ("tag_ids", []),
        ("tag_ids", publication["tag_ids"] * 2),
        ("tag_ids", [str(uuid.uuid4()) for _ in range(6)]),
    ]:
        invalid.append((field, {**publication, field: value}))
    for field, payload in invalid:
        response = client.post(ARTICLES, headers=headers, json=payload)
        assert response.status_code == 422, response.text
        assert field in {e["field"] for e in response.json()["errors"]}
    assert session.scalar(select(Article.id)) is None


def test_filter_intersection_scoped_cursor_and_draft_visibility(
    client, session, make_member, auth_headers
):
    author, other = make_member(), make_member()
    headers = auth_headers(author)
    topics = [make_topic(session).id for _ in range(2)]
    tags = [make_tag(session).id for _ in range(2)]
    ids = []
    instant = datetime(2026, 11, 1, tzinfo=UTC)
    for topic, tag in ((0, 0), (1, 0), (0, 1), (0, 0)):
        item = publish(
            client,
            headers,
            dict(
                title="Title", body_md="Body", topic_id=str(topics[topic]), tag_ids=[str(tags[tag])]
            ),
        )
        ids.append(item["id"])
        session.get(Article, uuid.UUID(item["id"])).published_at = instant + timedelta(
            days=(len(ids) == 4)
        )
    draft = Article(author_id=author.id, title="Draft", body_md="Draft")
    session.add(draft)
    session.flush()
    assert client.get(f"{ARTICLES}/{draft.id}", headers=headers).status_code == 200
    assert client.get(f"{ARTICLES}/{draft.id}", headers=auth_headers(other)).status_code == 404
    for params, indices in [
        ({}, [0, 1, 2, 3]),
        ({"topic_id": str(topics[0])}, [0, 2, 3]),
        ({"tag_id": str(tags[0])}, [0, 1, 3]),
        ({"topic_id": str(topics[0]), "tag_id": str(tags[0])}, [0, 3]),
    ]:
        seen = []
        query = dict(params, limit=1)
        while True:
            response = client.get(ARTICLES, headers=headers, params=query)
            assert response.status_code == 200, response.text
            page = response.json()
            seen.extend(row["id"] for row in page["items"])
            if not page["next_cursor"]:
                break
            query["cursor"] = page["next_cursor"]
            assert len(seen) < len(ids) + 1
            assert (
                client.get(
                    f"{BASE}/users/{author.id}/articles",
                    headers=headers,
                    params={"cursor": query["cursor"]},
                ).status_code
                == 422
            )
        assert seen == [
            ids[i] for i in sorted(indices, key=lambda i: (i == 3, ids[i]), reverse=True)
        ]


def test_shared_inputs_round_trip_as_json_in_articles_and_posts(
    client, make_member, auth_headers, publication, shared_text_inputs
):
    headers = auth_headers(make_member())
    cases = (*shared_text_inputs, "~~~python\nitems: Box<dyn Error>\n~~~")
    for source in cases:
        created = publish(client, headers, {**publication, "body_md": source})
        post = client.post(f"{BASE}/posts", headers=headers, json={"body": source})
        assert post.status_code == 201, post.text
        for path, field in (
            (f"{BASE}/posts/{post.json()['id']}", "body"),
            (f"{ARTICLES}/{created['id']}", "body_md"),
        ):
            read = client.get(path, headers=headers)
            assert read.headers["content-type"].startswith("application/json")
            assert read.json()[field] == source
    summaries = client.get(ARTICLES, headers=headers, params={"limit": 50}).json()["items"]
    assert len(summaries) == len(cases)
    for row in summaries:
        for tag in ("<script>", "<img ", "<svg", "<iframe", "<!--", "<span>", "<b>"):
            assert tag not in row["excerpt"].lower()
    publish(
        client,
        headers,
        {**publication, "body_md": "Read **this** <i>label</i>.\n\n<!-- hidden -->"},
    )
    assert (
        client.get(ARTICLES, headers=headers, params={"limit": 1}).json()["items"][0]["excerpt"]
        == "Read this label."
    )


@pytest.mark.parametrize("kind", ["topics", "tags"])
def test_taxonomy_normalization_slug_and_conflicts(client, make_admin, auth_headers, kind):
    headers = auth_headers(make_admin())
    url = f"{BASE}/{kind}"
    first = client.post(url, headers=headers, json={"name": "  ML\r\nSystems "})
    assert first.status_code == 201, first.text
    entry = first.json()
    assert entry["name"] == "ML Systems" and entry["slug"] == "ml-systems"
    item = url + "/" + entry["id"]
    for name, expected in (("ml SYSTEMS", 409), ("ML-Systems", 201), ("   ", 422)):
        assert client.post(url, headers=headers, json={"name": name}).status_code == expected
    assert client.patch(item, headers=headers, json={"name": "ml-systems"}).status_code == 409
    renamed = client.patch(item, headers=headers, json={"name": "Alpha"})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Alpha"
    assert [r["name"] for r in client.get(url, headers=headers).json()["items"]] == [
        "Alpha",
        "ML-Systems",
    ]
    assert client.delete(item, headers=headers).status_code == 204
    assert client.delete(item, headers=headers).status_code == 404


def test_in_use_conflict_counts_and_preserves_assignments(
    client, session, make_member, make_admin, auth_headers, publication
):
    member = make_member()
    admin_headers = auth_headers(make_admin())
    created = publish(client, auth_headers(member), publication)
    tag = uuid.UUID(publication["tag_ids"][0])
    issue = make_issue(session, member)
    session.add_all(
        [UserInterest(user_id=member.id, tag_id=tag), IssueTag(issue_id=issue.id, tag_id=tag)]
    )
    session.flush()
    topic = client.delete(f"{BASE}/topics/{publication['topic_id']}", headers=admin_headers)
    assert topic.status_code == 409 and "articles: 1" in topic.json()["detail"]
    blocked = client.delete(f"{BASE}/tags/{tag}", headers=admin_headers)
    assert blocked.status_code == 409
    assert blocked.json()["errors"][0]["field"] == "tag_id"
    for count in ("articles: 1", "issues: 1", "profiles: 1"):
        assert count in blocked.json()["detail"]
    assert session.get(ArticleTag, (uuid.UUID(created["id"]), tag))
    assert session.get(UserInterest, (member.id, tag))
    assert session.get(IssueTag, (issue.id, tag))
