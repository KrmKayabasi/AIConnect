"""API and worker tests for AI suggestions and the publication boundary (WBS-10.2b).

Covers the issue's acceptance criteria: a draft produces a suggestion and no post; an edit
produces a suggestion with a diff while the source post is untouched; accept/edit/reject
record decided_at and a second decision is a 409; publishing with an accepted suggestion sets
ai_assisted and consumes the suggestion once (even after the resulting post is deleted);
rejected/undecided suggestions cannot publish; the source-post binding is enforced; and the
provider payload for drafts/edits carries only the prompt and source text (NFR-28).
"""

from __future__ import annotations

import uuid
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.modules.ai_assistant import repository, service
from app.modules.ai_assistant.models import (
    AIRequest,
    AIRequestKind,
    AIRequestStatus,
    AISuggestion,
    AISuggestionStatus,
)
from app.modules.ai_assistant.queue import (
    FakeAIRequestQueue,
    reset_request_queue,
    set_request_queue,
)
from app.modules.ai_assistant.worker import process_request, register_input_builder
from app.modules.post.models import Post
from tests.postgres import requires_postgres

pytestmark = requires_postgres

API = get_settings().API_V1_PREFIX


@pytest.fixture(autouse=True)
def fake_queue() -> Generator[FakeAIRequestQueue, None, None]:
    """Replace the module-level AI queue with an in-memory fake for every test."""
    queue = FakeAIRequestQueue()
    set_request_queue(queue)
    try:
        yield queue
    finally:
        reset_request_queue()


@contextmanager
def _same_session(db: Session) -> Generator[Session, None, None]:
    """Session factory for the worker that reuses the test's session."""
    yield db


def _completed_request(
    session: Session,
    member,
    *,
    kind: AIRequestKind = AIRequestKind.POST_DRAFT,
    source_text: str | None = None,
    source_post_id: uuid.UUID | None = None,
) -> AIRequest:
    row = repository.create_request(
        session,
        user_id=member.id,
        kind=kind,
        prompt="Write something about vector search.",
        source_text=source_text,
        source_post_id=source_post_id,
        provider="mock",
        model=None,
        media_ids=[],
    )
    row.status = AIRequestStatus.COMPLETED
    row.completed_at = datetime.now(UTC)
    session.flush()
    return row


def _suggestion(
    session: Session,
    request: AIRequest,
    *,
    content: str = "Vector search ranks embeddings by similarity.",
    status: AISuggestionStatus = AISuggestionStatus.PENDING,
) -> AISuggestion:
    decided_at = None if status == AISuggestionStatus.PENDING else datetime.now(UTC)
    suggestion = AISuggestion(
        request_id=request.id,
        content=content,
        status=status,
        decided_at=decided_at,
    )
    session.add(suggestion)
    session.flush()
    return suggestion


# --------------------------------------------------------------------------- production (worker)


def test_draft_request_produces_suggestion_and_no_post(session, make_member, tmp_path) -> None:
    register_input_builder(AIRequestKind.POST_DRAFT, service.post_text_input_builder)
    member = make_member()
    request = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.POST_DRAFT,
        prompt="Draft a post about retrieval-augmented generation.",
        source_text=None,
        provider="mock",
        model=None,
        media_ids=[],
    )
    session.commit()

    settings = Settings(
        _env_file=None,
        AI_PROVIDER="mock",
        AI_MOCK_MODE="succeed",
        AI_TIMEOUT_SECONDS=5.0,
        AI_WORKER_HEARTBEAT_PATH=str(tmp_path / "heartbeat"),
    )
    outcome = process_request(
        request.id, session_factory=lambda: _same_session(session), settings=settings
    )

    assert outcome == "completed"
    suggestions = list(
        session.scalars(select(AISuggestion).where(AISuggestion.request_id == request.id))
    )
    assert len(suggestions) == 1
    assert suggestions[0].status == AISuggestionStatus.PENDING
    assert suggestions[0].resulting_post_id is None
    assert suggestions[0].used_at is None
    # FR-58: a draft never creates a post on its own.
    assert session.scalar(select(Post).where(Post.author_id == member.id)) is None


