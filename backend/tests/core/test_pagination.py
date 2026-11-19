"""Shared scoped keyset cursors for feeds, comments, profiles and other timelines."""

import base64
import json
import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.errors import AppException, validation_error
from app.core.pagination import decode_cursor, encode_cursor
from app.main import create_app


def encoded(payload) -> str:
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")


@pytest.mark.parametrize(
    "scope",
    [
        "feed:viewer-1",
        "comments:post-2",
        "articles:topic-3",
        "notifications:viewer-1",
    ],
)
@pytest.mark.parametrize("tz", [UTC, timezone(timedelta(hours=3))])
def test_generic_cursor_preserves_full_key_and_scope(scope, tz):
    timestamp = datetime(2026, 11, 19, 12, 34, 56, 123456, tzinfo=tz)
    item_id = uuid.uuid4()
    value = encode_cursor(scope, timestamp, item_id)
    cursor = decode_cursor(value, scope)
    assert cursor.created_at == timestamp
    assert cursor.id == item_id
    assert cursor.scope == scope and cursor.version == 1


def test_missing_cursor_starts_the_list():
    assert decode_cursor(None, "feed:viewer") is None


def test_long_unicode_scope_still_round_trips_within_the_cursor_limit():
    scope = "😀" * 128
    value = encode_cursor(scope, datetime.now(UTC), uuid.uuid4())
    assert len(value) <= 1024
    assert decode_cursor(value, scope).scope == scope


@pytest.mark.parametrize("scope", ["following:user-1", "followers:user-2", "feed:user-1"])
def test_foreign_scope_is_a_cursor_field_error(scope):
    value = encode_cursor("followers:user-1", datetime.now(UTC), uuid.uuid4())
    with pytest.raises(AppException) as exc:
        decode_cursor(value, scope)
    assert exc.value.status_code == 422 and exc.value.code == "validation_error"
    assert exc.value.errors[0].field == "cursor"


@pytest.mark.parametrize(
    "value",
    [
        "",
        "%%%",
        "not-a-cursor",
        "é",
        "a" * 1025,
        base64.urlsafe_b64encode(b"\xff").decode(),
        encoded({}),
        encoded([]),
        encoded(None),
    ],
)
def test_malformed_cursors_use_the_shared_validation_envelope(value):
    with pytest.raises(AppException) as exc:
        decode_cursor(value, "feed:viewer")
    assert exc.value.status_code == 422 and exc.value.code == "validation_error"
    assert exc.value.errors[0].field == "cursor"


@pytest.mark.parametrize(
    "changes",
    [
        {"version": 2},
        {"scope": ""},
        {"scope": "x" * 129},
        {"created_at": "2026-11-19T12:00:00"},
        {"created_at": "not-a-date"},
        {"id": "not-a-uuid"},
        {"unexpected": True},
    ],
)
def test_cursor_payload_requires_a_typed_key_and_no_unknown_fields(changes):
    payload = {
        "version": 1,
        "scope": "comments:post",
        "created_at": "2026-11-19T12:00:00Z",
        "id": str(uuid.uuid4()),
    }
    with pytest.raises(AppException) as exc:
        decode_cursor(encoded({**payload, **changes}), "comments:post")
    assert exc.value.status_code == 422 and exc.value.errors[0].field == "cursor"


@pytest.mark.parametrize("field", ["scope", "created_at", "id"])
def test_cursor_requires_all_position_fields(field):
    payload = {
        "scope": "feed:viewer",
        "created_at": "2026-11-19T12:00:00Z",
        "id": str(uuid.uuid4()),
    }
    del payload[field]
    with pytest.raises(AppException):
        decode_cursor(encoded(payload), "feed:viewer")


def test_cursor_encoder_rejects_naive_timestamps():
    with pytest.raises(ValidationError):
        encode_cursor("feed:viewer", datetime(2026, 11, 19), uuid.uuid4())


def test_domain_validation_factory_has_field_specific_detail():
    error = validation_error("interest_tag_ids", "Unknown interest tag IDs.")
    assert error.status_code == 422
    assert error.code == "validation_error" and error.error == "Validation Error"
    assert error.detail == "Unknown interest tag IDs."
    assert [e.model_dump() for e in error.errors] == [
        {"field": "interest_tag_ids", "message": "Unknown interest tag IDs."}
    ]


def test_shared_helpers_render_the_standard_http_error_envelope():
    application = create_app(modules=())

    @application.get("/_cursor")
    def cursor_route(cursor: str):
        return decode_cursor(cursor, "feed:viewer")

    @application.get("/_validation")
    def validation_route():
        raise validation_error("file", "Unsupported image type.")

    with TestClient(application) as client:
        for path, field in [("/_cursor?cursor=invalid", "cursor"), ("/_validation", "file")]:
            response = client.get(path)
            assert response.status_code == 422
            body = response.json()
            assert body["code"] == "validation_error"
            assert body["errors"][0]["field"] == field
            assert body["request_id"] == response.headers["X-Request-ID"]
