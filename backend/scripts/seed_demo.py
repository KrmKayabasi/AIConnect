"""Populate the local demo and refresh Elasticsearch. Run with make seed-demo."""

from __future__ import annotations

import os
import random
import sys
from io import BytesIO
from pathlib import Path
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import UploadFile
from PIL import Image, ImageDraw
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.database import engine
from app.modules.account import repository as accounts
from app.modules.account import service as account
from app.modules.account.schemas import ProfileUpdate, RegisterRequest, UserResponse
from app.modules.article import articles
from app.modules.article.models import Article, Tag, Topic
from app.modules.article.schemas import ArticleCreate
from app.modules.community import schemas as cs
from app.modules.community import service as communities
from app.modules.community.models import Community, CommunityMembership, CommunityStatus
from app.modules.issue import schemas as qs
from app.modules.issue import service as issues
from app.modules.issue.models import Issue, IssueStatus
from app.modules.post import media
from app.modules.post import schemas as ps
from app.modules.post import service as posts
from app.modules.post.models import Follow, Post
from app.modules.search import reindex
from scripts import seed

# The first three are reserved for the recommendation walkthrough.
HANDLES = """prism orbit drift lichen ember comet loam quartz fern lumen
             dune moss cinder glint tide flint reed cirrus shale wisp""".split()

# Each community investigates one question. The same vocabulary connects its
# profile interests, posts, articles and issues in search.
LABS = (
    (
        "Pixel Orchard",
        "Computer Vision",
        "image segmentation",
        "thin leaf boundaries",
        "Inspect the smallest leaves separately before averaging the mask scores.",
    ),
    (
        "Echo Harbor",
        "Speech and Audio",
        "speech recognition",
        "quiet syllables",
        "Keep a low-volume recording in the evaluation set and listen to each missed word.",
    ),
    (
        "Atlas Shelf",
        "Natural Language Processing",
        "rag",
        "retrieval misses",
        "Record the first relevant passage and compare its rank before changing the prompt.",
    ),
    (
        "Copper Workshop",
        "Robotics",
        "robotics",
        "gripper slip",
        "Mark the first frame where the object moves and compare the contact points.",
    ),
    (
        "Lantern Bench",
        "MLOps",
        "quantization",
        "rounding errors",
        "Run the same inputs at both precisions and inspect the first layer that diverges.",
    ),
)
STAGES = ("Baseline", "Repeatability", "Edge cases", "Field trial")
UPDATES = (
    "I shared the baseline observations.",
    "The second run is ready for comparison.",
    "I marked the examples that need another look.",
    "The field notes are ready for review.",
    "Which examples should we include in the next run?",
)


def member_name(handle: str) -> str:
    return f"demo_{handle}"


def demo_members(
    db: Session, password: str, tags: dict[str, UUID], rng: random.Random
) -> list[UserResponse]:
    members = []
    for i, handle in enumerate(HANDLES):
        username = member_name(handle)
        email = f"{username}@example.com"
        name = f"{handle.title()} Finch"
        lab, _, tag, subject, _ = LABS[i % len(LABS)]
        interests = [] if i in (1, 2) else [tags[seed.slugify(tag)]]
        if i >= 3:
            others = [
                tags[seed.slugify(t)] for t in seed.TAGS if tags[seed.slugify(t)] not in interests
            ]
            interests.extend(rng.sample(others, i % 3))
        row = accounts.get_by_identifier(db, username)
        if row is None:
            user = account.register(
                db, RegisterRequest(username=username, email=email, password=password)
            )
            account.update_profile(
                db,
                user.id,
                ProfileUpdate(
                    display_name=name,
                    bio=f"I keep field notes on {subject} for {lab}.",
                    interest_tag_ids=interests,
                ),
            )
            row = accounts.get_by_identifier(db, username)
        if row.email != email or row.role.name != "member":
            raise seed.SeedError(f"Demo username {username} is already in use.")
        members.append(account._user_response(row))
    for i, user in enumerate(members):
        if i in (0, 2):
            continue
        targets = rng.sample([m for m in members[3:] if m.id != user.id], 3 + i % 4)
        for other in targets:
            if not db.get(Follow, (user.id, other.id)):
                posts.set_follow(db, follower_id=user.id, followee_id=other.id, follow=True)
    return members


