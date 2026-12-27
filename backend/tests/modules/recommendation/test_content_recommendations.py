"""FR-54 & FR-56 "Suggested for you" content recommendations: tags, fallback, cursor, and safety."""

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.errors import AppException
from app.modules.account import repository as account_repository
from app.modules.account.models import UserInterest
from app.modules.article import repository as article_repository
from app.modules.article.models import Article, ArticleStatus, ArticleTag
from app.modules.issue import repository as issue_repository
from app.modules.issue.models import Issue, IssueReply, IssueSolution, IssueStatus, IssueTag
from app.modules.recommendation import service as recommendation_service
from scripts.seed import seed_tags, seed_topics
from tests.factories import make_tag, make_topic
from tests.postgres import requires_postgres

pytestmark = requires_postgres
BASE = "/api/v1"
ENDPOINT = f"{BASE}/recommendations/content"
DEFAULT_PASSWORD = "Test_password_123"


def _add_interests(session: Session, user, tags) -> None:
    session.add_all([UserInterest(user_id=user.id, tag_id=tag.id) for tag in tags])
    session.flush()


def _create_article(
    session: Session,
    author,
    *,
    topic,
    tags,
    title: str = "Article Title",
    body_md: str = "## Heading\n\nDetailed **markdown** excerpt for readers.",
    status: ArticleStatus = ArticleStatus.PUBLISHED,
    timestamp: datetime | None = None,
) -> Article:
    ts = timestamp or datetime.now(UTC)
    article = Article(
        author_id=author.id,
        title=title,
        body_md=body_md,
        topic_id=topic.id if status == ArticleStatus.PUBLISHED else (topic.id if topic else None),
        status=status,
        published_at=ts if status == ArticleStatus.PUBLISHED else None,
        created_at=ts,
        updated_at=ts,
    )
    session.add(article)
    session.flush()
    for tag in tags:
        session.add(ArticleTag(article_id=article.id, tag_id=tag.id))
    session.flush()
    return article


def _create_issue(
    session: Session,
    author,
    *,
    tags,
    title: str = "Issue Title",
    body_md: str = "Issue description in Markdown.",
    status: IssueStatus = IssueStatus.OPEN,
    timestamp: datetime | None = None,
) -> Issue:
    ts = timestamp or datetime.now(UTC)
    issue = Issue(
        author_id=author.id,
        title=title,
        body_md=body_md,
        status=status,
        closed_at=ts if status == IssueStatus.CLOSED else None,
        created_at=ts,
        updated_at=ts,
    )
    session.add(issue)
    session.flush()
    for tag in tags:
        session.add(IssueTag(issue_id=issue.id, tag_id=tag.id))
    session.flush()
    return issue


def _create_reply(
    session: Session,
    issue: Issue,
    author,
    *,
    parent: IssueReply | None = None,
    body: str = "Helpful reply.",
    timestamp: datetime | None = None,
) -> IssueReply:
    ts = timestamp or datetime.now(UTC)
    reply = IssueReply(
        issue_id=issue.id,
        author_id=author.id,
        parent_id=parent.id if parent else None,
        body=body,
        created_at=ts,
        updated_at=ts,
    )
    session.add(reply)
    session.flush()
    return reply


def _create_solution(
    session: Session,
    issue: Issue,
    author,
    *,
    body_md: str = "Proposed solution.",
    timestamp: datetime | None = None,
) -> IssueSolution:
    ts = timestamp or datetime.now(UTC)
    solution = IssueSolution(
        issue_id=issue.id,
        author_id=author.id,
        body_md=body_md,
        created_at=ts,
        updated_at=ts,
    )
    session.add(solution)
    session.flush()
    return solution


