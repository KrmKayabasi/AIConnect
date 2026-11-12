"""Public bearer dependency. All account lookup stays behind the service layer."""

from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.deps import DbSession

from . import service
from .schemas import UserResponse

_bearer = HTTPBearer(auto_error=False, scheme_name="BearerAuth", bearerFormat="JWT")


def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> UserResponse:
    return service.get_authenticated_user(db, credentials.credentials if credentials else None)


CurrentUser = Annotated[UserResponse, Depends(get_current_user)]