def test_edit_suggestion_exposes_diff_and_leaves_source_post_unchanged(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    source_text = "Transformers use attention."
    post_id = client.post(f"{API}/posts", json={"body": source_text}, headers=headers).json()["id"]

    request = _completed_request(
        session,
        member,
        kind=AIRequestKind.POST_EDIT,
        source_text=source_text,
        source_post_id=uuid.UUID(post_id),
    )
    suggestion = _suggestion(
        session, request, content="Transformers use scaled dot-product attention."
    )
    session.commit()

    detail = client.get(f"{API}/ai/suggestions/{suggestion.id}", headers=headers).json()
    assert detail["kind"] == "post_edit"
    assert detail["source_post_id"] == post_id
    assert detail["ai_generated"] is True
    assert detail["source_text"] == source_text
    assert detail["diff"] is not None
    ops = {segment["op"] for segment in detail["diff"]}
    assert "insert" in ops
    rebuilt = "".join(seg["text"] for seg in detail["diff"] if seg["op"] in {"equal", "insert"})
    assert rebuilt == suggestion.content

    # FR-59: producing/holding an edit suggestion never changes the source post.
    post = client.get(f"{API}/posts/{post_id}", headers=headers).json()
    assert post["body"] == source_text
    assert post["ai_assisted"] is False


# --------------------------------------------------------------------------- decisions


def test_decision_records_decided_at_and_rejects_second_decision(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    suggestion = _suggestion(session, _completed_request(session, member))
    session.commit()

    accepted = client.patch(
        f"{API}/ai/suggestions/{suggestion.id}", json={"status": "accepted"}, headers=headers
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"
    assert accepted.json()["decided_at"] is not None

    second = client.patch(
        f"{API}/ai/suggestions/{suggestion.id}", json={"status": "rejected"}, headers=headers
    )
    assert second.status_code == 409


def test_edit_decision_requires_non_blank_content(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    suggestion = _suggestion(session, _completed_request(session, member))
    session.commit()

    blank = client.patch(
        f"{API}/ai/suggestions/{suggestion.id}",
        json={"status": "edited", "content": "   "},
        headers=headers,
    )
    assert blank.status_code == 422
    assert blank.json()["errors"][0]["field"] == "content"

    edited = client.patch(
        f"{API}/ai/suggestions/{suggestion.id}",
        json={"status": "edited", "content": "Member's own revised text."},
        headers=headers,
    )
    assert edited.status_code == 200
    assert edited.json()["status"] == "edited"
    assert edited.json()["content"] == "Member's own revised text."


def test_detail_and_list_are_scoped_to_owner(client, session, make_member, auth_headers) -> None:
    member = make_member()
    headers = auth_headers(member)
    suggestion = _suggestion(session, _completed_request(session, member))
    session.commit()

    assert client.get(f"{API}/ai/suggestions/{suggestion.id}", headers=headers).json()["id"] == str(
        suggestion.id
    )
    items = client.get(f"{API}/ai/suggestions", headers=headers).json()["items"]
    assert [item["id"] for item in items] == [str(suggestion.id)]

    other = auth_headers(make_member())
    assert client.get(f"{API}/ai/suggestions/{suggestion.id}", headers=other).status_code == 404
    assert client.get(f"{API}/ai/suggestions", headers=other).json()["items"] == []


# --------------------------------------------------------------------------- publication boundary


def test_publish_with_accepted_suggestion_sets_ai_assisted_and_is_single_use(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    suggestion = _suggestion(
        session, _completed_request(session, member), status=AISuggestionStatus.ACCEPTED
    )
    session.commit()

    created = client.post(
        f"{API}/posts",
        json={
            "body": "Vector search ranks embeddings by similarity.",
            "ai_suggestion_id": str(suggestion.id),
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    post_id = created.json()["id"]
    assert created.json()["ai_assisted"] is True

    # Single-use: a second publish with the same suggestion is a 409 naming ai_suggestion_id.
    reused = client.post(
        f"{API}/posts",
        json={"body": "Another post.", "ai_suggestion_id": str(suggestion.id)},
        headers=headers,
    )
    assert reused.status_code == 409
    assert reused.json()["errors"][0]["field"] == "ai_suggestion_id"

    # Deleting the resulting post does not make the suggestion reusable (FR-68).
    assert client.delete(f"{API}/posts/{post_id}", headers=headers).status_code == 204
    after_delete = client.post(
        f"{API}/posts",
        json={"body": "Yet another post.", "ai_suggestion_id": str(suggestion.id)},
        headers=headers,
    )
    assert after_delete.status_code == 409


def test_rejected_or_undecided_suggestion_cannot_publish(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    pending = _suggestion(session, _completed_request(session, member))
    rejected = _suggestion(
        session, _completed_request(session, member), status=AISuggestionStatus.REJECTED
    )
    session.commit()

    for suggestion in (pending, rejected):
        response = client.post(
            f"{API}/posts",
            json={"body": "Trying to publish.", "ai_suggestion_id": str(suggestion.id)},
            headers=headers,
        )
        assert response.status_code == 422
        assert response.json()["errors"][0]["field"] == "ai_suggestion_id"

    # Nothing was published.
    assert session.scalar(select(Post).where(Post.author_id == member.id)) is None


def test_publish_rejects_another_members_suggestion(
    client, session, make_member, auth_headers
) -> None:
    owner = make_member()
    suggestion = _suggestion(
        session, _completed_request(session, owner), status=AISuggestionStatus.ACCEPTED
    )
    session.commit()

    attacker_headers = auth_headers(make_member())
    response = client.post(
        f"{API}/posts",
        json={"body": "Stolen suggestion.", "ai_suggestion_id": str(suggestion.id)},
        headers=attacker_headers,
    )
    assert response.status_code == 422
    assert response.json()["errors"][0]["field"] == "ai_suggestion_id"


# --------------------------------------------------------------------------- source-post binding


def test_edit_suggestion_source_binding_on_patch_and_create(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    post_id = client.post(f"{API}/posts", json={"body": "Original body."}, headers=headers).json()[
        "id"
    ]
    other_post_id = client.post(
        f"{API}/posts", json={"body": "Unrelated post."}, headers=headers
    ).json()["id"]

    bound = _suggestion(
        session,
        _completed_request(
            session,
            member,
            kind=AIRequestKind.POST_EDIT,
            source_text="Original body.",
            source_post_id=uuid.UUID(post_id),
        ),
        status=AISuggestionStatus.EDITED,
        content="Original body, now clearer.",
    )
    session.commit()

    # An edit bound to a source post cannot be used by POST (create).
    on_create = client.post(
        f"{API}/posts",
        json={"body": "x", "ai_suggestion_id": str(bound.id)},
        headers=headers,
    )
    assert on_create.status_code == 422
    assert on_create.json()["errors"][0]["field"] == "ai_suggestion_id"

    # Nor by editing a different post.
    wrong_patch = client.patch(
        f"{API}/posts/{other_post_id}",
        json={"ai_suggestion_id": str(bound.id)},
        headers=headers,
    )
    assert wrong_patch.status_code == 422

    # Editing the bound post succeeds and records provenance without changing text.
    ok = client.patch(
        f"{API}/posts/{post_id}",
        json={"ai_suggestion_id": str(bound.id)},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["ai_assisted"] is True
    assert ok.json()["body"] == "Original body."


def test_unbound_edit_suggestion_may_publish_via_create(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    unbound = _suggestion(
        session,
        _completed_request(
            session,
            member,
            kind=AIRequestKind.POST_EDIT,
            source_text="Draft typed in the composer.",
            source_post_id=None,
        ),
        status=AISuggestionStatus.ACCEPTED,
        content="Polished composer text.",
    )
    session.commit()

    created = client.post(
        f"{API}/posts",
        json={"body": "Polished composer text.", "ai_suggestion_id": str(unbound.id)},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["ai_assisted"] is True


# --------------------------------------------------------------------------- NFR-28 payload


def test_post_text_input_builder_sends_only_prompt_and_source_text(session, make_member) -> None:
    member = make_member()
    request = repository.create_request(
        session,
        user_id=member.id,
        kind=AIRequestKind.POST_EDIT,
        prompt="Tighten the wording.",
        source_text="The original composer snapshot.",
        source_post_id=uuid.uuid4(),
        provider="mock",
        model=None,
        media_ids=[],
    )
    session.flush()

    provider_request = service.post_text_input_builder(request)
    assert provider_request.prompt == "Tighten the wording."
    assert provider_request.source_text == "The original composer snapshot."
    assert provider_request.media == ()
    # No member id, request id, or source-post id leaks into the provider payload (NFR-28).
    rendered = repr(provider_request)
    assert str(member.id) not in rendered
    assert str(request.id) not in rendered
    assert str(request.source_post_id) not in rendered


# --------------------------------------------------------------------------- composer scoping


def test_suggestion_response_exposes_kind_and_source_post_id_across_kinds_and_deleted_post(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    post_a = client.post(f"{API}/posts", json={"body": "Post A"}, headers=headers).json()["id"]

    draft = _suggestion(
        session,
        _completed_request(
            session,
            member,
            kind=AIRequestKind.POST_DRAFT,
            source_post_id=uuid.UUID(post_a),
        ),
        content="Draft suggestion.",
    )
    inference = _suggestion(
        session,
        _completed_request(session, member, kind=AIRequestKind.MEDIA_INFERENCE),
        content="Caption suggestion.",
    )
    unbound_edit = _suggestion(
        session,
        _completed_request(
            session,
            member,
            kind=AIRequestKind.POST_EDIT,
            source_text="Composer draft.",
            source_post_id=None,
        ),
        content="Improved composer draft.",
    )
    bound_edit = _suggestion(
        session,
        _completed_request(
            session,
            member,
            kind=AIRequestKind.POST_EDIT,
            source_text="Post A",
            source_post_id=uuid.UUID(post_a),
        ),
        content="Improved Post A.",
    )
    session.commit()

    by_id = {
        item["id"]: item
        for item in client.get(f"{API}/ai/suggestions?status=pending", headers=headers).json()[
            "items"
        ]
    }
    assert by_id[str(draft.id)]["kind"] == "post_draft"
    assert by_id[str(draft.id)]["source_post_id"] is None
    assert by_id[str(inference.id)]["kind"] == "media_inference"
    assert by_id[str(inference.id)]["source_post_id"] is None
    assert by_id[str(unbound_edit.id)]["kind"] == "post_edit"
    assert by_id[str(unbound_edit.id)]["source_post_id"] is None
    assert by_id[str(bound_edit.id)]["kind"] == "post_edit"
    assert by_id[str(bound_edit.id)]["source_post_id"] == post_a

    # Deleting the source post must not clear or break the persisted binding (no FK).
    assert client.delete(f"{API}/posts/{post_a}", headers=headers).status_code == 204
    bound_after_delete = client.get(f"{API}/ai/suggestions/{bound_edit.id}", headers=headers)
    assert bound_after_delete.status_code == 200
    assert bound_after_delete.json()["kind"] == "post_edit"
    assert bound_after_delete.json()["source_post_id"] == post_a


def test_list_suggestions_composer_scoping_and_pagination_starvation(
    client, session, make_member, auth_headers
) -> None:
    member = make_member()
    headers = auth_headers(member)
    post_a = client.post(f"{API}/posts", json={"body": "Post A"}, headers=headers).json()["id"]
    post_b = client.post(f"{API}/posts", json={"body": "Post B"}, headers=headers).json()["id"]

    base_time = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)

    def _add(
        *,
        offset_seconds: int,
        kind: AIRequestKind,
        content: str,
        source_text: str | None = None,
        source_post_id: uuid.UUID | None = None,
    ) -> AISuggestion:
        req = _completed_request(
            session,
            member,
            kind=kind,
            source_text=source_text,
            source_post_id=source_post_id,
        )
        sug = _suggestion(session, req, content=content)
        ts = base_time + timedelta(seconds=offset_seconds)
        sug.created_at = ts
        sug.updated_at = ts
        return sug

    draft = _add(
        offset_seconds=1,
        kind=AIRequestKind.POST_DRAFT,
        content="Draft",
        source_post_id=uuid.UUID(post_b),
    )
    edit_a = _add(
        offset_seconds=2,
        kind=AIRequestKind.POST_EDIT,
        content="Edit for A",
        source_text="Post A",
        source_post_id=uuid.UUID(post_a),
    )
    unbound_edit = _add(
        offset_seconds=3,
        kind=AIRequestKind.POST_EDIT,
        content="Edit for new post",
        source_text="New post text",
        source_post_id=None,
    )
    # Create 3 newer edits bound to post_b so an unscoped limit=2 page would starve post_a & new.
    edits_b = [
        _add(
            offset_seconds=10 + idx,
            kind=AIRequestKind.POST_EDIT,
            content=f"Edit for B #{idx}",
            source_text="Post B",
            source_post_id=uuid.UUID(post_b),
        )
        for idx in range(3)
    ]
    inference = _add(
        offset_seconds=20,
        kind=AIRequestKind.MEDIA_INFERENCE,
        content="Image caption",
    )
    session.commit()

    def _collect_ids(query: str) -> list[str]:
        collected: list[str] = []
        cursor: str | None = None
        while True:
            suffix = f"&cursor={cursor}" if cursor else ""
            res = client.get(f"{API}/ai/suggestions?{query}{suffix}", headers=headers)
            assert res.status_code == 200, res.text
            payload = res.json()
            collected.extend(item["id"] for item in payload["items"])
            cursor = payload["next_cursor"]
            if cursor is None:
                break
        return collected

    # Unscoped retains all 7 suggestions for backwards compatibility.
    all_ids = _collect_ids("status=pending&limit=5")
    assert len(all_ids) == 7

    # New-post scope keeps inference, draft, and unbound edit; excludes all post-bound edits.
    assert _collect_ids("status=pending&for_new_post=true&limit=2") == [
        str(inference.id),
        str(unbound_edit.id),
        str(draft.id),
    ]

    # Editing post_a with limit=2 skips newer post_b edits on the server (no pagination starvation).
    page1_a = client.get(
        f"{API}/ai/suggestions?status=pending&for_post_id={post_a}&limit=2", headers=headers
    )
    assert page1_a.status_code == 200
    assert [item["id"] for item in page1_a.json()["items"]] == [str(inference.id), str(edit_a.id)]
    assert page1_a.json()["next_cursor"] is not None

    assert _collect_ids(f"status=pending&for_post_id={post_a}&limit=2") == [
        str(inference.id),
        str(edit_a.id),
        str(draft.id),
    ]

    # Editing post_b excludes edit_a and unbound_edit, keeping its own edits + draft + inference.
    assert _collect_ids(f"status=pending&for_post_id={post_b}&limit=3") == [
        str(inference.id),
        str(edits_b[2].id),
        str(edits_b[1].id),
        str(edits_b[0].id),
        str(draft.id),
    ]

    # Cursor from one scope cannot be replayed against another scope.
    wrong_scope_cursor = client.get(
        f"{API}/ai/suggestions?status=pending&for_post_id={post_b}&cursor={page1_a.json()['next_cursor']}",
        headers=headers,
    )
    assert wrong_scope_cursor.status_code == 422

    # Combining both mutually exclusive composer scope parameters returns 422.
    combined = client.get(
        f"{API}/ai/suggestions?status=pending&for_post_id={post_a}&for_new_post=true",
        headers=headers,
    )
    assert combined.status_code == 422
    assert combined.json()["errors"][0]["field"] == "for_post_id"