def test_content_recommendations_fr54_seeded_tags_interactions_and_own_exclusion(
    client, session: Session, make_member, auth_headers
) -> None:
    # Seed starter taxonomy from scripts/seed.py
    seed_topics(session)
    seed_tags(session)
    topic = make_topic(session)
    (
        tag_interest,
        tag_own_art,
        tag_own_iss,
        tag_replied,
        tag_solved,
        tag_unrelated,
    ) = [make_tag(session) for _ in range(6)]

    now = datetime.now(UTC)
    caller = make_member(username="rec_caller")
    author_a = make_member(username="author_a")
    author_b = make_member(username="author_b")

    # 1) Interest tag
    _add_interests(session, caller, [tag_interest])

    # 2) Own published article within 30 days -> contributes tag_own_art, MUST NOT appear itself
    own_article = _create_article(
        session,
        caller,
        topic=topic,
        tags=[tag_own_art, tag_interest],
        title="Caller Own Article",
        timestamp=now - timedelta(days=2),
    )

    # 3) Own issue within 30 days -> contributes tag_own_iss, MUST NOT appear itself
    own_issue = _create_issue(
        session,
        caller,
        tags=[tag_own_iss],
        title="Caller Own Issue",
        timestamp=now - timedelta(days=3),
    )

    # 4) Reply within 30 days on an older issue (opened 60 days ago) -> contributes tag_replied
    older_replied_issue = _create_issue(
        session,
        author_a,
        tags=[tag_replied],
        title="Older Replied Issue",
        timestamp=now - timedelta(days=60),
    )
    _create_reply(session, older_replied_issue, caller, timestamp=now - timedelta(days=5))

    # 5) Proposed solution within 30 days on an issue -> contributes tag_solved
    solved_issue = _create_issue(
        session,
        author_b,
        tags=[tag_solved],
        title="Issue With Caller Solution",
        timestamp=now - timedelta(days=10),
    )
    _create_solution(session, solved_issue, caller, timestamp=now - timedelta(days=4))

    # Candidate items by other authors across each tag signal (including multi-tag & closed issue)
    cand_multi_article = _create_article(
        session,
        author_a,
        topic=topic,
        tags=[tag_interest, tag_replied, tag_solved],
        title="Multi-tag Article",
        timestamp=now - timedelta(hours=1),
    )
    cand_closed_issue = _create_issue(
        session,
        author_b,
        tags=[tag_own_art],
        title="Closed Matching Issue",
        status=IssueStatus.CLOSED,
        timestamp=now - timedelta(hours=2),
    )
    cand_own_iss_tag_article = _create_article(
        session,
        author_b,
        topic=topic,
        tags=[tag_own_iss],
        title="Article Matching Caller Issue Tag",
        timestamp=now - timedelta(hours=3),
    )

    # Non-matching items by other authors -> MUST NOT appear
    _create_article(
        session,
        author_a,
        topic=topic,
        tags=[tag_unrelated],
        title="Unrelated Article",
        timestamp=now - timedelta(minutes=10),
    )
    _create_issue(
        session,
        author_b,
        tags=[tag_unrelated],
        title="Unrelated Issue",
        timestamp=now - timedelta(minutes=5),
    )

    response = client.get(ENDPOINT, headers=auth_headers(caller))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["next_cursor"] is None

    items = payload["items"]
    returned_pairs = [(item["type"], item["id"]) for item in items]
    expected_pairs = [
        ("article", str(cand_multi_article.id)),
        ("issue", str(cand_closed_issue.id)),
        ("article", str(cand_own_iss_tag_article.id)),
        ("issue", str(solved_issue.id)),
        ("issue", str(older_replied_issue.id)),
    ]
    assert returned_pairs == expected_pairs

    member_tag_ids = {
        str(tag_interest.id),
        str(tag_own_art.id),
        str(tag_own_iss.id),
        str(tag_replied.id),
        str(tag_solved.id),
    }
    for item in items:
        assert item["author"]["id"] != str(caller.id)
        item_tag_ids = {t["id"] for t in item["tags"]}
        assert item_tag_ids & member_tag_ids
        if item["type"] == "article":
            assert "excerpt" in item and "body_md" not in item
            assert item["cover_image_url"] is None
            assert item["status"] == "published"
        else:
            assert item["type"] == "issue"
            assert "reply_count" in item and "solution_count" in item
            assert "body_md" not in item

    assert str(own_article.id) not in {item["id"] for item in items}
    assert str(own_issue.id) not in {item["id"] for item in items}


