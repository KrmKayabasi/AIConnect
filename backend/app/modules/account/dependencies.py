"""Public bearer dependency. All account lookup stays behind the service layer."""

from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.deps import DbSession
from app.core.errors import ForbiddenError
from app.core.redis import RedisClient

from . import service
from .schemas import UserResponse

_bearer = HTTPBearer(auto_error=False, scheme_name="BearerAuth", bearerFormat="JWT")


def bearer_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> str | None:
    return credentials.credentials if credentials else None


BearerToken = Annotated[str | None, Depends(bearer_token)]


def get_current_user(db: DbSession, redis: RedisClient, token: BearerToken) -> UserResponse:
    """Resolve the user of a valid access token whose session is live; 503 if Redis is down."""
    return service.get_authenticated_user(db, redis, token)


CurrentUser = Annotated[UserResponse, Depends(get_current_user)]


def get_optional_user(db: DbSession, redis: RedisClient, token: BearerToken) -> UserResponse | None:
    """None for a request without a token; a token that is sent must still be valid (401)."""
    return None if token is None else service.get_authenticated_user(db, redis, token)


OptionalUser = Annotated[UserResponse | None, Depends(get_optional_user)]


def get_admin_user(user: CurrentUser) -> UserResponse:
    """Require the current database-backed platform role; community roles do not apply."""
    if user.role != "admin":
        raise ForbiddenError("A platform administrator is required.")
    return user


AdminUser = Annotated[UserResponse, Depends(get_admin_user)]
