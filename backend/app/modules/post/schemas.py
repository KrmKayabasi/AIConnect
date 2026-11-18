"""Pydantic request and response schemas for the post module."""

from pydantic import BaseModel


class FollowStats(BaseModel):
    """Follow counts and caller relation status returned to Account profiles."""

    follower_count: int = 0
    following_count: int = 0
    followed_by_me: bool = False