def test_interactions_older_than_30_days_do_not_influence_recommendations(
    client, session: Session, make_member, auth_headers
) -> None:
    topic = make_topic(session)
    (
        tag_old_art,
        tag_old_iss,
        tag_old_reply,
        tag_old_sol,
        tag_recent,
    ) = [make_tag(session) for _ in range(5)]

    now = datetime.now(UTC)
    stale_ts = now - timedelta(days=31)
    recent_ts = now - timedelta(days=29)

    caller = make_member(username="window_caller")
    other = make_member(username="window_other")

    # Stale (> 30 days) interactions across all four interaction channels
    _create_article(session, caller, topic=topic, tags=[tag_old_art], timestamp=stale_ts)
    _create_issue(session, caller, tags=[tag_old_iss], timestamp=stale_ts)

    target_reply_issue = _create_issue(
        session, other, tags=[tag_old_reply], timestamp=now - timedelta(days=40)
    )
    _create_reply(session, target_reply_issue, caller, timestamp=stale_ts)

    target_sol_issue = _create_issue(
        session, other, tags=[tag_old_sol], timestamp=now - timedelta(days=40)
    )
    _create_solution(session, target_sol_issue, caller, timestamp=stale_ts)

    # Candidates matching the stale tags (must NOT be recommended when a recent tag matches)
    _create_article(
        session, other, topic=topic, tags=[tag_old_art], timestamp=now - timedelta(hours=1)
    )
    _create_issue(session, other, tags=[tag_old_iss], timestamp=now - timedelta(hours=2))

    # One fresh interaction at 29 days -> only tag_recent counts
    _create_article(session, caller, topic=topic, tags=[tag_recent], timestamp=recent_ts)
    expected_match = _create_issue(
        session, other, tags=[tag_recent], timestamp=now - timedelta(hours=3)
    )

    res = client.get(ENDPOINT, headers=auth_headers(caller))
    assert res.status_code == 200
    assert [item["id"] for item in res.json()["items"]] == [str(expected_match.id)]

    # Member whose ONLY interactions are > 30 days old has zero active tags -> gets FR-56 fallback
    stale_only_user = make_member(username="stale_only")
    _create_article(session, stale_only_user, topic=topic, tags=[tag_old_art], timestamp=stale_ts)
    res_fallback = client.get(ENDPOINT, headers=auth_headers(stale_only_user))
    assert res_fallback.status_code == 200
    fallback_ids = [item["id"] for item in res_fallback.json()["items"]]
    assert len(fallback_ids) >= 4
    assert all(
        item["author"]["id"] != str(stale_only_user.id) for item in res_fallback.json()["items"]
    )


