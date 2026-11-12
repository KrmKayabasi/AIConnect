# Account authentication contract

Implemented by WBS-4.1a / issue #33. Base path: `/api/v1`; all bodies use JSON and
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

Unknown users and wrong passwords both return **401 `invalid_credentials`**, with
detail `Invalid username/email or password.` and no refresh cookie. Each performs
one Argon2 verification; unknown accounts use a precomputed dummy hash. This
avoids skipping password verification for nonexistent accounts, without claiming
that whole HTTP requests have identical wall-clock duration.

## Refresh — FR-03

`POST /auth/refresh` reads **only** the refresh cookie; it needs no request body
or bearer header. A valid token for an existing user returns the same access-token
response shape as sign-in, using the current database role. Each new access token
has a distinct `jti`; the session `sid` is preserved. WBS-4.1a leaves the refresh
cookie unchanged. Access tokens cannot be used for refresh, and refresh tokens
cannot be used as bearer access tokens.

Missing, malformed, badly signed, wrong-purpose or unknown-user tokens return
**401 `token_invalid`**. Valid tokens past their lifetime return
**401 `token_expired`**. Authentication errors carry `WWW-Authenticate: Bearer`
and the shared error envelope/request ID. Database failures return **503
`service_unavailable`**, without returning raw database exceptions.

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

Lifetimes must be positive and access tokens must expire before refresh tokens.
Production startup refuses placeholder secrets and JWT keys shorter than 32 UTF-8
bytes. Generate an independent random JWT key; changing it invalidates issued
tokens. No schema migration is needed: the baseline already creates users, roles
and the required unique indexes.

Access tokens contain `sub`, `sid`, `role`, `type=access`, `jti`, `iat`, `exp`.
Refresh tokens contain `sub`, `sid`, `type=refresh`, `jti`, `iat`, `exp`. Signatures
are checked against the configured algorithm, never a token-selected algorithm.
Required identifiers, timestamp types, expiry and token purpose are validated.

WBS-4.1b adds Redis-backed session registration/revocation checks, sign-out,
refresh rotation and login rate limiting. Its integration points are
`service.login`, `service.refresh` and `service.get_authenticated_user`; `sid` and
`jti` are already available. This PR does not provide revocation or logout.
Kerem's security review is a required human PR review and is not pre-approved.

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

Backend tests (from `backend/`, with the development requirements installed):

```sh
pytest --cov=app --cov-report=term-missing --cov-fail-under=70
ruff check .
ruff format --check .
python scripts/export_openapi.py
```

Use PostgreSQL for account integration tests. They run against the isolated
`<POSTGRES_DB>_test` database; savepoints roll back service commits between tests.
Shared fixtures are `make_member(...)`, `make_admin(...)` and `auth_headers(user)`.
Security tests also run without module-table creation on SQLite. Coverage/test
results and any catalogue/security review findings should be recorded in the PR.
