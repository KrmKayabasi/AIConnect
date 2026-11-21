"""Public API of the community module.

Other modules (Post in WBS-8.1b) check community access through these functions and
never import Community models or its repository.
"""

from . import schemas, service
from .service import ensure_community_admin, ensure_member, get_member_role, is_available

__all__ = [
    "ensure_community_admin",
    "ensure_member",
    "get_member_role",
    "is_available",
    "schemas",
    "service",
]
