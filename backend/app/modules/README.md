# Backend Modules Guide

Every backend deliverable (`D-05` – `D-13`) is a self-contained Python package under `app/modules/`. Adding or working on a module never requires editing `app/main.py` or `alembic/env.py`.

## Package Layout

Each feature module mirrors `_template/`:

```text
<module>/
├── __init__.py       # Public API of the module: re-exports service and schemas
├── router.py         # HTTP only: parse the request, call the service, return the schema
├── service.py        # Business rules; owns the transaction (calls db.commit())
├── repository.py     # Database queries only (SQLAlchemy 2.x select()); never commits
├── schemas.py        # Pydantic request/response models
└── models.py         # SQLAlchemy models for this module's tables
```

Module tests live under `tests/modules/<module>/`.

> **Note:** `health/` is the sole infrastructure exception (`router.py` only, mounted without `API_V1_PREFIX`, with no database tables).

## Mandatory Architecture Rules

1. **Strict Layering (`router -> service -> repository`)**
   - **`router.py`**: Handles HTTP concerns only (path/query/body parsing, status codes, response models). Injects `db: DbSession` from `app.core.deps` solely to pass into `service` functions. Never imports `repository` or `models`, and never executes queries or commits directly.
   - **`service.py`**: Implements domain validation, authorization checks, and multi-step workflows. Raises subclasses of `AppException` (`NotFoundError`, `ConflictError`, `ForbiddenError`, `InvalidCredentialsError`, `TokenExpiredError`, `TokenInvalidError`, `RateLimitedError`, `ServiceUnavailableError`, `BadRequestError`) from `app.core.errors`.
   - **`repository.py`**: Executes SQLAlchemy 2.x statements (`select()`, `insert()`, `delete()`) and returns ORM entities or scalar results. Contains zero business rules or HTTP concepts.

2. **Transaction Ownership**
   - **`service.py` owns the transaction** and is the only layer that calls `db.commit()`.
   - **`repository.py` never calls `db.commit()`**; use `db.add(...)` and `db.flush()` when generated primary keys or database defaults are needed mid-transaction. This keeps multi-step service operations atomic.

3. **Module Boundaries (Enforced by Automated Tests)**
   - A module may import **another module's `service` and `schemas`** (for example, `from app.modules.account import schemas, service`).
   - A module **must never import another module's `repository`, `models`, or `router`**. The AST boundary test in `tests/core/test_module_boundaries.py` scans every file in `app/modules/` and fails CI on any violation.
   - Cross-module foreign keys reference the target table name by string (`ForeignKey("users.id")`) without importing the other module's SQLAlchemy model class.
   - Import Account's public guards from its package root:
     `from app.modules.account import AdminUser, CurrentUser, ensure_author`.
   - Asynchronous cross-module side effects go through Kafka events (added in later sprints).

4. **One OpenAPI Tag per Module**
   - Each module gets exactly one OpenAPI tag defined in `MODULES` inside `app/modules/__init__.py`. Do not hardcode divergent `tags=[...]` on individual routes; `create_app()` attaches the module's registry tag automatically.

5. **SQLAlchemy 2.x Style Only**
   - Declare columns with `Mapped[...]` and `mapped_column(...)`, inheriting `Base` from `app.core.database` and `UUIDPrimaryKeyMixin` / `TimestampMixin` (mutable rows) / `CreatedAtMixin` (immutable rows) from `app.core.models`.
   - Query exclusively with `select(...)` + `db.scalars(...)` / `db.execute(...)`. Never use legacy `db.query(...)`.

6. **Shared Pagination & Error Conventions**
   - The API conventions in [`docs/api/README.md`](../../../docs/api/README.md) are binding for every endpoint.
   - Use `CursorPage[T]` (`app.core.pagination`) for every newest-first list. Use `Page[T]` only for search results and administrator queues.
   - Raise `AppException` subclasses from `app.core.errors` so responses always follow `{"error", "code", "detail", "errors"?, "request_id"}`. Add a new code to the table in `docs/api/README.md` in the same PR; a test fails otherwise.

