# Software Engineering — Design Specification

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E — Software Engineering |
| **Report name** | Design Specification |
| **Project title** | AI Connect |
| **Group name / number** | Pentabytes |
| **Group members** | Alperen Kara (150230048), Kerem Kayabaş (150240032), Oğuzhan Gündoğdu (150230025), Ali Mert Kaya (150240022), Sami Kaan Tamer (150220026) |
| **Instructor** | Tolga Ovatman, Ayşe Tosun Kühn |
| **Submission date** | 2026-12-20 |
| **Document version** | 1.0 |

Only one group member submits this report. Every table and diagram below is explained in the text under its heading.

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 1.0 | 2026-12-20 | Pentabytes | 1–3 | Added | Initial design on the course template: architecture (§2), a class diagram per component, a sequence diagram per use case, and the Levels 0–2 DFDs (§3). Reuses the `FR`/`NFR`, `UC`, and `D`/`WBS` IDs and the DFDs (§5.3) of the earlier deliverables. |
| 1.0 | 2026-12-20 | Pentabytes | §2.1, §3.1–3.3 | Revised | Design-review fixes: diagram routes, methods and statuses aligned to `endpoints.md`; AI jobs shown as a direct backend→Kafka publish; readable `participant` names; CMP-07 class diagram added and the `AIRequestKind` enum corrected; DFD Level 1 rebalanced and the indexer shown reading PostgreSQL. |

---

## 1. Introduction

AI Connect is a browser-based social platform for people interested in AI. Members post images or a video, publish Markdown articles under admin-maintained topics and tags, open *issues* for proposed solutions, and join *communities* run by their own admins. Administrators review community requests and maintain the taxonomy; search and recommendations aid discovery; an AI assistant drafts, edits or analyzes media, published only after the member accepts it.

This document specifies **how** those requirements are realized. §2 gives the system architecture — internal/external components and their communication paths (§2.1) and the backend packages with component IDs `CMP-01`…`CMP-10` (§2.2). §3 is the low-level design: a class diagram per component (§3.1), a sequence diagram per use case `UC-01`…`UC-31` with a coverage matrix (§3.2), and the updated Level 0–2 DFDs (§3.3). Component IDs are mapped to deliverables `D-05`…`D-13`; `FR-##`/`NFR-##` IDs are reused from the Requirements Specification, and `UC-##` IDs from the Requirements Analysis, whose user types, scenarios and UI model are not repeated.

**Out of scope for v1.0.** Direct messaging, stories/live, native apps, payments, model training, autonomous AI publishing, and the notifications feature (`UC-30`, deliverable `D-13`): task T-11 was dropped in Sprint 6, so the `notification` package ships only as a model stub and is marked out of scope wherever it appears.

---

## 2. System Architecture

### 2.1 System Architecture Diagram

AI Connect is a containerized web application: a React single-page client, one FastAPI backend that is the only service the client calls, four stateful stores, an event bus, and three background workers. The one **external** component is the AI provider's model API; everything else is **internal** and self-hosted as Docker Compose services, so development, test and demo environments match the deployed topology.

- **Internal components:** Frontend (React/Vite), Backend (FastAPI), PostgreSQL, Redis, MinIO (S3-compatible object storage), Elasticsearch, Kafka, and the `event-relay`, `search-indexer` and `ai-worker` processes.
- **External components:** the Model API — one of OpenAI, NVIDIA, Anthropic or Google, selected by configuration (a `mock` provider is used in the demo).

![System architecture diagram](images/arch.png)

**System architecture notes.** The browser talks only to the backend, over REST under `/api/v1` with a bearer JWT (§3.2, `UC-02`). The backend owns all access to PostgreSQL (the store of record, **23 tables**), Redis (sessions, the JWT revocation list, rate-limit counters) and MinIO (media bytes). Media never streams from the client to storage: the client uploads a file to the backend, which validates and writes it to MinIO, then serves it back through time-limited presigned **GET** URLs (`MEDIA_URL_TTL_SECONDS` = 900 s). Images are converted to WebP before they are stored, with a smaller copy for cards; a presigned URL repeats for half of its lifetime so the browser cache works. Search stays off the request path: a write stages an `event_outbox` row in the same transaction, the `event-relay` publishes it to Kafka, and the `search-indexer` projects it into Elasticsearch, so a write never waits on the index and a broker outage never blocks it. The `ai-worker` runs AI jobs off the request path. The stores, Kafka (with the one-shot `kafka-init`) and the three workers run under the Compose `full` profile; the `app` profile (PostgreSQL, Redis, MinIO + `minio-init`, `migrator`, backend, frontend) runs the synchronous core alone.

**Architectural decisions and constraints.**

