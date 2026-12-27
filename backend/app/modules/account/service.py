"""Business rules and transaction boundaries for the account module."""

import logging
import uuid
from collections.abc import Iterable, Iterator, Sequence
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from fastapi import UploadFile
from redis import Redis
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import images, rate_limit, storage, uploads
from app.core.config import get_settings
from app.core.errors import (
    ConflictError,
    FieldError,
    ForbiddenError,
    InvalidCredentialsError,
    NotFoundError,
    ServiceUnavailableError,
    TokenInvalidError,
    validation_error,
)
from app.core.outbox import record_event
from app.core.pagination import iterate_by_id
from app.core.rate_limit import RateLimit
from app.modules.article import service as article_service
from app.modules.article.schemas import TagResponse
from app.modules.post import service as post_service

from . import repository, security, sessions
from .models import User
from .schemas import (
    AccessTokenResponse,
    AINoticeResponse,
    AvatarResponse,
    DeleteAccountRequest,
    LoginRequest,
    PlatformStatsResponse,
    ProfileUpdate,
    PublicUser,
    RegisterRequest,
    UserProfileResponse,
    UserResponse,
    UserSearchDocument,
)

logger = logging.getLogger("app.modules.account")


def _avatar_url(avatar_key: str | None) -> str | None:
    if not avatar_key:
        return None
    return storage.presigned_get_url(avatar_key)


def _user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        role=user.role.name,
        avatar_url=_avatar_url(user.avatar_key),
    )


