"""ON DELETE behavior across modules, as described in the ERD (PostgreSQL only)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AISuggestion,
    AISuggestionStatus,
)
from app.modules.post.models import Comment, Media, MediaKind, Post, PostLike
from tests.factories import make_comment, make_post, make_user
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _count(session: Session, model: type, *criteria: object) -> int:
    return session.scalar(select(func.count()).select_from(model).where(*criteria)) or 0


def test_deleting_a_post_removes_its_rows_and_unlinks_ai_suggestions(session: Session) -> None:
    author = make_user(session)
    fan = make_user(session)
    post = make_post(session, author)
    other_post = make_post(session, author)
    comment = make_comment(session, post, fan)
    make_comment(session, post, author, parent=comment)
    make_comment(session, other_post, fan)
    request = AIRequest(
        user_id=author.id,
        kind=AIRequestKind.POST_DRAFT,
        prompt="Draft a post",
        provider="anthropic",
    )
    session.add_all(
        [
            PostLike(post_id=post.id, user_id=fan.id),
            Media(
                owner_id=author.id,
                post_id=post.id,
                position=0,
                kind=MediaKind.IMAGE,
                object_key=f"media/{uuid.uuid4()}.png",
                content_type="image/png",
                size_bytes=2048,
            ),
            request,
        ],
    )
    session.flush()
    suggestion = AISuggestion(
        request_id=request.id,
        content="Draft",
        status=AISuggestionStatus.ACCEPTED,
        decided_at=datetime.now(UTC),
        resulting_post_id=post.id,
    )
    session.add(suggestion)
    session.flush()

    session.execute(delete(Post).where(Post.id == post.id))
    session.expire_all()

    assert _count(session, PostLike, PostLike.post_id == post.id) == 0
    assert _count(session, Comment, Comment.post_id == post.id) == 0
    assert _count(session, Media, Media.post_id == post.id) == 0
    assert _count(session, Comment, Comment.post_id == other_post.id) == 1
    assert session.get(AISuggestion, suggestion.id) is not None
    assert (
        session.scalar(
            select(AISuggestion.resulting_post_id).where(AISuggestion.id == suggestion.id),
        )
        is None
    )
