"""Every content event type against the real owning services and a fake cluster (WBS-9.1).

The database is the rolled-back test session; Elasticsearch is `FakeElasticsearch`, which
enforces the strict mappings.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.modules.account.models import User, UserInterest
from app.modules.article.models import ArticleStatus
from app.modules.community.models import Community, CommunityStatus
from app.modules.issue.models import IssueStatus, IssueTag
from app.modules.post.models import Media, MediaKind
from app.modules.search import service
from app.modules.search.repository import SearchRepository
from tests.factories import (
    make_article,
    make_community,
    make_issue,
    make_post,
    make_tag,
    make_user,
)
from tests.modules.search.fakes import FakeElasticsearch, event
from tests.postgres import requires_postgres

pytestmark = requires_postgres

POSTS = "test-posts"
ARTICLES = "test-articles"
ISSUES = "test-issues"
COMMUNITIES = "test-communities"
USERS = "test-users"


def _apply(session: Session, repository: SearchRepository, event_type: str, entity_id: Any):
    return service.apply_event(session, repository, event(event_type, entity_id))


def _snapshot(es: FakeElasticsearch) -> dict[str, dict[str, dict[str, Any]]]:
    """All documents without the write timestamp, for comparing two index states."""
    return {
        name: {
            doc_id: {k: v for k, v in source.items() if k != "indexed_at"}
            for doc_id, source in index.docs.items()
        }
        for name, index in es.state.indices.items()
    }


def _approved_community(session: Session, name: str) -> Community:
    return make_community(
        session,
        name=name,
        description=f"{name} discusses retrieval",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )


def _archive(session: Session, community: Community) -> None:
    community.status = CommunityStatus.ARCHIVED
    community.archived_at = datetime.now(UTC)
    session.flush()


# --- Posts -----------------------------------------------------------------------------


def test_post_events_index_only_public_fields_and_follow_edits_and_deletes(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    post = make_post(session, author, body="Fine-tuning a small transformer")
    secret_key = f"media/{uuid.uuid4().hex}/frame.webp"
    session.add(
        Media(
            owner_id=author.id,
            post_id=post.id,
            position=0,
            kind=MediaKind.IMAGE,
            object_key=secret_key,
            content_type="image/webp",
            size_bytes=10,
        )
    )
    session.flush()

    assert _apply(session, search_repository, "post.created", post.id) == "indexed"
    document = es.docs(POSTS)[str(post.id)]
    assert set(document) == {
        "id",
        "type",
        "author_id",
        "community_id",
        "body",
        "created_at",
        "indexed_at",
    }
    assert document["type"] == "post"
    assert document["author_id"] == str(author.id)
    assert document["community_id"] is None
    assert secret_key not in json.dumps(document)

    post.body = "Fine-tuning a small transformer, edited"
    session.flush()
    assert _apply(session, search_repository, "post.updated", post.id) == "indexed"
    assert es.docs(POSTS)[str(post.id)]["body"] == "Fine-tuning a small transformer, edited"

    session.delete(post)
    session.flush()
    assert _apply(session, search_repository, "post.deleted", post.id) == "removed"
    assert str(post.id) not in es.docs(POSTS)


def test_late_post_event_for_a_deleted_post_removes_instead_of_indexing(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    missing_id = uuid.uuid4()
    assert _apply(session, search_repository, "post.created", missing_id) == "removed"
    assert es.docs(POSTS) == {}


def test_post_of_an_archived_community_is_not_searchable(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    community = _approved_community(session, "Vision")
    post = make_post(session, author, community_id=community.id)

    assert _apply(session, search_repository, "post.created", post.id) == "indexed"
    assert es.docs(POSTS)[str(post.id)]["community_id"] == str(community.id)

    _archive(session, community)
    assert _apply(session, search_repository, "post.updated", post.id) == "removed"
    assert str(post.id) not in es.docs(POSTS)


# --- Articles --------------------------------------------------------------------------


def test_article_events_index_published_articles_only(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    article = make_article(session, author)
    article.title = "Scaling laws"
    article.body_md = "## Compute\n\nMore **data** beats `params`."
    session.flush()

    assert _apply(session, search_repository, "article.published", article.id) == "indexed"
    document = es.docs(ARTICLES)[str(article.id)]
    assert document["title"] == "Scaling laws"
    assert document["body"] == "Compute More data beats params."
    assert document["topic_id"] == str(article.topic_id)
    assert len(document["tag_ids"]) == 1
    assert document["published_at"] is not None

    article.title = "Scaling laws, revisited"
    session.flush()
    assert _apply(session, search_repository, "article.updated", article.id) == "indexed"
    assert es.docs(ARTICLES)[str(article.id)]["title"] == "Scaling laws, revisited"

    session.delete(article)
    session.flush()
    assert _apply(session, search_repository, "article.deleted", article.id) == "removed"
    assert es.docs(ARTICLES) == {}


def test_draft_article_is_never_indexed(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    draft = make_article(session, make_user(session))
    draft.status = ArticleStatus.DRAFT
    draft.published_at = None
    session.flush()

    assert _apply(session, search_repository, "article.updated", draft.id) == "removed"
    assert es.docs(ARTICLES) == {}


# --- Issues ----------------------------------------------------------------------------


def test_issue_events_index_open_and_closed_issues(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    issue = make_issue(session, author)
    issue.body_md = "My loss is *NaN* after step 10"
    tag = make_tag(session)
    session.add(IssueTag(issue_id=issue.id, tag_id=tag.id))
    session.flush()

    assert _apply(session, search_repository, "issue.created", issue.id) == "indexed"
    document = es.docs(ISSUES)[str(issue.id)]
    assert document["status"] == "open"
    assert document["body"] == "My loss is NaN after step 10"
    assert document["tag_ids"] == [str(tag.id)]

    issue.title = "Loss becomes NaN"
    session.flush()
    assert _apply(session, search_repository, "issue.updated", issue.id) == "indexed"
    assert es.docs(ISSUES)[str(issue.id)]["title"] == "Loss becomes NaN"

    issue.status = IssueStatus.CLOSED
    issue.closed_at = datetime.now(UTC)
    session.flush()
    assert _apply(session, search_repository, "issue.status_changed", issue.id) == "indexed"
    assert es.docs(ISSUES)[str(issue.id)]["status"] == "closed"

    session.delete(issue)
    session.flush()
    assert _apply(session, search_repository, "issue.deleted", issue.id) == "removed"
    assert es.docs(ISSUES) == {}


# --- Communities -----------------------------------------------------------------------


def test_community_approval_edit_and_archive(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    community = _approved_community(session, "Robotics")
    inside = make_post(session, author, community_id=community.id)
    outside = make_post(session, author)
    for post in (inside, outside):
        _apply(session, search_repository, "post.created", post.id)

    assert _apply(session, search_repository, "community.approved", community.id) == "indexed"
    document = es.docs(COMMUNITIES)[str(community.id)]
    assert set(document) == {
        "id",
        "type",
        "name",
        "slug",
        "description",
        "created_at",
        "indexed_at",
    }

    community.description = "Robot learning"
    session.flush()
    assert _apply(session, search_repository, "community.updated", community.id) == "indexed"
    assert es.docs(COMMUNITIES)[str(community.id)]["description"] == "Robot learning"

    _archive(session, community)
    assert _apply(session, search_repository, "community.archived", community.id) == "removed"
    assert es.docs(COMMUNITIES) == {}
    assert set(es.docs(POSTS)) == {str(outside.id)}
    # Delete by query must see documents indexed less than a refresh interval ago.
    assert es.state.refreshes >= 1


def test_community_deletion_removes_the_community_and_its_posts(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    community = _approved_community(session, "Audio")
    post = make_post(session, author, community_id=community.id)
    _apply(session, search_repository, "community.approved", community.id)
    _apply(session, search_repository, "post.created", post.id)

    session.delete(community)
    session.flush()
    assert _apply(session, search_repository, "community.deleted", community.id) == "removed"
    assert es.docs(COMMUNITIES) == {}
    assert es.docs(POSTS) == {}


@pytest.mark.parametrize("status", [CommunityStatus.PENDING, CommunityStatus.REJECTED])
def test_pending_or_rejected_community_is_never_indexed(
    session: Session,
    search_repository: SearchRepository,
    es: FakeElasticsearch,
    status: CommunityStatus,
) -> None:
    fields: dict[str, Any] = {"status": status}
    if status == CommunityStatus.REJECTED:
        fields |= {"reviewed_at": datetime.now(UTC), "rejection_reason": "Duplicate"}
    community = make_community(session, name=f"Hidden {status}", **fields)

    assert _apply(session, search_repository, "community.updated", community.id) == "removed"
    assert es.docs(COMMUNITIES) == {}


# --- Users -----------------------------------------------------------------------------


def test_user_events_never_index_private_fields(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    user = make_user(
        session,
        email="private.person@secret.example.com",
        bio="Researching retrieval",
        avatar_key="avatars/secret.webp",
    )
    tag = make_tag(session)
    session.add(UserInterest(user_id=user.id, tag_id=tag.id))
    session.flush()

    assert _apply(session, search_repository, "user.created", user.id) == "indexed"
    document = es.docs(USERS)[str(user.id)]
    assert set(document) == {
        "id",
        "type",
        "username",
        "display_name",
        "bio",
        "tag_ids",
        "created_at",
        "indexed_at",
    }
    serialized = json.dumps(document)
    for private in ("secret.example.com", "argon2-hash", "avatars/secret.webp"):
        assert private not in serialized
    assert document["tag_ids"] == [str(tag.id)]

    user.display_name = "Retrieval Person"
    session.flush()
    assert _apply(session, search_repository, "user.updated", user.id) == "indexed"
    assert es.docs(USERS)[str(user.id)]["display_name"] == "Retrieval Person"


def test_user_deletion_removes_the_user_and_all_of_their_content(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    leaving = make_user(session)
    staying = make_user(session)
    leaving_items = [
        ("post.created", make_post(session, leaving).id),
        ("article.published", make_article(session, leaving).id),
        ("issue.created", make_issue(session, leaving).id),
    ]
    staying_items = [
        ("post.created", make_post(session, staying).id),
        ("article.published", make_article(session, staying).id),
        ("issue.created", make_issue(session, staying).id),
    ]
    for event_type, entity_id in [*leaving_items, *staying_items]:
        _apply(session, search_repository, event_type, entity_id)
    for user in (leaving, staying):
        _apply(session, search_repository, "user.created", user.id)

    session.delete(session.get(User, leaving.id))
    session.flush()
    assert _apply(session, search_repository, "user.deleted", leaving.id) == "removed"

    assert set(es.docs(USERS)) == {str(staying.id)}
    remaining = {doc_id for name in (POSTS, ARTICLES, ISSUES) for doc_id in es.docs(name)}
    assert remaining == {str(entity_id) for _, entity_id in staying_items}


# --- Event handling --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("event_type", "entity_type"),
    [
        ("post.liked", "post"),
        ("comment.created", "comment"),
        ("issue.created", "post"),
        ("ai_request.created", "ai_request"),
    ],
)
def test_unknown_or_mismatched_events_are_ignored(
    session: Session,
    search_repository: SearchRepository,
    es: FakeElasticsearch,
    event_type: str,
    entity_type: str,
) -> None:
    envelope = event(event_type, uuid.uuid4()).model_copy(update={"entity_type": entity_type})
    assert service.apply_event(session, search_repository, envelope) == "ignored"
    assert es.state.writes == []


def test_non_uuid_entity_id_is_an_invalid_event(
    session: Session, search_repository: SearchRepository
) -> None:
    with pytest.raises(service.InvalidEventError):
        service.apply_event(session, search_repository, event("post.created", "not-a-uuid"))


def test_duplicate_and_reordered_events_leave_the_same_index(
    session: Session, search_repository: SearchRepository, es: FakeElasticsearch
) -> None:
    author = make_user(session)
    kept = make_post(session, author, body="Kept post")
    gone = make_post(session, author, body="Deleted post")
    community = _approved_community(session, "Speech")
    in_order = [
        ("user.created", author.id),
        ("post.created", kept.id),
        ("post.updated", kept.id),
        ("post.created", gone.id),
        ("community.approved", community.id),
        ("community.updated", community.id),
    ]
    session.delete(gone)
    session.flush()
    in_order.append(("post.deleted", gone.id))

    for event_type, entity_id in in_order:
        _apply(session, search_repository, event_type, entity_id)
    expected = _snapshot(es)
    assert set(expected[POSTS]) == {str(kept.id)}

    # Every event delivered twice.
    for event_type, entity_id in in_order:
        _apply(session, search_repository, event_type, entity_id)
        _apply(session, search_repository, event_type, entity_id)
    assert _snapshot(es) == expected

    # A fresh index fed the same events in reverse order ends in the same state.
    reordered = FakeElasticsearch()
    reordered_repository = SearchRepository(reordered, prefix="test")  # type: ignore[arg-type]
    reordered_repository.ensure_indices()
    for event_type, entity_id in reversed(in_order):
        _apply(session, reordered_repository, event_type, entity_id)
    assert _snapshot(reordered) == expected
