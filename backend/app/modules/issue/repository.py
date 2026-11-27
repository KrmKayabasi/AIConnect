"""SQLAlchemy 2.x database queries for the issue module."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import IssueTag


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).where(IssueTag.tag_id == tag_id))
