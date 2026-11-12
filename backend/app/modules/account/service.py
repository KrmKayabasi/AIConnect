"""Business rules and transaction boundaries for the account module."""

import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import (
    ConflictError,
    FieldError,
    InvalidCredentialsError,
    ServiceUnavailableError,
    TokenInvalidError,
)

from . import repository, security
from .models import User
from .schemas import AccessTokenResponse, LoginRequest, RegisterRequest, UserResponse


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
class LoginResult:
    response: AccessTokenResponse
    refresh_token: str = field(repr=False)


def login(db: Session, data: LoginRequest) -> LoginResult:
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
    return LoginResult(
        response=_access_response(user, session_id),
        refresh_token=security.create_refresh_token(user.id, session_id),
    )


def _token_user(
    db: Session, token: str | None, expected_type: security.TokenType
) -> tuple[User, dict[str, Any]]:
    if not token:
        raise TokenInvalidError("Invalid authentication token.", headers=security.BEARER_HEADERS)
    claims = security.decode_token(token, expected_type=expected_type)
    try:
        user = repository.get_by_id(db, uuid.UUID(claims["sub"]))
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    if user is None:
        raise TokenInvalidError("Invalid authentication token.", headers=security.BEARER_HEADERS)
    return user, claims


def refresh(db: Session, token: str | None) -> AccessTokenResponse:
    """Retain sid; refresh-token rotation and Redis revocation belong to WBS-4.1b."""
    user, claims = _token_user(db, token, "refresh")
    return _access_response(user, uuid.UUID(claims["sid"]))


def get_authenticated_user(db: Session, token: str | None) -> UserResponse:
    user, _claims = _token_user(db, token, "access")
    return _user_response(user)
