# AI Connect API Conventions

Every REST endpoint of the AI Connect backend follows the rules in this document. They exist so the frontend and the backend agree on the wire format before the endpoints are written (risk R-09, API contract drift, in the Project Plan). This document is part of WBS-3.3. The endpoints of each module are listed in the endpoint catalogue (WBS-3.3b).

Values marked *provisional* are fixed in the Design Specification (WBS-1.4). Until then, use the value given here.

The [endpoint catalogue](endpoints.md) lists every module's resource endpoints,
caller permissions, payloads, errors and FR traceability. The [Account contract](account.md)
provides the implemented authentication examples.
The [follow contract](follows.md) describes idempotent relation writes, cursor
lists and the Post module's shared follow APIs (WBS-5.2).

## Contents

1. [Basics](#1-basics)
2. [Authentication](#2-authentication)
3. [Error format](#3-error-format)
4. [Pagination](#4-pagination)
5. [Uploads and media](#5-uploads-and-media)
6. [Contract source](#6-contract-source)

## 1. Basics

| Rule | Value |
| --- | --- |
| Base path | `/api/v1`. The only exceptions are the probes `GET /health` and `GET /ping`, which sit at the root. |
| Format | JSON (`application/json`) in both directions, except uploads (see [section 5](#5-uploads-and-media)). |
| Keys | `snake_case`, in requests and responses: `display_name`, `created_at`, `next_cursor`. |
| Ids | UUIDs, sent as strings: `"3f2b8c1e-4d7a-4b52-9a8e-1c2d3e4f5a6b"`. |
| Timestamps | ISO 8601 in UTC with a `Z` suffix: `"2026-11-08T14:30:00Z"`. The client converts to local time for display. |
| OpenAPI tags | One tag per backend module (`account`, `post`, `article`, ...), taken from the module registry in `backend/app/modules/__init__.py`. Routes do not set their own tags. |
| Success status | `200` for reads and updates, `201` when a resource is created, `204` (empty body) when there is nothing to return, such as a delete. |
| Request id | Every response carries an `X-Request-ID` header. A client may send its own; the server keeps it if it is safe and replaces it otherwise. The same id appears in error bodies and in the server logs. |

## 2. Authentication

### Tokens

AI Connect uses two tokens.

| Token | Lifetime (provisional) | Where it travels | Where the client keeps it |
| --- | --- | --- | --- |
| Access token (JWT) | 15 minutes | `Authorization: Bearer <access token>` header | In memory only. Never in `localStorage`, `sessionStorage` or a cookie. |
| Refresh token | 7 days | `refresh_token` cookie only | Nowhere. JavaScript can never read it. |

Both lifetimes are configurable in the backend settings. The Design Specification fixes their values (NFR-02 requires the access token to live shorter than the refresh token).

The refresh token cookie is set with these attributes:

```http
Set-Cookie: refresh_token=<token>; HttpOnly; SameSite=Strict; Path=/api/v1/auth; Max-Age=604800; Secure
```

- `HttpOnly`: JavaScript cannot read the cookie.
- `SameSite=Strict`: the browser does not send it on requests started from another site.
- `Path=/api/v1/auth`: the browser sends it only to the auth endpoints, not with every API call.
- `Secure`: set in production only, so that local development over `http://` works.

### Which requests need a token

Every request needs `Authorization: Bearer <access token>`, except these three:

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh` (authenticated by the cookie instead)

A request without a valid token gets `401` (see [section 3](#3-error-format)). A request with a valid token for an action the user may not perform gets `403 forbidden`.

### Who may call what (WBS-4.2)

The **platform role** lives in `users.role_id → roles`: exactly `member` or
`admin`. A **community role** belongs to membership in one community, not the
global account: `community_memberships.role`, `member` or `admin` (#29). A
community admin is not a third platform role.

| Rule | Who qualifies |
| --- | --- |
| `guest` | No token: register and login. |
| `member` | Any signed-in user, including a platform admin. |
| `self` | The caller's own account/session/relation; refresh uses its cookie. |
| `author` | The resource's author only, including when the caller is a platform admin. |
| `author_or_community_admin` | The post's author, or a community admin of the post's community (FR-85). A platform admin, a plain member or another community's admin is insufficient. |
| `admin` | A platform admin: community review/platform management and taxonomy. |
| `community_member` | A member of the target community; platform role alone is insufficient (FR-48). |
| `community_admin` | An admin of that community; another community's admin or a non-member platform admin is insufficient. |
| `community_admin_or_admin` | An admin of that community or a platform admin: only the community edit (FR-49). A plain member or another community's admin is insufficient. |

`AdminUser` builds on `CurrentUser` and uses the current database-backed role.
A token still claiming `admin` does not preserve a demoted user's privileges.
Feature services use Account's public `ensure_author` for author-only operations;
platform admins cannot edit/delete other members' content (US-03). Community
moderation uses a separate scoped rule, never an exception in `ensure_author`.
Other modules check community access through Community's public API:
`get_member_role`, `ensure_member`, `ensure_community_admin` and `is_available`.

After authentication (401), services resolve an existing resource and visibility
first (404 `not_found`), then permissions (403 `forbidden`), then business rules
(409 `conflict` or 422 `validation_error`). This applies to writes as well as
reads, including hidden archived-community posts. Framework body/path validation
can return 422 before service execution. The
[module guide](../../backend/app/modules/README.md#authorization-on-every-write-wbs-42)
shows this ordering and how resource loading precedes an admin gate.

Both AI helpers now require bearer authentication: `GET /ai/models` and
`POST /ai/models/validate`. Their existing model-selection errors remain 400
`bad_request` until the AI owner implements the planned 422 contract.

The executable [authorization matrix](../../backend/tests/core/test_authorization_matrix.py)
lists every implemented write route and fails when a new one has no rule. It
tests 401/403 behavior with real accounts and sessions. The temporary unlisted
route proves the gate for POST/PUT/PATCH/DELETE and never ships in production.

### Auth endpoints

| Endpoint | Token | Purpose | Success |
| --- | --- | --- | --- |
| `POST /api/v1/auth/register` | none | Create a member account. | `201` |
| `POST /api/v1/auth/login` | none | Sign in with username or email and password. Sets the refresh cookie and returns an access token. | `200` |
| `POST /api/v1/auth/refresh` | cookie | Exchange the refresh cookie for a new access token and a new refresh cookie. | `200` |
| `POST /api/v1/auth/logout` | bearer | End the current session on the server and clear the cookie; other sessions stay signed in. | `204` |
| `GET /api/v1/users/me` | bearer | Return the signed-in user. | `200` |

`login` and `refresh` return the access token in the body:

```json
{
  "access_token": "eyJhbGciOi...",
  "token_type": "bearer",
  "expires_in": 900
}
```

`expires_in` is in seconds. The implemented registration, login, refresh and
current-user request/response bodies are in the [Account contract](account.md).
Login and refresh also return `user`; refresh tokens never appear in the body.
The endpoint catalogue governs the remaining planned endpoints.

### Client flow

1. **App start.** The access token is lost on every page reload, because it lives in memory. On start the frontend calls `POST /auth/refresh`. A `200` means the user is still signed in; a `401` means they must sign in.
2. **Expired access token.** When a request returns `401` with code `token_expired`, the frontend calls `POST /auth/refresh` once and repeats the original request with the new token. If the refresh also fails, it clears the session and sends the user to sign-in.
3. **Any other `401`** (`token_invalid`, `unauthorized`): the frontend clears the session and sends the user to sign-in without trying to refresh.
4. **One refresh at a time.** Each refresh replaces the refresh cookie, and a cookie that was already used ends the whole session. The frontend runs at most one `POST /auth/refresh` at a time and makes concurrent `401 token_expired` requests wait for it.
5. **`503 service_unavailable` from sign-in, refresh or an authenticated request** means the session store is down, not that the user is signed out. The frontend keeps the session and shows a "try again" error instead of sending the user to sign-in.
6. **Cookies across origins.** In development the frontend (`localhost:5173`) and the API (`localhost:8000`) are different origins. Calls to `/auth/login`, `/auth/refresh` and `/auth/logout` must use `credentials: "include"` so the browser stores and sends the cookie. The backend's CORS setup already allows credentials for the configured origins.

## 3. Error format

### Body

Every error response, whatever its status, has this body. `app/core/errors.py` builds it; route code never writes error bodies by hand.

```json
{
  "error": "Validation Error",
  "code": "validation_error",
  "detail": "Request validation failed.",
  "errors": [
    { "field": "email", "message": "value is not a valid email address" },
    { "field": "password", "message": "String should have at least 8 characters" }
  ],
  "request_id": "6f1c2a7e-0b9d-4c3e-8f5a-2d1e0c9b8a76"
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `error` | string | Short reason phrase for the status, such as `"Not Found"`. For logs and debugging. |
| `code` | string | Machine-readable code from the table below, in lowercase `snake_case`. **The frontend decides what to do from `code` (and the HTTP status), never from `error` or `detail`.** |
| `detail` | string | One sentence in English that explains this error. It may be shown to a developer; user-facing text belongs to the frontend. |
| `errors` | array, optional | Present only when the error is about specific fields. Each item is `{field, message}`. `field` is the input name (`email`, `title`, `limit`), or `body` when the JSON itself is malformed. Nested fields are joined with dots (`tags.0`). |
| `request_id` | string | The same value as the `X-Request-ID` response header. |

### Error codes

| Code | Status | When | Extra |
| --- | --- | --- | --- |
| `validation_error` | 422 | The request body, query or path fails validation, or the JSON is malformed. | `errors: [{field, message}]` |
| `invalid_credentials` | 401 | Sign-in with a wrong email or password. The message does not say which one was wrong. | |
| `token_expired` | 401 | The access token or refresh token is valid but past its lifetime. | |
| `token_invalid` | 401 | The token is missing, malformed, badly signed or revoked. | |
| `forbidden` | 403 | The user is signed in but may not do this (for example, a member calling an administrator operation, FR-09). | |
| `not_found` | 404 | The resource does not exist, or the URL matches no route. | |
| `conflict` | 409 | The request clashes with existing data, such as a taken username or email. | `errors` names the field |
| `rate_limited` | 429 | The caller sent too many requests. | `Retry-After` header, in seconds |
| `service_unavailable` | 503 | A dependency the request needs (database, storage, search, AI provider) is down. | |

The backend can also return these general codes. Endpoints should prefer a code from the table above; these cover cases the framework raises on its own:

| Code | Status | When |
| --- | --- | --- |
| `bad_request` | 400 | The request breaks a rule that is not about one field. |
| `unauthorized` | 401 | Generic `401` raised outside the auth code. The client treats it like `token_invalid`. |
| `method_not_allowed` | 405 | The route exists but not for this HTTP method. |
| `internal_error` | 500 | An unexpected server error. The `detail` is always generic; the traceback is only in the server log, under the `request_id`. |

Any other status that the framework produces gets its reason phrase in `snake_case` as the code (for example, `415` becomes `unsupported_media_type`).

### Raising errors in the backend

Services raise a subclass of `AppException` from `app.core.errors`; the exception handlers turn it into the body above.

| Class | Code |
| --- | --- |
| `InvalidCredentialsError` | `invalid_credentials` |
| `TokenExpiredError` | `token_expired` |
| `TokenInvalidError` | `token_invalid` |
| `ForbiddenError` | `forbidden` |
| `NotFoundError` | `not_found` |
| `ConflictError` | `conflict` |
| `RateLimitedError(detail, retry_after=<seconds>)` | `rate_limited` |
| `ServiceUnavailableError` | `service_unavailable` |
| `BadRequestError` | `bad_request` |
| `UnauthorizedError` | `unauthorized` |

`validation_error` comes from FastAPI's request validation. For a domain rule
checked by a service, raise `validation_error(field, message)` from
`app.core.errors`; it returns an `AppException` with status 422 and the field in
`errors`, and uses the explanatory message as `detail`. Do not copy the error
envelope into individual modules. A `409` that names the field is raised like this:

```python
raise ConflictError(
    "Username already taken.",
    errors=[FieldError(field="username", message="This username is already taken.")],
)
```

Adding a code means adding a row to the error code table in this file in the same PR. `backend/tests/core/test_errors_and_logging.py` compares the codes and statuses in this file with `errors.py` and fails when they differ.

## 4. Pagination

### Cursor pagination: every newest-first list

Every list sorted newest first uses cursor pagination: the home feed, profile lists (posts, articles, issues), comments, articles, issues, communities and notifications. FR-21 and FR-05 require these lists to have no duplicates and no gaps across pages, even while new items are being added. Page numbers cannot guarantee that; a cursor can.

Request:

```http
GET /api/v1/feed?limit=20
GET /api/v1/feed?cursor=eyJjIjoiMjAyNi0xMS0wOFQxNDozMDowMFoiLCJpIjoiM2YyYi4uLiJ9&limit=20
```

| Parameter | Default | Rule |
| --- | --- | --- |
| `cursor` | none (first page) | Opaque string taken from the previous response. The client never builds or parses it. |
| `limit` | 20 | Between 1 and 50. A value outside this range returns `422 validation_error`. |

Response (`CursorPage[T]` in `app/core/pagination.py`):

```json
{
  "items": [ { "id": "...", "created_at": "2026-11-08T14:30:00Z" } ],
  "next_cursor": "eyJjIjoiMjAyNi0xMS0wOFQxNDoyOTo1OFoiLCJpIjoiYTFiMi4uLiJ9"
}
```

`next_cursor` is `null` on the last page. There is no `has_more` field; `next_cursor !== null` means there are more items. A page may hold fewer than `limit` items and still have a `next_cursor`.

In the backend, the cursor encodes the sort key of the last item returned (`created_at` plus `id` as a tie-breaker), and the next query reads the rows strictly after it.

All timeline modules reuse `encode_cursor(scope, created_at, id)` and
`decode_cursor(value, scope)` from `app.core.pagination`. Decoding returns a
`KeysetCursor` with `created_at` and `id`, or `None` for the first page. Scope is
a server-chosen string identifying the list, for example `followers:<user_id>`,
`comments:<post_id>` or `feed:<viewer_id>`; include relevant filters/order in it
when those change which list is being paged. Malformed or foreign cursors raise
a shared 422 `validation_error` naming `cursor`. Cursors are opaque positions,
not credentials; never put access tokens in the scope. Keep scope identifiers
within 128 characters; use a deterministic digest for long filter combinations.

### Page pagination: search and administrator queues only

Search results and administrator queues (such as community requests) use page numbers, because their users want to jump to a page and see a total. No other list uses it.

| Parameter | Default | Rule |
| --- | --- | --- |
| `page` | 1 | 1 or more. |
| `size` | 20 | Between 1 and 50. |

Response (`Page[T]`):

```json
{
  "items": [],
  "total": 134,
  "page": 2,
  "size": 20
}
```

## 5. Uploads and media

- **Upload.** The client sends the file to the API as `multipart/form-data`. It never writes to storage directly. The API checks the file's type from its content (not only the file name or the `Content-Type` header) and its size, then stores it in MinIO. A file that fails the check returns `422 validation_error` with the file field named in `errors`.
- **Read.** Responses never contain a MinIO path or a permanent link. A field such as `avatar_url` holds a presigned URL that stops working after a short time (TC-06, NFR-05). The client uses it as it comes and does not save it; to get a fresh link it fetches the resource again.
- **Limits.** The allowed types, the maximum sizes and the presigned URL lifetime are set in the Design Specification.

## 6. Contract source

- **Implemented endpoints:** the source of truth is the OpenAPI file generated from the FastAPI app, [`openapi.json`](openapi.json) in this folder. If this document and the generated file disagree about an implemented endpoint, the generated file describes what the server does, and one of them must be fixed.
- **Endpoints not built yet:** the [endpoint catalogue](endpoints.md) (WBS-3.3b)
  records the plan, subject to backend/frontend PR approval.

The [API reference](reference.md) lists implemented operations by module. The exporter
matches each method and path with the catalogue for role and ownership details.
Regenerate both files after changing routes, schemas or caller rules:

```bash
python backend/scripts/export_openapi.py --markdown
```

The `backend-test` CI job regenerates both files and fails if either differs from its committed copy.

The frontend types in `frontend/src/types/api.ts` and the API client still use an older shape (`message`, `error_code`, `nextCursor`, `hasMore`). They are changed to this document in WBS-4.4b.
