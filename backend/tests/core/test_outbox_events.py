"""Transactional outbox tests for every content write, rollback, and payload privacy (WBS-9.1a)."""

from __future__ import annotations

import io
import json
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any
from unittest.mock import patch

import pytest
from fastapi import UploadFile
from PIL import Image
from redis import Redis
from sqlalchemy import Engine, delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import AppException, ForbiddenError, ServiceUnavailableError
from app.core.outbox import EventOutbox, record_event
from app.core.outbox_relay import relay_batch
from app.modules.account import schemas as account_schemas
from app.modules.account import service as account_service
from app.modules.account.models import User
from app.modules.article import articles as article_articles
from app.modules.article import schemas as article_schemas
from app.modules.article.models import Article, ArticleStatus
from app.modules.community import schemas as community_schemas
from app.modules.community import service as community_service
from app.modules.community.models import CommunityMembership, CommunityRole, CommunityStatus
from app.modules.issue import schemas as issue_schemas
from app.modules.issue import service as issue_service
from app.modules.issue.models import IssueStatus
from app.modules.post import schemas as post_schemas
from app.modules.post import service as post_service
from app.modules.post.models import Media, MediaKind
from tests.factories import (
    make_article,
    make_comment,
    make_community,
    make_issue,
    make_post,
    make_reply,
    make_solution,
    make_tag,
    make_topic,
    make_user,
)
from tests.postgres import requires_postgres

pytestmark = requires_postgres

CANARY_TEXT = "SENSITIVE_BODY_CANARY_99182"
CANARY_EMAIL = "canary.secret.99182@example.com"
CANARY_MEDIA_KEY = "media/canary-secret-object-99182.webp"


def _drain_outbox(db: Session) -> list[EventOutbox]:
    """Fetch all outbox rows ordered by `id` ascending and clear them for the next step."""
    db.flush()
    rows = list(db.scalars(select(EventOutbox).order_by(EventOutbox.id.asc())).all())
    db.execute(delete(EventOutbox))
    db.flush()
    return rows


def _assert_single_outbox_event(
    db: Session,
    *,
    expected_type: str,
    expected_entity_type: str,
    expected_entity_id: uuid.UUID,
) -> EventOutbox:
    rows = _drain_outbox(db)
    assert len(rows) == 1, f"Expected 1 outbox row for {expected_type}, got {len(rows)}: {rows}"
    row = rows[0]
    assert row.topic == "content.events"
    assert row.key == str(expected_entity_id)
    assert row.attempts == 0
    assert row.last_error is None
    assert set(row.envelope.keys()) == {
        "event_id",
        "type",
        "version",
        "occurred_at",
        "entity_type",
        "entity_id",
    }
    assert row.envelope["type"] == expected_type
    assert row.envelope["entity_type"] == expected_entity_type
    assert row.envelope["entity_id"] == str(expected_entity_id)
    assert row.envelope["version"] == 1
    uuid.UUID(row.envelope["event_id"])

    serialized = json.dumps({"key": row.key, "envelope": row.envelope})
    for forbidden in (CANARY_TEXT, CANARY_EMAIL, CANARY_MEDIA_KEY):
        assert forbidden not in serialized
    return row


def _user_response(user: User) -> account_schemas.UserResponse:
    return account_schemas.UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        role=user.role.name,
        avatar_url=None,
    )


@pytest.fixture
def stub_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        storage,
        "presigned_get_url",
        lambda key: f"https://minio.example/{key}",
    )
    monkeypatch.setattr(storage, "put_object", lambda *_args, **_kwargs: None)
    monkeypatch.setattr(storage, "delete_objects", lambda _keys: None)