def test_drafts_and_deleted_items_never_appear_or_contribute_interaction_tags(
    client, session: Session, make_member, auth_headers
) -> None:
    topic = make_topic(session)
    (
        tag_draft_own,
        tag_leaf_reply,
        tag_parent_reply,
        tag_deleted_sol,
        tag_active,
    ) = [make_tag(session) for _ in range(5)]

    now = datetime.now(UTC)
    caller = make_member(username="clean_caller")
    author = make_member(username="clean_author")
    doomed_author = make_member(username="doomed_author")
    child_replier = make_member(username="child_replier")

    _add_interests(session, caller, [tag_active])

    # 1) Caller's own DRAFT article must NOT contribute tag_draft_own
    _create_article(
        session,
        caller,
        topic=topic,
        tags=[tag_draft_own],
        status=ArticleStatus.DRAFT,
        timestamp=now - timedelta(hours=5),
    )
    _create_issue(
        session,
        author,
        tags=[tag_draft_own],
        title="Should Not Match Draft Tag",
        timestamp=now - timedelta(hours=1),
    )

    # 2) Another author's DRAFT article carrying caller's active interest tag must NEVER appear
    draft_candidate = _create_article(
        session,
        author,
        topic=topic,
        tags=[tag_active],
        title="Hidden Draft Candidate",
        status=ArticleStatus.DRAFT,
        timestamp=now - timedelta(minutes=30),
    )

    # 3) Leaf reply deleted via API -> its issue's tag_leaf_reply no longer counts
    leaf_issue = _create_issue(
        session, author, tags=[tag_leaf_reply], timestamp=now - timedelta(days=5)
    )
    leaf_reply = _create_reply(session, leaf_issue, caller, timestamp=now - timedelta(days=1))
    extra_leaf_cand = _create_article(
        session, author, topic=topic, tags=[tag_leaf_reply], timestamp=now - timedelta(hours=2)
    )
    del_leaf = client.delete(f"{BASE}/issue-replies/{leaf_reply.id}", headers=auth_headers(caller))
    assert del_leaf.status_code == 204

    # 4) Parent reply with child deleted -> [deleted] placeholder -> tag_parent_reply excluded
    placeholder_issue = _create_issue(
        session, author, tags=[tag_parent_reply], timestamp=now - timedelta(days=5)
    )
    parent_reply = _create_reply(
        session, placeholder_issue, caller, timestamp=now - timedelta(days=2)
    )
    _create_reply(
        session,
        placeholder_issue,
        child_replier,
        parent=parent_reply,
        timestamp=now - timedelta(days=1),
    )
    extra_placeholder_cand = _create_article(
        session, author, topic=topic, tags=[tag_parent_reply], timestamp=now - timedelta(hours=2)
    )
    del_parent = client.delete(
        f"{BASE}/issue-replies/{parent_reply.id}", headers=auth_headers(caller)
    )
    assert del_parent.status_code == 204

    # 5) Proposed solution deleted via API -> tag_deleted_sol no longer counts
    sol_issue = _create_issue(
        session, author, tags=[tag_deleted_sol], timestamp=now - timedelta(days=5)
    )
    sol = _create_solution(session, sol_issue, caller, timestamp=now - timedelta(days=1))
    extra_sol_cand = _create_article(
        session, author, topic=topic, tags=[tag_deleted_sol], timestamp=now - timedelta(hours=2)
    )
    del_sol = client.delete(f"{BASE}/issue-solutions/{sol.id}", headers=auth_headers(caller))
    assert del_sol.status_code == 204

    # 6) Live & soon-to-be-deleted candidates on tag_active
    surviving_article = _create_article(
        session, author, topic=topic, tags=[tag_active], timestamp=now - timedelta(hours=3)
    )
    deleted_article = _create_article(
        session, author, topic=topic, tags=[tag_active], timestamp=now - timedelta(hours=2)
    )
    deleted_issue = _create_issue(
        session, author, tags=[tag_active], timestamp=now - timedelta(hours=1)
    )
    doomed_author_issue = _create_issue(
        session, doomed_author, tags=[tag_active], timestamp=now - timedelta(minutes=20)
    )
    surviving_article_id = str(surviving_article.id)
    draft_candidate_id = str(draft_candidate.id)
    extra_leaf_cand_id = str(extra_leaf_cand.id)
    extra_placeholder_cand_id = str(extra_placeholder_cand.id)
    extra_sol_cand_id = str(extra_sol_cand.id)
    deleted_article_id = str(deleted_article.id)
    deleted_issue_id = str(deleted_issue.id)
    doomed_author_issue_id = str(doomed_author_issue.id)

    assert (
        client.delete(
            f"{BASE}/articles/{deleted_article_id}", headers=auth_headers(author)
        ).status_code
        == 204
    )
    assert (
        client.delete(f"{BASE}/issues/{deleted_issue_id}", headers=auth_headers(author)).status_code
        == 204
    )
    assert (
        client.post(
            f"{BASE}/users/me/deletion",
            headers=auth_headers(doomed_author),
            json={"password": DEFAULT_PASSWORD},
        ).status_code
        == 204
    )

    res = client.get(ENDPOINT, headers=auth_headers(caller))
    assert res.status_code == 200
    returned_ids = [item["id"] for item in res.json()["items"]]
    assert returned_ids == [surviving_article_id]

    forbidden = {
        draft_candidate_id,
        extra_leaf_cand_id,
        extra_placeholder_cand_id,
        extra_sol_cand_id,
        deleted_article_id,
        deleted_issue_id,
        doomed_author_issue_id,
    }
    assert set(returned_ids).isdisjoint(forbidden)

    # Also verify drafts & deleted items never leak into FR-56 fallback
    newcomer = make_member(username="clean_newcomer")
    fb_res = client.get(ENDPOINT, headers=auth_headers(newcomer))
    assert fb_res.status_code == 200
    fb_ids = {item["id"] for item in fb_res.json()["items"]}
    assert draft_candidate_id not in fb_ids
    assert deleted_article_id not in fb_ids
    assert deleted_issue_id not in fb_ids
    assert doomed_author_issue_id not in fb_ids


