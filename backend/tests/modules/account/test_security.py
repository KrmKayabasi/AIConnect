"""Password hashing, token purpose and hostile JWT claim regression tests."""

import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from argon2 import Type, extract_parameters
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import TokenExpiredError, TokenInvalidError
from app.modules.account import security
from app.modules.account.schemas import RegisterRequest


def test_argon2id_hashes_are_salted_and_verify_without_plaintext():
    password = "correct horse battery staple"
    first = security.hash_password(password)
    second = security.hash_password(password)
    assert first != second
    assert extract_parameters(first).type == Type.ID
    assert password not in first
    assert security.verify_password(password, first)
    assert not security.verify_password("wrong", first)
    assert not security.verify_password(password, "not-a-hash")


def token_pair():
    user_id, sid = uuid.uuid4(), uuid.uuid4()
    return (
        security.create_access_token(user_id, sid, "member"),
        security.create_refresh_token(user_id, sid),
    )


def test_token_claims_have_distinct_purposes_ids_and_lifetimes():
    access, refresh = token_pair()
    a = security.decode_token(access, expected_type="access")
    r = security.decode_token(refresh, expected_type="refresh")
    assert set(a) == {"sub", "sid", "role", "type", "jti", "iat", "exp"}
    assert set(r) == {"sub", "sid", "type", "jti", "iat", "exp"}
    assert a["sub"] == r["sub"] and a["sid"] == r["sid"]
    assert a["jti"] != r["jti"]
    assert a["exp"] - a["iat"] == get_settings().ACCESS_TOKEN_MINUTES * 60
    assert r["exp"] - r["iat"] == get_settings().REFRESH_TOKEN_DAYS * 86400
    for token, purpose in ((access, "refresh"), (refresh, "access")):
        with pytest.raises(TokenInvalidError):
            security.decode_token(token, expected_type=purpose)


@pytest.mark.parametrize("purpose", ["access", "refresh"])
def test_expired_tokens_use_token_expired(purpose):
    access, refresh = token_pair()
    raw = jwt.decode(
        access if purpose == "access" else refresh, options={"verify_signature": False}
    )
    now = datetime.now(UTC)
    raw.update(
        iat=int((now - timedelta(days=8)).timestamp()),
        exp=int((now - timedelta(seconds=1)).timestamp()),
    )
    expired = jwt.encode(raw, get_settings().JWT_SECRET_KEY, algorithm="HS256")
    with pytest.raises(TokenExpiredError) as exc:
        security.decode_token(expired, expected_type=purpose)
    assert exc.value.code == "token_expired"


@pytest.mark.parametrize("claim", ["sub", "sid", "jti", "iat", "exp", "type", "role"])
def test_missing_claims_are_rejected(claim):
    access, _ = token_pair()
    raw = jwt.decode(access, options={"verify_signature": False})
    del raw[claim]
    token = jwt.encode(raw, get_settings().JWT_SECRET_KEY, algorithm="HS256")
    with pytest.raises(TokenInvalidError):
        security.decode_token(token, expected_type="access")


@pytest.mark.parametrize(
    "changes",
    [
        {"sub": "not-a-uuid"},
        {"sid": []},
        {"jti": None},
        {"role": "owner"},
        {"iat": "1"},
        {"iat": True},
        {"exp": "9999999999"},
        {"exp": False},
        {"iat": 9999999999},
        {"type": "other"},
    ],
)
def test_malformed_or_future_claims_are_rejected(changes):
    access, _ = token_pair()
    raw = jwt.decode(access, options={"verify_signature": False})
    raw.update(changes)
    token = jwt.encode(raw, get_settings().JWT_SECRET_KEY, algorithm="HS256")
    with pytest.raises((TokenInvalidError, TokenExpiredError)):
        security.decode_token(token, expected_type="access")


@pytest.mark.parametrize("algorithm", ["none", "HS384"])
def test_algorithm_confusion_and_unsigned_tokens_are_rejected(algorithm):
    access, _ = token_pair()
    raw = jwt.decode(access, options={"verify_signature": False})
    token = jwt.encode(
        raw, "" if algorithm == "none" else get_settings().JWT_SECRET_KEY, algorithm=algorithm
    )
    with pytest.raises(TokenInvalidError):
        security.decode_token(token, expected_type="access")


def test_bad_signatures_and_malformed_tokens_are_rejected():
    access, _ = token_pair()
    raw = jwt.decode(access, options={"verify_signature": False})
    invalid = jwt.encode(raw, "different-key-that-is-at-least-thirty-two-bytes", algorithm="HS256")
    for token in (invalid, "not.a.jwt", "", access + "tampered"):
        with pytest.raises(TokenInvalidError):
            security.decode_token(token, expected_type="access")


@pytest.mark.parametrize(
    "secret", ["CHANGE_ME", "replace_me_with_a_long_secret_123456789", "", "short"]
)
def test_production_rejects_placeholder_or_short_jwt_secrets(secret):
    with pytest.raises(ValidationError) as exc:
        Settings(
            _env_file=None,
            ENVIRONMENT="production",
            POSTGRES_PASSWORD="test-only-strong-db-password",
            JWT_SECRET_KEY=secret,
        )
    assert "JWT_SECRET_KEY" in str(exc.value)


def test_credential_schemas_mask_passwords():
    data = RegisterRequest(
        username="alperen", email="alperen@example.com", password="CanaryPass123"
    )
    assert "CanaryPass123" not in repr(data)
    assert "CanaryPass123" not in data.model_dump_json()


@pytest.mark.parametrize(
    "values",
    [
        {"JWT_ALGORITHM": "none"},
        {"JWT_ALGORITHM": "HS512"},
        {"ACCESS_TOKEN_MINUTES": 0},
        {"REFRESH_TOKEN_DAYS": 0},
        {"ACCESS_TOKEN_MINUTES": 1440, "REFRESH_TOKEN_DAYS": 1},
    ],
)
def test_invalid_auth_settings_are_rejected(values):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **values)


def test_production_app_import_fails_without_exposing_placeholder_secret():
    secret = "CHANGE_ME_SensitiveSigningKeyCanary12345"
    env = dict(
        os.environ,
        ENVIRONMENT="production",
        POSTGRES_PASSWORD="strong-test-database-password",
        JWT_SECRET_KEY=secret,
    )
    result = subprocess.run(
        [sys.executable, "-c", "import app.main"], env=env, capture_output=True, text=True
    )
    assert result.returncode != 0
    assert "JWT_SECRET_KEY" in result.stderr
    assert "ENVIRONMENT=production" in result.stderr
    assert secret not in result.stdout + result.stderr
