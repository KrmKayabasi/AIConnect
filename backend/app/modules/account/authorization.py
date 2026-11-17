"""Public authorship guard shared by feature services (FR-08, US-03)."""

from uuid import UUID

from app.core.errors import ForbiddenError

from .schemas import UserResponse


def ensure_author(author_id: UUID, user: UserResponse) -> None:
    """Require authorship, including for platform admins; call after visibility checks."""
    if author_id != user.id:
        raise ForbiddenError("Only the author may change this resource.")
