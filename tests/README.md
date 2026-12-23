# Tests

This guide says which kind of test lives where, how to run each, and the shared
fixtures available to backend tests. It covers WBS-12.1 (test framework and the
coverage gate); end-to-end, performance and security suites are filled in by
WBS-12.2 and WBS-12.3.

## Where tests live

| Location | Kind | Runner | Run in CI by |
|---|---|---|---|
| `backend/tests/core/` | Backend unit and cross-cutting (health, errors, settings, pagination, schema, module boundaries, migrations) | pytest | `backend-test` |
| `backend/tests/modules/<module>/` | Backend per-module tests (models, services, API) | pytest | `backend-test` |
| `frontend/src/**/*.test.tsx` | Frontend component and routing tests | Vitest | `frontend` |
| `tests/integration/` | Cross-service checks that need no running stack (e.g. the Docker Compose contract) | `unittest` | `docker` |
| `tests/e2e/` | End-to-end browser journeys (Playwright) — WBS-12.2 | Playwright | (added in WBS-12.2) |
| `tests/performance/` | 100-user load test (NFR-09/10) and the upload and AI timing tests (NFR-11/13) — WBS-12.3b; see its [README](performance/README.md) | Locust, `timing.py` | Manual, on the demo stack (`make load-test`, `make perf-upload`, `make perf-ai-timeout`) |
| `tests/security/` | XSS fixtures, ZAP baseline rules, NFR-05/06/08 index (`test_authorization_matrix.py`, `test_upload_abuse.py`) | pytest / ZAP / gitleaks | `backend-test`, `gitleaks`, `security-scan` |

**On the course guideline.** The course guide says to keep tests under `tests/`.
This project follows each ecosystem's convention so the tooling works out of the
box: Python unit and API tests sit in `backend/tests/` (mirroring `backend/app/`),
and frontend tests sit beside the components they cover under `frontend/src/`, the
layout Vitest expects. The repository-level `tests/` folder holds the
cross-cutting suites that belong to no single language: `integration`, `e2e`,
`performance` and `security`. The TA confirmed this split is acceptable; if a
later instruction requires every test under a single `tests/` tree, that is a
separate restructuring task.

## Backend tests

Run inside the backend container:

```bash
docker compose exec backend pytest
```

Or from `backend/` in a local virtual environment:

```bash
pytest
```

Make targets from the repository root:

```bash
make test-backend        # pytest
make test-backend-cov    # pytest with the 70% coverage gate (as CI runs it)
```

**Test database.** Tests create and target `<POSTGRES_DB>_test` (`aiconnect_test`
by default) and never touch the development database. Each test runs inside a
SAVEPOINT that is rolled back on teardown, so tests leave no rows behind. Point
`TEST_DATABASE_URL` at another database to override this.

**PostgreSQL-only tests.** The module models use PostgreSQL features
(`gen_random_uuid()`, partial and `lower()` indexes, the `~` regex check), so their
tables are not created on SQLite. Tests that need them are marked
`@requires_postgres` (from `tests.postgres`) and are skipped when
`TEST_DATABASE_URL` points at SQLite.

**Redis.** Tests use a separate Redis logical database, `TEST_REDIS_DB` (default
`15`), which is emptied before and after each test that requests it. Without a
reachable Redis, such tests are skipped locally and fail in CI (where `CI` is set).

**Coverage.** `make test-backend-cov` fails under 70% line coverage of `app/`. The
report is printed as `term-missing` and uploaded by CI as the `backend-coverage`
artifact.

## Frontend tests

From `frontend/`:

```bash
npm test                 # vitest run
npm run test:coverage    # vitest run --coverage (v8)
```

Coverage is written to `frontend/coverage/` (text, HTML and lcov) and uploaded by
CI as the `frontend-coverage` artifact. There is no frontend coverage threshold
yet; CI only publishes the report.

## Integration tests (root `tests/integration/`)

These check the Docker Compose contract with `docker compose config` and need no
running containers, daemon or Python packages beyond the standard library.

```bash
python -m unittest discover -s tests/integration -p "test_*.py" -v
```

CI runs them in the `docker` job.

## Backend fixtures

Defined in `backend/tests/conftest.py` unless noted.

| Fixture | What it gives |
|---|---|
| `test_engine` | Session-scoped SQLAlchemy engine on the test database; drops and recreates the schema. |
| `db_session` | A session wrapped in a SAVEPOINT that is rolled back after the test. |
| `session` | `db_session` with the `member` and `admin` roles already inserted. Use this for model and service tests. |
| `client` | FastAPI `TestClient` wired to the rolled-back `db_session` and the test Redis. |
| `test_redis` | Client for the test Redis database (does not connect until used). |
| `redis_store` | The test Redis, emptied before and after the test. Request it in any test that touches Redis. |
| `unreachable_redis` | A client pointed at a port nothing listens on, to test Redis-down behavior. |
| `make_member` | `make_member(**fields)` creates a persisted member with a real password hash. |
| `make_admin` | Same, but with the administrator role, for authorization tests. |
| `auth_headers` | `auth_headers(user)` returns a `Bearer` header for a new live session of that user. Pulls in `redis_store`. |

**Row factories** (`backend/tests/factories.py`):

- `seed_roles(session)` — insert the `member` (id 1) and `admin` (id 2) roles.
- `make_user`, `make_post`, `make_comment`, `make_issue`, `make_community`,
  `make_topic`, `make_tag` — build and flush one row.
- `violates(session, constraint_name)` — a context manager asserting the block
  fails on that named database constraint; used by the model tests.

## Running everything as CI does

From the repository root:

```bash
make ci
```

This runs lint, format, typecheck, the backend tests with the coverage gate, the
frontend tests, the build and the audits, in the same order as the pipeline.
