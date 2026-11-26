"""Business rules and transaction boundaries for the issue module."""

import uuid

from sqlalchemy.orm import Session

from . import repository


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    """Return the number of links for the taxonomy deletion check."""
    return repository.count_tag_usage(db, tag_id)
