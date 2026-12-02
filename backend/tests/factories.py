"""Row factories and a constraint assertion shared by the model tests.

Tests may import any module's models; the module boundary rule applies to app/modules only.
"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.account.models import Role, User
from app.modules.ai_assistant.models import AIRequest, AIRequestKind
from app.modules.article.models import Article, ArticleStatus, ArticleTag, Tag, Topic
from app.modules.community.models import Community
from app.modules.issue.models import Issue, IssueReply, IssueSolution
from app.modules.post.models import Comment, Post

MEMBER_ROLE_ID = 1
ADMIN_ROLE_ID = 2


def seed_roles(session: Session) -> None:
    """Insert the two global roles that the baseline migration seeds in production."""
    session.add_all(
        [Role(id=MEMBER_ROLE_ID, name="member"), Role(id=ADMIN_ROLE_ID, name="admin")],
    )
    session.flush()


def _suffix() -> str:
    return uuid.uuid4().hex[:8]


def make_user(
    session: Session,
    *,
    username: str | None = None,
    email: str | None = None,
    **fields: object,
) -> User:
    username = username or f"user_{_suffix()}"
    user = User(
        role_id=MEMBER_ROLE_ID,
        username=username,
        email=email or f"{username}@example.com",
        password_hash="argon2-hash",
        display_name=username,
        **fields,
    )
    session.add(user)
    session.flush()
    return user


def make_topic(session: Session) -> Topic:
    suffix = _suffix()
    topic = Topic(name=f"Topic {suffix}", slug=f"topic-{suffix}")
    session.add(topic)
    session.flush()
    return topic


def make_tag(session: Session) -> Tag:
    suffix = _suffix()
    tag = Tag(name=f"Tag {suffix}", slug=f"tag-{suffix}")
    session.add(tag)
    session.flush()
    return tag


def make_article(session: Session, author: User) -> Article:
    article = Article(
        author_id=author.id,
        title="Attention",
        body_md="## Introduction",
        topic_id=make_topic(session).id,
        status=ArticleStatus.PUBLISHED,
        published_at=datetime.now(UTC),
    )
    session.add(article)
    session.flush()
    session.add(ArticleTag(article_id=article.id, tag_id=make_tag(session).id))
    session.flush()
    return article


def make_post(session: Session, author: User, **fields: object) -> Post:
    values: dict[str, object] = {"body": "Hello, AI Connect", **fields}
    post = Post(author_id=author.id, **values)
    session.add(post)
    session.flush()
    return post


def make_comment(
    session: Session,
    post: Post,
    author: User,
    *,
    parent: Comment | None = None,
) -> Comment:
    comment = Comment(
        post_id=post.id,
        author_id=author.id,
        parent_id=parent.id if parent else None,
        body="A comment",
    )
    session.add(comment)
    session.flush()
    return comment


def make_issue(session: Session, author: User, **fields: object) -> Issue:
    issue = Issue(
        author_id=author.id, title="Why does my loss diverge?", body_md="Details", **fields
    )
    session.add(issue)
    session.flush()
    return issue


def make_solution(session: Session, issue: Issue, author: User, **fields: object) -> IssueSolution:
    solution = IssueSolution(
        issue_id=issue.id, author_id=author.id, body_md="Lower the learning rate.", **fields
    )
    session.add(solution)
    session.flush()
    return solution


def make_reply(
    session: Session,
    issue: Issue,
    author: User | None,
    *,
    parent: IssueReply | None = None,
    **fields: object,
) -> IssueReply:
    """A live reply, or a `[deleted]` placeholder when `author` is None."""
    values: dict[str, object] = (
        {"body": "Same here."} if author else {"body": None, "deleted_at": datetime.now(UTC)}
    )
    reply = IssueReply(
        issue_id=issue.id,
        author_id=author.id if author else None,
        parent_id=parent.id if parent else None,
        **{**values, **fields},
    )
    session.add(reply)
    session.flush()
    return reply


def make_community(session: Session, *, name: str, **fields: object) -> Community:
    community = Community(name=name, slug=f"{name.lower().replace(' ', '-')}-{_suffix()}", **fields)
    session.add(community)
    session.flush()
    return community


def make_ai_request(session: Session, user: User, **fields: object) -> AIRequest:
    """Create the ai_requests row that WBS-10.2 creates before calling the provider."""
    values: dict[str, object] = {
        "kind": AIRequestKind.POST_DRAFT,
        "prompt": "Write a post about diffusion models",
        "provider": "mock",
        **fields,
    }
    request = AIRequest(user_id=user.id, **values)
    session.add(request)
    session.flush()
    return request


@contextmanager
def violates(session: Session, constraint_name: str) -> Iterator[None]:
    """Assert that the block's writes fail on flush with IntegrityError on one constraint.

    The block runs inside a SAVEPOINT, so the session stays usable afterwards. Changes
    made before the block are flushed first, so they cannot satisfy the assertion.
    """
    session.flush()
    with pytest.raises(IntegrityError) as exc_info:
        with session.begin_nested():
            yield
            session.flush()
    diag = getattr(exc_info.value.orig, "diag", None)
    assert diag is not None and diag.constraint_name == constraint_name, str(exc_info.value)
