# AI Connect — Design Specification

**BLG 411E Software Engineering — Group Pentabytes**

**Version 1.0 (Part 1) · Document WBS-1.4a**

---

This document describes the software design of AI Connect: the architecture that
realises the requirements, the data design that the backend persists, and the
limit and security values that the system enforces. It builds on the
[Requirements Specification](requirement_spec_v1.0.md) and the Requirements
Analysis; concepts named there are not re-defined here. Part 2 (WBS-1.4b) continues with the API, messaging, search and
user-interface design — its section headings are listed at the end as placeholders.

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
4. [Part 2 — Placeholders (WBS-1.4b)](#4-part-2--placeholders-wbs-14b)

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
  sanitisation, and the events emitted to Kafka. Services never touch the ORM
  session directly beyond what the repository exposes.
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
| D-12 | `notification` | In-app notifications |
| D-13 | `ai_assistant` | AI requests, media inference, suggestions |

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
| Notification (D-12) | `notification` | `notifications` |
| AI Assistant (D-13) | `ai_assistant` | `ai_requests`, `ai_request_media`, `ai_suggestions` |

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
checked at the module boundary. Seven of them were deferred by the Requirements
Specification and are set here; the remainder are provisional for Sprints 3–4 and
may change as those sprints land.

| Concern | Setting / location | Value | Rationale and status |
| --- | --- | --- | --- |
| Access token lifetime | `ACCESS_TOKEN_MINUTES` | 15 min | Short-lived bearer; refresh rotates. Validator: access < refresh |
| Refresh token lifetime | `REFRESH_TOKEN_DAYS` | 7 days | Session length before re-auth |
| Login rate limit | `LOGIN_RATE_LIMIT_ATTEMPTS` / `…_WINDOW_SECONDS` | 5 per 15 min | Brute-force protection, per account and IP |
| Password policy | `account/schemas.py` | 8–128 chars, ≠ username/email | Provisional; no composition rule yet |
| Post body length | `POST_MAX_LENGTH` | 2000 chars | Provisional |
| Comment body length | `COMMENT_MAX_LENGTH` | 2000 chars | Set for the likes/comments feature |
| Images per post | `POST_MAX_IMAGES` | 4 | Provisional |
| Allowed upload types | `MEDIA_ALLOWED_KINDS` / `AVATAR_ALLOWED_KINDS` | posts: image, video · avatars: image | Matches code |
| Image upload size | `MEDIA_IMAGE_MAX_BYTES` | 10 MiB | Matches code; supersedes the provisional Sprint-3 table (5 MB) — owner to confirm in PR |
| Video upload size | `MEDIA_VIDEO_MAX_BYTES` | 100 MiB | Matches code; supersedes Sprint-3 (50 MB) — owner to confirm |
| Avatar upload size | `AVATAR_MAX_BYTES` | 5 MiB | Matches code; supersedes Sprint-3 (2 MB) — owner to confirm |
| Presigned URL TTL | `MEDIA_URL_TTL_SECONDS` | 15 min | Limits how long a media link is shareable |
| AI request rate | `AI_REQUESTS_PER_MINUTE` | 40 / min | Protects the AI provider budget |
| AI call timeout | `AI_TIMEOUT_SECONDS` | 60 s | Caps a hung provider call |
| AI retries | `AI_MAX_RETRIES` | 2 | Bounded retry on transient provider failure |
| AI suggestion retention | *(unset)* | **To be decided** | Not yet in config — decide in a follow-up |

**Values to confirm.** The upload sizes above (10 MiB / 100 MiB / 5 MiB) are the
values the code enforces today; the provisional Sprint-3 table used 5 / 50 / 2 MB.
This Design Specification adopts the enforced values, so each matches the code and
no code change is made here — the setting owner confirms them in the PR. If the
team instead chooses the smaller limits, that is a follow-up issue to change the
code, not a change in this document. The AI-suggestion retention is the one
deferred value with no setting at all: it is undecided (TBD) and tracked as a
follow-up.

---

## 4. Part 2 — Placeholders (WBS-1.4b)

The remaining design sections are delivered in Part 2:

- **5. API Design** — resource routes, the shared error envelope, and the
  authorisation matrix in full.
- **6. Messaging and Search** — Kafka topics and event payloads, and the
  Elasticsearch index design.
- **7. User Interface Design** — screen inventory and navigation, building on the
  UI model in the Requirements Analysis.
- **8. Sequence Diagrams** — end-to-end flows for the principal use cases.