def test_post_writes_record_single_events_including_community_admin_delete(
    session: Session,
    make_member: Any,
    stub_storage: None,
) -> None:
    author = make_member(email=CANARY_EMAIL)
    author_resp = _user_response(author)

    media = Media(
        owner_id=author.id,
        kind=MediaKind.IMAGE,
        object_key=CANARY_MEDIA_KEY,
        content_type="image/webp",
        size_bytes=1024,
    )
    session.add(media)
    session.flush()

    # 1. post.created
    created = post_service.create_post(
        session,
        author=author_resp,
        data=post_schemas.PostCreate(body=f"Hello {CANARY_TEXT}", media_ids=[media.id]),
    )
    _assert_single_outbox_event(
        session,
        expected_type="post.created",
        expected_entity_type="post",
        expected_entity_id=created.id,
    )

    # 2. post.updated
    post_service.update_post(
        session,
        post_id=created.id,
        editor=author_resp,
        data=post_schemas.PostUpdate(body=f"Edited {CANARY_TEXT}"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="post.updated",
        expected_entity_type="post",
        expected_entity_id=created.id,
    )

    # 3. post.deleted by author
    post_service.delete_post(session, post_id=created.id, actor=author_resp)
    _assert_single_outbox_event(
        session,
        expected_type="post.deleted",
        expected_entity_type="post",
        expected_entity_id=created.id,
    )

    # 4. post.deleted by community admin (FR-85)
    comm_admin = make_member()
    community = make_community(
        session,
        name="ML Ops Group",
        description="Ops discussions",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )
    session.add_all(
        [
            CommunityMembership(
                community_id=community.id,
                user_id=comm_admin.id,
                role=CommunityRole.ADMIN,
            ),
            CommunityMembership(
                community_id=community.id,
                user_id=author.id,
                role=CommunityRole.MEMBER,
            ),
        ]
    )
    session.flush()

    comm_post = post_service.create_post(
        session,
        author=author_resp,
        data=post_schemas.PostCreate(body=CANARY_TEXT, community_id=community.id),
    )
    _assert_single_outbox_event(
        session,
        expected_type="post.created",
        expected_entity_type="post",
        expected_entity_id=comm_post.id,
    )

    post_service.delete_post(
        session,
        post_id=comm_post.id,
        actor=_user_response(comm_admin),
    )
    _assert_single_outbox_event(
        session,
        expected_type="post.deleted",
        expected_entity_type="post",
        expected_entity_id=comm_post.id,
    )


def test_article_writes_record_published_events_and_drafts_publish_nothing(
    session: Session,
    make_member: Any,
    stub_storage: None,
) -> None:
    author = make_member(email=CANARY_EMAIL)
    author_resp = _user_response(author)
    topic = make_topic(session)
    tag = make_tag(session)

    # 1. article.published
    published = article_articles.publish(
        session,
        author_resp,
        article_schemas.ArticleCreate(
            title=f"Title {CANARY_TEXT}",
            body_md=f"Body {CANARY_TEXT}",
            topic_id=topic.id,
            tag_ids=[tag.id],
        ),
    )
    _assert_single_outbox_event(
        session,
        expected_type="article.published",
        expected_entity_type="article",
        expected_entity_id=published.id,
    )

    # 2. article.updated (no-op resubmit records nothing; real change records 1 event)
    article_articles.update(
        session,
        author_resp,
        published.id,
        article_schemas.ArticleUpdate(title=f"Title {CANARY_TEXT}"),
    )
    assert _drain_outbox(session) == []

    article_articles.update(
        session,
        author_resp,
        published.id,
        article_schemas.ArticleUpdate(title=f"Updated {CANARY_TEXT}"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="article.updated",
        expected_entity_type="article",
        expected_entity_id=published.id,
    )

    # 3. article.deleted
    article_articles.delete_article(session, author_resp, published.id)
    _assert_single_outbox_event(
        session,
        expected_type="article.deleted",
        expected_entity_type="article",
        expected_entity_id=published.id,
    )

    # 4. Drafts publish nothing on update or delete
    draft = Article(
        author_id=author.id,
        title="Private draft",
        body_md="Unpublished draft notes",
        status=ArticleStatus.DRAFT,
    )
    session.add(draft)
    session.flush()

    article_articles.update(
        session,
        author_resp,
        draft.id,
        article_schemas.ArticleUpdate(title="Edited draft title"),
    )
    assert _drain_outbox(session) == []

    article_articles.delete_article(session, author_resp, draft.id)
    assert _drain_outbox(session) == []


def test_issue_writes_record_created_updated_status_changed_and_deleted(
    session: Session,
    make_member: Any,
    stub_storage: None,
) -> None:
    author = make_member(email=CANARY_EMAIL)
    author_resp = _user_response(author)
    tag = make_tag(session)

    # 1. issue.created
    created = issue_service.create_issue(
        session,
        author_resp,
        issue_schemas.IssueCreate(
            title=f"Issue {CANARY_TEXT}",
            body_md=f"Details {CANARY_TEXT}",
            tag_ids=[tag.id],
        ),
    )
    _assert_single_outbox_event(
        session,
        expected_type="issue.created",
        expected_entity_type="issue",
        expected_entity_id=created.id,
    )

    # 2. issue.updated (no-op resubmit records nothing; real change records 1 event)
    issue_service.update_issue(
        session,
        author_resp,
        created.id,
        issue_schemas.IssueUpdate(title=f"Issue {CANARY_TEXT}"),
    )
    assert _drain_outbox(session) == []

    issue_service.update_issue(
        session,
        author_resp,
        created.id,
        issue_schemas.IssueUpdate(title=f"Revised {CANARY_TEXT}"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="issue.updated",
        expected_entity_type="issue",
        expected_entity_id=created.id,
    )

    # 3. issue.status_changed (open -> closed, repeat closed -> none, closed -> open)
    issue_service.set_status(session, author_resp, created.id, IssueStatus.CLOSED)
    _assert_single_outbox_event(
        session,
        expected_type="issue.status_changed",
        expected_entity_type="issue",
        expected_entity_id=created.id,
    )

    issue_service.set_status(session, author_resp, created.id, IssueStatus.CLOSED)
    assert _drain_outbox(session) == []

    issue_service.set_status(session, author_resp, created.id, IssueStatus.OPEN)
    _assert_single_outbox_event(
        session,
        expected_type="issue.status_changed",
        expected_entity_type="issue",
        expected_entity_id=created.id,
    )

    # 4. issue.deleted
    issue_service.delete_issue(session, author_resp, created.id)
    _assert_single_outbox_event(
        session,
        expected_type="issue.deleted",
        expected_entity_type="issue",
        expected_entity_id=created.id,
    )


def test_community_writes_and_bulk_deletion_record_expected_events(
    session: Session,
    make_member: Any,
    make_admin: Any,
    stub_storage: None,
) -> None:
    requester = make_member(email=CANARY_EMAIL)
    requester_resp = _user_response(requester)
    admin_resp = _user_response(make_admin())

    # Pending request and rejection publish nothing
    rejected_req = community_service.create_request(
        session,
        user=requester_resp,
        data=community_schemas.CommunityRequestCreate(
            name="Rejected Group",
            description=CANARY_TEXT,
        ),
    )
    assert _drain_outbox(session) == []

    community_service.review_request(
        session,
        user=admin_resp,
        request_id=rejected_req.id,
        data=community_schemas.CommunityReview(
            status="rejected",
            rejection_reason="Duplicate scope",
        ),
    )
    assert _drain_outbox(session) == []

    # 1. community.approved
    pending_req = community_service.create_request(
        session,
        user=requester_resp,
        data=community_schemas.CommunityRequestCreate(
            name="Transformers Guild",
            description=CANARY_TEXT,
        ),
    )
    assert _drain_outbox(session) == []

    approved = community_service.review_request(
        session,
        user=admin_resp,
        request_id=pending_req.id,
        data=community_schemas.CommunityReview(status="approved"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="community.approved",
        expected_entity_type="community",
        expected_entity_id=approved.id,
    )

    # 2. community.updated
    community_service.update_community(
        session,
        user=requester_resp,
        community_id=approved.id,
        data=community_schemas.CommunityUpdate(description=f"Updated {CANARY_TEXT}"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="community.updated",
        expected_entity_type="community",
        expected_entity_id=approved.id,
    )

    # 3. community.archived (and repeat archive records nothing)
    community_service.archive_community(
        session,
        user=admin_resp,
        community_id=approved.id,
        data=community_schemas.CommunityArchive(status="archived"),
    )
    _assert_single_outbox_event(
        session,
        expected_type="community.archived",
        expected_entity_type="community",
        expected_entity_id=approved.id,
    )

    community_service.archive_community(
        session,
        user=admin_resp,
        community_id=approved.id,
        data=community_schemas.CommunityArchive(status="archived"),
    )
    assert _drain_outbox(session) == []

    # 4. community.deleted emits ONE bulk event even when posts and memberships cascade
    populated = make_community(
        session,
        name="Populated Community",
        description="Has posts",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )
    session.add(
        CommunityMembership(
            community_id=populated.id,
            user_id=requester.id,
            role=CommunityRole.ADMIN,
        )
    )
    make_post(session, requester, community_id=populated.id, body=CANARY_TEXT)
    make_post(session, requester, community_id=populated.id, body="Second post")
    session.flush()

    community_service.delete_community(
        session,
        user=admin_resp,
        community_id=populated.id,
    )
    _assert_single_outbox_event(
        session,
        expected_type="community.deleted",
        expected_entity_type="community",
        expected_entity_id=populated.id,
    )

    # Deleting an archived community also emits community.deleted; pending/rejected emit nothing.
    community_service.delete_community(session, user=admin_resp, community_id=approved.id)
    _assert_single_outbox_event(
        session,
        expected_type="community.deleted",
        expected_entity_type="community",
        expected_entity_id=approved.id,
    )

    pending_to_delete = make_community(
        session,
        name="Pending Delete Group",
        description="Never approved",
        status=CommunityStatus.PENDING,
    )
    community_service.delete_community(session, user=admin_resp, community_id=pending_to_delete.id)
    assert _drain_outbox(session) == []

    community_service.delete_community(session, user=admin_resp, community_id=rejected_req.id)
    assert _drain_outbox(session) == []


def test_user_writes_and_bulk_account_deletion_record_expected_events(
    session: Session,
    redis_store: Redis,
    stub_storage: None,
) -> None:
    tag = make_tag(session)

    # 1. user.created
    registered = account_service.register(
        session,
        account_schemas.RegisterRequest(
            username="outbox_user",
            email=CANARY_EMAIL,
            password="Strong_password_123!",
        ),
    )
    _assert_single_outbox_event(
        session,
        expected_type="user.created",
        expected_entity_type="user",
        expected_entity_id=registered.id,
    )

    # 2. user.updated on display_name, bio, and interest_tag_ids
    for payload in (
        account_schemas.ProfileUpdate(display_name="New Display Name"),
        account_schemas.ProfileUpdate(bio=f"Bio {CANARY_TEXT}"),
        account_schemas.ProfileUpdate(interest_tag_ids=[tag.id]),
    ):
        account_service.update_profile(session, registered.id, payload)
        _assert_single_outbox_event(
            session,
            expected_type="user.updated",
            expected_entity_type="user",
            expected_entity_id=registered.id,
        )

    # Non-profile user writes (AI notice, avatar upload/delete) emit NO user.updated event
    account_service.acknowledge_ai_notice(session, registered.id)
    assert _drain_outbox(session) == []

    img_buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(20, 40, 80)).save(img_buf, format="PNG")
    img_buf.seek(0)
    upload = UploadFile(filename="avatar.png", file=img_buf)
    account_service.upload_avatar(session, registered.id, upload)
    assert _drain_outbox(session) == []

    account_service.delete_avatar(session, registered.id)
    assert _drain_outbox(session) == []

    # 3. user.deleted emits ONE bulk event even when posts, articles, issues, comments cascade
    user_row = session.get(User, registered.id)
    assert user_row is not None
    other_user = make_user(session)
    authored_post = make_post(session, user_row, body=CANARY_TEXT)
    make_comment(session, authored_post, other_user)
    make_article(session, user_row)
    authored_issue = make_issue(session, user_row)
    make_solution(session, authored_issue, user_row)
    make_reply(session, authored_issue, user_row)
    session.flush()

    account_service.delete_account(
        session,
        redis_store,
        registered.id,
        account_schemas.DeleteAccountRequest(password="Strong_password_123!"),
        client_ip="127.0.0.1",
    )
    _assert_single_outbox_event(
        session,
        expected_type="user.deleted",
        expected_entity_type="user",
        expected_entity_id=registered.id,
    )

    # 4. Lone-admin deletion auto-archives their empty approved community
    #    (`community.archived` + `user.deleted`)
    lone_admin = account_service.register(
        session,
        account_schemas.RegisterRequest(
            username="lone_comm_admin",
            email="lone.admin@example.com",
            password="Strong_password_123!",
        ),
    )
    _drain_outbox(session)
    solo_community = make_community(
        session,
        name="Solo Admin Group",
        description="No other members",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )
    session.add(
        CommunityMembership(
            community_id=solo_community.id,
            user_id=lone_admin.id,
            role=CommunityRole.ADMIN,
        )
    )
    session.flush()

    account_service.delete_account(
        session,
        redis_store,
        lone_admin.id,
        account_schemas.DeleteAccountRequest(password="Strong_password_123!"),
        client_ip="127.0.0.1",
    )
    rows = _drain_outbox(session)
    assert [(row.envelope["type"], row.envelope["entity_type"], row.key) for row in rows] == [
        ("community.archived", "community", str(solo_community.id)),
        ("user.deleted", "user", str(lone_admin.id)),
    ]


def test_failed_and_rolled_back_service_writes_record_zero_events(
    session: Session,
    redis_store: Redis,
    make_member: Any,
    stub_storage: None,
) -> None:
    member = make_member()
    other = make_member()
    member_resp = _user_response(member)
    other_resp = _user_response(other)

    post = make_post(session, member)
    article = make_article(session, member)
    issue = make_issue(session, member)
    community = make_community(
        session,
        name="Rollback Check Group",
        description="Desc",
        status=CommunityStatus.APPROVED,
        reviewed_at=datetime.now(UTC),
    )
    session.add(
        CommunityMembership(
            community_id=community.id,
            user_id=member.id,
            role=CommunityRole.ADMIN,
        )
    )
    session.flush()

    # Authorization & validation failures before commit
    with pytest.raises(AppException):
        post_service.create_post(
            session,
            author=member_resp,
            data=post_schemas.PostCreate(body="   "),
        )
    with pytest.raises(ForbiddenError):
        post_service.update_post(
            session,
            post_id=post.id,
            editor=other_resp,
            data=post_schemas.PostUpdate(body="Unauthorized"),
        )
    with pytest.raises(ForbiddenError):
        post_service.delete_post(session, post_id=post.id, actor=other_resp)
    with pytest.raises(ForbiddenError):
        article_articles.update(
            session,
            other_resp,
            article.id,
            article_schemas.ArticleUpdate(title="Unauthorized"),
        )
    with pytest.raises(ForbiddenError):
        issue_service.delete_issue(session, other_resp, issue.id)
    with pytest.raises(ForbiddenError):
        community_service.delete_community(session, user=member_resp, community_id=community.id)
    with pytest.raises(ForbiddenError):
        account_service.delete_account(
            session,
            redis_store,
            member.id,
            account_schemas.DeleteAccountRequest(password="wrong_password"),
            client_ip="127.0.0.1",
        )
    assert _drain_outbox(session) == []

    # Mid-transaction DB failure AFTER record_event has staged a row -> rollback removes outbox row
    with (
        patch.object(session, "commit", side_effect=SQLAlchemyError("commit boom")),
        pytest.raises(ServiceUnavailableError),
    ):
        post_service.create_post(
            session,
            author=member_resp,
            data=post_schemas.PostCreate(body="Will fail on commit"),
        )
    assert _drain_outbox(session) == []

    with (
        patch.object(session, "commit", side_effect=SQLAlchemyError("commit boom")),
        pytest.raises(ServiceUnavailableError),
    ):
        account_service.register(
            session,
            account_schemas.RegisterRequest(
                username="rollback_user",
                email="rollback_user@example.com",
                password="Strong_password_123!",
            ),
        )
    assert _drain_outbox(session) == []


def test_postgres_for_update_skip_locked_skips_in_flight_locked_rows(
    test_engine: Engine,
) -> None:
    @contextmanager
    def _new_session() -> Generator[Session, None, None]:
        db = Session(bind=test_engine, autocommit=False, autoflush=False, expire_on_commit=False)
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    id_locked = uuid.uuid4()
    id_unlocked = uuid.uuid4()
    published_keys: list[str] = []

    class _RecordingProducer:
        def publish(
            self,
            topic: str,
            *,
            key: str | bytes,
            value: Any,
            timeout_seconds: Any = None,
        ) -> None:
            del topic, value, timeout_seconds
            published_keys.append(key.decode("utf-8") if isinstance(key, bytes) else key)

    try:
        with _new_session() as setup_db:
            r1 = record_event(
                setup_db,
                event_type="post.created",
                entity_type="post",
                entity_id=id_locked,
            )
            record_event(
                setup_db,
                event_type="post.created",
                entity_type="post",
                entity_id=id_unlocked,
            )
            setup_db.commit()
            locked_row_id = r1.id

        # Hold FOR UPDATE row lock on the first row in Session A while relay_batch runs in Session B
        with _new_session() as locker_db:
            locked = locker_db.scalar(
                select(EventOutbox).where(EventOutbox.id == locked_row_id).with_for_update()
            )
            assert locked is not None

            result = relay_batch(
                session_factory=_new_session,
                producer=_RecordingProducer(),  # type: ignore[arg-type]
                batch_size=10,
            )
            assert result.published == 1
            assert result.failed is False
            assert published_keys == [str(id_unlocked)]

            locker_db.rollback()

        # Once Session A releases its lock, relay_batch publishes and deletes the first row
        second = relay_batch(
            session_factory=_new_session,
            producer=_RecordingProducer(),  # type: ignore[arg-type]
            batch_size=10,
        )
        assert second.published == 1
        assert published_keys == [str(id_unlocked), str(id_locked)]
    finally:
        with _new_session() as cleanup_db:
            cleanup_db.execute(delete(EventOutbox))
            cleanup_db.commit()