## Authorization on Every Write (WBS-4.2)

`CurrentUser` requires a valid access token, live Redis session and current
database user. `AdminUser` builds on it and requires the **database-backed
platform role** `admin`; an old JWT role claim grants nothing. Feature services
call `ensure_author(resource.author_id, user)` for author-only edits/deletions.
This guard has no platform-administrator bypass (FR-08, US-03).

Keep the two role scopes separate:

- Platform role: `users.role_id → roles`, exactly `member` or `admin`. Platform
  administrators review community requests and manage platform resources/taxonomy.
- Community membership: `community_memberships`, scoped to one community, with
  the community role `member` or `admin` (#29). A community admin is not a third
  platform role. Import Community's public API from its package root:
  `from app.modules.community import ensure_community_admin, ensure_member,
  get_member_role, is_available`. The guards raise 403 `forbidden`; check
  `is_available` first so an unavailable community stays 404. A platform admin or
  another community's admin does not qualify automatically. Community-admin post
  moderation uses an explicit Community rule; do not weaken `ensure_author` to
  implement it.

After authentication (401), services check an existing resource in this order:
**missing or hidden → 404**, **not allowed → 403**, **business rules → 409/422**.
Resolve visibility before ownership/role checks, including on writes to
archived-community content. An `AdminUser` gate on an existing-resource route
must run after its owning service's resource-loading/visibility dependency;
collection/admin-create routes can use `AdminUser` directly. FastAPI body/path
parsing may independently return 422 before the service runs; the ordering above
describes service checks on an otherwise valid request.

Example in a feature **service**, with the repository lookup/visibility predicate
supplied by that module:

```python
from app.core.errors import ConflictError, NotFoundError
from app.modules.account import ensure_author

from . import repository


def update_post(db, post_id, data, user):
    post = repository.get_visible_by_id(db, post_id, user.id)
    if post is None:
        raise NotFoundError("Post not found.")
    ensure_author(post.author_id, user)
    if post.is_locked:
        raise ConflictError("Post is locked.")
    post.body = data.body
    db.commit()
    return post
```

Every new POST/PUT/PATCH/DELETE under `API_V1_PREFIX` needs a row in
[`tests/core/test_authorization_matrix.py`](../../tests/core/test_authorization_matrix.py).
The gate enumerates FastAPI routes, including those hidden from OpenAPI, and
rejects missing, stale or duplicate rows. Rules are `guest`, `member`, `self`,
`author`, `author_or_community_admin` (post deletion, FR-85), `issue_author`
(issue status and acceptance, FR-34/FR-35), `admin`,
`community_member`, `community_admin` and `community_admin_or_admin` (the
community edit, FR-49). Refresh is `self`
with `authentication="refresh_cookie"`, not bearer authentication.

For resource routes, supply `factory(db, owner) -> Request(path, kwargs)` that
creates a visible resource owned by that member and a valid request. Author rows
deny another member and a platform admin (403). Admin rows deny members and allow
admins. Community factories make the supplied owner an eligible member/admin.
Community-admin rows also supply `enroll_member(db, request, actor)` and
`enroll_other_admin(db, request, actor)`. Community-admin rows deny non-members,
non-member platform admins, plain members and another community's admins, and
allow the owner. `community_admin_or_admin` rows deny non-members, plain members
and another community's admins, and allow the owner and a non-member platform
admin. `author_or_community_admin` rows also supply `enroll_admin(db, request,
actor)`; they deny another member, a platform admin, a plain member and another
community's admin, and allow the author and a community admin of the post's
community. `issue_author` factories create an open issue of the owner with a
solution by another member; the rows deny another member, a platform admin and
that solution's author, and allow the issue author.

Media and follow routes have real authorization rows/factories. WBS-5.1a must
add post factories alongside its endpoints. Test-only post/admin probes exercise
the author guard and matrix runners and never ship in `create_app()`.

## How to Add a New Module from `_template/`

1. **Copy the starter package and create its test folder:**

   ```bash
   cp -r app/modules/_template app/modules/<my_module>
   mkdir -p tests/modules/<my_module>
   ```

2. **Register the module in `app/modules/__init__.py`:**

   Add a `ModuleInfo` entry to `MODULES`:

   ```python
   ModuleInfo(
       name="<my_module>",
       tag="<my_module>",
       description="Short description shown in OpenAPI /docs.",
   ),
   ```

3. **Define routes (optional right away):**

   In `app/modules/<my_module>/router.py`, expose an `APIRouter` named `router`:

   ```python
   """HTTP routes for <my_module>."""

   from fastapi import APIRouter

   router = APIRouter(prefix="/<my-resources>")


   @router.get("")
   def list_resources() -> list[str]:
       return []
   ```

4. **Verify:**
   - Start or reload the backend and open `http://localhost:8000/docs` — `<my_module>` appears automatically under `/api/v1` with its OpenAPI tag, without touching `app/main.py` or `alembic/env.py`.
   - Run `pytest` and `ruff check` before opening a pull request.

## Content Events & Outbox (WBS-9.1a)

Feature services record domain events in the same database transaction via
`record_event(db, event_type=..., entity_type=..., entity_id=...)` from
`app.core.outbox` (never in routers). `python -m app.core.outbox_relay` publishes
rows from `event_outbox` to `content.events` (keyed by `<entity_id>`), carrying
only the Design Spec `EventEnvelope` (`event_id`, `type`, `version`,
`occurred_at`, `entity_type`, `entity_id`) — never user text, emails, or media keys.

| `entity_type` | Event `type` | Trigger |
|---|---|---|
| `post` | `post.created`, `post.updated`, `post.deleted` | Post creation, text/provenance edit, and deletion by author or community admin (FR-85). |
| `article` | `article.published`, `article.updated`, `article.deleted` | Published article lifecycle only; drafts publish nothing. |
| `issue` | `issue.created`, `issue.updated`, `issue.status_changed`, `issue.deleted` | Opening, editing, closing/reopening, and deleting an issue. |
| `community` | `community.approved`, `community.updated`, `community.archived`, `community.deleted` | Request approval, name/description edit, archiving, and bulk community deletion. |
| `user` | `user.created`, `user.updated`, `user.deleted` | Registration, profile edits (name, username, bio, interest tags), and bulk account deletion. |

Account deletion (`user.deleted`) and community deletion (`community.deleted`) emit
one bulk event rather than one event per cascaded item; consumers delete related
index documents by query.

### Search indexing (WBS-9.1)

`python -m app.modules.search.indexer` (Compose service `search-indexer`) consumes
`content.events`. An event names only the entity; the indexer reads its current state
through the owning module's public service and indexes or deletes one document, so a
repeated, late or reordered event leaves the same index. Each owning module therefore
exposes, in `service.py`:

- `get_search_document(db, entity_id)`: a `<Entity>SearchDocument` from its own
  `schemas.py`, or `None` when the entity is missing or must not be searchable;
- `iter_search_documents(db, *, batch_size=500)`: every searchable entity, for
  `make search-reindex`.
- `get_search_documents(db, ids)`: the searchable entities among `ids` as a
  `{id: document}` map, in a fixed number of queries. `GET /search` loads each page of
  hits through it (WBS-9.2a), so a hit deleted or hidden since it was indexed is
  dropped, and the search module never reads another module's tables.

Only the fields of that schema reach Elasticsearch, and the index mappings in
`app/modules/search/indices.py` are `dynamic: strict`. A new field must be added to
both, which keeps emails, drafts and media keys out of the index by construction.
