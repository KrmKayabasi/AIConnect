"""Exercise the real service writes twice on an isolated PostgreSQL database."""

import secrets
from collections import Counter
from contextlib import nullcontext

from sqlalchemy import func, select

from app.core import storage
from app.core.outbox import EventOutbox
from app.modules.account.models import User, UserInterest
from app.modules.article.models import Article, ArticleStatus
from app.modules.community.models import Community, CommunityMembership
from app.modules.issue.models import Issue, IssueReply, IssueSolution
from app.modules.post.models import Comment, Follow, Media, Post, PostLike
from app.modules.recommendation import service as rec
from app.modules.search.repository import SearchRepository
from app.modules.search.service import reindex
from scripts import seed, seed_demo
from tests.modules.search.fakes import FakeElasticsearch
from tests.postgres import requires_postgres


@requires_postgres
def test_demo_seed_is_repeatable_searchable_and_recommendable(session, monkeypatch):
    uploads = []

    def put(key, stream, size, content_type):
        assert content_type == "image/png" and stream.read(8) == b"\x89PNG\r\n\x1a\n"
        assert size < 16000
        uploads.append(key)

    monkeypatch.setattr(storage, "put_object", put)
    monkeypatch.setattr(storage, "presigned_get_url", lambda key: f"http://minio.test/{key}")
    admin = seed.AdminConfig("demo_admin", "demo_admin@example.com", secrets.token_urlsafe())
    password = secrets.token_urlsafe()

    def count(model, *criteria):
        return session.scalar(select(func.count()).select_from(model).where(*criteria))

    snapshots = []
    for _ in range(2):
        seed_demo.populate(session, admin, password, [])
        assert count(User) == 21
        assert count(Community, Community.status == "approved") == 5
        assert count(Community, Community.status == "pending") == 1
        assert count(CommunityMembership, CommunityMembership.role == "admin") == 5
        assert count(Post) == 100 and count(Post, Post.community_id.is_not(None)) == 34
        assert count(Media, Media.post_id.is_not(None)) == len(uploads) == 10
        assert count(Comment) == 50 and count(PostLike) == 100
        assert count(Article, Article.status == ArticleStatus.PUBLISHED) == 20
        assert (
            count(Article, Article.status == ArticleStatus.DRAFT, Article.published_at.is_(None))
            == 2
        )
        assert count(Issue) == count(IssueReply) == count(IssueSolution) == 20
        assert (
            count(Issue, Issue.status == "closed")
            == count(IssueSolution, IssueSolution.is_accepted)
            == 7
        )
        snapshots.append(
            (
                set(session.scalars(select(EventOutbox.id))),
                set(session.execute(select(Follow.follower_id, Follow.followee_id))),
                set(session.execute(select(UserInterest.user_id, UserInterest.tag_id))),
                set(session.scalars(select(Media.object_key))),
            )
        )
    assert snapshots[0] == snapshots[1]
    events, follows, interests, _ = snapshots[0]
    assert events
    users = {u.username: u for u in session.scalars(select(User))}
    outgoing = Counter(a for a, b in follows)
    tags = Counter(a for a, b in interests)
    for handle in seed_demo.HANDLES:
        u = users[f"demo_{handle}"]
        assert u.bio and u.email == f"{u.username}@example.com" and u.display_name != u.username
        assert outgoing[u.id] == 0 if handle in ("prism", "drift") else 3 <= outgoing[u.id] <= 6
        assert tags[u.id] == 0 if handle in ("orbit", "drift") else 1 <= tags[u.id] <= 3

    prism, orbit, drift = (users[f"demo_{key}"].id for key in ("prism", "orbit", "drift"))
    content = rec.recommend_content(session, user_id=prism).items
    assert content and all(
        any(t.slug == "image-segmentation" for t in item.tags) for item in content
    )
    direct = {b for a, b in follows if a == orbit}
    second = {b for a, b in follows if a in direct} - direct - {orbit}
    assert {u.id for u in rec.recommend_users(session, user_id=orbit).items} == second
    popular = rec.recommend_users(session, user_id=drift, limit=1).items[0]
    incoming = Counter(b for a, b in follows)
    assert incoming[popular.id] == max(incoming.values())
    assert not rec.member_recommendation_tag_ids(session, drift)
    assert rec.recommend_content(session, user_id=drift).items

    es = FakeElasticsearch()
    reindex(
        session_factory=lambda: nullcontext(session), repository=SearchRepository(es, prefix="demo")
    )
    assert [
        len(es.docs("demo-" + kind))
        for kind in ("posts", "articles", "issues", "communities", "users")
    ] == [100, 20, 20, 5, 21]
