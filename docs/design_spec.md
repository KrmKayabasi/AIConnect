# AI Connect — Design Specification

**BLG 411E Software Engineering — Group Pentabytes**

**Version 1.0 · Documents WBS-1.4a (Part 1) and WBS-1.4b (Part 2)**

---

This document describes the software design of AI Connect: the architecture that
realises the requirements, the data design that the backend persists, and the
limit and security values that the system enforces (Part 1, WBS-1.4a); and the
API, messaging and search, user-interface design and end-to-end sequence
diagrams that follow (Part 2, WBS-1.4b). It builds on the
[Requirements Specification](requirement_spec_v1.0.md) and the Requirements
Analysis; concepts named there are not re-defined here.

## Table of Contents

1. [Architecture](#1-architecture)
   - 1.1 [Deployment topology](#11-deployment-topology)
   - 1.2 [Backend module structure](#12-backend-module-structure)
   - 1.3 [Request path: authentication](#13-request-path-authentication)
   - 1.4 [Request path: media](#14-request-path-media)
   - 1.5 [Degraded operation](#15-degraded-operation)
2. [Data Design](#2-data-design)
   - 2.1 [Table ownership](#21-table-ownership)
   - 2.2 [Roles: platform and community](#22-roles-platform-and-community)
   - 2.3 [Domain model](#23-domain-model)
   - 2.4 [Deletion rules](#24-deletion-rules)
   - 2.5 [Cursor pagination keys](#25-cursor-pagination-keys)
3. [Limit and Security Values](#3-limit-and-security-values)

**Part 2 (WBS-1.4b)**

4. [Part 2 overview](#4-part-2--api-messaging-interface-and-flows)
5. [API Design](#5-api-design)
   - 5.1 [Conventions](#51-conventions)
   - 5.2 [Resources and routes](#52-resources-and-routes)
   - 5.3 [Idempotency](#53-idempotency)
   - 5.4 [Authorisation: order of checks and the two roles](#54-authorisation-order-of-checks-and-the-two-roles)
   - 5.5 [Pagination](#55-pagination)
6. [Messaging and Search](#6-messaging-and-search)
   - 6.1 [Topics and the event envelope](#61-topics-and-the-event-envelope)
   - 6.2 [The outbox and the relay](#62-the-outbox-and-the-relay)
   - 6.3 [Event types and their producers](#63-event-types-and-their-producers)
   - 6.4 [The search indexer](#64-the-search-indexer)
   - 6.5 [Index design](#65-index-design)
   - 6.6 [The AI request flow](#66-the-ai-request-flow)
7. [User Interface Design](#7-user-interface-design)
   - 7.1 [Screen inventory](#71-screen-inventory)
   - 7.2 [Navigation map](#72-navigation-map)
   - 7.3 [Rendering rules](#73-rendering-rules)
   - 7.4 [Design-system tokens](#74-design-system-tokens)
   - 7.5 [States, confirmations and breakpoints](#75-states-confirmations-and-breakpoints)
8. [Sequence Diagrams](#8-sequence-diagrams)
   - 8.1 [Sign-in, refresh and sign-out](#81-sign-in-refresh-and-sign-out)
   - 8.2 [Create a post with media](#82-create-a-post-with-media)
   - 8.3 [Account deletion](#83-account-deletion)
   - 8.4 [AI request through the worker](#84-ai-request-through-the-worker)

---

## 1. Architecture

AI Connect is a containerised, service-backed web application. A single FastAPI
backend exposes the HTTP API; it depends on four stateful services (PostgreSQL,
Redis, object storage, Elasticsearch) and one event bus (Kafka). All of them run
as Docker Compose services, so the development, test and demo environments are
identical to the deployment topology.

### 1.1 Deployment topology

```mermaid
flowchart LR
    client[Web client] --> be[Backend<br/>FastAPI]
    be --> pg[(PostgreSQL)]
    be --> rd[(Redis)]
    be --> mio[(Object storage)]
    be --> es[(Elasticsearch)]
    be --> kf[Kafka]
    mig[Migrator] -.runs before.-> be
    mig --> pg
```

| Service | Image | Role in the system |
| --- | --- | --- |
| `backend` | project build | FastAPI application; the only service the client calls |
| `frontend` | project build | Web client assets |
| `migrator` | project build | One-shot; applies Alembic migrations, then exits before `backend` starts |
| `postgres` | `postgres:16.4-alpine` | Relational store of record (22 tables) |
| `redis` | `redis:7.4.1-alpine` | Session store, JWT revocation list, rate-limit counters |
| `minio` + `minio-init` | `minio` | S3-compatible object storage for media; `minio-init` creates the bucket |
| `elasticsearch` | `elasticsearch:8.19.24` | Full-text search index for posts, articles and issues |
| `kafka` | `apache/kafka:4.1.2` | Event bus carrying domain events between modules |

The backend never writes media bytes or search documents through the client
connection: media is uploaded straight to object storage with presigned URLs
(§1.4) and search documents are projected from domain events on Kafka. This keeps
the request path short and lets the heavy stores scale and fail independently.

### 1.2 Backend module structure

The backend is a modular monolith. Each functional area D-05 through D-13 is one
Python package under `app/modules/`, and every package is built from the same
three layers:

- **router** — declares the HTTP routes, validates input with Pydantic v2 schemas
  (`ConfigDict(extra="forbid")`), and maps results to the shared error envelope.
- **service** — the business rules: authorisation order, state transitions,
  input normalisation, and the events emitted to Kafka. User text is stored as
  entered and rendered safely at the edge rather than stripped on the way in
  (NFR-04, §7.3). Services never touch the ORM session directly beyond what the
  repository exposes.
- **repository** — all SQLAlchemy 2.x queries for that module's tables, including
  cursor pagination and the row locks that protect concurrent writes.

| ID | Module (`app/modules/…`) | Responsibility |
| --- | --- | --- |
| D-05 | `account` | Registration, sign-in, profile, account deletion |
| D-06 | `post` | Home and community posts, media, follows, likes, comments |
| D-07 | `article` | Articles, topics and tags |
| D-08 | `issue` | Issues, replies and proposed solutions |
| D-09 | `community` | Community requests, review, membership |
| D-10 | `search` | Query API over Elasticsearch (owns no tables) |
| D-11 | `recommendation` | Feed ranking and suggestions (owns no tables) |
| D-12 | `ai_assistant` | AI requests, media inference, suggestions |
| D-13 | `notification` | In-app notifications |

Modules may call one another only through each package's public surface
(its `__init__` exports), never by reaching into another module's router,
service or repository internals. This boundary is enforced in CI by
`tests/core/test_module_boundaries.py`, which fails the build if a module imports
a sibling's private submodule. Cross-cutting concerns — the error envelope
(`app.core.errors`), configuration (`app.core.config`), security primitives,
Redis, storage and cursor helpers — live in `app.core` and may be imported freely.

Every write route carries an authorisation rule that is inventoried by
`tests/core/test_authorization_matrix.py`: the `AUTHORIZATION_MATRIX` must contain
a row and a resource factory for each route that mutates state, so a new
mutating endpoint cannot ship without a declared rule. The full HTTP route
inventory is kept in [docs/api/endpoints.md](api/endpoints.md) and is linked here
rather than copied; the complete API design follows in Part 2.

### 1.3 Request path: authentication

Sessions are JWT-based with Redis as the authority on revocation:

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend
    participant R as Redis
    C->>B: POST /auth/login (credentials)
    B->>R: store session, issue access + refresh JWT
    B-->>C: access (15 min) + refresh (7 days)
    C->>B: request + access JWT
    B->>R: check session not revoked
    B-->>C: 200 (or 401 if revoked/expired)
```

The access token is short-lived (15 minutes) and the refresh token rotates a
longer session (7 days); a validator in configuration guarantees the access
lifetime is always shorter than the refresh lifetime. Sign-out and account
deletion revoke all of a user's sessions in Redis, so a stolen access token stops
working at its next check rather than only at expiry. Login is rate-limited per
account and client IP (§3).

### 1.4 Request path: media

Media never streams through the backend. To attach an image or video the client
asks the backend for a presigned upload URL, uploads the bytes directly to object
storage, and the backend records only the object key. On read, the backend issues
a presigned GET URL with a short time-to-live (15 minutes) so links cannot be
shared indefinitely.

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend
    participant S as Object storage
    C->>B: request upload URL (kind, size)
    B-->>C: presigned PUT URL
    C->>S: PUT bytes
    C->>B: create post with object key
    B-->>C: post with presigned GET URL (15 min TTL)
```

### 1.5 Degraded operation

The system is designed to stay useful when a non-essential dependency is down
(NFR-22, NFR-23). The readiness probe `GET /health` reports each dependency and
chooses its HTTP status accordingly:

- **PostgreSQL is required.** If the database is unreachable, `/health` returns
  **503** with `status: "unhealthy"`. Nothing works without the store of record.
- **Redis, object storage and the AI provider are reported but not required.**
  While any of them is down, `/health` still returns **200** with the failing
  dependency marked `"down"` in the payload.

The consequences are scoped: while Redis is down, only sign-in, refresh and
authenticated requests return 503, because those need the session store; anonymous
reads keep serving. While object storage is down, only operations that touch
attachments fail, so text posts, comments and browsing continue. The AI provider
status (`mock`, `configured` or `unconfigured`) is informational only — the rest
of the platform does not depend on it. `GET /ping` is a plain liveness probe that
answers independently of every external service.

---

## 2. Data Design

PostgreSQL holds 22 tables. Each table is owned by exactly one module; a module
reads and writes only its own tables, and reaches another module's data through
that module's service, never with a cross-module join. This keeps the module
boundary of §1.2 true at the data layer as well.

### 2.1 Table ownership

| Module | Schema package | Tables |
| --- | --- | --- |
| Account (D-05) | `account` | `roles`, `users`, `user_interests` |
| Post & Feed (D-06) | `post` | `posts`, `media`, `follows`, `post_likes`, `comments` |
| Article (D-07) | `article` | `topics`, `tags`, `articles`, `article_tags` |
| Issue (D-08) | `issue` | `issues`, `issue_tags`, `issue_replies`, `issue_solutions` |
| Community (D-09) | `community` | `communities`, `community_memberships` |
| AI Assistant (D-12) | `ai_assistant` | `ai_requests`, `ai_request_media`, `ai_suggestions` |
| Notification (D-13) | `notification` | `notifications` |

Search (D-10) and Recommendation (D-11) own no tables: they read projections in
Elasticsearch and other modules' data through services. The full column-level
schema and relationships are kept in the
[Entity-Relationship Diagram](design/ERD.md) and are not duplicated here.

### 2.2 Roles: platform and community

AI Connect has two independent role axes, and issue #96 makes the distinction
explicit in the data design:

- **Platform role** (`users.role`, enumeration `member | admin`). An
  **administrator** is a user whose platform role is `admin`; this is not a
  separate entity. Administrators have every member capability plus community
  review and taxonomy (topic/tag) management.
- **Community role** (carried on `community_memberships`, enumeration
  `member | admin`). A **community admin** governs one community — approving who
  joins and moderating its posts — and has no authority outside it. A user can be
  a plain member of one community and a community admin of another at the same
  time, independently of their platform role.

The two axes do not imply each other: a platform administrator is not
automatically a community admin, and a community admin is not a platform
administrator. A community always has at least one community admin while it is
`approved`; the succession rule that preserves this on deletion is in §2.4.

### 2.3 Domain model

The domain model shows the concepts, their attributes, and the associations and
multiplicities between them. The platform administrator is represented through the
`Role` enumeration on `User`, not as a subclass. The community admin is
represented through the role carried on the membership association
(`CommunityRole`), as described in §2.2.

```mermaid
classDiagram
    direction LR
    class User {
        +UUID id
        +String username
        +String email
        +String displayName
        +Role role
    }
    class Role {
        <<enumeration>>
        member
        admin
    }
    class CommunityRole {
        <<enumeration>>
        member
        admin
    }
    class Post {
        +UUID id
        +String body
        +Boolean aiAssisted
        +DateTime createdAt
        +DateTime editedAt
    }
    class Media {
        +UUID id
        +MediaKind kind
        +String objectKey
    }
    class Comment {
        +UUID id
        +String body
        +DateTime editedAt
        +DateTime deletedAt
    }
    class Community {
        +UUID id
        +String name
        +CommunityStatus status
        +DateTime archivedAt
    }
    class Article {
        +UUID id
        +String title
        +ArticleStatus status
    }
    class Issue {
        +UUID id
        +String title
        +IssueStatus status
    }
    class AIRequest {
        +UUID id
        +AIRequestKind kind
        +AIRequestStatus status
    }
    class AISuggestion {
        +UUID id
        +AISuggestionStatus status
    }
    class Notification {
        +UUID id
        +NotificationType type
        +DateTime readAt
    }

    User --> Role : has
    User "1" --> "0..*" Post : authors
    User "0..1" --> "0..*" Post : likes
    User "1" --> "0..*" Article : authors
    User "1" --> "0..*" Issue : opens
    User "1" --> "0..*" AIRequest : makes
    User "1" --> "0..*" Notification : receives
    User "0..*" --> "0..*" User : follows

    Post "1" *-- "0..*" Media : attaches
    Post "1" *-- "0..*" Comment : has
    Comment "0..1" --> "0..*" Comment : parent of
    User "0..1" --> "0..*" Comment : authors

    User "0..1" --> "0..*" Community : requests
    User "0..*" --> "0..*" Community : member of
    User --> CommunityRole : per membership
    Community "0..1" --> "0..*" Post : contains

    AIRequest "1" *-- "0..*" AISuggestion : produces
    AISuggestion "0..1" --> "0..1" Post : results in
```

**Rules carried into the design:**

- **Community vs. request.** A `Community` *is* its request: `status` moves it
  from `pending` to `approved`, `rejected` or `archived`. A name is unique only
  among `pending` and `approved` communities, so a rejected or archived one frees
  its name. On approval the requester becomes the first member and its community
  admin.
- **Placeholder deletion.** A `Comment` that still has replies and is deleted
  becomes a `[deleted]` placeholder: its body and author link are cleared and
  `deletedAt` is set, while the replies remain. A leaf comment is removed
  entirely. That is why the author link is `0..1`, not `1`.
- **Home vs. community posts.** A `Post` with no community is a home-feed post; a
  post linked to a community is a community post and never appears in a home feed.
- **AI control.** An `AISuggestion` becomes a `Post` only through an explicit
  member action (`accepted` or `edited`); that post has `aiAssisted = true`.
  Nothing is published automatically.

### 2.4 Deletion rules

Deletion in AI Connect is governed by three concerns: preserving threads,
preserving communities, and reclaiming storage.

**Thread placeholders.** As above, a deleted comment with replies is anonymised
into a `[deleted]` placeholder rather than removed, so descendant replies keep
their context; a leaf is deleted outright.

**Community succession (FR-86).** When a user is deleted, every community whose
*last* community admin they were gets a new community admin, or is archived if no
successor exists. Communities the user merely requested stay (the `requested_by`
link is set null), so pending requests are not lost.

**Account deletion order.** Deleting an account runs as one transaction, in a
fixed order so that nothing is orphaned and storage is freed only after the
database commit succeeds:

1. **Community succession** — `handle_user_deletion` reassigns or archives
   communities (FR-86) and nulls `requested_by`.
2. **Post content** — the post module anonymises or deletes the user's posts and
   comments and returns the object keys of their media.
3. **Delete the user row**, then **commit** the transaction.
4. **Revoke all sessions** in Redis (failures here are logged, not fatal — the
   account is already gone).
5. **Delete media objects** from object storage, using the keys collected in
   step 2.

Storage objects are deleted last and outside the database transaction on purpose:
an object-storage failure must not roll back a committed account deletion, and
the user's data is already unreachable once the rows are gone.

### 2.5 Cursor pagination keys

Every list endpoint uses keyset (cursor) pagination rather than offsets, so pages
stay stable while rows are inserted. A cursor is an opaque, base64-encoded pair
`(created_at, id)` scoped to the exact query that produced it, decoded by the
shared `KeysetCursor` helpers into a `CursorPage[T]`:

| List | Sort key | Direction |
| --- | --- | --- |
| Home feed / user posts / community posts | `(created_at, id)` | descending (newest first) |
| Follows | `(created_at, id)` | descending |
| Root comments on a post | `(created_at, id)` | descending |
| Replies to a comment | `(created_at, id)` | ascending (oldest first) |
| AI requests | `(created_at, id)` | descending |

`id` breaks ties on equal timestamps, which guarantees a total order and a stable
page boundary. Replies sort ascending so a thread reads top-to-bottom; feeds sort
descending so the newest content leads.

---

## 3. Limit and Security Values

The values below are enforced in `app.core.config` (or the schema noted) and are
checked at the module boundary. Each row records the value the code enforces
today; the values the Requirements Specification deferred to this document are
resolved here, and provisional values carried forward from Sprints 3–6 are marked
as such and confirmed by their setting owner in the PR. They are grouped by
concern.

**Authentication and sessions**

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Access token lifetime | `ACCESS_TOKEN_MINUTES` | 15 min | Short-lived bearer; refresh rotates. Validator: access < refresh |
| Refresh token lifetime | `REFRESH_TOKEN_DAYS` | 7 days | Session length before re-auth |
| Login rate limit | `LOGIN_RATE_LIMIT_ATTEMPTS` / `…_WINDOW_SECONDS` | 5 per 15 min (900 s) | Brute-force protection, per account and IP |
| Password policy | `account/schemas.py` | 8–128 chars, ≠ username/email | Provisional; no composition rule yet |

**Content lengths**

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Post body | `POST_MAX_LENGTH` | 2000 chars | Provisional |
| Comment body | `COMMENT_MAX_LENGTH` | 2000 chars | Set for the likes/comments feature |
| Article title | `ARTICLE_TITLE_MAX_LENGTH` | 200 chars | Matches code (WBS-7) |
| Article body | `ARTICLE_BODY_MAX_LENGTH` | 50 000 chars | Matches code (WBS-7) |
| Article excerpt | `ARTICLE_EXCERPT_LENGTH` | 200 chars | Derived excerpt length |
| Tags per article | `ARTICLE_MAX_TAGS` | 5 | Matches code |
| Issue title | `ISSUE_TITLE_MAX_LENGTH` | 200 chars | Matches code (WBS-8) |
| Issue body | `ISSUE_BODY_MAX_LENGTH` | 50 000 chars | Matches code; supersedes the Sprint-5 table value (20 000) — table corrected to the code value |
| Issue solution | `ISSUE_SOLUTION_MAX_LENGTH` | 20 000 chars | Matches code |
| Issue reply | `ISSUE_REPLY_MAX_LENGTH` | 10 000 chars | Matches code |
| Tags per issue | `ISSUE_MAX_TAGS` | 5 | Matches code |

**Media**

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Images per post | `POST_MAX_IMAGES` | 4 | Provisional |
| Allowed upload types | `MEDIA_ALLOWED_KINDS` / `AVATAR_ALLOWED_KINDS` | posts: image, video · avatars: image | Matches code |
| Image upload size | `MEDIA_IMAGE_MAX_BYTES` | 10 MiB | Matches code; supersedes the Sprint-3 table (5 MB) — owner to confirm in PR |
| Video upload size | `MEDIA_VIDEO_MAX_BYTES` | 100 MiB | Matches code; supersedes Sprint-3 (50 MB) — owner to confirm |
| Avatar upload size | `AVATAR_MAX_BYTES` | 5 MiB | Matches code; supersedes Sprint-3 (2 MB) — owner to confirm |
| Presigned URL TTL | `MEDIA_URL_TTL_SECONDS` | 15 min (900 s) | Limits how long a media link is shareable |

**Feed and recommendation**

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Feed cache TTL | `FEED_CACHE_TTL_SECONDS` | 5 min (300 s) | Caches the ranked home feed |
| Interaction window | `RECOMMENDATION_INTERACTION_DAYS` | 30 days | How far back interactions feed ranking |

**AI assistant**

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Provider call rate | `AI_REQUESTS_PER_MINUTE` | 40 / min | Protects the AI provider budget (worker side) |
| Per-user request cap | `AI_USER_REQUEST_LIMIT` / `AI_USER_REQUEST_WINDOW_SECONDS` | 10 per 60 min (3600 s) | Admission cap; supersedes the Sprint-5 table window (600 s) — table corrected to the code value |
| Prompt length | `AI_PROMPT_MAX_LENGTH` | 2000 chars | Matches code; supersedes the Sprint-5 table value (1000) — table corrected to the code value |
| Media per request | `AI_MAX_MEDIA_PER_REQUEST` | 4 | Matches code |
| Videos per request | `AI_MAX_VIDEOS_PER_REQUEST` | 1 | Matches code |
| Inline video size | `AI_VIDEO_MAX_BYTES` | 10 MiB | Smaller than post video: sent inline to the provider |
| Call timeout | `AI_TIMEOUT_SECONDS` | 60 s | Caps a hung provider call |
| Retries | `AI_MAX_RETRIES` | 2 | Bounded retry on transient provider failure |
| Suggestion / request retention | *(policy, no TTL setting)* | Kept until decided, then with the account | Resolved below — no cleanup TTL (FR-67) |

**Messaging and workers** (Sprints 5–6)

| Concern | Setting | Value | Rationale and status |
| --- | --- | --- | --- |
| Kafka publish timeout | `KAFKA_PUBLISH_TIMEOUT_SECONDS` | 5 s | Caps a blocked produce call |
| AI worker heartbeat staleness | `AI_WORKER_STALE_SECONDS` | 120 s | Worker liveness window |
| AI queue staleness | `AI_QUEUE_STALE_SECONDS` | 300 s | Recovery sweep re-queues older in-flight requests |
| Outbox relay poll interval | `OUTBOX_RELAY_POLL_INTERVAL_SECONDS` | 0.5 s | How often the relay drains the outbox |
| Outbox relay max backoff | `OUTBOX_RELAY_MAX_BACKOFF_SECONDS` | 10 s | Backoff ceiling while Kafka is down |
| Search indexer max attempts | `SEARCH_INDEXER_MAX_ATTEMPTS` | 5 | Provisional (WBS-9.1b, lands with the search indexer) |
| Elasticsearch call timeout | `ELASTICSEARCH_TIMEOUT_SECONDS` | 10 s | Provisional (WBS-9.1b) |

**Resolved deferred values and values to confirm.**
The upload sizes (10 MiB / 100 MiB / 5 MiB) are the values the code enforces
today; the Sprint-3 table used 5 / 50 / 2 MB. This document adopts the enforced
values, so each matches the code and no code change is made here — the setting
owner confirms them in the PR. Where the Sprint-5 table and the code differed —
issue body (20 000 → **50 000**), the per-user AI window (600 s → **3600 s**) and
the AI prompt length (1000 → **2000**) — the table is corrected to the code value.
If the team prefers a different limit, that is a follow-up issue to change the
code, not a change in this document.

**AI suggestion and request retention** (the one value the Requirements
Specification left fully open). AI Connect keeps an **undecided** suggestion until
the member accepts, edits or dismisses it — there is no time-based cleanup, so a
member never loses a pending draft (FR-67, and the catalogue's rule against a
cleanup TTL). Once decided, a suggestion and its finished request are retained as
part of the member's account history and are removed only when the account is
deleted, through the account-deletion cascade of §2.4. The team confirms this in
WBS-1.6; it needs no new setting.

---

## 4. Part 2 — API, Messaging, Interface and Flows

Part 1 described the architecture, the data the backend persists, and the limits
it enforces. Part 2 describes the surfaces that sit on top of that data: the HTTP
API the client calls (§5), the asynchronous messaging and search that keep
projections current without blocking the request path (§6), the user interface
that renders it (§7), and the end-to-end sequence diagrams that tie the modules
together for the principal use cases (§8). As in Part 1, this document describes
*what is built* and links to the generated references — the route catalogue
([`docs/api/endpoints.md`](https://github.com/KrmKayabasi/AIConnect/blob/main/docs/api/endpoints.md))
and the OpenAPI contract
([`docs/api/openapi.json`](https://github.com/KrmKayabasi/AIConnect/blob/main/docs/api/openapi.json)) —
rather than copying their tables. Those links point at `main`, which carries the
current Sprint-6 API surface.

---

## 5. API Design

The backend exposes one HTTP API; it is the only surface the web client talks to.
Its routes, request and response schemas are generated into the OpenAPI contract
and the human-readable catalogue linked above. This section states the
conventions that hold across every route rather than re-listing them.

### 5.1 Conventions

- **Base path and versioning.** Every route lives under `/api/v1`. The version is
  in the path so that a future breaking change ships as a new prefix without
  disturbing existing clients. The liveness and readiness probes `/ping` and
  `/health` (§1.5) sit outside the versioned tree.
- **Authentication.** Write routes and any owner-scoped read require a bearer
  token: `Authorization: Bearer <access JWT>`. The access token is returned by
  `POST /api/v1/auth/login`, which also sets the refresh token in an HttpOnly,
  `SameSite=Strict` cookie scoped to `/api/v1/auth`; `POST /api/v1/auth/refresh`
  then rotates it from that cookie with no bearer (§1.3, §8.1). Public reads need
  no token. An absent or revoked token is `401`.
- **Error envelope.** Every non-2xx response is the one shape defined in
  `app.core.errors`: `{ "error": { "code", "message", "details"? } }`. `code` is a
  stable machine-readable string, `message` is human-readable, and `details`
  carries the per-field errors on a `422`. Codes and their HTTP statuses are kept
  in the route catalogue, not duplicated here.
- **Content type.** Requests and responses are `application/json`. Media bytes
  never pass through the API (§1.4); request bodies reference object keys only.
- **Strict input.** Request schemas are Pydantic v2 with
  `ConfigDict(extra="forbid")`, so an unknown field is rejected `422` rather than
  silently ignored — a client bug surfaces immediately.

### 5.2 Resources and routes

The route groups map onto the backend modules of §1.2: authentication and
profiles (`/auth`, `/users`), posts with their comments, likes and follows,
articles with topics and tags, issues with replies and solutions, communities
with memberships, notifications, the AI assistant (`/ai`) and search
(`/search`). Membership-like relations are addressed as sub-resources rather than
top-level collections — a like is `/posts/{post_id}/likes/me`, a follow is
`/users/{user_id}/followers/me` — as §5.3 describes. The complete route inventory
— method, path, auth and status codes — is the catalogue, and the field-level
contract is `openapi.json`; both are linked in §4 and are authoritative over any
prose here.

### 5.3 Idempotency

Actions that are really *set membership* use idempotent `PUT`/`DELETE` on a
`/me`-scoped sub-resource rather than `POST`, so that a retry or a double-click
cannot produce a second effect:

- **Likes** — `PUT`/`DELETE /posts/{post_id}/likes/me` (FR-17);
- **Follows** — `PUT`/`DELETE /users/{user_id}/followers/me` (FR-15);
- **Community membership** — `PUT`/`DELETE /communities/{community_id}/members/me` (FR-47);
- **Accepted solution** — `PUT`/`DELETE /issues/{issue_id}/accepted-solution` (FR-34).

A repeated `PUT` leaves the resource liked / followed / joined / marked exactly
once (`201` on first effect, `200` when it already held), and a `DELETE` of
something already absent returns the unchanged state rather than an error. This
keeps client retries, offline replays and impatient taps safe without a dedicated
idempotency key. The state checks still apply underneath — e.g. a member cannot
leave as the last community admin (`409`), and the accepted solution cannot change
on a closed issue (`409`).

### 5.4 Authorisation: order of checks and the two roles

Every state-changing route carries a rule inventoried by
`AUTHORIZATION_MATRIX` (§1.2). The checks run in a fixed order so that responses
never leak the existence of something the caller may not see, and so that
permission is decided before state:

1. **404** — the target does not exist, or is not visible to the caller. Absence
   and "forbidden to even know about" look identical from outside.
2. **403** — the target exists and is visible, but the caller's role or ownership
   does not permit the action.
3. **409 / 422** — the caller may act, but the request conflicts with current
   state (`409`, e.g. already a member, issue already closed) or fails validation
   (`422`, e.g. a field over its limit).

Authorisation reads from the two independent role axes of §2.2. The **platform
role** (`users.role`) gates platform-wide actions — community review and taxonomy
management need `admin`. The **community role** carried on a membership gates
one community — approving joiners and moderating its posts needs `admin` *of that
community*, and confers nothing elsewhere. A route names exactly which axis it
requires.

### 5.5 Pagination

Every collection endpoint uses the keyset cursor of §2.5. A request passes an
opaque `cursor` and a `limit`; the response is a `CursorPage[T]` of `items` plus a
`next_cursor` that is null at the end of the list. Offsets are never exposed, so a
page boundary stays stable while rows are inserted or deleted, and a client reads
a list by following `next_cursor` until it is null.

---

## 6. Messaging and Search

Search and recommendation read *projections* of the domain, not the owning
modules' tables (§1.2, §2.1). Those projections are kept current asynchronously,
over Kafka, so that a content write never waits on the index and a broker outage
never blocks a write. This section describes the two topics, the transactional
outbox that feeds them, the events that flow, the indexer that consumes them, the
index design, and the AI request pipeline that shares the same bus. It reflects
the merged WBS-9.1a (outbox and events); the search **indexer** and **indices**
(§6.4–§6.5) are the WBS-9.1b design and land with PR #148.

### 6.1 Topics and the event envelope

Two Kafka topics carry everything:

- **`content.events`** — one message per domain change (a post created, an issue
  closed, a user deleted). Messages are **keyed by `entity_id`**, so all events
  for one entity land on the same partition and keep their relative order.
- **`ai.requests`** — one message per queued AI request, **keyed by the AI
  request id** (`str(request_id)`), consumed by the background worker (§6.6).

Every message on either topic is the same `EventEnvelope`
(`app/core/kafka.py`): `event_id` (a UUID for de-duplication), `type` (e.g.
`post.created`), `version`, `occurred_at`, `entity_type` and `entity_id`.
Crucially, **the envelope carries identifiers only — never user text, bodies,
emails or media**. A consumer that needs the content re-reads it from the owning
module's current state (§6.4), which is also what makes replay safe.

### 6.2 The outbox and the relay

A write and its event must be all-or-nothing: if the write rolls back there must
be no event, and if Kafka is momentarily down the write must still succeed and the
event still arrive later (FR-53, NFR-22). AI Connect achieves this with a
**transactional outbox** rather than publishing from inside the request:

1. A service calls `record_event(...)`, which stages one `event_outbox` row
   (`topic`, `key`, `envelope` as JSONB, `created_at`, `attempts`, `last_error`)
   **on the same `Session` as the domain write** — it never commits and never
   touches Kafka. So the event is committed atomically with the content, or not at
   all.
2. A separate **relay** process (`app.core.outbox_relay`) polls the table
   (`OUTBOX_RELAY_POLL_INTERVAL_SECONDS`), publishes each unpublished row to its
   topic in insertion order, and marks it delivered. A publish failure is retried
   with exponential backoff capped at `OUTBOX_RELAY_MAX_BACKOFF_SECONDS`, recording
   `attempts` and `last_error`; the row stays until it is delivered.

Because the relay is the only producer to `content.events`, content created while
Kafka is down is simply published and indexed once the broker returns — the
backlog drains in order, nothing is lost (NFR-22).

### 6.3 Event types and their producers

The content events, by owning module, are:

- **account** — `user.created`, `user.updated`, `user.deleted`;
- **post** — `post.created`, `post.updated`, `post.deleted`;
- **article** — `article.published`, `article.updated`, `article.deleted`
  (a draft publishes nothing until it is published);
- **issue** — `issue.created`, `issue.updated`, `issue.status_changed`,
  `issue.deleted`;
- **community** — `community.approved`, `community.updated`,
  `community.archived`, `community.deleted`;
- **ai_assistant** — `ai_request.created` (onto `ai.requests`).

Three are **bulk events** that stand in for a cascade rather than one row:
`user.deleted` (the user and all of their content leave the index),
`community.archived` and `community.deleted` (the community and its posts leave).
The indexer expands these into the matching removals (§6.4), so the cascade of
§2.4 is mirrored in search without emitting an event per affected row.

### 6.4 The search indexer

The indexer (WBS-9.1b) is a consumer of `content.events` that projects each event
into Elasticsearch. Two properties make it robust to the realities of a log:

- **Idempotent, order-tolerant (NFR-24).** On each event the indexer reads the
  entity's *current* state from the owning module's service and writes that, or
  removes the document for a delete. It does not apply diffs. So a duplicated event
  is a harmless rewrite, and a reordered pair converges to the same document —
  replay and at-least-once delivery are safe by construction.
- **Retry without losing position.** Offsets are committed manually, only after a
  message is handled. A transient failure (Elasticsearch or the database briefly
  unreachable) **seeks back and retries without committing**, so nothing is skipped
  while a dependency recovers; a message that keeps failing for a non-transient
  reason is given up on after a bounded number of attempts
  (`SEARCH_INDEXER_MAX_ATTEMPTS`) so one bad event cannot wedge its partition.

The bulk events of §6.3 are expanded here into delete-by-query removals (all of a
deleted user's documents, an archived community's posts).

### 6.5 Index design

There is **one index per searchable content type** — posts, articles, issues,
communities and users — each with an explicit, `dynamic: strict` mapping so an
unexpected field is rejected rather than silently indexed. Free-text fields
(titles, bodies, names, bios) use the English analyzer for stemming; identifiers,
status and tag fields are `keyword` for exact filtering.

What is **never indexed** is as important as what is: email addresses and other
private account fields; article **drafts**; **pending, rejected or archived**
communities and their posts; and anything deleted. Highlighting returns matched
fragments with `encoder: "html"`, so a snippet is HTML-escaped and the stored
text is never trusted as markup when it is shown back (NFR-04, consistent with
§7.3).

### 6.6 The AI request flow

An AI request is accepted on the request path but executed off it, through
`ai.requests` and the worker, so a slow provider never blocks the API. Unlike
content events, AI work is **not** carried in the transactional outbox: the
committed `ai_requests` row is the durable record, and the queue publish is a
direct, best-effort hand-off backed by the recovery sweep below.

- **Admission.** `POST /api/v1/ai/requests` enforces the AI-notice
  acknowledgement (`403` if not yet acknowledged) and the per-member cap
  (`AI_USER_REQUEST_LIMIT` per `AI_USER_REQUEST_WINDOW_SECONDS`, `429` when
  exceeded), validates the prompt and any media against the AI limits of §3, and
  commits an `ai_requests` row at status **`pending`**. It then calls
  `enqueue(request_id)`, which publishes `ai_request.created` directly to
  `ai.requests`. If the queue is unavailable — the `full` Compose profile with
  Kafka is not running — the publish fails, the request is marked **`failed`**
  (`queue_unavailable`), the member's quota is **not** consumed, and the client
  receives **503** (NFR-22).
- **Processing.** The worker consumes `ai.requests` (manual offset commit) and
  atomically claims the `pending` row, moving it to **`running`**; it calls the
  provider with `AI_TIMEOUT_SECONDS` and up to `AI_MAX_RETRIES` retries, and on
  success writes an `ai_suggestions` row at status `pending` and moves the request
  to **`completed`**. A provider failure or timeout moves it to **`failed`**.
- **Cancellation.** A member may cancel a request that has not finished; it moves
  to **`cancelled`** and the worker, seeing the status, drops the result rather
  than publishing a suggestion.
- **Recovery sweep.** On startup and once a minute, a sweep fails requests stuck
  in flight so none hangs forever (NFR-22): a `running` request older than
  `AI_WORKER_STALE_SECONDS` becomes `failed` (`worker_lost`), and a `pending`
  request older than `AI_QUEUE_STALE_SECONDS` becomes `failed` (`queue_lost`).
  Both carry a "please retry" message, so the member can simply resubmit.

A suggestion only ever becomes a post through an explicit member action
(`accepted` or `edited`, §2.3); nothing the AI produces is published
automatically, and the suggestion's retention follows the policy set in §3.

---

## 7. User Interface Design

The web client realises the UI model of the Requirements Analysis. Its screens,
navigation and visual language are specified by the wireframe boards and the
design system; this section indexes them and states the rules that hold across
the client. The boards and the design-system guide are linked to `main`, which
carries the current Sprint-6 set.

### 7.1 Screen inventory

The client is built from the wireframe boards in the
[wireframe gallery](https://github.com/KrmKayabasi/AIConnect/blob/main/docs/design/wireframes.md).
Boards 01–13 were delivered in Sprints 3–4; boards 14–22, including the community,
search and AI boards of WBS-3.4c, were added for Sprints 5–6. By owning module
(§1.2):

| Area | Boards | Screens |
| --- | --- | --- |
| Account | 01–05 | Sign-up, log-in, own profile, other profile, edit profile |
| Post & feed | 06–08, 21 | Home feed, post composer, post detail, home recommendations |
| Article | 10–13 | Article list, article detail, article editor, taxonomy admin |
| Issue | 14–15 | Issue list, issue detail |
| Community | 16–19 | Community directory, community feed, member management, admin review queue |
| Search | 20 | Search results |
| AI assistant | 22 | AI suggestion review |

Board 09 is the cross-screen user-flow board that the navigation map (§7.2)
summarises.

### 7.2 Navigation map

The client is a single app shell around a routed canvas:

- **Top bar** (60 px) — logo, a search control (an icon below 768 px), **+ Create**,
  notifications and the account avatar. Guests see **Log in / Sign up** in place of
  the member controls.
- **Left navigation** (244 px) — the main sections (feed, articles, issues,
  communities, search), then Settings and Log out. Below 992 px it collapses into a
  drawer opened from a menu button.
- **Canvas** — the routed page area; pages lay white cards in a grid with a main
  column plus a 316 px right rail from 1200 px (the rail moves under the main column
  below that width).

Authentication gates the routes: the guest-visible surface is sign-up, log-in and
public reads; every authoring, membership, moderation and AI route requires a
session, and admin-only screens (taxonomy admin, the community review queue) check
the platform role (§5.4).

### 7.3 Rendering rules

User-authored Markdown (post and comment bodies, article and issue bodies) is
stored exactly as entered and rendered through **one shared component**,
`components/ui/MarkdownContent.tsx` (#121), so the NFR-04 rule — *store as
entered, render safely* — is enforced in a single place rather than per screen.
The component renders with `react-markdown` + `remark-gfm` to React elements and
never uses raw HTML injection, so stored text is never trusted as markup. Its
custom renderers validate every URL: a link whose scheme is not allowed becomes an
inert span, external links carry `rel="noopener noreferrer" target="_blank"`, and
a disallowed image URL degrades to its alt text. This is the client-side half of
the same policy the backend applies to search highlighting (§6.5).

### 7.4 Design-system tokens

The visual language is defined in the
[design-system guide](https://github.com/KrmKayabasi/AIConnect/blob/main/docs/design/design-system.md)
and implemented in `src/styles/`. A single palette (`_palette.scss`) is the source
of truth; `_tokens.scss` projects it to `--aic-*` CSS custom properties for both
color modes. Components read only `--aic-*` roles (e.g. `--aic-panel`,
`--aic-muted`, `--aic-accent-text`) and never literal colors, and stock Bootstrap
reads `--bs-*` variables filled from the same palette — so the whole UI switches
with `data-bs-theme="dark"` and the build fails if a role is missing from either
mode. The scales are tokens too: spacing `1–6` (4/8/16/24/40/64 px), radius
`sm…pill`, and a type ramp (`--aic-text-h1…micro`) with self-hosted sans and mono
fonts, so the app makes no external font request and works offline in the demo.

### 7.5 States, confirmations and breakpoints

- **States (NFR-17).** Every async surface has explicit loading, empty and error
  states, and forms show per-field errors linked by `aria-describedby` /
  `aria-invalid` (`FormField`). Destructive or irreversible actions — deleting an
  account, a post or a community, rejecting a request — require a confirmation
  step before they run.
- **Breakpoints (NFR-16).** The client is responsive across the shell breakpoints:
  **375 px** (mobile baseline; 16 px inputs so the browser does not zoom on focus),
  **768 px** (the search control expands from an icon), **992 px** (the left nav
  becomes a drawer) and **1200 px** (the right rail appears). Layouts wrap rather
  than overflow at the smallest width.

---

## 8. Sequence Diagrams

These diagrams trace the principal use cases end to end, using the real module
services (§1.2) and the asynchronous path of §6. They show how the parts
introduced separately in Parts 1 and 2 fit together.

### 8.1 Sign-in, refresh and sign-out

Sessions are JWT-based with Redis as the authority on revocation (§1.3); refresh
rotates the long-lived token so a stolen refresh token has a short useful life
(UC-02).

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend (account)
    participant R as Redis
    C->>B: POST /auth/login (identifier, password)
    B->>R: create session, store refresh jti
    B-->>C: 200 access JWT (15 min) + refresh cookie (7 days)
    Note over C,B: access token expires
    C->>B: POST /auth/refresh (refresh cookie)
    B->>R: validate, rotate (revoke old jti, store new)
    B-->>C: 200 new access + rotated refresh cookie
    C->>B: POST /auth/logout (bearer)
    B->>R: revoke session (all tokens)
    B-->>C: 204
```

### 8.2 Create a post with media

Media is uploaded straight to object storage (§1.4); the post and its event are
written in one transaction (FR-53) and reach the index asynchronously through the
outbox and relay (§6.2), so the request never waits on Kafka or Elasticsearch
(UC-06).

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend (post)
    participant S as Object storage
    participant DB as PostgreSQL
    participant RL as Outbox relay
    participant K as Kafka content.events
    participant IX as Search indexer
    participant ES as Elasticsearch
    C->>B: request presigned upload URL (kind, size)
    B-->>C: presigned PUT URL
    C->>S: PUT bytes
    C->>B: POST /posts (body, object key)
    B->>DB: insert post + record_event(post.created) in one tx
    B-->>C: 201 post (presigned GET URL)
    RL->>DB: read unpublished outbox row
    RL->>K: publish post.created (key = post id)
    IX->>K: consume post.created
    IX->>B: read current post state
    IX->>ES: index post document
```

### 8.3 Account deletion

Deletion runs as one ordered transaction so nothing is orphaned and storage is
freed only after the commit (§2.4); the `user.deleted` bulk event then removes all
of the member's documents from the index (§6.3). The post module anonymises or
removes posts and comments, and the issue module cleans up the member's replies
and solutions (#126) (UC-05).

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend (account)
    participant CM as Community service
    participant P as Post service
    participant IS as Issue service
    participant DB as PostgreSQL
    participant R as Redis
    participant S as Object storage
    C->>B: POST /users/me/deletion (password)
    B->>CM: handle_user_deletion (succeed/archive, null requested_by)
    B->>P: anonymise/delete posts & comments, collect media keys
    B->>IS: clean up issue replies & solutions (#126)
    B->>DB: delete user row + record_event(user.deleted), then commit
    B->>R: revoke all sessions (best effort)
    B->>S: delete media objects (collected keys)
    B-->>C: 204
```

### 8.4 AI request through the worker

An AI request is committed on the request path but executed by the worker off it
(§6.6); the result is a suggestion that becomes a post only on an explicit member
action (UC-27 – UC-29).

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend (ai_assistant)
    participant DB as PostgreSQL
    participant Q as Kafka ai.requests
    participant W as AI worker
    participant PR as AI provider
    C->>B: POST /ai/requests (prompt, media)
    B->>DB: validate, insert ai_requests (pending), commit
    B->>Q: enqueue ai_request.created (key = request id)
    B-->>C: request accepted (pending)
    W->>Q: consume ai_request.created
    W->>DB: claim request, set running
    W->>PR: generate (timeout, bounded retries)
    PR-->>W: suggestion text
    W->>DB: insert ai_suggestion (pending), set request completed
    C->>B: accept or edit the suggestion
    B->>DB: create post (aiAssisted = true), set suggestion accepted/edited
```

---

*End of Design Specification v1.0.*
