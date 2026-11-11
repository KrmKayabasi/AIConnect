"""HTTP route definitions for the account module."""

from typing import Annotated

from fastapi import APIRouter, Cookie, Response, status

from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import ErrorResponse

from . import service
from .dependencies import CurrentUser
from .schemas import AccessTokenResponse, LoginRequest, RegisterRequest, UserResponse

router = APIRouter()
_ERRORS = {401: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}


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
    responses={**_ERRORS, 422: {"model": ErrorResponse}},
    summary="Sign in with username or email (FR-02)",
    description="Returns an access token and user; sets the HttpOnly refresh_token cookie.",
)
def login(data: LoginRequest, db: DbSession, response: Response) -> AccessTokenResponse:
    result = service.login(db, data)
    settings = get_settings()
    response.set_cookie(
        key="refresh_token",
        value=result.refresh_token,
        max_age=settings.REFRESH_TOKEN_DAYS * 24 * 60 * 60,
        path=f"{settings.API_V1_PREFIX}/auth",
        httponly=True,
        secure=settings.ENVIRONMENT == "production",
        samesite="strict",
    )
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return result.response


@router.post(
    "/auth/refresh",
    response_model=AccessTokenResponse,
    responses=_ERRORS,
    summary="Refresh the access token (FR-03)",
    description="Uses only the refresh_token cookie. Rotation/revocation is added in WBS-4.1b.",
)
def refresh(
    db: DbSession,
    response: Response,
    refresh_token: Annotated[str | None, Cookie(include_in_schema=True)] = None,
) -> AccessTokenResponse:
    result = service.refresh(db, refresh_token)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return result


@router.get(
    "/users/me",
    response_model=UserResponse,
    responses=_ERRORS,
    summary="Get the signed-in user",
)
def me(user: CurrentUser) -> UserResponse:
    return user
