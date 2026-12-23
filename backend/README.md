# AI Connect Backend

FastAPI modular monolith powering **AI Connect** (`D-05` – `D-13`). Each backend deliverable lives in its own package under `app/modules/` and shares configuration, SQLAlchemy 2.x session management, Alembic migrations, structured logging, pagination, and standardized error responses from `app/core/`.

## Directory Structure

```text
backend/
├── app/
│   ├── main.py                  # create_app() factory, lifespan, middleware, router registry
│   ├── core/                    # Shared infrastructure; contains no business logic
│   │   ├── config.py            # Settings (pydantic-settings), get_settings()
│   │   ├── database.py          # engine, SessionLocal, Base with naming convention, get_db
│   │   ├── models.py            # UUIDPrimaryKeyMixin, CreatedAtMixin, TimestampMixin
│   │   ├── schemas.py           # ORMModel base, TimestampedResponse
│   │   ├── errors.py            # AppException subclasses and handlers (codes: docs/api/README.md)
│   │   ├── logging.py           # JSON logging config, request-id context variable
│   │   ├── middleware.py        # X-Request-ID propagation + HTTP access log
│   │   ├── pagination.py        # CursorPage[T] (newest-first lists), Page[T] (search, admin)
│   │   └── deps.py              # DbSession = Annotated[Session, Depends(get_db)]
│   └── modules/                 # One package per backend deliverable
│       ├── __init__.py          # MODULES registry: name, tag, router, models import
│       ├── README.md            # Layer rules, module boundaries, how to add a module
│       ├── _template/           # Starter package copied when creating a new module
│       ├── health/              # router.py only: /health and /ping
│       ├── account/             # D-05
│       ├── post/                # D-06 (posts, follows, likes, comments, feed)
│       ├── article/             # D-07
│       ├── issue/               # D-08
│       ├── community/           # D-09
│       ├── search/              # D-10
│       ├── recommendation/      # D-11
│       ├── ai_assistant/        # D-12
│       └── notification/        # D-13 (optional)
├── alembic/
│   ├── env.py                   # Uses app.core.config and the models registry
│   ├── script.py.mako
│   └── versions/                # Migration files (date-prefixed)
├── scripts/
│   ├── ai_usage_report.py       # Prints AI calls, failures, tokens and cost per day
│   ├── export_openapi.py        # Writes docs/api/openapi.json
│   ├── seed.py                  # Seeds the administrator, topics and tags (make seed)
│   └── seed_performance.py      # Seeds ~200 users, 2,000 follows and 10,000 posts (WBS-5.4/12.3)
├── tests/
│   ├── conftest.py              # <POSTGRES_DB>_test database, rolled-back session, client fixture
│   ├── core/                    # Health, error format, settings, pagination, module boundaries
│   └── modules/<module>/        # Module-specific tests
├── alembic.ini
├── pyproject.toml               # Ruff and Pytest configuration
├── requirements.txt             # Exact pinned runtime dependencies
├── requirements-dev.txt         # Pytest, HTTPX, and Ruff
├── Dockerfile
├── .dockerignore
└── README.md
```

## Running with Docker Compose (Recommended)

From the **repository root**:

```bash
cp .env.example .env
docker compose up -d backend
```

Migrations run automatically: the one-shot `migrator` service applies
`alembic upgrade head` and must exit successfully before the backend starts.

Verify probes and interactive API docs:

- Readiness probe (checks PostgreSQL; also reports `redis` as `ok` or `down` and
  `ai_provider` as `mock`, `configured` or `unconfigured`, which never fail the probe):
  `http://localhost:8000/health`
- Liveness probe (plain text `pong`): `http://localhost:8000/ping`
- Swagger UI (one OpenAPI tag per module): `http://localhost:8000/docs`

Follow container logs:

```bash
docker compose logs -f backend
```

## Seeding

After migrations, load the required data — one administrator, the article topics
and the shared tags — with:

```bash
make seed
```

Set the administrator credentials in `.env` first. There is no default password,
so the script stops with a clear message if `SEED_ADMIN_PASSWORD` is missing or
left at its placeholder:

```bash
SEED_ADMIN_USERNAME=admin
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=<a real password, at least 8 characters>
```