def demo_communities(db: Session, members: list[UserResponse], admin: UserResponse) -> list[UUID]:
    approved = []
    for i, name in enumerate([lab[0] for lab in LABS] + ["Paper Kite Exchange"]):
        owner = members[3 + i]
        group = db.scalar(select(Community).where(Community.slug == seed.slugify(name)))
        if group is None:
            request = communities.create_request(
                db,
                user=owner,
                data=cs.CommunityRequestCreate(
                    name=name,
                    description=f"Share experiments on {LABS[i][3]}."
                    if i < len(LABS)
                    else "A proposed space for reading notes.",
                ),
            )
            group = db.get(Community, request.id)
        if group.requested_by != owner.id:
            raise seed.SeedError(f"Demo community slug already in use: {group.slug}")
        if i == len(LABS):
            continue
        if group.status == CommunityStatus.PENDING:
            communities.review_request(
                db, user=admin, request_id=group.id, data=cs.CommunityReview(status="approved")
            )
        if group.status != CommunityStatus.APPROVED:
            raise seed.SeedError(f"Cannot seed posts in {group.slug}: {group.status}")
        for user in members[i :: len(LABS)]:
            if not db.scalar(
                select(CommunityMembership.user_id).where(
                    CommunityMembership.community_id == group.id,
                    CommunityMembership.user_id == user.id,
                )
            ):
                communities.join_community(db, user=user, community_id=group.id)
        approved.append(group.id)
    return approved


def chart(number: int) -> UploadFile:
    """Draw a compact, reproducible run chart without downloading assets."""
    rng = random.Random(number)
    image = Image.new("RGB", (320, 160), "#f4f6fb")
    draw = ImageDraw.Draw(image)
    draw.text((14, 10), f"Trial {number+1} | sample scores", fill="#26344e")
    for i in range(12):
        x = 18 + i * 24
        draw.rectangle((x, 135 - rng.randrange(20, 95), x + 14, 135), fill="#366e89")
    stream = BytesIO()
    image.save(stream, format="PNG")
    stream.seek(0)
    return UploadFile(stream, filename=f"trial-{number+1}.png")


def demo_posts(
    db: Session, members: list[UserResponse], groups: list[UUID], uploaded: list[str]
) -> None:
    for i in range(100):
        user = members[i % len(members)]
        lab, _, _, subject, note = LABS[i % len(LABS)]
        sample = ("training set", "holdout set", "challenging cases", "new recordings")[
            i % len(members) // len(LABS)
        ]
        body = f"{lab} | {subject} ({sample}): {UPDATES[i//len(members)]} {note}"
        if db.scalar(select(Post.id).where(Post.author_id == user.id, Post.body == body)):
            continue
        media_ids = []
        if i % 10 == 0:
            file = chart(i)
            try:
                attachment = media.upload_media(db, owner_id=user.id, upload=file)
            finally:
                file.file.close()
            uploaded.extend(attachment.object_keys)
            media_ids.append(attachment.id)
        post = posts.create_post(
            db,
            author=user,
            data=ps.PostCreate(
                body=body,
                media_ids=media_ids,
                community_id=groups[i % len(LABS)] if i % 3 == 0 else None,
            ),
        )
        reader = members[(i + 1) % len(members)]
        posts.set_like(db, user_id=reader.id, post_id=post.id, like=True)
        if i % 2 == 0:
            posts.create_comment(
                db,
                post_id=post.id,
                author=reader,
                data=ps.CommentCreate(body=f"I'll try this check on another sample of {subject}."),
            )


