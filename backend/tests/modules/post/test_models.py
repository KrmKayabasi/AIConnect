"""Database constraints of the post and feed models (PostgreSQL only)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.modules.post.models import Comment, Follow, Media, MediaKind, PostLike
from tests.factories import make_comment, make_post, make_user, violates
from tests.postgres import requires_postgres

pytestmark = requires_postgres


def _media(owner_id: object, **fields: object) -> Media:
    return Media(
        owner_id=owner_id,
        kind=MediaKind.IMAGE,
        object_key=f"media/{uuid.uuid4()}.png",
        content_type="image/png",
        size_bytes=1024,
        **fields,
    )


def test_user_cannot_follow_themselves(session: Session) -> None:
    user = make_user(session)

    with violates(session, "ck_follows_no_self_follow"):
        session.add(Follow(follower_id=user.id, followee_id=user.id))


def test_user_likes_a_post_only_once(session: Session) -> None:
    author = make_user(session)
    fan = make_user(session)
    post = make_post(session, author)
    session.add(PostLike(post_id=post.id, user_id=fan.id))
    session.flush()
    session.expunge_all()

    with violates(session, "pk_post_likes"):
        session.add(PostLike(post_id=post.id, user_id=fan.id))


def test_reply_must_be_on_the_same_post_as_its_parent(session: Session) -> None:
    author = make_user(session)
    first_post = make_post(session, author)
    second_post = make_post(session, author)
    parent = make_comment(session, first_post, author)

    with violates(session, "fk_comments_parent_id_comments"):
        session.add(
            Comment(post_id=second_post.id, author_id=author.id, parent_id=parent.id, body="x"),
        )


def test_reply_on_the_same_post_is_accepted(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)
    parent = make_comment(session, post, author)
    reply = make_comment(session, post, author, parent=parent)

    session.refresh(parent)
    assert [r.id for r in parent.replies] == [reply.id]


def test_attached_media_needs_a_position(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)

    with violates(session, "ck_media_position_iff_attached"):
        session.add(_media(author.id, post_id=post.id))


def test_two_media_items_cannot_share_a_position_on_one_post(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)
    session.add(_media(author.id, post_id=post.id, position=0))
    session.flush()

    with violates(session, "uq_media_post_id"):
        session.add(_media(author.id, post_id=post.id, position=0))


def test_unattached_media_has_no_position(session: Session) -> None:
    author = make_user(session)
    media = _media(author.id)
    session.add(media)
    session.flush()

    kind = session.scalar(text("SELECT kind FROM media WHERE id = :id"), {"id": media.id})
    assert kind == "image"


def test_live_comment_needs_an_author(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)

    with violates(session, "ck_comments_live_has_author"):
        session.add(Comment(post_id=post.id, author_id=None, body="Who wrote this?"))


def test_deleted_comment_placeholder_keeps_no_text(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)
    comment = make_comment(session, post, author)

    with violates(session, "ck_comments_body_iff_live"):
        comment.deleted_at = datetime.now(UTC)

    comment.deleted_at = datetime.now(UTC)
    comment.body = None
    comment.author_id = None
    session.flush()
    assert session.scalar(select(Comment.deleted_at).where(Comment.id == comment.id)) is not None


def test_new_posts_and_comments_are_not_marked_as_edited(session: Session) -> None:
    author = make_user(session)
    post = make_post(session, author)
    comment = make_comment(session, post, author)

    edited = session.execute(
        text(
            "SELECT p.edited_at, c.edited_at FROM posts p "
            "JOIN comments c ON c.post_id = p.id WHERE c.id = :id",
        ),
        {"id": comment.id},
    ).one()
    assert tuple(edited) == (None, None)


def test_new_post_is_not_ai_assisted_by_default(session: Session) -> None:
    author = make_user(session)

    ai_assisted = session.scalar(
        text("INSERT INTO posts (author_id, body) VALUES (:id, 'Hello') RETURNING ai_assisted"),
        {"id": author.id},
    )

    assert ai_assisted is False
