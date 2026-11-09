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