`make seed` is idempotent: running it again creates nothing new. Demo content
(users, posts) is separate and is delivered with WBS-13.1.

For home-feed query verification, cache benchmarking, and load testing (`WBS-5.4a`,
`WBS-5.4b`, `WBS-12.3`), seed the deterministic synthetic performance dataset
(~200 users, 2,000 follows, 10,000 posts) and optionally print the `EXPLAIN ANALYZE`
plan and p95 latency:

```bash
docker compose exec backend python scripts/seed_performance.py --clean --benchmark
# Remove the synthetic perf_user_* rows when done:
docker compose exec backend python scripts/seed_performance.py --clean-only
```

Every `perf_user_*` member gets the same password: `PERF_USER_PASSWORD` when it is set,
otherwise the default in the script. The load test signs in with it; see
[tests/performance/README.md](../tests/performance/README.md).

## Running Locally with a Virtual Environment

1. Start PostgreSQL (for example via Docker Compose from the repository root):

   ```bash
   cp .env.example .env
   docker compose up -d postgres
   ```

2. Create a Python 3.12+ virtual environment inside `backend/` and install dev dependencies:

   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements-dev.txt
   ```

3. Apply database migrations first, then start Uvicorn with live reload. Outside
   Docker there is no `migrator` service, so the migration step is manual
   (`make migrate` does the same through Compose):

   ```bash
   alembic upgrade head
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

## Running Tests

Tests automatically create and target `<POSTGRES_DB>_test` (`aiconnect_test` by default) and wrap every test in a savepoint-backed transaction that rolls back on teardown, leaving zero rows in the development database.

Inside the running container:

```bash
docker compose exec backend pytest
```

Or in a local virtual environment (from `backend/`):

```bash
pytest
```

## Linting and Formatting (Ruff)

Run both checks before opening a pull request:

```bash
# Inside the container
docker compose exec backend ruff check .
docker compose exec backend ruff format --check .

# Or locally from backend/
ruff check .
ruff format --check .
```

To auto-format files locally:

```bash
ruff format .
```

## Database Migrations (Alembic)

`alembic/env.py` reads `Settings.database_url` and imports every module's `models.py` through `load_all_models()` in `app/modules/__init__.py`. Migration filenames are date-prefixed so revisions sort chronologically.

```bash
# Inspect current revision and apply pending migrations
docker compose exec backend alembic current
docker compose exec backend alembic upgrade head

# Generate a new migration after adding or modifying module models
docker compose exec backend alembic revision --autogenerate -m "create users table"
```

## Exporting the OpenAPI Specification

The [Account authentication contract](../docs/api/account.md) documents registration,
username/email sign-in, JWT refresh, the `CurrentUser` dependency and a Swagger
walkthrough. Set the JWT variables in `.env.example` before deployment; production
refuses a placeholder signing key. Shared account test factories live in
`tests/conftest.py`.

Generate `docs/api/openapi.json` from the FastAPI app without starting a server:

```bash
# From the repository root (local venv active)
python backend/scripts/export_openapi.py

# Or write to a custom path
python backend/scripts/export_openapi.py --output docs/api/openapi.json
```

The file is committed. Re-export it in every PR that changes a route or a schema: the `backend-test` CI job fails when the committed file differs from a fresh export. The conventions every endpoint follows are in [docs/api/README.md](../docs/api/README.md).

## Adding a New Module from `_template/`

Read [app/modules/README.md](app/modules/README.md) for the mandatory layering, transaction, and module-boundary rules. In short:

1. Copy the template package and create a matching test directory (from `backend/`):

   ```bash
   cp -r app/modules/_template app/modules/<my_module>
   mkdir -p tests/modules/<my_module>
   ```

2. Add a `ModuleInfo` entry to `MODULES` in `app/modules/__init__.py`:

   ```python
   ModuleInfo(
       name="<my_module>",
       tag="<my_module>",
       description="Short summary for OpenAPI /docs.",
   ),
   ```

3. Define `router = APIRouter(...)` in `app/modules/<my_module>/router.py` when adding routes. Do **not** edit `app/main.py` or `alembic/env.py` — both read directly from `MODULES`.