def test_fr56_fallback_and_cursor_strategy_binding_across_pages(
    client, session: Session, make_member, auth_headers
) -> None:
    topic = make_topic(session)
    tag_a, tag_b, tag_orphan = [make_tag(session) for _ in range(3)]
    now = datetime.now(UTC)

    author = make_member(username="fb_author")
    # 4 items alternating tag_a and tag_b, newest first: item_4, item_3, item_2, item_1
    item_1 = _create_article(
        session,
        author,
        topic=topic,
        tags=[tag_a],
        title="Item 1",
        timestamp=now - timedelta(hours=4),
    )
    item_2 = _create_issue(
        session, author, tags=[tag_b], title="Item 2", timestamp=now - timedelta(hours=3)
    )
    item_3 = _create_article(
        session,
        author,
        topic=topic,
        tags=[tag_a],
        title="Item 3",
        timestamp=now - timedelta(hours=2),
    )
    item_4 = _create_issue(
        session, author, tags=[tag_b], title="Item 4", timestamp=now - timedelta(hours=1)
    )

    # A) Newcomer with zero active tags -> gets fallback on page 1, and page 2 STAYS on fallback
    # even after newcomer gains an interest in tag_a between page 1 and page 2!
    newcomer = make_member(username="fb_newcomer")
    newcomer_headers = auth_headers(newcomer)
    # An old (> 30d) own item gives zero active tags AND must stay excluded from fallback
    old_own = _create_issue(
        session,
        newcomer,
        tags=[tag_b],
        title="Newcomer Old Own",
        timestamp=now - timedelta(days=45),
    )
    old_own_id = str(old_own.id)
    item_1_id, item_2_id, item_3_id, item_4_id = (
        str(item_1.id),
        str(item_2.id),
        str(item_3.id),
        str(item_4.id),
    )

    page1 = client.get(ENDPOINT, params={"limit": 2}, headers=newcomer_headers)
    assert page1.status_code == 200
    p1_data = page1.json()
    assert [i["id"] for i in p1_data["items"]] == [item_4_id, item_3_id]
    assert p1_data["next_cursor"] is not None

    # Mutate newcomer's interests mid-pagination: cursor MUST remain bound to fallback
    _add_interests(session, newcomer, [tag_a])

    page2 = client.get(
        ENDPOINT,
        params={"limit": 2, "cursor": p1_data["next_cursor"]},
        headers=newcomer_headers,
    )
    assert page2.status_code == 200
    p2_data = page2.json()
    # Includes item_2 (tagged tag_b, not tag_a!) since strategy stayed on fallback; omits old_own
    assert [i["id"] for i in p2_data["items"]] == [item_2_id, item_1_id]
    assert old_own_id not in [i["id"] for i in p2_data["items"]]
    assert p2_data["next_cursor"] is None

    # B) Member with an unshared tag (`tag_orphan`) also gets FR-56 fallback on page 1
    nomatch_member = make_member(username="fb_nomatch")
    _add_interests(session, nomatch_member, [tag_orphan])
    nm_res = client.get(ENDPOINT, headers=auth_headers(nomatch_member))
    assert nm_res.status_code == 200
    assert [i["id"] for i in nm_res.json()["items"]][:4] == [
        item_4_id,
        item_3_id,
        item_2_id,
        item_1_id,
    ]

    # C) Matched strategy lock: page 1 starts on `matched` (`tag_a` -> item_3, item_1).
    # If item_1 is deleted before page 2, page 2 MUST stay on `matched` (returning []) and
    # NEVER silently switch to fallback (which would have returned item_2)!
    matched_member = make_member(username="matched_locked")
    matched_headers = auth_headers(matched_member)
    _add_interests(session, matched_member, [tag_a])

    m_page1 = client.get(ENDPOINT, params={"limit": 1}, headers=matched_headers)
    assert m_page1.status_code == 200
    mp1 = m_page1.json()
    assert [i["id"] for i in mp1["items"]] == [item_3_id]
    assert mp1["next_cursor"] is not None

    assert (
        client.delete(f"{BASE}/articles/{item_1_id}", headers=auth_headers(author)).status_code
        == 204
    )

    m_page2 = client.get(
        ENDPOINT,
        params={"limit": 1, "cursor": mp1["next_cursor"]},
        headers=matched_headers,
    )
    assert m_page2.status_code == 200
    assert m_page2.json() == {"items": [], "next_cursor": None}