def demo_research(
    db: Session, members: list[UserResponse], topics: dict[str, UUID], tags: dict[str, UUID]
) -> None:
    # Keep the three walkthrough accounts free of implicit article/issue tag signals.
    authors = members[3:]
    for i in range(22):
        lab, topic, tag, subject, note = LABS[i % len(LABS)]
        author = authors[i % len(authors)]
        stage = STAGES[i // len(LABS)] if i < 20 else "Next experiment"
        title = f"{subject.capitalize()}: {stage.lower()} notes"
        tag_ids = [tags[seed.slugify(tag)]]
        if not db.scalar(
            select(Article.id).where(Article.author_id == author.id, Article.title == title)
        ):
            save = articles.publish if i < 20 else articles.save_draft
            save(
                db,
                author,
                ArticleCreate(
                    title=title,
                    body_md=(
                        f"## {stage}\n\n{note}\n\n"
                        f"Compare the observations with the {lab} baseline."
                    ),
                    topic_id=topics[seed.slugify(topic)],
                    tag_ids=tag_ids,
                ),
            )
        if i >= 20:
            continue
        question = f"How should we measure {subject} during the {stage.lower()}?"
        if db.scalar(select(Issue.id).where(Issue.author_id == author.id, Issue.title == question)):
            continue
        issue = issues.create_issue(
            db,
            author,
            qs.IssueCreate(
                title=question,
                body_md=f"Our {lab} runs disagree. Which comparison would isolate the difference?",
                tag_ids=tag_ids,
            ),
        )
        reader = authors[(i + 1) % len(authors)]
        issues.create_reply(
            db,
            reader,
            issue.id,
            qs.IssueReplyCreate(body="Can we compare both runs on the same examples?"),
        )
        solution = issues.create_solution(db, reader, issue.id, qs.SolutionCreate(body_md=note))
        if i % 3 == 0:
            issues.accept_solution(db, author, issue.id, solution.id)
            issues.set_status(db, author, issue.id, IssueStatus.CLOSED)


def populate(
    db: Session, admin_config: seed.AdminConfig, password: str, uploaded: list[str]
) -> None:
    if not 8 <= len(password) <= 128 or password.casefold() in seed._PLACEHOLDERS:
        raise seed.SeedError("Set DEMO_SEED_PASSWORD to a non-placeholder of 8-128 characters.")
    if any(
        password.casefold() in (member_name(h), f"{member_name(h)}@example.com") for h in HANDLES
    ):
        raise seed.SeedError("DEMO_SEED_PASSWORD must differ from every demo username and email.")
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext("aiconnect:seed-demo"))))
    seed.seed(db, admin_config)
    admin = accounts.get_by_identifier(db, admin_config.username)
    if admin.role.name != "admin":
        raise seed.SeedError("SEED_ADMIN_USERNAME must identify the seeded administrator.")
    tags = dict(db.execute(select(Tag.slug, Tag.id)).all())
    topics = dict(db.execute(select(Topic.slug, Topic.id)).all())
    members = demo_members(db, password, tags, random.Random(131))
    groups = demo_communities(db, members, account._user_response(admin))
    demo_posts(db, members, groups, uploaded)
    demo_research(db, members, topics, tags)


def main() -> int:
    uploaded = []
    try:
        # Keep service commits inside savepoints until the complete dataset is ready.
        with (
            engine.begin() as connection,
            Session(
                bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
            ) as db,
        ):
            populate(
                db, seed.admin_config_from_env(), os.environ.get("DEMO_SEED_PASSWORD", ""), uploaded
            )
            db.commit()
    except Exception:
        if uploaded:
            storage.delete_objects(uploaded)
        raise
    return reindex.main([])


if __name__ == "__main__":
    try:
        sys.exit(main())
    except seed.SeedError as error:
        sys.exit(str(error))