def _public_user(user: User) -> PublicUser:
    return PublicUser(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        avatar_url=_avatar_url(user.avatar_key),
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
        record_event(db, event_type="user.created", entity_type="user", entity_id=user.id)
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


@dataclass(frozen=True)
class AvatarResult:
    """Avatar response plus whether this upload created the user's first avatar (201 vs 200)."""

    response: AvatarResponse
    created: bool


def _invalid_token() -> TokenInvalidError:
    return TokenInvalidError("Invalid authentication token.", headers=security.BEARER_HEADERS)


def _login_rule() -> RateLimit:
    settings = get_settings()
    return RateLimit(
        name="login",
        limit=settings.LOGIN_RATE_LIMIT_ATTEMPTS,
        window_seconds=settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    )


def _deletion_rule() -> RateLimit:
    settings = get_settings()
    return RateLimit(
        name="account_deletion",
        limit=settings.LOGIN_RATE_LIMIT_ATTEMPTS,
        window_seconds=settings.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    )


def login_rate_limit_keys(identifier: str, client_ip: str | None) -> list[str]:
    """Counters for one sign-in attempt: one per client IP, one per identifier (NFR-07)."""
    keys = [f"identifier:{identifier.strip().casefold()}"]
    if client_ip:
        keys.insert(0, f"ip:{client_ip}")
    return keys


def deletion_rate_limit_keys(user_id: uuid.UUID, client_ip: str | None) -> list[str]:
    """Counters for account-deletion password checks: one per client IP, one per user."""
    keys = [f"user:{user_id}"]
    if client_ip:
        keys.insert(0, f"ip:{client_ip}")
    return keys


def ensure_registration_allowed(redis: Redis, client_ip: str | None) -> None:
    """Refuse registration (429) while the client IP is locked out of sign-in (NFR-07).

    Only reads the sign-in counter; registering does not count as a sign-in attempt.
    Registration does not depend on the session store (NFR-23), so when Redis is down
    the check is skipped rather than refusing the registration.
    """
    if not client_ip:
        return
    try:
        rate_limit.check(
            redis,
            _login_rule(),
            [f"ip:{client_ip}"],
            detail="Too many sign-in attempts from this address. Try again later.",
        )
    except ServiceUnavailableError:
        logger.warning("Rate-limit store unavailable; registration IP check skipped.")


def platform_stats(db: Session) -> PlatformStatsResponse:
    """Real member and community counts for the guest pages (no figures are hard-coded)."""
    # Imported here: the community module imports account schemas at load time.
    from app.modules.community import service as community_service

    try:
        members = repository.count_users(db)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    return PlatformStatsResponse(members=members, communities=community_service.count_approved(db))


def login(db: Session, redis: Redis, data: LoginRequest, client_ip: str | None) -> AuthResult:
    """Check the rate limit and the password, then register a new session in Redis.

    Only failed attempts use up the limit: a successful sign-in gives its hit back, so
    signing in and out repeatedly (or several people behind one address) never locks
    anyone out (NFR-07).
    """
    keys = login_rate_limit_keys(data.identifier, client_ip)
    rate_limit.enforce(
        redis,
        _login_rule(),
        keys,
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
    rate_limit.refund(redis, _login_rule(), keys)
    return AuthResult(
        response=_access_response(user, session_id),
        refresh_token=security.create_refresh_token(user.id, session_id, refresh_jti),
    )


def _claims(token: str | None, expected_type: security.TokenType) -> dict[str, Any]:
    if not token:
        raise _invalid_token()
    return security.decode_token(token, expected_type=expected_type)


def _load_user(db: Session, user_id: uuid.UUID, *, for_update: bool = False) -> User:
    try:
        user = (
            repository.get_by_id(db, user_id, for_update=True)
            if for_update
            else repository.get_by_id(db, user_id)
        )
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


def get_public_users(db: Session, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, PublicUser]:
    """Return minimal public user summaries keyed by user ID (the sole cross-module read API)."""
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        return {}
    try:
        users = repository.get_by_ids(db, unique_ids)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    return {user.id: _public_user(user) for user in users}


def get_interest_tag_ids(db: Session, user_id: uuid.UUID) -> set[uuid.UUID]:
    """Return the member's selected interest tag IDs (FR-06, FR-54)."""
    try:
        return set(repository.get_interest_tag_ids(db, user_id))
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None


def shared_interest_user_counts(
    db: Session,
    user_id: uuid.UUID,
    *,
    exclude_user_ids: Iterable[uuid.UUID] = (),
) -> dict[uuid.UUID, int]:
    """Return ``{candidate_id: shared_tag_count}`` for shared interest tags with caller."""
    excluded = list(dict.fromkeys(exclude_user_ids))
    try:
        return repository.count_shared_interest_users(db, user_id, excluded)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None


def list_user_ids(
    db: Session,
    *,
    exclude_user_ids: Iterable[uuid.UUID] = (),
    limit: int,
) -> list[uuid.UUID]:
    """Return up to ``limit`` user IDs ordered ascending by UUID for bounded fallbacks."""
    if limit <= 0:
        return []
    excluded = list(dict.fromkeys(exclude_user_ids))
    try:
        return repository.list_user_ids(db, exclude_user_ids=excluded, limit=limit)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None


def _profile_response(
    db: Session,
    user: User,
    *,
    viewer_id: uuid.UUID,
    tags_by_id: dict[uuid.UUID, TagResponse] | None = None,
) -> UserProfileResponse:
    if tags_by_id is None:
        try:
            tag_ids = repository.get_interest_tag_ids(db, user.id)
        except SQLAlchemyError:
            raise ServiceUnavailableError(
                "Account service is unavailable. Try again later."
            ) from None
        tags_by_id = article_service.get_tags(db, tag_ids)

    interest_tags = sorted(tags_by_id.values(), key=lambda tag: (tag.name.casefold(), tag.id))
    stats = post_service.follow_stats(db, user.id, viewer_id=viewer_id)
    return UserProfileResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        bio=user.bio,
        avatar_url=_avatar_url(user.avatar_key),
        interest_tags=interest_tags,
        follower_count=stats.follower_count,
        following_count=stats.following_count,
        followed_by_me=stats.followed_by_me,
    )


def get_profile_by_id(
    db: Session,
    user_id: uuid.UUID,
    *,
    viewer_id: uuid.UUID,
) -> UserProfileResponse:
    """Return a member's public profile by UUID (without email)."""
    try:
        user = repository.get_by_id(db, user_id)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    if user is None:
        raise NotFoundError("User not found.")
    return _profile_response(db, user, viewer_id=viewer_id)


def get_profile_by_username(
    db: Session,
    username: str,
    *,
    viewer_id: uuid.UUID,
) -> UserProfileResponse:
    """Return a member's public profile by username, ignoring case (without email)."""
    try:
        user = repository.get_by_username(db, username)
    except SQLAlchemyError:
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None
    if user is None:
        raise NotFoundError("User not found.")
    return _profile_response(db, user, viewer_id=viewer_id)


def update_profile(
    db: Session,
    user_id: uuid.UUID,
    data: ProfileUpdate,
) -> UserProfileResponse:
    """Update the caller's display name, bio, and/or interest tags (FR-06)."""
    tags_by_id: dict[uuid.UUID, TagResponse] | None = None
    if "interest_tag_ids" in data.model_fields_set:
        tag_ids = data.interest_tag_ids or []
        tags = article_service.validate_tag_ids(db, tag_ids, field="interest_tag_ids")
        tags_by_id = {tag.id: tag for tag in tags}

    user = _load_user(db, user_id, for_update=True)
    try:
        if "display_name" in data.model_fields_set and data.display_name is not None:
            user.display_name = data.display_name
        if "bio" in data.model_fields_set:
            user.bio = data.bio
        if "interest_tag_ids" in data.model_fields_set:
            repository.replace_user_interests(db, user.id, data.interest_tag_ids or [])
        record_event(db, event_type="user.updated", entity_type="user", entity_id=user.id)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None

    return _profile_response(db, user, viewer_id=user.id, tags_by_id=tags_by_id)


_AVATAR_MAX_EDGE = 256


def upload_avatar(db: Session, user_id: uuid.UUID, upload: UploadFile) -> AvatarResult:
    """Validate, normalize to 256x256 WebP, and store a new avatar (FR-07)."""
    settings = get_settings()
    try:
        _detected, raw_buffer, _raw_size = uploads.check_upload(
            upload.file,
            allowed_kinds=settings.AVATAR_ALLOWED_KINDS,
            image_max_bytes=settings.AVATAR_MAX_BYTES,
            video_max_bytes=0,
        )
    except uploads.UploadRejected as exc:
        raise validation_error("file", str(exc)) from None

    try:
        stream, size = images.normalize_image(raw_buffer, max_edge=_AVATAR_MAX_EDGE, square=True)
    except images.InvalidImageError as exc:
        raise validation_error("file", str(exc)) from None
    finally:
        raw_buffer.close()

    try:
        user = _load_user(db, user_id, for_update=True)
        old_key = user.avatar_key
        new_key = uploads.avatar_object_key(user_id, "webp")
        try:
            storage.put_object(new_key, stream, size, "image/webp")
        except Exception:
            with suppress(SQLAlchemyError):
                db.rollback()
            raise
    finally:
        stream.close()

    try:
        user.avatar_key = new_key
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        try:
            storage.delete_objects([new_key])
        except Exception:
            logger.exception(
                "Failed to clean up newly uploaded avatar after DB error; key=%s",
                new_key,
            )
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None

    if old_key and old_key != new_key:
        try:
            storage.delete_objects([old_key])
        except Exception:
            logger.warning(
                "Failed to delete previous avatar object after replacement; key=%s",
                old_key,
            )

    return AvatarResult(
        response=AvatarResponse(avatar_url=storage.presigned_get_url(new_key)),
        created=old_key is None,
    )


def delete_avatar(db: Session, user_id: uuid.UUID) -> None:
    """Remove the caller's avatar reference and delete the stored object (FR-07)."""
    user = _load_user(db, user_id, for_update=True)
    old_key = user.avatar_key
    if old_key is None:
        return
    try:
        user.avatar_key = None
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None

    try:
        storage.delete_objects([old_key])
    except Exception:
        logger.warning("Failed to delete avatar object after removal; key=%s", old_key)


def delete_account(
    db: Session,
    redis: Redis,
    user_id: uuid.UUID,
    data: DeleteAccountRequest,
    client_ip: str | None,
) -> None:
    """Re-authenticate, delete user & authored content atomically, then clean sessions/storage."""
    rate_limit.enforce(
        redis,
        _deletion_rule(),
        deletion_rate_limit_keys(user_id, client_ip),
        detail="Too many password attempts. Try again later.",
    )
    user = _load_user(db, user_id)
    if not security.verify_password(data.password.get_secret_value(), user.password_hash):
        raise ForbiddenError("Invalid password.", code="invalid_credentials")

    user = _load_user(db, user_id, for_update=True)
    avatar_key = user.avatar_key
    object_keys: list[str] = [avatar_key] if avatar_key else []
    try:
        # Communities the user requested stay (FR-10, ON DELETE SET NULL on requested_by).
        # A community whose last community admin this is gets a new one, or is archived
        # (FR-86). Comments and issue replies are removed or become `[deleted]`
        # placeholders (FR-20, FR-38) before the user row goes, so no live one loses its
        # author (`live_has_author`). Articles, issues and solutions go with the database
        # cascade.
        # Imported here: Community's schemas build on Post's, and Issue's service uses
        # Account's, both of which import this module.
        from app.modules.community import handle_user_deletion
        from app.modules.issue import service as issue_service

        handle_user_deletion(db, user_id)
        media_keys = post_service.delete_user_content(db, user_id)
        object_keys.extend(media_keys)
        issue_service.delete_user_replies(db, user_id)
        repository.delete_user(db, user_id)
        record_event(db, event_type="user.deleted", entity_type="user", entity_id=user_id)
        db.commit()
        db.expire_all()
    except SQLAlchemyError:
        db.rollback()
        raise ServiceUnavailableError("Account service is unavailable. Try again later.") from None

    try:
        revoke_all_sessions(redis, user_id)
    except ServiceUnavailableError:
        logger.exception("Failed to revoke sessions after deleting user %s", user_id)

    unique_keys = list(dict.fromkeys(object_keys))
    if unique_keys:
        try:
            storage.delete_objects(unique_keys)
        except Exception:
            logger.exception(
                "Failed to delete storage objects after deleting user %s; keys=%s",
                user_id,
                unique_keys,
            )


# --- Search documents (WBS-9.1) ----------------------------------------------


def _search_documents(db: Session, users: Sequence[User]) -> list[UserSearchDocument]:
    links = repository.interest_tag_ids_by_user(db, [user.id for user in users])
    return [
        UserSearchDocument(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            bio=user.bio,
            tag_ids=sorted(links[user.id]),
            created_at=user.created_at,
        )
        for user in users
    ]


def get_search_document(db: Session, user_id: uuid.UUID) -> UserSearchDocument | None:
    """The public search document of an existing user; None once the account is deleted.

    Never carries the email, password hash, role or avatar key. Database errors reach the
    caller unchanged, so the search indexer can retry them.
    """
    users = repository.get_by_ids(db, [user_id])
    return _search_documents(db, users)[0] if users else None


def get_search_documents(
    db: Session, user_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, UserSearchDocument]:
    """Public search documents of the existing users among `user_ids` in two queries.

    A deleted account is left out of the map. Database errors reach the caller.
    """
    users = repository.get_by_ids(db, list(dict.fromkeys(user_ids)))
    return {document.id: document for document in _search_documents(db, users)}


def iter_search_documents(db: Session, *, batch_size: int = 500) -> Iterator[UserSearchDocument]:
    """Every user as a search document, read in id-ordered batches (reindex)."""
    yield from iterate_by_id(
        lambda after, limit: _search_documents(db, repository.users_after(db, after, limit)),
        id_of=lambda document: document.id,
        batch_size=batch_size,
    )


def count_tag_usage(db: Session, tag_id: uuid.UUID) -> int:
    """Return the number of links for the taxonomy deletion check."""
    return repository.count_tag_usage(db, tag_id)


def _ai_notice(acknowledged_at: datetime | None) -> AINoticeResponse:
    return AINoticeResponse(text=get_settings().AI_NOTICE_TEXT, acknowledged_at=acknowledged_at)


def get_ai_notice_acknowledged_at(db: Session, user_id: uuid.UUID) -> datetime | None:
    """When `user_id` acknowledged the AI notice, or None (public API for the AI module)."""
    return _load_user(db, user_id).ai_notice_acknowledged_at


def get_ai_notice(db: Session, user_id: uuid.UUID) -> AINoticeResponse:
    """Return the AI usage notice and this member's acknowledgement timestamp (FR-69)."""
    return _ai_notice(_load_user(db, user_id).ai_notice_acknowledged_at)


def acknowledge_ai_notice(db: Session, user_id: uuid.UUID) -> AINoticeResponse:
    """Record acknowledgement once; acknowledging again keeps the first timestamp (FR-69)."""
    user = _load_user(db, user_id, for_update=True)
    if user.ai_notice_acknowledged_at is None:
        try:
            user.ai_notice_acknowledged_at = datetime.now(UTC)
            db.commit()
        except SQLAlchemyError:
            db.rollback()
            raise ServiceUnavailableError(
                "Account service is unavailable. Try again later."
            ) from None
    return _ai_notice(user.ai_notice_acknowledged_at)
