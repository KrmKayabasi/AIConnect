"""Tests for the seed script: idempotency, the admin, and the credential guard."""

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.account.models import Role, User
from app.modules.article.models import Tag, Topic
from scripts import seed
from scripts.seed import TAGS, TOPICS, AdminConfig, SeedError, admin_config_from_env, slugify
from tests.postgres import requires_postgres

pytestmark = requires_postgres

ADMIN = AdminConfig(username="root_admin", email="admin@aiconnect.test", password="s3cret-password")


def _counts(db: Session) -> tuple[int, int, int]:
    return (
        db.scalar(select(func.count()).select_from(User)),
        db.scalar(select(func.count()).select_from(Topic)),
        db.scalar(select(func.count()).select_from(Tag)),
    )


def test_seed_creates_admin_topics_and_tags(session: Session) -> None:
    summary = seed.seed(session, ADMIN)

    assert summary == {
        "admin": "created",
        "topics_created": len(TOPICS),
        "tags_created": len(TAGS),
    }
    users, topics, tags = _counts(session)
    assert (users, topics, tags) == (1, len(TOPICS), len(TAGS))

    admin = session.scalar(select(User).where(User.username == ADMIN.username))
    assert admin is not None
    assert admin.role.name == "admin"
    assert admin.display_name == ADMIN.username
    assert admin.password_hash != ADMIN.password  # stored hashed, never in plain text


def test_seed_is_idempotent(session: Session) -> None:
    seed.seed(session, ADMIN)
    before = _counts(session)

    second = seed.seed(session, ADMIN)

    assert second == {"admin": "exists", "topics_created": 0, "tags_created": 0}
    assert _counts(session) == before


def test_seed_needs_the_admin_role(session: Session) -> None:
    session.execute(Role.__table__.delete().where(Role.name == "admin"))
    session.flush()

    with pytest.raises(SeedError, match="admin.*role"):
        seed.seed(session, ADMIN)


def test_admin_email_taken_by_another_account_is_reported(session: Session) -> None:
    member_role = seed.repository.get_role(session, "member")
    seed.repository.create_user(
        session,
        username="someone_else",
        email=ADMIN.email,
        password_hash="x",
        role=member_role,
    )
    session.flush()

    with pytest.raises(SeedError, match="already used"):
        seed.seed(session, ADMIN)


@pytest.mark.parametrize(
    ("name", "slug"),
    [("Object Detection", "object-detection"), ("fine-tuning", "fine-tuning"), ("LLM", "llm")],
)
def test_slugify(name: str, slug: str) -> None:
    assert slugify(name) == slug


def test_starter_tags_and_topics_cover_the_spec_examples() -> None:
    topic_names = set(TOPICS)
    tag_names = set(TAGS)
    assert {"Computer Vision", "Natural Language Processing"} <= topic_names
    required = {"fine-tuning", "llm", "pytorch", "deployment", "object detection", "robotics"}
    assert required <= tag_names


def test_missing_password_stops_with_a_message(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SEED_ADMIN_USERNAME", "root_admin")
    monkeypatch.setenv("SEED_ADMIN_EMAIL", "admin@aiconnect.test")
    monkeypatch.delenv("SEED_ADMIN_PASSWORD", raising=False)

    with pytest.raises(SeedError, match="SEED_ADMIN_PASSWORD"):
        admin_config_from_env()


def test_placeholder_password_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SEED_ADMIN_USERNAME", "root_admin")
    monkeypatch.setenv("SEED_ADMIN_EMAIL", "admin@aiconnect.test")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "change-me")

    with pytest.raises(SeedError, match="placeholder"):
        admin_config_from_env()


def test_valid_environment_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SEED_ADMIN_USERNAME", "root_admin")
    monkeypatch.setenv("SEED_ADMIN_EMAIL", "admin@aiconnect.test")
    monkeypatch.setenv("SEED_ADMIN_PASSWORD", "s3cret-password")

    assert admin_config_from_env() == ADMIN
