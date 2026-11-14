"""Seed the data AI Connect needs to run: the administrator and the starter taxonomy.

This is required data, not demo content: one administrator account (administrators are
created by seeding, not registration), the article topics and the shared tags. Demo
users, posts and so on belong to WBS-13.1 and are not seeded here.

The script is idempotent: running it again creates nothing new. Run it after the
database migrations have been applied:

    make seed          # docker compose run --rm migrator python scripts/seed.py

The administrator's credentials come from the environment, never from this file:

    SEED_ADMIN_USERNAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD

There is no default password. The script stops with a clear message when one of these
is missing or still set to a placeholder.
"""

from __future__ import annotations

import os
import re
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, or_, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.modules.account import repository, security  # noqa: E402
from app.modules.article.models import Tag, Topic  # noqa: E402

# Broad article categories (administrators manage these later through the taxonomy UI).
TOPICS: tuple[str, ...] = (
    "Computer Vision",
    "Natural Language Processing",
    "Reinforcement Learning",
    "Generative Models",
    "MLOps",
    "Robotics",
    "Speech and Audio",
    "AI Ethics and Safety",
)

# Starter tags for articles, issues and interest selection.
TAGS: tuple[str, ...] = (
    "llm",
    "fine-tuning",
    "pytorch",
    "tensorflow",
    "jax",
    "transformers",
    "diffusion models",
    "object detection",
    "image segmentation",
    "deployment",
    "quantization",
    "rag",
    "prompt engineering",
    "reinforcement learning",
    "robotics",
    "speech recognition",
    "datasets",
    "model evaluation",
    "gpu",
    "onnx",
)

# A value equal to one of these (case-insensitive) counts as "not set".
_PLACEHOLDERS = frozenset(
    {
        "",
        "change-me",
        "changeme",
        "change_me",
        "replace-me",
        "your-password-here",
        "your-password",
        "placeholder",
    }
)

_USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,30}$")


class SeedError(Exception):
    """A problem that should stop the seed with a clear message, not a traceback."""


@dataclass(frozen=True)
class AdminConfig:
    """The administrator credentials read from the environment."""

    username: str
    email: str
    password: str


def slugify(value: str) -> str:
    """Lowercase ASCII slug: 'Object Detection' -> 'object-detection'."""
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")


def _required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if value.casefold() in _PLACEHOLDERS:
        raise SeedError(
            f"{name} is not set (or is a placeholder). Set SEED_ADMIN_USERNAME, "
            "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD, then run `make seed`."
        )
    return value


def admin_config_from_env() -> AdminConfig:
    """Read and validate the administrator credentials from the environment."""
    username = _required_env("SEED_ADMIN_USERNAME")
    email = _required_env("SEED_ADMIN_EMAIL")
    password = _required_env("SEED_ADMIN_PASSWORD")
    if not _USERNAME_RE.match(username):
        raise SeedError(
            "SEED_ADMIN_USERNAME must be 3-30 characters of letters, digits or underscore."
        )
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        raise SeedError("SEED_ADMIN_EMAIL must be a valid email address.")
    if len(password) < 8:
        raise SeedError("SEED_ADMIN_PASSWORD must be at least 8 characters long.")
    return AdminConfig(username=username, email=email, password=password)


def seed_admin(db: Session, admin: AdminConfig) -> str:
    """Create the administrator if it is not there yet. Returns 'created' or 'exists'."""
    if repository.get_by_identifier(db, admin.username) is not None:
        return "exists"
    conflicts = repository.conflicting_fields(db, admin.username, admin.email)
    if conflicts:
        raise SeedError(
            "Cannot create the administrator: "
            f"{', '.join(conflicts)} already used by another account."
        )
    role = repository.get_role(db, "admin")
    if role is None:
        raise SeedError("The 'admin' role is missing. Apply the migrations before seeding.")
    repository.create_user(
        db,
        username=admin.username,
        email=admin.email,
        password_hash=security.hash_password(admin.password),
        role=role,
    )
    return "created"


def seed_topics(db: Session) -> int:
    """Insert any missing topics. Returns how many were created."""
    created = 0
    for name in TOPICS:
        slug = slugify(name)
        exists = db.scalar(
            select(Topic.id).where(or_(Topic.slug == slug, func.lower(Topic.name) == name.lower()))
        )
        if exists is None:
            db.add(Topic(name=name, slug=slug))
            created += 1
    db.flush()
    return created


def seed_tags(db: Session) -> int:
    """Insert any missing tags (identified by their unique slug). Returns how many were created."""
    created = 0
    for name in TAGS:
        slug = slugify(name)
        if db.scalar(select(Tag.id).where(Tag.slug == slug)) is None:
            db.add(Tag(name=name, slug=slug))
            created += 1
    db.flush()
    return created


def seed(db: Session, admin: AdminConfig) -> dict[str, object]:
    """Apply every seed step in one unit of work. The caller commits."""
    summary: dict[str, object] = {
        "admin": seed_admin(db, admin),
        "topics_created": seed_topics(db),
        "tags_created": seed_tags(db),
    }
    return summary


def main() -> int:
    """Entry point for `python scripts/seed.py`. Returns a process exit code."""
    from app.core.database import SessionLocal

    try:
        admin = admin_config_from_env()
    except SeedError as exc:
        print(f"seed: {exc}", file=sys.stderr)
        return 1

    db = SessionLocal()
    try:
        summary = seed(db, admin)
        db.commit()
    except SeedError as exc:
        db.rollback()
        print(f"seed: {exc}", file=sys.stderr)
        return 1
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

    print(
        "seed: administrator {admin}, {topics_created} new topics, {tags_created} new tags.".format(
            **summary
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