- **Modular monolith, enforced boundaries.** One deployable, a package per functional area (§2.2); a module touches only its own tables and calls a sibling only through its public surface. CI fails on a cross-module private import or a mutating route with no declared authorization rule — isolation without the operational cost (maintainability).
- **JWT sessions with Redis revocation (NFR-01–04).** The backend issues a short access token (`ACCESS_TOKEN_MINUTES` = 15, validator-guaranteed shorter than the 7-day refresh) and stores the session in Redis, the authority on revocation. **Sign-out ends only the current session;** revoking all sessions is reserved for account deletion and admin action. Login is rate-limited per account and IP (5 / 900 s).
- **Transactional outbox + async projection (FR-53, NFR-22, NFR-24).** `record_event(...)` stages an `event_outbox` row on the write's own session, committing atomically with the content. The `event-relay` is the sole producer to the `content.events` topic; content services never publish to it directly (they only stage outbox rows). The one exception is the AI assistant, which enqueues AI jobs directly onto a separate `ai.requests` topic from the request path. The `search-indexer` writes each entity's current state (idempotent, order-tolerant), so duplicates and reordering converge and a Kafka-outage backlog drains in order. One index per searchable type — **posts, articles, issues, communities, users** — each `dynamic: strict`; emails, drafts and pending/rejected/archived communities are never indexed.
- **Degraded operation (NFR-22, NFR-23).** `GET /health` reports every dependency. PostgreSQL is required (down → 503); Redis, MinIO, Elasticsearch and the AI provider are reported but not required (down → still 200). Impact is scoped: Redis down → only sign-in/refresh/authenticated requests 503; MinIO down → only attachment operations fail; **Elasticsearch down → only `GET /api/v1/search` 503;** **Kafka down → AI requests 503** (job cannot queue), while content writes still commit and index later. `GET /ping` is a pure liveness probe.
- **Authorization order (`AUTHORIZATION_MATRIX`).** Mutating routes check in a fixed order so a response never leaks a resource the caller may not see: **401** (no/revoked token) → **404** (absent/invisible) → **403** (not permitted) → **409/422** (state conflict / validation). Two role axes feed it: the platform role on `users.role` gates platform actions (review, taxonomy); the community role on a membership governs one community only.
- **Keyset pagination, one exception.** Lists use opaque keyset pages so boundaries stay stable under inserts: feeds, user/community posts, follows (key `(created_at, followee_id)`), comments and article/issue/community/member lists descending; replies ascending; the **admin review queue oldest-first**. The exception is `GET /api/v1/search`, which uses `page`/`size` offset paging with a window capped at 1000.
- **Media and text safety (NFR-04).** Bodies are JSON (`Pydantic v2`, `extra="forbid"` → unknown field 422); media bytes travel as multipart on `POST /api/v1/media` only. User Markdown is stored as entered and rendered safely at the edge — one shared client component and HTML-escaped search highlights — so stored text is never trusted as markup.

### 2.2 Component (Package) Diagram

![Component (package) diagram](images/component.png)

**Component diagram notes.** The frontend calls the API entry point, which dispatches to one package per functional area and shares cross-cutting concerns (error envelope, config, auth dependencies, storage, pagination) through `app.core`. Services persist through their own tables and emit events through the core outbox; `CMP-06` and `CMP-07` own no tables and read projections or other components' services.

#### Component and Service Responsibilities

| CMP | Deliverable | Package | Responsibility |
|---|---|---|---|
| CMP-01 | D-05 | `account` | Registration, sign-in/out, sessions, profiles, interests, account deletion |
| CMP-02 | D-06 | `post` | Posts, media upload, follows, likes, comments, home/community feed, feed cache |
| CMP-03 | D-07 | `article` | Markdown articles, topics and tag taxonomy |
| CMP-04 | D-08 | `issue` | Issues, threaded replies, proposed/accepted solutions |
| CMP-05 | D-09 | `community` | Community requests, admin review, memberships, community admin management |
| CMP-06 | D-10 | `search` | Index design, the `search-indexer` consumer, the query API (owns no tables) |
| CMP-07 | D-11 | `recommendation` | Rule-based content and "who to follow" suggestions (owns no tables) |
| CMP-08 | D-12 | `ai_assistant` | AI request admission, the `ai-worker`, provider clients, suggestions, cost/usage |
| CMP-09 | D-13 | `notification` | **Out of scope (v1.0):** model stub only; no routes, no UI |
| CMP-10 | — | `health` | Readiness (`/health`) and liveness (`/ping`) probes (infrastructure) |

---

## 3. Low Level Design

This section details how the §2 components are implemented and collaborate. Each is built from three layers — a **router** (routes, Pydantic schemas, error envelope), a **service** (business rules, authorization order, state transitions, events) and a **repository** (SQLAlchemy 2.x queries, cursor pages, row locks) — over the models. All models share a UUID primary key and created/updated timestamps unless noted.

### 3.1 Class Diagrams

