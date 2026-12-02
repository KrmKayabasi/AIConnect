"""Fixtures shared by the issue tests."""

import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.redis import get_redis
from app.main import create_app
from app.modules.account.models import Role, User
from app.modules.issue.models import Issue
from tests.factories import make_tag, seed_roles


@pytest.fixture
def committed(test_engine, test_redis):
    """An app whose requests use their own sessions and transactions, and committed rows.

    Each request session waits at most 5 s for a row lock, so a wrong lock fails
    the request instead of hanging the test.
    """
    rows: dict[str, list] = {"issues": [], "users": []}
    created_roles = False
    try:
        with Session(test_engine) as db:
            if not db.scalar(select(Role.id).limit(1)):
                seed_roles(db)
                db.commit()
                created_roles = True
        application = create_app()

        def independent_session():
            with Session(test_engine) as db:
                db.execute(text("SET LOCAL lock_timeout = '5s'"))
                yield db

        application.dependency_overrides[get_db] = independent_session
        application.dependency_overrides[get_redis] = lambda: test_redis
        yield application, rows
    finally:
        with Session(test_engine) as db:
            db.execute(delete(Issue).where(Issue.id.in_(rows["issues"])))
            db.execute(delete(User).where(User.id.in_(rows["users"])))
            if created_roles:
                db.execute(delete(Role))
            db.commit()


@pytest.fixture
def opening(session):
    return {
        "title": "  Why does\r\nrecall drop? ",
        "body_md": "## Context\n\nRecall drops on **long** queries.\r\n",
        "tag_ids": [str(make_tag(session).id)],
    }
