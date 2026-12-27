"""Public API of the community module.

Other modules (Post in WBS-8.1b) check community access through these functions and
never import Community models or its repository. Account deletion calls
`handle_user_deletion` before it deletes the user row (FR-86).
"""

from . import schemas, service
from .service import (
    approved_names,
    ensure_community_admin,
    ensure_member,
    get_member_role,
    handle_user_deletion,
    is_available,
)

__all__ = [
    "approved_names",
    "ensure_community_admin",
    "ensure_member",
    "get_member_role",
    "handle_user_deletion",
    "is_available",
    "schemas",
    "service",
]
