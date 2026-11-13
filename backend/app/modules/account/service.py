"""Business rules and transaction boundaries for the account module."""

import logging
import uuid
from dataclasses import dataclass, field
from typing import Any

from redis import Redis
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.config import get_settings
from app.core.errors import (
    ConflictError,
    FieldError,
    InvalidCredentialsError,
    ServiceUnavailableError,
    TokenInvalidError,
)
from app.core.rate_limit import RateLimit

from . import repository, security, sessions
from .models import User
from .schemas import AccessTokenResponse, LoginRequest, RegisterRequest, UserResponse

logger = logging.getLogger("app.modules.account")


def _user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        role=user.role.name,
        # Presigned avatar URLs are supplied by WBS-4.3; never expose avatar_key.
        avatar_url=None,
    )


def _conflict(fields: list[str]) -> ConflictError:
    return ConflictError(
        "Username or email is already taken.",
        errors=[
            FieldError(field=name, message=f"This {name} is already taken.") for name in fields
        ],
    )


def register(db: Session, data: RegisterRequest) -> UserResponse:
    """Create a member atomically, including case-insensitive concurrent conflicts."""
    try:
        fields = repository.conflicting_fields(db, data.username, str(data.email))
        if fields:
            raise _conflict(fields)
        role = repository.get_role(db, "member")
        if role is None:
            raise ServiceUnavailableError("Account roles are unavailable. Try again later.")
        user = repository.create_user(
            db,
            username=data.username,
            email=str(data.email),
            role=role,
            password_hash=security.hash_password(data.password.get_secret_value()),
        )
        db.commit()
        return _user_response(user)
    except IntegrityError as exc:
        db.rollback()
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        field_name = {"ix_users_username_lower": "username", "ix_users_email_lower": "email"}.get(
            constraint
        )
        if field_name:
            raise _conflict([field_name]) from None
        raise ServiceUnavailableError("Account could not be created. Try again later.") from None
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None


def _access_response(user: User, session_id: uuid.UUID) -> AccessTokenResponse:
    return AccessTokenResponse(
        access_token=security.create_access_token(user.id, session_id, user.role.name),
        expires_in=get_settings().ACCESS_TOKEN_MINUTES * 60,
        user=_user_response(user),
    )


@dataclass(frozen=True)
class AuthResult:
    """Access-token body plus the refresh token, which the router puts only in the cookie."""

    response: AccessTokenResponse
    refresh_token: str = field(repr=False)


def _invalid_token() -> TokenInvalidError:
    return TokenInvalidError("Invalid authentication token.", headers=security.BEARER_HEADERS)


def _login_rule() -> RateLimit:
    settings = get_settings()
    return RateLimit(
        name="login",
        limit=settings.LOGIN_RATE_LIMIT_ATTEMPTS,
        window_seconds=settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    )


def login_rate_limit_keys(identifier: str, client_ip: str | None) -> list[str]:
    """Counters for one sign-in attempt: one per client IP, one per identifier (NFR-07)."""
    keys = [f"identifier:{identifier.strip().casefold()}"]
    if client_ip:
        keys.insert(0, f"ip:{client_ip}")
    return keys


def login(db: Session, redis: Redis, data: LoginRequest, client_ip: str | None) -> AuthResult:
    """Check the rate limit and the password, then register a new session in Redis."""
    rate_limit.enforce(
        redis,
        _login_rule(),
        login_rate_limit_keys(data.identifier, client_ip),
        detail="Too many sign-in attempts. Try again later.",
    )
    try:
        user = repository.get_by_identifier(db, data.identifier)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    password_hash = user.password_hash if user else security.DUMMY_PASSWORD_HASH
    valid = security.verify_password(data.password.get_secret_value(), password_hash)
    if not valid or user is None:
        raise InvalidCredentialsError(
            "Invalid username/email or password.", headers=security.BEARER_HEADERS
        )
    session_id = uuid.uuid4()
    refresh_jti = str(uuid.uuid4())
    sessions.create(redis, session_id, user.id, refresh_jti, security.refresh_lifetime_seconds())
    return AuthResult(
        response=_access_response(user, session_id),
        refresh_token=security.create_refresh_token(user.id, session_id, refresh_jti),
    )


def _claims(token: str | None, expected_type: security.TokenType) -> dict[str, Any]:
    if not token:
        raise _invalid_token()
    return security.decode_token(token, expected_type=expected_type)


def _load_user(db: Session, user_id: uuid.UUID) -> User:
    try:
        user = repository.get_by_id(db, user_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    if user is None:
        raise _invalid_token()
    return user


def refresh(db: Session, redis: Redis, token: str | None) -> AuthResult:
    """Rotate the refresh token (FR-03); a reused refresh token ends its session."""
    claims = _claims(token, "refresh")
    user = _load_user(db, uuid.UUID(claims["sub"]))
    session_id = uuid.UUID(claims["sid"])
    new_jti = str(uuid.uuid4())
    outcome = sessions.rotate(
        redis, session_id, user.id, claims["jti"], new_jti, security.refresh_lifetime_seconds()
    )
    if outcome is sessions.RotateResult.REUSED:
        logger.warning(
            "Refresh token reuse detected; ended session %s of user %s", session_id, user.id
        )
    if outcome is not sessions.RotateResult.ROTATED:
        raise _invalid_token()
    return AuthResult(
        response=_access_response(user, session_id),
        refresh_token=security.create_refresh_token(user.id, session_id, new_jti),
    )


def get_authenticated_user(db: Session, redis: Redis, token: str | None) -> UserResponse:
    """Accept an access token only while its session is live in Redis."""
    claims = _claims(token, "access")
    user_id = uuid.UUID(claims["sub"])
    if not sessions.is_active(redis, uuid.UUID(claims["sid"]), user_id):
        raise _invalid_token()
    return _user_response(_load_user(db, user_id))


def logout(redis: Redis, token: str | None) -> None:
    """End exactly the session of this access token (FR-04); other sessions stay signed in."""
    claims = _claims(token, "access")
    if not sessions.delete(redis, uuid.UUID(claims["sid"]), uuid.UUID(claims["sub"])):
        raise _invalid_token()


def revoke_all_sessions(redis: Redis, user_id: uuid.UUID) -> int:
    """End every session of the user (account deletion in WBS-4.3, admin action in FR-10).

    Access tokens of those sessions stop working at once; returns how many were ended.
    """
    count = sessions.revoke_all(redis, user_id)
    logger.info("Ended all %d sessions of user %s", count, user_id)
    return count
