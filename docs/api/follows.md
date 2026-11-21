# Follow relations — WBS-5.2 / issue #64

Base path: `/api/v1`. All four operations require bearer access authentication;
the signed-in user is always the follower on writes. Neither a body field nor
a platform administrator role can select someone else's relation. Responses use
the [API conventions](README.md) and generated [OpenAPI contract](openapi.json).

| Method | Path | Success |
| --- | --- | --- |
| PUT | `/users/{user_id}/followers/me` | 201 for a new relation; 200 for an existing relation. |
| DELETE | `/users/{user_id}/followers/me` | 200, including when the relation did not exist. |
| GET | `/users/{user_id}/followers` | 200 `CursorPage[UserSummary]`. |
| GET | `/users/{user_id}/following` | 200 `CursorPage[UserSummary]`. |

## Writes and counts (FR-15, US-10, US-06)

PUT and DELETE have no request body. Both return `FollowResponse`:

```json
{
  "follower_id": "f239b6e1-c4ad-4f01-94d8-0cda773cb003",
  "followee_id": "e12d08af-a4c4-438c-a27b-1d034bc8e3fe",
  "followed_by_me": true,
  "follower_following_count": 3,
  "followee_follower_count": 5
}
```

Counts are resulting totals: the caller's following count and target's follower
count, read together in one database snapshot after the mutation and returned
only after commit. DELETE returns `followed_by_me: false`. A repeated operation
does not change counts or the original relation's `created_at`.

PostgreSQL `INSERT … ON CONFLICT DO NOTHING … RETURNING` arbitrates concurrent
PUTs: only the request that inserts the unique pair returns 201; the other returns
200. A check-then-insert query is not used. No migration is needed: the existing
composite primary key and self-follow constraint remain authoritative.

Unknown/deleted targets return 404 `not_found`, including for repeated DELETE.
Self-follow returns 422 `validation_error` with `field: "user_id"` in the `errors`
array. Deleting one's own nonexistent self-relation is a 200
no-op. Missing/invalid/expired bearer tokens return the standard 401 codes;
database failures return a safe 503 `service_unavailable`.

## Lists and cursor semantics (FR-16)

Both lists accept `limit=20` (1–50) and optional `cursor`. They sort by relation
`created_at` descending, then the **listed user's UUID descending**. A cursor
records that key and scope (`followers:<user_id>` or `following:<user_id>`);
using it for another user or
direction returns 422 with a `cursor` field error. Malformed cursors and invalid
limits also return field-specific 422 errors. Clients treat cursors as opaque
and send `next_cursor` unchanged; cursors are positions, not authentication tokens.
Encoding/decoding uses the shared `app.core.pagination` helpers; other timeline
modules use their own scope with the same `(created_at, id)` cursor format.

`UserSummary` contains only `{id, username, display_name, avatar_url,
followed_by_me}`. Identity/avatar data comes from Account's batched public lookup;
avatar URLs are presigned, and email/storage keys never appear. The boolean
describes the **viewer** following the listed user, not the owner of the list,
and is false for the viewer's own summary.

An existing user with no relations returns `{items: [], next_cursor: null}`.
An unknown parent is 404. Keyset pages do not shift when newer relations arrive;
refresh from the first page to see those additions. Deleting a user cascades
their relations out of both lists/counts. A cursor continues to work even after
the user at its boundary is deleted; continuation never looks up that row.
Lists are live, not historical snapshots: unfollows/deletions can remove items
while paging. A short/empty page with a non-null cursor remains valid if a user
disappeared between relation selection and the public identity lookup.

## Shared Post API (Thursday checkpoint)

Import public functions without Post ORM/repository imports:

```python
from app.modules.post import build_user_summaries, follow_stats, following_ids
```

- `follow_stats(db, user_id, viewer_id=None) -> FollowStats`: follower count,
  following count and `followed_by_me`. Account profiles call this implementation
  directly; there is no zero stub. Without a viewer, or for self, the flag is
  false. Unknown IDs have zero counts; resource endpoints check existence first.
- `build_user_summaries(db, viewer_id, user_ids) -> dict[UUID, UserSummary]`:
  preserves input order, deduplicates IDs and omits missing users. Account's
  `get_public_users` runs once per batch and one bulk relation query adds flags;
  there are no per-user database lookups. Empty input performs no queries.
- `following_ids(db, user_id) -> list[UUID]`: complete followed-ID list for the
  feed query (newest relation first); unknown users yield an empty list.

These read APIs never commit. Only the write service commits; repositories only
query/mutate. Both relation writes are `self` rows in the authorization matrix.
Follow notifications and browser buttons belong to later activities.

The following-list query currently filters through the primary-key prefix and
sorts matching relations. A `(follower_id, created_at DESC)` index is a performance
follow-up for the feed as relation counts grow; it is not part of this change.

## Verification

From `backend/`, using the isolated PostgreSQL and Redis test databases:

```sh
pytest tests/modules/post/test_follows.py tests/core/test_authorization_matrix.py
pytest --cov=app --cov-report=term-missing --cov-fail-under=70
ruff check .
ruff format --check .
python scripts/export_openapi.py
```

Tests exercise real concurrent HTTP PUTs with independent database transactions,
profile count integration, equal-timestamp pagination, inserts during paging,
deleted cursor boundaries, account-deletion cascades and public-summary privacy.
