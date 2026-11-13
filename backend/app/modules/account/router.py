"""HTTP route definitions for the account module."""

from typing import Annotated

from fastapi import APIRouter, Cookie, Request, Response, status

from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import ErrorResponse
from app.core.redis import RedisClient

from . import service
from .dependencies import BearerToken, CurrentUser
from .schemas import AccessTokenResponse, LoginRequest, RegisterRequest, UserResponse

router = APIRouter()
_ERRORS = {401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}
REFRESH_COOKIE = "refresh_token"


def _cookie_options() -> dict:
    settings = get_settings()
    return {
        "path": f"{settings.API_V1_PREFIX}/auth",
        "httponly": True,
        "secure": settings.ENVIRONMENT == "production",
        "samesite": "strict",
    }


def _token_response(response: Response, result: service.AuthResult) -> AccessTokenResponse:
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=result.refresh_token,
        max_age=get_settings().REFRESH_TOKEN_DAYS * 24 * 60 * 60,
        **_cookie_options(),
    )
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return result.response


@router.post(
    "/auth/register",
    status_code=status.HTTP_201_CREATED,
    response_model=UserResponse,
    responses={
        409: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Register a member account (FR-01)",
    description="Creates a member with display_name = username. No tokens; sign in next.",
)
def register(data: RegisterRequest, db: DbSession) -> UserResponse:
    return service.register(db, data)


@router.post(
    "/auth/login",
    response_model=AccessTokenResponse,
    responses={**_ERRORS, 422: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
    summary="Sign in with username or email (FR-02)",
    description=(
        "Returns an access token and user; sets the HttpOnly refresh_token cookie and starts "
        "a new session. Attempts are rate limited per client IP and per identifier (429 "
        "with Retry-After)."
    ),
)
def login(
    data: LoginRequest,
    request: Request,
    db: DbSession,
    redis: RedisClient,
    response: Response,
) -> AccessTokenResponse:
    client_ip = request.client.host if request.client else None
    return _token_response(response, service.login(db, redis, data, client_ip))


@router.post(
    "/auth/refresh",
    response_model=AccessTokenResponse,
    responses=_ERRORS,
    summary="Refresh the access token (FR-03)",
    description=(
        "Uses only the refresh_token cookie and replaces it with a new one. A refresh token "
        "that was already used is rejected and ends its session."
    ),
)
def refresh(
    db: DbSession,
    redis: RedisClient,
    response: Response,
    refresh_token: Annotated[str | None, Cookie(include_in_schema=True)] = None,
) -> AccessTokenResponse:
    return _token_response(response, service.refresh(db, redis, refresh_token))


@router.post(
    "/auth/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_ERRORS,
    summary="Sign out of the current session (FR-04)",
    description=(
        "Ends the session of this access token and clears the refresh_token cookie. "
        "The user's other sessions stay signed in."
    ),
)
def logout(redis: RedisClient, token: BearerToken) -> Response:
    service.logout(redis, token)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(key=REFRESH_COOKIE, **_cookie_options())
    return response


@router.get(
    "/users/me",
    response_model=UserResponse,
    responses=_ERRORS,
    summary="Get the signed-in user",
)
def me(user: CurrentUser) -> UserResponse:
    return user