One class diagram per designed component (CMP-01–CMP-08). CMP-06 and CMP-07 own no tables (they read projections or other components' services). CMP-09 is out of scope (stub) and CMP-10 is a single probe function, so neither has a class diagram.

**CMP-01 — Account**

![Class diagram — CMP-01 Account](images/class-cmp01.png)

**CMP-02 — Post & Feed**

![Class diagram — CMP-02 Post & Feed](images/class-cmp02.png)

Likes and follows are many-to-many join tables (`PostLike`, `Follow`): a user likes `0..*` posts and a post is liked by `0..*` users. A `Comment` keeps `authorId` as `0..1` because a deleted comment with replies becomes a `[deleted]` placeholder (body/author cleared) while leaves are removed.

**CMP-03 — Article & Taxonomy**

![Class diagram — CMP-03 Article & Taxonomy](images/class-cmp03.png)

**CMP-04 — Issue**

![Class diagram — CMP-04 Issue](images/class-cmp04.png)

**CMP-05 — Community**

![Class diagram — CMP-05 Community](images/class-cmp05.png)

`CommunityMembership` is an association class between `User` and `Community` carrying the per-membership `role`, so a user can be a plain member of one community and a community admin of another at the same time.

**CMP-06 — Search** (owns no tables)

![Class diagram — CMP-06 Search](images/class-cmp06.png)

The `search-indexer` consumes `content.events`, reads the owning entity's current state from PostgreSQL and writes/removes one of the five `IndexSpec` indices in Elasticsearch.

**CMP-07 — Recommendation** (owns no tables)

![Class diagram — CMP-07 Recommendation](images/class-cmp07.png)

`RecommendationService` reads other components' services and owns no state; the two ranking rules are noted on the diagram and detailed under UC-26.

**CMP-08 — AI Assistant**

![Class diagram — CMP-08 AI Assistant](images/class-cmp08.png)

`AIProvider` is implemented by the OpenAI, NVIDIA, Anthropic, Google and `mock` clients, chosen by a factory from configuration.

### 3.2 Sequence or Collaboration Diagrams

A sequence diagram is given for each use case. Each diagram declares its own participants with readable names, so it can be read on its own; the short lifeline aliases map to **A** actor, **UI** frontend, **API** backend router, **S** service, **DB** PostgreSQL, **RD** Redis, **ST** MinIO, **ES** Elasticsearch, **R** Outbox Relay, **K** Kafka, **W** AI worker, **IX** search-indexer, **MP** Model API, **RS** recommendation service; in UC-05, **CM**/**P**/**IS** are the community, post and issue services. The coverage matrix (§3.2.1) maps every use case to its diagram; each block then gives a use case information table (task, FRs, actor(s), participating components, pre/post-conditions), the sequence diagram, and the **Main success flow** and **Alternative / exception flows** explanations. Exception branches (`E#`) and alternative branches (`A#`) follow the §2.1 authorization order. Diagrams are rendered to images under `images/`; their Mermaid sources are kept beside them as `.mmd` files.

#### 3.2.1 Use Case Design Coverage Matrix

| UC | Use case name | Related FR(s) | Participating component(s) | Diagram |
|---|---|---|---|---|
| UC-01 | Register account | FR-01 | CMP-01 | §3.2.2 |
| UC-02 | Sign in / out | FR-02–04 | CMP-01 | §3.2.3 |
| UC-03 | Manage own profile | FR-06, 07 | CMP-01, CMP-02 | §3.2.4 |
| UC-04 | View user profile | FR-05, 16 | CMP-01, CMP-02 | §3.2.5 |
| UC-05 | Delete account | FR-10, 53, 86 | CMP-01, CMP-02, CMP-04, CMP-05 | §3.2.6 |
| UC-06 | Create post | FR-11, 12, 21, 53, 68 | CMP-02 | §3.2.7 |
| UC-07 | Edit / delete own post | FR-08, 13, 14, 53 | CMP-02 | §3.2.8 |
| UC-08 | Follow / unfollow | FR-15 | CMP-02 | §3.2.9 |
| UC-09 | Like and comment | FR-08, 17–20 | CMP-02 | §3.2.10 |
| UC-10 | Read home feed | FR-12, 21 | CMP-02, CMP-07 | §3.2.11 |
| UC-11 | Publish article | FR-22, 23, 53 | CMP-03 | §3.2.12 |
| UC-12 | Edit / delete own article | FR-08, 24, 25, 53 | CMP-03 | §3.2.13 |
| UC-13 | Browse / read articles | FR-26, 27 | CMP-03 | §3.2.14 |
| UC-14 | Manage topics / tags | FR-09, 28, 29 | CMP-03 | §3.2.15 |
| UC-15 | Open issue | FR-30, 53 | CMP-04 | §3.2.16 |
| UC-16 | Browse / filter issues | FR-31, 40 | CMP-04 | §3.2.17 |
| UC-17 | Reply / propose solution | FR-32, 33, 53 | CMP-04 | §3.2.18 |
| UC-18 | Edit / delete issue content | FR-08, 36–39 | CMP-04 | §3.2.19 |
| UC-19 | Accept solution / close issue | FR-34, 35, 53 | CMP-04 | §3.2.20 |
| UC-20 | Request community | FR-41, 42 | CMP-05 | §3.2.21 |
| UC-21 | Review request | FR-09, 43, 44, 53 | CMP-05 | §3.2.22 |
| UC-22 | Join / leave community | FR-45–47, 86 | CMP-05 | §3.2.23 |
| UC-23 | Post in / read community | FR-11, 46, 48, 53 | CMP-05, CMP-02 | §3.2.24 |
| UC-24 | Manage community | FR-09, 49, 50, 87 | CMP-05 | §3.2.25 |
| UC-25 | Search | FR-51–53 | CMP-06 | §3.2.26 |
| UC-26 | View recommendations | FR-54–56 | CMP-07 | §3.2.27 |
| UC-27 | AI media inference | FR-57, 60–63, 69 | CMP-08 | §3.2.28 |
| UC-28 | AI draft or edit | FR-58–63, 69 | CMP-08 | §3.2.29 |
| UC-29 | Review AI suggestion | FR-64–68 | CMP-08, CMP-02 | §3.2.30 |
| UC-30 | Notifications | FR-70–82 | CMP-09 | **Out of scope** (T-11 dropped) |
| UC-31 | Community admin management | FR-83–87 | CMP-05 | §3.2.31 |

#### 3.2.2 UC-01 — Register account

| Field | Description |
|---|---|
| **Use case ID** | UC-01 |
| **Use case name** | Register account |
| **Related Project Plan task(s)** | T-04 / WBS-4.1 |
| **Related functional requirement(s)** | FR-01 |
| **Actor(s)** | UT-01 — Guest |
| **Participating components** | CMP-01 Account |
| **Pre-condition(s)** | The visitor is not signed in and submits the registration form with a username, email and password. |
| **Post-condition(s)** | On success a member account exists (`display_name = username`) with no active session, and the visitor is directed to sign-in; on failure no account is created. |

**Sequence diagram:**

![UC-01 sequence diagram](images/seq-uc-01.png)

**Main success flow:** the service validates input, hashes the password, creates the member with `display_name = username`, stages `user.created`, and the UI opens sign-in.

**Alternative / exception flows:** **E1 — duplicate or weak credentials:** if the username or email is already taken, or the password fails the strength rules, the service returns `422` with per-field errors; no account is created and the form keeps the entered values (except the password).

#### 3.2.3 UC-02 — Sign in / out

| Field | Description |
|---|---|
| **Use case ID** | UC-02 |
| **Use case name** | Sign in / out |
| **Related Project Plan task(s)** | T-04 / WBS-4.2 |
| **Related functional requirement(s)** | FR-02–04 |
| **Actor(s)** | UT-01 — Guest, UT-02 — Member |
| **Participating components** | CMP-01 Account |
| **Pre-condition(s)** | For sign-in, the member has a registered account and supplies their credentials; for sign-out, the member holds a valid access token. |
| **Post-condition(s)** | On sign-in a new session is active with access and refresh tokens; on sign-out the current session is ended and its token revoked, while the member's other sessions stay signed in. |

**Sequence diagram:**

![UC-02 sequence diagram](images/seq-uc-02.png)

**Main success flow:** the backend verifies the password, **issues** the access and refresh JWTs and stores the session in Redis; the client renews via `/auth/refresh`, which rotates the refresh token.

**Alternative / exception flows:** **A1:** sign-out ends **only the current session**; others stay signed in. **E1:** bad credentials `401` (generic); too many attempts `429` with a wait.

#### 3.2.4 UC-03 — Manage own profile

| Field | Description |
|---|---|
| **Use case ID** | UC-03 |
| **Use case name** | Manage own profile |
| **Related Project Plan task(s)** | T-04 / WBS-4.4 |
| **Related functional requirement(s)** | FR-06, 07 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-01 Account, CMP-02 Post & Feed |
| **Pre-condition(s)** | The member is signed in and editing their own profile. |
| **Post-condition(s)** | On success the edited fields (display name, bio, interests, avatar) are persisted and a replaced avatar's old object is removed; on failure the stored profile is unchanged. |

**Sequence diagram:**

![UC-03 sequence diagram](images/seq-uc-03.png)

**Main success flow:** validated fields (name, bio, interests, avatar) are saved; a new avatar is stored and the old object removed.

**Alternative / exception flows:** **E1 — invalid avatar or field:** an avatar over the size/type limit, or a field that fails validation, returns `422`; none of the submitted fields are saved and the previous avatar is kept.

#### 3.2.5 UC-04 — View user profile

| Field | Description |
|---|---|
| **Use case ID** | UC-04 |
| **Use case name** | View user profile |
| **Related Project Plan task(s)** | T-04 / WBS-4.4 |
| **Related functional requirement(s)** | FR-05, 16 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-01 Account, CMP-02 Post & Feed |
| **Pre-condition(s)** | The member is signed in and opens another user's (or their own) profile. |
| **Post-condition(s)** | No state changes; the viewer is shown the profile identity, follower/following counts, a follow control and the member's posts newest-first. |

**Sequence diagram:**

![UC-04 sequence diagram](images/seq-uc-04.png)

**Main success flow:** identity, follow counts, a Follow control and the member's newest-first posts (paged) are returned.

**Alternative / exception flows:** **E1 — unknown or deleted user:** if the requested user id does not exist or the account was deleted, the request returns `404` and no profile is shown.

#### 3.2.6 UC-05 — Delete account

| Field | Description |
|---|---|
| **Use case ID** | UC-05 |
| **Use case name** | Delete account |
| **Related Project Plan task(s)** | T-04 / WBS-4.3 |
| **Related functional requirement(s)** | FR-10, 53, 86 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-01 Account, CMP-02 Post & Feed, CMP-04 Issue, CMP-05 Community |
| **Pre-condition(s)** | Signed in, confirms with password |
| **Post-condition(s)** | account and content gone, or nothing changes |

**Sequence diagram:**

![UC-05 sequence diagram](images/seq-uc-05.png)

**Main success flow:** enforce the deletion rate limit and verify the password; collect the avatar key; run community succession; the post module anonymizes/deletes posts and comments and returns media keys; the issue module deletes the member's replies; stage `user.deleted`, delete the user row and **commit**; then revoke all sessions and finally delete media + avatar objects outside the transaction (so a storage failure cannot roll back a committed deletion). The bulk `user.deleted` event de-indexes the member's documents.

**Alternative / exception flows:** **E1 — wrong password:** `403` (`invalid_credentials`); nothing is deleted. **E2 — rate limited:** `429` with a retry-after. **E3 — last community admin:** handled by succession (next member promoted, else community archived) before the user row is removed.

#### 3.2.7 UC-06 — Create post

| Field | Description |
|---|---|
| **Use case ID** | UC-06 |
| **Use case name** | Create post |
| **Related Project Plan task(s)** | T-05 / WBS-5.1 |
| **Related functional requirement(s)** | FR-11, 12, 21, 53, 68 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-02 Post & Feed |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | a post is live and indexed, or nothing is created |

**Sequence diagram:**

![UC-06 sequence diagram](images/seq-uc-06.png)

**Main success flow:** media is uploaded to the backend and stored; the post references the returned `media_ids` and is written with its event in one transaction; the relay and indexer project it asynchronously.

**Alternative / exception flows:** **A1:** an accepted AI suggestion loaded into the composer marks the post `ai_assisted = true`. **E1:** an empty post, images and a video together, or over-limit input is `422` (text kept).

#### 3.2.8 UC-07 — Edit / delete own post

| Field | Description |
|---|---|
| **Use case ID** | UC-07 |
| **Use case name** | Edit / delete own post |
| **Related Project Plan task(s)** | T-05 / WBS-5.1 |
| **Related functional requirement(s)** | FR-08, 13, 14, 53 |
| **Actor(s)** | UT-02 — Member (author) |
| **Participating components** | CMP-02 Post & Feed |
| **Pre-condition(s)** | Author of the post |
| **Post-condition(s)** | the post is updated or removed |

**Sequence diagram:**

![UC-07 sequence diagram](images/seq-uc-07.png)

**Main success flow:** an author edits the text (re-indexed) or deletes the post with its media, likes and comments; the matching event re-projects or removes the document.

**Alternative / exception flows:** **E1 — not the author:** a member who is not the post's author receives `403` and the post is left unchanged. **E2 — unknown post:** an unknown or already-deleted post id returns `404`.

#### 3.2.9 UC-08 — Follow / unfollow

| Field | Description |
|---|---|
| **Use case ID** | UC-08 |
| **Use case name** | Follow / unfollow |
| **Related Project Plan task(s)** | T-05 / WBS-5.3 |
| **Related functional requirement(s)** | FR-15 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-02 Post & Feed |
| **Pre-condition(s)** | The member is signed in and viewing another user who is not themselves. |
| **Post-condition(s)** | On success the follow relation exists (follow) or is absent (unfollow), both users' follower/following counts reflect it, and the operation is idempotent. |

**Sequence diagram:**

![UC-08 sequence diagram](images/seq-uc-08.png)

**Main success flow:** an idempotent `PUT`/`DELETE` on a `/me` sub-resource adds or removes the follow and updates counts; followed users' posts enter the home feed.

**Alternative / exception flows:** **E1:** following oneself is `422`; `DELETE` of an absent follow returns the unchanged state (`200` `FollowResponse`).

#### 3.2.10 UC-09 — Like and comment

| Field | Description |
|---|---|
| **Use case ID** | UC-09 |
| **Use case name** | Like and comment |
| **Related Project Plan task(s)** | T-05 / WBS-5.2 |
| **Related functional requirement(s)** | FR-08, 17–20 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-02 Post & Feed |
| **Pre-condition(s)** | Sees a post |
| **Post-condition(s)** | the like or comment is saved |

**Sequence diagram:**

![UC-09 sequence diagram](images/seq-uc-09.png)

**Main success flow:** a like is idempotent set membership (±1); a comment or threaded reply is stored, and editing/deleting one's own comment removes it or leaves a `[deleted]` placeholder when it has replies.

**Alternative / exception flows:** **E1:** an empty comment `422`; editing another member's comment `403`.

#### 3.2.11 UC-10 — Read home feed

| Field | Description |
|---|---|
| **Use case ID** | UC-10 |
| **Use case name** | Read home feed |
| **Related Project Plan task(s)** | T-05 / WBS-5.4 |
| **Related functional requirement(s)** | FR-12, 21 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-02 Post & Feed, CMP-07 Recommendation |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | no change |

**Sequence diagram:**

![UC-10 sequence diagram](images/seq-uc-10.png)

**Main success flow:** the home feed (*Following*) is own and followed **non-community** posts plus all posts of the member's approved communities, in `(created_at, id)` descending (chronological, newest first), served from a short-TTL cache; it is **not** ranked. The Latest feed (FR-88) is every visible post in the same order, read without the cache and open to visitors.

**Alternative / exception flows:** **A1:** an empty feed shows a prompt plus recommendations (CMP-07, UC-26).

#### 3.2.12 UC-11 — Publish article

| Field | Description |
|---|---|
| **Use case ID** | UC-11 |
| **Use case name** | Publish article |
| **Related Project Plan task(s)** | T-06 / WBS-6.1 |
| **Related functional requirement(s)** | FR-22, 23, 53 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-03 Article & Taxonomy |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | an article is published and indexed, or nothing changes |

**Sequence diagram:**

![UC-11 sequence diagram](images/seq-uc-11.png)

**Main success flow:** the service validates the fields and the topic/≥1 tag, stores the article `published` and stages `article.published`.

**Alternative / exception flows:** **A1:** the author keeps editing a `draft` (never indexed) before publishing. **E1:** a missing field or unknown topic/tag `422`.

#### 3.2.13 UC-12 — Edit / delete own article

| Field | Description |
|---|---|
| **Use case ID** | UC-12 |
| **Use case name** | Edit / delete own article |
| **Related Project Plan task(s)** | T-06 / WBS-6.1 |
| **Related functional requirement(s)** | FR-08, 24, 25, 53 |
| **Actor(s)** | UT-02 — Member (author) |
| **Participating components** | CMP-03 Article & Taxonomy |
| **Pre-condition(s)** | Author |
| **Post-condition(s)** | the article is updated or removed |

**Sequence diagram:**

![UC-12 sequence diagram](images/seq-uc-12.png)

**Main success flow:** the author edits fields (re-indexed) or deletes the article, which then leaves the lists and search.

**Alternative / exception flows:** **E1:** a non-author `403`.

#### 3.2.14 UC-13 — Browse / read articles

| Field | Description |
|---|---|
| **Use case ID** | UC-13 |
| **Use case name** | Browse / read articles |
| **Related Project Plan task(s)** | T-06 / WBS-6.2 |
| **Related functional requirement(s)** | FR-26, 27 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-03 Article & Taxonomy |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | no change |

**Sequence diagram:**

![UC-13 sequence diagram](images/seq-uc-13.png)

**Main success flow:** published articles list newest-first, filterable by topic/tag, and one opens formatted.

**Alternative / exception flows:** **E1:** a deleted article `404`.

#### 3.2.15 UC-14 — Manage topics / tags

| Field | Description |
|---|---|
| **Use case ID** | UC-14 |
| **Use case name** | Manage topics / tags |
| **Related Project Plan task(s)** | T-06 / WBS-6.3 |
| **Related functional requirement(s)** | FR-09, 28, 29 |
| **Actor(s)** | UT-03 — Administrator |
| **Participating components** | CMP-03 Article & Taxonomy |
| **Pre-condition(s)** | Platform admin |
| **Post-condition(s)** | the taxonomy is updated |

**Sequence diagram:**

![UC-14 sequence diagram](images/seq-uc-14.png)

**Main success flow:** an administrator creates or renames a unique topic/tag (appears in pickers) or deletes an unused one.

**Alternative / exception flows:** **E1:** a non-admin `403`; a duplicate or in-use delete `409`.

#### 3.2.16 UC-15 — Open issue

| Field | Description |
|---|---|
| **Use case ID** | UC-15 |
| **Use case name** | Open issue |
| **Related Project Plan task(s)** | T-07 / WBS-7.1 |
| **Related functional requirement(s)** | FR-30, 53 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-04 Issue |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | the issue is `open` and indexed |

**Sequence diagram:**

![UC-15 sequence diagram](images/seq-uc-15.png)

**Main success flow:** a validated issue is stored `open`, listed and indexed.

**Alternative / exception flows:** **E1:** a missing field `422`.

#### 3.2.17 UC-16 — Browse / filter issues

| Field | Description |
|---|---|
| **Use case ID** | UC-16 |
| **Use case name** | Browse / filter issues |
| **Related Project Plan task(s)** | T-07 / WBS-7.2 |
| **Related functional requirement(s)** | FR-31, 40 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-04 Issue |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | no change |

**Sequence diagram:**

![UC-16 sequence diagram](images/seq-uc-16.png)

**Main success flow:** issues list newest-first, filterable by tag/status; one opens with replies and solutions (accepted first).

**Alternative / exception flows:** **E1:** a deleted issue `404`.

#### 3.2.18 UC-17 — Reply / propose solution

| Field | Description |
|---|---|
| **Use case ID** | UC-17 |
| **Use case name** | Reply / propose solution |
| **Related Project Plan task(s)** | T-07 / WBS-7.3 |
| **Related functional requirement(s)** | FR-32, 33, 53 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-04 Issue |
| **Pre-condition(s)** | Issue `open` |
| **Post-condition(s)** | the reply or solution is saved |

**Sequence diagram:**

![UC-17 sequence diagram](images/seq-uc-17.png)

**Main success flow:** a threaded reply, or a separate proposed solution, is stored and the issue re-indexed.

**Alternative / exception flows:** **E1:** a closed issue `409`; an empty body `422`.

#### 3.2.19 UC-18 — Edit / delete issue content

| Field | Description |
|---|---|
| **Use case ID** | UC-18 |
| **Use case name** | Edit / delete issue content |
| **Related Project Plan task(s)** | T-07 / WBS-7.3 |
| **Related functional requirement(s)** | FR-08, 36–39 |
| **Actor(s)** | UT-02 — Member (author) |
| **Participating components** | CMP-04 Issue |
| **Pre-condition(s)** | Author (edit needs `open`) |
| **Post-condition(s)** | content edited or removed |

**Sequence diagram:**

![UC-18 sequence diagram](images/seq-uc-18.png)

**Main success flow:** an author edits or deletes their own issue, reply or solution; a deleted reply with children becomes `[deleted]`, and deleting an accepted solution clears acceptance.

**Alternative / exception flows:** **E1:** a non-author `403`; editing on a closed issue `409`.

#### 3.2.20 UC-19 — Accept solution / close issue

| Field | Description |
|---|---|
| **Use case ID** | UC-19 |
| **Use case name** | Accept solution / close issue |
| **Related Project Plan task(s)** | T-07 / WBS-7.4 |
| **Related functional requirement(s)** | FR-34, 35, 53 |
| **Actor(s)** | UT-02 — Member (issue author) |
| **Participating components** | CMP-04 Issue |
| **Pre-condition(s)** | Author of an `open` issue with a proposed solution |
| **Post-condition(s)** | a solution is marked accepted (issue stays `open`), the issue is separately `closed`/reopened via the status endpoint, or acceptance is cleared |

**Sequence diagram:**

![UC-19 sequence diagram](images/seq-uc-19.png)

**Main success flow:** on an `open` issue the author accepts one solution (idempotent `PUT`); acceptance marks the solution but **does not close the issue** — closing and reopening are a separate status change (`PUT /issues/{id}/status`). Clearing acceptance (`DELETE`) works only while `open` and does not reopen.

**Alternative / exception flows:** **E1 — not the author:** `403`. **E2 — issue closed:** accepting, replacing or clearing on a `closed` issue is `409`. **E3 — unknown solution:** `422`.

#### 3.2.21 UC-20 — Request community

| Field | Description |
|---|---|
| **Use case ID** | UC-20 |
| **Use case name** | Request community |
| **Related Project Plan task(s)** | T-08 / WBS-8.1 |
| **Related functional requirement(s)** | FR-41, 42 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-05 Community |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | the request is `pending` |

**Sequence diagram:**

![UC-20 sequence diagram](images/seq-uc-20.png)

**Main success flow:** a community row is stored `pending` for review; a name is unique among `pending`/`approved` only.

**Alternative / exception flows:** **E1:** a taken name `409`.

#### 3.2.22 UC-21 — Review request

| Field | Description |
|---|---|
| **Use case ID** | UC-21 |
| **Use case name** | Review request |
| **Related Project Plan task(s)** | T-08 / WBS-8.2 |
| **Related functional requirement(s)** | FR-09, 43, 44, 53 |
| **Actor(s)** | UT-03 — Administrator |
| **Participating components** | CMP-05 Community |
| **Pre-condition(s)** | Platform admin |
| **Post-condition(s)** | the request is approved or rejected |

**Sequence diagram:**

![UC-21 sequence diagram](images/seq-uc-21.png)

**Main success flow:** the admin opens the **oldest-first** pending queue and approves (community `approved`, requester becomes its community admin) or rejects with a reason.

**Alternative / exception flows:** **E1:** a non-admin `403`; a deleted requester or already-reviewed request `409`.

#### 3.2.23 UC-22 — Join / leave community

| Field | Description |
|---|---|
| **Use case ID** | UC-22 |
| **Use case name** | Join / leave community |
| **Related Project Plan task(s)** | T-08 / WBS-8.3 |
| **Related functional requirement(s)** | FR-45–47, 86 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-05 Community |
| **Pre-condition(s)** | An `approved` community |
| **Post-condition(s)** | membership updated |

**Sequence diagram:**

![UC-22 sequence diagram](images/seq-uc-22.png)

**Main success flow:** an idempotent `PUT`/`DELETE` joins (role `member`, count +1) or leaves (posts stay); non-members read only.

**Alternative / exception flows:** **E1:** the last community admin cannot leave (`409`); joining a non-approved/archived community `409`.

#### 3.2.24 UC-23 — Post in / read community

| Field | Description |
|---|---|
| **Use case ID** | UC-23 |
| **Use case name** | Post in / read community |
| **Related Project Plan task(s)** | T-08 / WBS-8.4 |
| **Related functional requirement(s)** | FR-11, 46, 48, 53 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-05 Community, CMP-02 Post & Feed |
| **Pre-condition(s)** | Member of the community to post |
| **Post-condition(s)** | a community post is stored |

**Sequence diagram:**

![UC-23 sequence diagram](images/seq-uc-23.png)

**Main success flow:** a member reads the community feed; a member posts (reusing FR-11), and the post shows in the community feed, profile, search, Latest and the home feeds of the community's members, but **never** in the home feed of a non-member.

**Alternative / exception flows:** **E1:** a non-member or archived community `403`.

#### 3.2.25 UC-24 — Manage community

| Field | Description |
|---|---|
| **Use case ID** | UC-24 |
| **Use case name** | Manage community |
| **Related Project Plan task(s)** | T-08 / WBS-8.5 |
| **Related functional requirement(s)** | FR-09, 49, 50, 87 |
| **Actor(s)** | UT-03 — Administrator; Community Admin |
| **Participating components** | CMP-05 Community |
| **Pre-condition(s)** | Community admin of it, or platform admin |
| **Post-condition(s)** | community updated, archived or deleted |

**Sequence diagram:**

![UC-24 sequence diagram](images/seq-uc-24.png)

**Main success flow:** a community admin edits the name (unique) or description; a platform admin may archive (keep data) or delete (remove data), each emitting a bulk event that removes its posts from the index.

**Alternative / exception flows:** **E1:** a non-admin action or duplicate name `403`/`409`.

#### 3.2.26 UC-25 — Search

| Field | Description |
|---|---|
| **Use case ID** | UC-25 |
| **Use case name** | Search |
| **Related Project Plan task(s)** | T-09 / WBS-9.2 |
| **Related functional requirement(s)** | FR-51–53 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-06 Search |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | no change |

**Sequence diagram:**

![UC-25 sequence diagram](images/seq-uc-25.png)

**Main success flow:** the query runs across the five indices (filterable by `type`), returning HTML-escaped highlighted fragments; search uses **offset `page`/`size` paging** (window ≤ 1000), not keyset.

**Alternative / exception flows:** **E1:** while Elasticsearch is down, search alone returns `503`.

#### 3.2.27 UC-26 — View recommendations

| Field | Description |
|---|---|
| **Use case ID** | UC-26 |
| **Use case name** | View recommendations |
| **Related Project Plan task(s)** | T-09 / WBS-9.3 |
| **Related functional requirement(s)** | FR-54–56 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-07 Recommendation |
| **Pre-condition(s)** | Signed in |
| **Post-condition(s)** | no change |

**Sequence diagram:**

![UC-26 sequence diagram](images/seq-uc-26.png)

**Main success flow:** two endpoints back the panel (see diagram). **"Suggested for you"** lists content by the member's interest/interaction tags, **newest first (not ranked)**; **"Who to follow"** **ranks** candidates by shared **interest** tags and the follow graph, excluding self and already-followed.

**Alternative / exception flows:** **A1:** with no signal, newest and most-followed are shown.

#### 3.2.28 UC-27 — AI media inference

| Field | Description |
|---|---|
| **Use case ID** | UC-27 |
| **Use case name** | AI media inference |
| **Related Project Plan task(s)** | T-10 / WBS-10.2 |
| **Related functional requirement(s)** | FR-57, 60–63, 69 |
| **Actor(s)** | UT-02 — Member; External Model API |
| **Participating components** | CMP-08 AI Assistant |
| **Pre-condition(s)** | Notice acknowledged, media attached |
| **Post-condition(s)** | a suggestion is stored, or the request ends failed/cancelled |

**Sequence diagram:**

![UC-27 sequence diagram](images/seq-uc-27.png)

**Main success flow:** admission checks the AI-notice acknowledgement and the per-member cap, validates prompt and media, commits a `pending` request and enqueues it; the worker claims it (`running`), calls the provider within `AI_TIMEOUT_SECONDS`, and stores a `pending` suggestion, moving the request to `completed`.

**Alternative / exception flows:** **E1:** no acknowledgement `403`; over the cap `429`; Kafka down → request `failed`, client `503`, quota not consumed. **E2:** a provider error/timeout → `failed`; a cancel → `cancelled`, no suggestion.

#### 3.2.29 UC-28 — AI draft or edit

| Field | Description |
|---|---|
| **Use case ID** | UC-28 |
| **Use case name** | AI draft or edit |
| **Related Project Plan task(s)** | T-10 / WBS-10.3 |
| **Related functional requirement(s)** | FR-58–63, 69 |
| **Actor(s)** | UT-02 — Member; External Model API |
| **Participating components** | CMP-08 AI Assistant |
| **Pre-condition(s)** | Notice acknowledged |
| **Post-condition(s)** | a suggestion is stored, or the request ends failed/cancelled |

**Sequence diagram:**

![UC-28 sequence diagram](images/seq-uc-28.png)

**Main success flow:** identical admission and worker path to UC-27, producing a draft or an edit (stored as a diff of its source text); **no post is created or changed** by the request itself.

**Alternative / exception flows:** **E1/E2:** same error and cancel behavior as UC-27.

#### 3.2.30 UC-29 — Review AI suggestion

| Field | Description |
|---|---|
| **Use case ID** | UC-29 |
| **Use case name** | Review AI suggestion |
| **Related Project Plan task(s)** | T-10 / WBS-10.4 |
| **Related functional requirement(s)** | FR-64–68 |
| **Actor(s)** | UT-02 — Member |
| **Participating components** | CMP-08 AI Assistant, CMP-02 Post & Feed |
| **Pre-condition(s)** | A completed suggestion exists |
| **Post-condition(s)** | the composer is filled or the suggestion rejected; nothing is published until the member posts |

**Sequence diagram:**

![UC-29 sequence diagram](images/seq-uc-29.png)

**Main success flow:** completed suggestions are kept and shown in the composer's suggestion list when the member returns; **accept** loads the text into the composer, **edit** opens an inline editor then loads the confirmed text. A post published from it is labeled AI-assisted.

**Alternative / exception flows:** **A1:** **reject** discards the suggestion and leaves the composer unchanged. Nothing is published without the explicit post action.

#### 3.2.31 UC-31 — Community admin member management

| Field | Description |
|---|---|
| **Use case ID** | UC-31 |
| **Use case name** | Community admin member management |
| **Related Project Plan task(s)** | T-08 / WBS-8.6 |
| **Related functional requirement(s)** | FR-83–87 |
| **Actor(s)** | UT-06 — Community Admin |
| **Participating components** | CMP-05 Community |
| **Pre-condition(s)** | Community admin of the community |
| **Post-condition(s)** | membership/roles updated within it |

**Sequence diagram:**

![UC-31 sequence diagram](images/seq-uc-31.png)

**Main success flow:** a community admin lists members and promotes/demotes or removes a member within that community only.

**Alternative / exception flows:** **E1:** acting on a community one is not admin of `403`; removing/demoting the last admin `409`.

### 3.3 Data Flow Diagram

These DFDs update Requirements Analysis §5.3. Level 0 is unchanged except for wording; Level 1 adds the `event_outbox` store and the relay and routes media through the backend; Level 2 details AI assistance; the notifications process (P9) is removed as out of scope.

#### 3.3.1 Level 0 — Context Diagram

![DFD level 0](images/dfd-level0.png)

**Diagram notes.** The four actors and the Model API are unchanged; only the outbound flow to members drops "notifications" (out of scope), so Level 0 balances.

#### 3.3.2 Level 1 — Main System Processes

![DFD level 1](images/dfd-level1.png)

| Process | Name | Input data flows | Output data flows | Data store(s) | FR / UC |
|---|---|---|---|---|---|
| P1 | Account & Auth | credentials, profile edits | tokens, profiles, outbox rows | D1, D2, D3, D5 | FR-01–10 / UC-01–05 |
| P2 | Posts & Feed | posts, media, likes, comments | feeds, media URLs, outbox rows | D1, D2, D3, D5 | FR-11–21 / UC-06–10 |
| P3 | Articles & Taxonomy | articles, taxonomy ops | article pages, outbox rows | D1, D5 | FR-22–29 / UC-11–14 |
| P4 | Issues | issues, replies, solutions | issue pages, outbox rows | D1, D5 | FR-30–40 / UC-15–19 |
| P5 | Communities | requests, reviews, memberships | community pages, outbox rows | D1, D5 | FR-41–50, 83–87 / UC-20–24, 31 |
| P6 | Search | content events, queries | index writes, hits | D1, D4, K | FR-51–53 / UC-25 |
| P7 | Recommendations | request (reads P1–P4) | recommendations | — | FR-54–56 / UC-26 |
| P8 | AI Assistance | AI request, prompt, media | suggestions, cost, 429, AI jobs to Kafka | D1, D2, D3, K | FR-57–69 / UC-27–29 |
| R | Outbox Relay | unpublished outbox rows | content events to Kafka | D5, K | FR-53 / NFR-22 |

**Diagram notes.** P1–P5 no longer publish to Kafka directly; they stage rows in `event_outbox` (D5), and the Outbox Relay (R) is the sole publisher of **content events** to Kafka (K). P8 is the exception: it enqueues **AI jobs** directly to Kafka from the request path (topic `ai.requests`), so a broker outage fails AI requests. Media flows through P2/P8 to MinIO (D3), not client-to-storage. P6 maintains the index (D4) from content events; P8 runs AI jobs and calls the Model API. Inputs/outputs balance with Level 0; the former P9 Notifications is removed.

#### 3.3.3 Level 2 — AI Assistance (P8)

| Field | Description |
|---|---|
| Parent process | P8 — AI Assistance (Level 1) |
| Related subtask | T-10 / WBS-10.2–10.4 |
| Related use case(s) | UC-27, UC-28, UC-29 |
| Related FRs | FR-57–69 |
| Reason for decomposition | P8 spans a synchronous admission step and an asynchronous worker that calls an external API, so its internal data flow needs detail. |

![DFD level 2](images/dfd-level2.png)

| Subprocess | Name | Input data | Output data | Purpose |
|---|---|---|---|---|
| 8.1 | Admit and store request | kind, prompt, media ids, notice state, rate count | pending request, AI job, receipt / 429 / 503 | Enforce the notice (FR-69) and per-member cap, commit a `pending` request and enqueue it |
| 8.2 | Run provider client | AI job, media bytes, cancel | provider result, status updates | Claim the request (`running`), call the Model API within timeout/retries, honor cancel |
| 8.3 | Record cost and usage | tokens, cost, latency | cost log | Persist provider usage against the request (FR-62) |
| 8.4 | Store and decide suggestion | provider result, member decision | suggestion row, composer text | Store the `pending` suggestion; apply accept/edit/reject (FR-64–67) |

**Diagram notes.** 8.1 is the only synchronous subprocess (the request path); 8.2–8.4 run in the `ai-worker`. Every flow crossing the P8 boundary matches an input or output of P8 at Level 1, so the diagram balances.

#### DFD Updates from Requirements Analysis

| Diagram / process | Change from Requirements Analysis | Reason | Related ID |
|---|---|---|---|
| Level 1 | Removed process **P9 Notifications** and its flows | Feature out of scope (T-11 dropped) | D-13 / UC-30 |
| Level 1 | Added data store **D5 `event_outbox`** and process **R Outbox Relay**; P1–P5 now write to D5 instead of publishing to Kafka | Transactional-outbox design (FR-53, NFR-22) | §2.1 |
| Level 1 | Media bytes drawn flowing **through P2/P8 to MinIO**, not client-to-storage | Backend-managed uploads (`POST /api/v1/media`) | UC-06 |
| Level 1 | **AI jobs published by P8 directly to Kafka** (`ai.requests`); the relay publishes only content events | Matches `ai_assistant/queue.py` (own producer), relay handles `content.events` | UC-27 / CMP-08 |
| Level 1 | Search index store serves **five** types (posts, articles, issues, communities, users) | Matches the implemented index set | FR-51 / CMP-06 |
| Level 2 | AI admission returns **429/503** and the worker records failed/cancelled states | Admission caps and degraded operation (NFR-22) | UC-27 |

---

*End of Design Specification v1.0.*
