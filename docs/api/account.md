# Account authentication contract

Implemented by WBS-4.1a / issue #33 (registration, sign-in, tokens) and WBS-4.1b
(Redis sessions, sign-out, refresh rotation, sign-in rate limit). Base path: `/api/v1`; all bodies use JSON and
the [shared API conventions](README.md). The generated [OpenAPI specification](openapi.json)
is the executable contract. The [WBS-3.3b endpoint catalogue](endpoints.md#account)
uses the same four implemented methods, paths, request fields and success schemas;
it also plans profile/avatar/account deletion and WBS-4.1b session endpoints.

## Register — FR-01 / UC-01

`POST /auth/register`:

```json
{
  "username": "Alperen_KARA",
  "email": "alperen@example.com",
  "password": "An-example-password-123!"
}
```

Success is **201** with a user object (shown below), **without tokens or a new
refresh cookie**. The client sends the user to sign-in. `display_name` starts as
the username and the role is always `member`; extra fields such as `role` are
rejected. Username is 3–30 ASCII letters, digits or underscores. Email is validated
with `EmailStr` and stored lowercase; both uniqueness checks ignore case and are
backed by database unique indexes, including concurrent insert conflicts.

The provisional password policy is 8–128 characters, different from username and
email under case-insensitive comparison. Passwords are not stripped or normalized.
Invalid input returns **422 `validation_error`**, with the field in `errors`.
Duplicates return **409 `conflict`**, naming `username` and/or `email` in `errors`.
Rejected registrations create no user. Only a salted Argon2id hash is stored.

## Sign in — FR-02

`POST /auth/login` accepts one `identifier`, containing either username or email:

```json
{
  "identifier": "alperen@example.com",
  "password": "An-example-password-123!"
}
```

Lookup ignores case. Success is **200**:

```json
{
  "access_token": "<JWT>",
  "token_type": "bearer",
  "expires_in": 900,
  "user": {
    "id": "bb836d8e-e204-48cc-a120-64b18bedf6e1",
    "username": "Alperen_KARA",
    "email": "alperen@example.com",
    "display_name": "Alperen_KARA",
    "role": "member",
    "avatar_url": null
  }
}
```

The refresh token is set **only** in the `refresh_token` cookie: `HttpOnly`,
`SameSite=Strict`, `Path=/api/v1/auth`, `Max-Age=604800` by default. `Secure` is set
in production and omitted for local HTTP. The path follows `API_V1_PREFIX` when
customized. Credentialed cross-origin browser requests must use
`credentials: "include"`. Responses containing tokens use `Cache-Control: no-store`
and `Pragma: no-cache`.

Each successful sign-in starts a new session (see [Sessions](#sessions--tc-03--nfr-23)),
so signing in on a second device does not end the first one.

Sign-in attempts are rate limited (NFR-07, provisional): at most
`LOGIN_RATE_LIMIT_ATTEMPTS` (5) attempts per `LOGIN_RATE_LIMIT_WINDOW_SECONDS` (900 s)
per client IP and, separately, per identifier (case-insensitive). Every attempt counts,
successful or not. Over the limit the response is **429 `rate_limited`** with a
`Retry-After` header in seconds, and the password is not checked. The window is fixed:
it starts with the first attempt and attempts work again once it ends.

Unknown users and wrong passwords both return **401 `invalid_credentials`**, with
detail `Invalid username/email or password.` and no refresh cookie. Each performs
one Argon2 verification; unknown accounts use a precomputed dummy hash. This
avoids skipping password verification for nonexistent accounts, without claiming
that whole HTTP requests have identical wall-clock duration.

## Refresh — FR-03

`POST /auth/refresh` reads **only** the refresh cookie; it needs no request body
or bearer header. A valid token for an existing user and a live session returns the
same access-token response shape as sign-in, using the current database role, and
**replaces the refresh cookie** with a new refresh token (rotation). The session `sid`
is preserved; the new access and refresh tokens have new `jti`s, and the session's
lifetime starts again from this refresh. Access tokens cannot be used for refresh, and
refresh tokens cannot be used as bearer access tokens.

Only the most recently issued refresh token of a session is accepted. A refresh token
that was already exchanged (for example a stolen copy used after the owner refreshed)
returns **401 `token_invalid`** and **ends that session**: the newer refresh token and
the session's access tokens stop working too, and the user signs in again. Other
sessions are not affected. Clients must therefore never send two refreshes with the
same cookie at once; run refresh as a single in-flight request.

Missing, malformed, badly signed, wrong-purpose, unknown-user or ended-session tokens
return **401 `token_invalid`**. Valid tokens past their lifetime return
**401 `token_expired`**. Authentication errors carry `WWW-Authenticate: Bearer`
and the shared error envelope/request ID. Database failures return **503
`service_unavailable`**, without returning raw database exceptions.

## Sign out — FR-04

`POST /auth/logout` requires `Authorization: Bearer <access_token>` and has no body.
It ends **only the session of that access token** and returns **204** with a
`Set-Cookie` that clears `refresh_token` (same path and flags, `Max-Age=0`). After
sign-out that session's access and refresh tokens return 401; the user's other
sessions keep working (US-02, criterion 3). A missing token or an already ended session
returns **401 `token_invalid`**.

## Sessions — TC-03 / NFR-23

JWTs cannot be recalled, so the server keeps the live sessions in Redis:

| Key | Value | Expiry |
|---|---|---|
| `auth:session:<sid>` | hash: `user_id`, `refresh_jti` (the only refresh token accepted) | refresh lifetime, restarted by each refresh |
| `auth:user_sessions:<user_id>` | set of the user's `sid`s | at least the longest session |
| `rate:login:<sha256>` | sign-in attempt counter (IP or identifier, hashed) | the rate-limit window |

Every authenticated request (`CurrentUser`), refresh and sign-out checks that the
token's session exists and belongs to the token's user. A session ends at sign-out,
on refresh-token reuse, when its refresh lifetime passes without a refresh, or through
`service.revoke_all_sessions(redis, user_id)`, which ends every session of a user at
once (account deletion in WBS-4.3, administrator action in FR-10).

**When Redis is down**, sign-in, refresh, sign-out and every authenticated request
return **503 `service_unavailable`**. The API never falls back to trusting a token on
its own signature. Registration, `/ping` and the other public routes keep working, and
`GET /health` reports `"redis": "down"` while staying 200, because Redis is not a
required dependency of the probe. Sessions that existed before the outage work again
once Redis is back (it runs with append-only persistence in Compose).

## Current user and shared dependency

`GET /users/me` requires `Authorization: Bearer <access_token>`. It returns the
user object above, with no password, hash, media storage key or refresh token.
`avatar_url` is `null` until WBS-4.3 adds presigned avatar URLs.

Other feature routers import the public dependency, without account ORM or
repository imports:

```python
from app.modules.account import CurrentUser, get_current_user

@router.get("/example")
def example(user: CurrentUser):
    return {"user_id": user.id, "role": user.role}
```

`CurrentUser` resolves to the public `UserResponse` DTO. It checks the database on
every authenticated request, so deleted accounts are rejected and a stale token
role does not override the current database role. Role/ownership authorization
belongs to WBS-4.2.

## Settings and integration boundary

| Setting | Default |
|---|---|
| `JWT_SECRET_KEY` | Explicit local-only placeholder in `.env.example` |
| `JWT_ALGORITHM` | `HS256` (other algorithms rejected) |
| `ACCESS_TOKEN_MINUTES` | `15` |
| `REFRESH_TOKEN_DAYS` | `7` |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_DB` | `localhost` / `6379` / `0` (Compose: `redis:6379`) |
| `LOGIN_RATE_LIMIT_ATTEMPTS` | `5` |
| `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | `900` |

Lifetimes must be positive and access tokens must expire before refresh tokens.
Production startup refuses placeholder secrets and JWT keys shorter than 32 UTF-8
bytes. Generate an independent random JWT key; changing it invalidates issued
tokens. No schema migration is needed: the baseline already creates users, roles
and the required unique indexes.

Access tokens contain `sub`, `sid`, `role`, `type=access`, `jti`, `iat`, `exp`.
Refresh tokens contain `sub`, `sid`, `type=refresh`, `jti`, `iat`, `exp`. Signatures
are checked against the configured algorithm, never a token-selected algorithm.
Required identifiers, timestamp types, expiry and token purpose are validated.

The IP rate limit uses the address the ASGI server reports. Behind a reverse proxy
that address is the proxy's, so all users would share one counter: run uvicorn with
`--proxy-headers --forwarded-allow-ips=<proxy address>` there. Without that flag
`X-Forwarded-For` is ignored, so clients cannot choose their own address.

The session scripts run atomically on a single Redis node, which is the TC-03
deployment; they are not written for Redis Cluster.

## Verification and Swagger walkthrough

With `.env` configured, start `docker compose --profile app up -d --build backend`.
The `migrator` service runs first (the backend waits for it) and applies the baseline migration, which seeds the roles.
Open `http://localhost:8000/docs`:

1. Execute **account → POST /auth/register** using the registration JSON above;
   verify 201, `member`, and display name equal to username.
2. Execute **POST /auth/login** using the login JSON; copy `access_token`. The
   same-origin browser stores the HttpOnly cookie automatically.
3. Click **Authorize**, paste the access JWT (without a `Bearer ` prefix), then
   execute **GET /users/me**.
4. Execute **POST /auth/refresh** with the stored cookie. Swagger UI cannot
   manually override the browser's `Cookie` header; use the cookie created by login.
   The response sets a new cookie.
5. Execute **POST /auth/logout** while authorized; verify 204, then **GET /users/me**
   returns 401 for that token.

Backend tests (from `backend/`, with the development requirements installed):

```sh
pytest --cov=app --cov-report=term-missing --cov-fail-under=70
ruff check .
ruff format --check .
python scripts/export_openapi.py
```

Use PostgreSQL and Redis for account integration tests (`make up` starts both).
Redis tests use database `TEST_REDIS_DB` (default 15), which is emptied around every
test; they are skipped when Redis is unreachable locally and fail in CI. They run against the isolated
`<POSTGRES_DB>_test` database; savepoints roll back service commits between tests.
Shared fixtures are `make_member(...)`, `make_admin(...)` and `auth_headers(user)`;
`auth_headers` registers a live session, so tests that use it need Redis.
Security tests also run without module-table creation on SQLite. Coverage/test
results and any catalogue/security review findings should be recorded in the PR.
