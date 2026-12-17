"""HTTP route definitions for the account module."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Cookie, File, Request, Response, UploadFile, status

from app.core.config import get_settings
from app.core.deps import DbSession
from app.core.errors import ErrorResponse, validation_error
from app.core.redis import RedisClient

from . import service
from .dependencies import BearerToken, CurrentUser
from .schemas import (
    AccessTokenResponse,
    AINoticeAcknowledgement,
    AINoticeResponse,
    AvatarResponse,
    DeleteAccountRequest,
    LoginRequest,
    PlatformStatsResponse,
    ProfileUpdate,
    RegisterRequest,
    UserProfileResponse,
    UserResponse,
)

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
        429: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Register a member account (FR-01)",
    description=(
        "Creates a member with display_name = username. No tokens; sign in next. Refused "
        "(429 with Retry-After) while the client IP is locked out by the sign-in rate limit."
    ),
)
def register(
    data: RegisterRequest, request: Request, db: DbSession, redis: RedisClient
) -> UserResponse:
    client_ip = request.client.host if request.client else None
    service.ensure_registration_allowed(redis, client_ip)
    return service.register(db, data)


@router.get(
    "/auth/stats",
    response_model=PlatformStatsResponse,
    responses={503: {"model": ErrorResponse}},
    summary="Public member and community counts",
    description=(
        "Counts of registered members and approved communities, for the sign-in and "
        "sign-up pages. Needs no authentication."
    ),
)
def platform_stats(db: DbSession) -> PlatformStatsResponse:
    return service.platform_stats(db)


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


# Register static /users/me* and /users/by-username/* routes before /users/{user_id}.
@router.get(
    "/users/me",
    response_model=UserResponse,
    responses=_ERRORS,
    summary="Get the signed-in user",
)
def me(user: CurrentUser) -> UserResponse:
    return user


@router.patch(
    "/users/me",
    response_model=UserProfileResponse,
    responses={**_ERRORS, 422: {"model": ErrorResponse}},
    summary="Update own profile (FR-06)",
    description=(
        "Updates display_name, bio and/or interest_tag_ids. Unknown fields such as username, "
        "email or role are rejected with 422."
    ),
)
def update_me(data: ProfileUpdate, user: CurrentUser, db: DbSession) -> UserProfileResponse:
    return service.update_profile(db, user.id, data)


@router.get(
    "/users/me/ai-notice",
    response_model=AINoticeResponse,
    responses=_ERRORS,
    summary="Get the AI usage notice and acknowledgement (FR-69)",
)
def get_ai_notice(user: CurrentUser, db: DbSession) -> AINoticeResponse:
    return service.get_ai_notice(db, user.id)


@router.put(
    "/users/me/ai-notice",
    response_model=AINoticeResponse,
    responses={**_ERRORS, 422: {"model": ErrorResponse}},
    summary="Acknowledge the AI usage notice (FR-69)",
    description="Records acknowledgement once; acknowledging again is a no-op.",
)
def acknowledge_ai_notice(
    data: AINoticeAcknowledgement, user: CurrentUser, db: DbSession
) -> AINoticeResponse:
    if not data.acknowledged:
        raise validation_error("acknowledged", "Acknowledgement must be true.")
    return service.acknowledge_ai_notice(db, user.id)


@router.put(
    "/users/me/avatar",
    response_model=AvatarResponse,
    responses={
        200: {"model": AvatarResponse, "description": "Avatar replaced."},
        201: {"model": AvatarResponse, "description": "Avatar uploaded for the first time."},
        **_ERRORS,
        422: {"model": ErrorResponse},
    },
    summary="Upload or replace own avatar (FR-07)",
    description=(
        "Validates JPEG, PNG or WebP images up to 5 MiB by magic bytes, strips EXIF "
        "metadata, center-crops and resizes to 256x256, and stores as WebP."
    ),
)
def put_avatar(
    user: CurrentUser,
    db: DbSession,
    response: Response,
    file: Annotated[UploadFile, File()],
) -> AvatarResponse:
    result = service.upload_avatar(db, user.id, file)
    response.status_code = status.HTTP_201_CREATED if result.created else status.HTTP_200_OK
    return result.response


@router.delete(
    "/users/me/avatar",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses=_ERRORS,
    summary="Remove own avatar (FR-07)",
)
def delete_avatar(user: CurrentUser, db: DbSession) -> Response:
    service.delete_avatar(db, user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/users/me/deletion",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    responses={
        **_ERRORS,
        403: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
    },
    summary="Delete own account (FR-10, UC-05)",
    description=(
        "Requires the current password, deletes the account and authored content, revokes all "
        "sessions, removes stored media objects, and clears the refresh cookie."
    ),
)
def delete_me(
    data: DeleteAccountRequest,
    request: Request,
    user: CurrentUser,
    db: DbSession,
    redis: RedisClient,
) -> Response:
    client_ip = request.client.host if request.client else None
    service.delete_account(db, redis, user.id, data, client_ip)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie(key=REFRESH_COOKIE, **_cookie_options())
    return response


@router.get(
    "/users/by-username/{username}",
    response_model=UserProfileResponse,
    responses={**_ERRORS, 404: {"model": ErrorResponse}},
    summary="Get user profile by username (FR-05)",
    description="Case-insensitive lookup returning the public profile without email.",
)
def get_user_by_username(
    username: str,
    user: CurrentUser,
    db: DbSession,
) -> UserProfileResponse:
    return service.get_profile_by_username(db, username, viewer_id=user.id)


@router.get(
    "/users/{user_id}",
    response_model=UserProfileResponse,
    responses={**_ERRORS, 404: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    summary="Get user profile by ID (FR-05)",
    description="Returns the public profile without email.",
)
def get_user_by_id(
    user_id: uuid.UUID,
    user: CurrentUser,
    db: DbSession,
) -> UserProfileResponse:
    return service.get_profile_by_id(db, user_id, viewer_id=user.id)
