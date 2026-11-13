"""Argon2id hashing and purpose-bound JWT primitives; no database or HTTP concerns."""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import jwt
from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings
from app.core.errors import TokenExpiredError, TokenInvalidError

_hasher = PasswordHasher(type=Type.ID)
# Compute once, not on every failed request. Unknown accounts perform the same
# Argon2 verification work as an account with a wrong password.
DUMMY_PASSWORD_HASH = _hasher.hash(secrets.token_urlsafe(32))
TokenType = Literal["access", "refresh"]
BEARER_HEADERS = {"WWW-Authenticate": "Bearer"}


def hash_password(password: str) -> str:
    """Hash with Argon2id and an independently generated salt."""
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Return False for a mismatch or invalid stored hash without exposing details."""
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def _create_token(
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    token_type: TokenType,
    role: str | None = None,
    jti: str | None = None,
) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    lifetime = (
        timedelta(minutes=settings.ACCESS_TOKEN_MINUTES)
        if token_type == "access"
        else timedelta(days=settings.REFRESH_TOKEN_DAYS)
    )
    claims: dict[str, Any] = {
        "sub": str(user_id),
        "sid": str(session_id),
        "type": token_type,
        "jti": jti or str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int((now + lifetime).timestamp()),
    }
    if token_type == "access":
        claims["role"] = role
    return jwt.encode(claims, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_access_token(user_id: uuid.UUID, session_id: uuid.UUID, role: str) -> str:
    """Issue an access token for this user and login session."""
    return _create_token(user_id, session_id, "access", role)


def create_refresh_token(user_id: uuid.UUID, session_id: uuid.UUID, jti: str | None = None) -> str:
    """Issue a refresh token without role claims; the session store records its `jti`."""
    return _create_token(user_id, session_id, "refresh", jti=jti)


def refresh_lifetime_seconds() -> int:
    """Lifetime of a refresh token, which is also the TTL of its Redis session."""
    return get_settings().REFRESH_TOKEN_DAYS * 24 * 60 * 60


def decode_token(token: str, *, expected_type: TokenType) -> dict[str, Any]:
    """Verify signature, required claims, expiry and token purpose before use."""
    settings = get_settings()
    required = ["sub", "sid", "type", "jti", "iat", "exp"]
    if expected_type == "access":
        required.append("role")
    try:
        claims = jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": required},
        )
        if claims["type"] != expected_type:
            raise ValueError("Wrong token purpose")
        for name in ("sub", "sid", "jti"):
            if not isinstance(claims[name], str):
                raise ValueError("Invalid identifier")
            uuid.UUID(claims[name])
        if any(type(claims[name]) is not int for name in ("iat", "exp")):
            raise ValueError("Invalid timestamp")
        if claims["exp"] <= claims["iat"]:
            raise ValueError("Invalid lifetime")
        if expected_type == "access" and claims["role"] not in ("member", "admin"):
            raise ValueError("Invalid role")
    except jwt.ExpiredSignatureError:
        raise TokenExpiredError("Token has expired.", headers=BEARER_HEADERS) from None
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise TokenInvalidError("Invalid authentication token.", headers=BEARER_HEADERS) from None
    return claims