def test_cursor_pagination_no_duplicates_no_gaps_with_identical_timestamps(
    client, session: Session, make_member, auth_headers
) -> None:
    topic = make_topic(session)
    tag_1, tag_2 = [make_tag(session) for _ in range(2)]
    caller = make_member(username="pager_caller")
    author = make_member(username="pager_author")
    _add_interests(session, caller, [tag_1, tag_2])

    base_ts = datetime(2026, 12, 1, 12, 0, 0, tzinfo=UTC)
    created = []
    # Mix articles and issues, including a pair sharing the exact same timestamp `base_ts + 2m`
    specs = [
        ("article", base_ts + timedelta(minutes=1), [tag_1]),
        ("article", base_ts + timedelta(minutes=2), [tag_1, tag_2]),
        ("issue", base_ts + timedelta(minutes=2), [tag_2]),
        ("issue", base_ts + timedelta(minutes=3), [tag_1]),
        ("article", base_ts + timedelta(minutes=4), [tag_2]),
        ("issue", base_ts + timedelta(minutes=4), [tag_1, tag_2]),
        ("article", base_ts + timedelta(minutes=5), [tag_1]),
    ]
    for idx, (kind, ts, tags) in enumerate(specs):
        if kind == "article":
            row = _create_article(
                session, author, topic=topic, tags=tags, title=f"Art {idx}", timestamp=ts
            )
        else:
            row = _create_issue(session, author, tags=tags, title=f"Iss {idx}", timestamp=ts)
        created.append((ts, row.id, kind))

    expected_all = [
        (kind, str(row_id))
        for _, row_id, kind in sorted(created, key=lambda entry: (entry[0], entry[1]), reverse=True)
    ]

    headers = auth_headers(caller)
    full = client.get(ENDPOINT, params={"limit": 50}, headers=headers).json()["items"]
    assert [(i["type"], i["id"]) for i in full] == expected_all

    for page_size in (1, 2, 3):
        collected: list[tuple[str, str]] = []
        cursor: str | None = None
        while True:
            params: dict[str, object] = {"limit": page_size}
            if cursor is not None:
                params["cursor"] = cursor
            res = client.get(ENDPOINT, params=params, headers=headers)
            assert res.status_code == 200
            body = res.json()
            page_pairs = [(i["type"], i["id"]) for i in body["items"]]
            assert len(page_pairs) <= page_size
            collected.extend(page_pairs)
            cursor = body["next_cursor"]
            if cursor is None:
                break
        assert collected == expected_all, f"Mismatch at page_size={page_size}"


def test_content_recommendations_empty_validation_foreign_cursor_and_error_translation(
    client, session: Session, make_member, auth_headers
) -> None:
    # Unauthenticated -> 401
    assert client.get(ENDPOINT).status_code == 401

    caller = make_member(username="guard_caller")
    other = make_member(username="guard_other")
    headers = auth_headers(caller)

    # Empty platform -> 200 empty CursorPage
    empty_res = client.get(ENDPOINT, headers=headers)
    assert empty_res.status_code == 200
    assert empty_res.json() == {"items": [], "next_cursor": None}

    # Invalid limits -> 422
    for bad_limit in (0, -1, 51, "bad"):
        bad_res = client.get(ENDPOINT, params={"limit": bad_limit}, headers=headers)
        assert bad_res.status_code == 422
        assert bad_res.json()["code"] == "validation_error"

    for bad in (0, 51):
        with pytest.raises(AppException) as exc_info:
            recommendation_service.recommend_content(session, user_id=caller.id, limit=bad)
        assert exc_info.value.status_code == 422

    # Malformed cursor -> 422 naming `cursor`
    bad_cur = client.get(ENDPOINT, params={"cursor": "not-a-valid-cursor"}, headers=headers)
    assert bad_cur.status_code == 422
    assert bad_cur.json()["errors"][0]["field"] == "cursor"

    # Foreign user's cursor -> 422 naming `cursor`
    topic = make_topic(session)
    tag = make_tag(session)
    for i in range(2):
        _create_article(session, caller, topic=topic, tags=[tag], title=f"Seed {i}")
    other_page = client.get(ENDPOINT, params={"limit": 1}, headers=auth_headers(other)).json()
    assert other_page["next_cursor"] is not None

    stolen = client.get(ENDPOINT, params={"cursor": other_page["next_cursor"]}, headers=headers)
    assert stolen.status_code == 422
    assert stolen.json()["errors"][0]["field"] == "cursor"

    # Repository-level empty / zero-limit guards
    assert (
        article_repository.recommendation_candidates(
            session, exclude_author_id=caller.id, tag_ids=[], after=None, limit=10
        )
        == []
    )
    assert (
        article_repository.recommendation_candidates(
            session, exclude_author_id=caller.id, tag_ids=None, after=None, limit=0
        )
        == []
    )
    assert (
        issue_repository.recommendation_candidates(
            session, exclude_author_id=caller.id, tag_ids=[], after=None, limit=10
        )
        == []
    )
    assert (
        issue_repository.recommendation_candidates(
            session, exclude_author_id=caller.id, tag_ids=None, after=None, limit=0
        )
        == []
    )

    # Simulated DB errors translate cleanly to 503 service_unavailable
    _add_interests(session, other, [tag])
    other_headers = auth_headers(other)
    for mod, attr in (
        (account_repository, "get_interest_tag_ids"),
        (article_repository, "recent_published_tag_ids"),
        (issue_repository, "recent_interaction_tag_ids"),
        (article_repository, "recommendation_candidates"),
        (issue_repository, "recommendation_candidates"),
    ):
        with patch.object(mod, attr, side_effect=SQLAlchemyError("db down")):
            err_res = client.get(ENDPOINT, headers=other_headers)
            assert err_res.status_code == 503
            assert err_res.json()["code"] == "service_unavailable"
