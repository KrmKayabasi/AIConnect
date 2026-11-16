# Software Engineering — Project Plan

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E — Software Engineering |
| **Report name** | Project Plan |
| **Project title** | AI Connect |
| **Group name / number** | Pentabytes |
| **Group members** | Alperen Kara — 150230048, Kerem Kayabaş — 150240032, Oğuzhan Gündoğdu — 150230025, Ali Mert Kaya — 150240022, Sami Kaan Tamer — 150220026 |
| **Instructors** | Tolga Ovatman, Ayşe Tosun Kühn |
| **Submission date** | 2026-11-01 |
| **Document version** | 1.1 |

**Revision history:**

| Version | Date | Changes |
|---|---|---|
| 1.0 | 2026-11-01 | First release (`project-plan-v1.0`). |
| 1.1 | 2026-11-01 | Review feedback: cover page lists both course instructors; the backend deliverable is divided into separately delivered modules (D-05 – D-13) and the functional requirements in Sec. 1.3 are restated per module, with task names in Sections 2, 3 and 5 updated to match. Effort, resources, schedule and risks are unchanged. |
| 1.1 | 2026-11-16 | Issue #29: T-08, D-09 and WBS-8.1/8.2 use the name **Community** throughout, and communities have their own community admins instead of the earlier owner role. A member requests a community, a platform administrator approves it (and can later archive or delete it), and the requester becomes its first community admin. Community admins manage members and posts in their own community only. Platform roles (member, administrator) and community roles (member, community admin) are separate. Effort, resources, schedule, assignments and risks are unchanged. |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Project Plan — Work Breakdown Structure (WBS)](#2-project-plan--work-breakdown-structure-wbs)
3. [Estimates](#3-estimates)
4. [Resources](#4-resources)
5. [Schedule](#5-schedule)
6. [Risks](#6-risks)

---

## 1. Introduction

### 1.1 Scope

**Project overview:**  
AI Connect is a browser-based social media platform for people interested in artificial intelligence. Existing general-purpose platforms bury technical AI discussion among unrelated content, and Q&A sites lack the social layer (following people, communities, a feed). AI Connect brings both together: users share short posts, publish longer technical articles, open issues to discuss concrete AI problems and collect proposed solutions, and join communities around shared interests. Search and recommendations help users find relevant content and people, and AI tools assist with posting by analyzing uploaded images/videos and suggesting drafts or edits — always reviewed by the user before anything is published.

The intended users are students, researchers, developers and hobbyists who post frequently about technology and AI. The team will deliver a web application that runs locally with Docker for the final demo.

**In scope:**
- Accounts and access control: registration, sign-in, sign-out, basic profiles, and backend authorization that restricts content modification to authorized roles.
- Feed and social interaction: creating, viewing, editing and deleting posts; following users; a chronological feed; likes and comments.
- Articles: publishing and reading longer technical articles, organized with topics and tags.
- Issues: community discussion of technical AI questions and problems, with replies and proposed solutions.
- Communities: requesting, joining and leaving communities and sharing content within them; each community is run by its own community admins.
- Search and recommendations: keyword search across community content; recommendations of relevant content and users.
- AI-assisted posting: image/video inference through model APIs, and post creation/editing suggestions that the user reviews before posting.

**Optional scope:**
- Real-time notifications about followed users and communities and their posts, articles and issues. It is scheduled after the core features and is the first item dropped if the schedule slips.

**Out of scope:**
- Direct messaging
- Stories and live broadcasting
- Native mobile or desktop applications
- Monetization and payments
- Model development and training (only external model APIs are used)
- Advanced media editing
- Autonomous AI publishing (AI never publishes without user approval)

**Assumptions and constraints:**
- **Technology:** Python, FastAPI, SQLAlchemy, Alembic, PostgreSQL, Redis, Elasticsearch, Apache Kafka, MinIO, JWT, Docker; React, Vite, Bootstrap; GitHub for code, reviews and project tracking.
- **AI:** AI features call external model APIs; no models are trained. Antigravity is used as the team's AI coding agent; all of its output is reviewed by a member through a PR.
- **Time:** the plan covers 10 weekly sprints from 2026-10-26 to 2027-01-03. Course deadlines are fixed: Requirements Spec (week of 9 Nov), Requirements Analysis (week of 30 Nov), Design Spec (week of 14 Dec), Test Spec (week of 28 Dec), code freeze and release `v1.0.0` on 1 Jan, final demo on 2 Jan, final presentation in the week of 4 Jan.
- **Team:** five members with equal availability (one member's weekly project capacity = 1.0 FTE)
- **Budget:** no monetary budget; only free or student tiers of tools and model APIs are used.
- **Process:** weekly sprints; every document goes through a PR and a release as described in the course submission guide; every customer request becomes a `customer-requests` issue within 48 hours.

### 1.2 Deliverables

The deliverables below are the products of the project; the course reports are grouped under D-01.

The backend is not delivered as a single product. It is divided into **backend modules (D-05 – D-13)**, one per functional area. Each module is a separate FastAPI package (router, service, repository and schema layers) that owns its database tables and its section of the OpenAPI specification, ships with its own unit and integration tests, and talks to other modules only through their service interfaces or Kafka events. A module is accepted on its own when its acceptance criterion below is met, so modules can be built, reviewed and demonstrated independently.

| Deliverable ID | Deliverable name | Description / contents | Acceptance criterion |
|---|---|---|---|
| D-01 | Project documentation | Course reports (Charter, Project Plan, Requirements Spec, Requirements Analysis, Design Spec, Test Spec) in `docs/`, README with team roles, API reference, setup and user guide. | Each report is released by its deadline with a teammate-approved PR, and the PR is merged after review comments are resolved. |
| D-02 | Development & runtime infrastructure | Monorepo with CI (GitHub Actions) and a Docker Compose stack: PostgreSQL, Redis, Elasticsearch, Kafka, MinIO, backend and frontend; shared backend core (settings, database session, error handling, logging). | `docker compose up` starts all services healthy on a clean machine; CI runs lint and tests on every PR. |
| D-03 | UI design prototype | Design system (Bootstrap theme, components) and wireframes for every screen in scope. | Product Owner approves wireframes for all in-scope screens. |
| D-04 | Data model & API contract | ERD, SQLAlchemy models, Alembic migrations and the OpenAPI specification, grouped by backend module (one OpenAPI tag per module). | Migrations apply on an empty database; frontend and backend leads approve the OpenAPI spec. |
| D-05 | Account module (backend) | Registration, sign-in, sign-out, JWT access/refresh tokens with Redis revocation, roles and the shared authorization dependency used by every other module, user profiles and avatar upload. | All Account endpoints in the OpenAPI spec pass their tests in CI; revoked tokens are rejected; every write endpoint of every module returns 403 to unauthorized users. |
| D-06 | Post & Feed module (backend) | Post CRUD with image/video upload to MinIO, follow/unfollow, likes, comments and the chronological feed with cursor pagination and Redis caching; publishes post events to Kafka. | All Post & Feed endpoints pass their tests in CI; the feed is newest-first and meets the feed response-time target (Sec. 1.4). |
| D-07 | Article module (backend) | Long-form Markdown articles with server-side sanitizing, topics and tags, listing by topic or tag; owns the tag taxonomy reused by the Issue module. | All Article endpoints pass their tests in CI; unsafe Markdown is removed before storage. |
| D-08 | Issue module (backend) | Technical issues with tags, replies, proposed solutions, accepted-solution marking and open/closed status. | The full issue life-cycle (open → reply → propose → accept → close) passes its tests in CI. |
| D-09 | Community module (backend) | Community requests, their review, archiving and deletion by platform administrators, join/leave, community roles (admin, member), member management by community admins, posting inside communities and the community feed. | All Community endpoints pass their tests in CI; membership and community-admin rules, including at least one community admin per community, are enforced on every community action. |
| D-10 | Search module (backend) | Kafka consumer that indexes posts, articles, issues, communities and users into Elasticsearch; keyword search API with filters, highlighting and pagination. | Created, edited or deleted content enters or leaves the index within 5 s; search returns results for every content type within the search latency target. |
| D-11 | Recommendation module (backend) | Rule-based content recommendations (tag/topic similarity, interaction history) and user recommendations (shared interests, follow graph), with a popular/recent fallback. | Recommendation endpoints pass their tests in CI and return non-empty, relevant lists for seeded demo users. |
| D-12 | AI Assistant module (backend) | Provider-agnostic model API client (key management, timeouts, retries, rate limiting, cost logging, mock provider), image/video inference, post drafting and editing suggestions, processed asynchronously and stored as suggestions only. | Suggestions are returned within the AI latency target; failures degrade gracefully; tests prove no endpoint publishes content without an explicit user action. |
| D-13 | Notification module (backend, optional) | Kafka consumer turning follow, like, comment, community and new-content events into stored notifications; WebSocket delivery and unread counters. | A notification is created for each event type in tests and reaches a second logged-in client within 2 s. |
| D-14 | Web frontend | React + Vite + Bootstrap single-page application with the screens of every module, including the AI suggestion review (accept / edit / reject) flow. | Each in-scope user journey can be completed in the browser against the real backend modules. |
| D-15 | Automated test suite | `tests/` folder with unit, integration, end-to-end, performance and security tests and the CI coverage gate. | All tests pass in CI; critical E2E journeys pass. |
| D-16 | Release v1.0.0 & final demo | Release `v1.0.0` on `main`, demo data, demo script and final presentation. | Release exists on `main` by code freeze (2027-01-01); demo on 2027-01-02 runs from v1.0.0. |

### 1.3 Functional Requirements / Tasks

Functional requirements are grouped by the backend module that implements them. Each functional task (T-04 – T-11) covers one module: its backend deliverable and its screens in the web frontend (D-14). Non-functional tasks (T-01 – T-03, T-12, T-13) cover documentation, infrastructure, design, testing and release.

| Task ID | Functional requirement / task | Description | Related deliverable ID(s) |
|---|---|---|---|
| T-01 | Project Management & Documentation | Plan and track the project in weekly sprints and produce all course documents and technical documentation. | D-01 |
| T-02 | Development Infrastructure | Repository, CI and a Docker environment that runs every service locally; backend core and frontend skeletons that every module builds on. | D-02 |
| T-03 | UI & Data Design | Design system, wireframes for all screens, database schema and the REST API contract organized by module. | D-03, D-04 |
| T-04 | Account Module | Users can register, sign in and sign out; sessions use JWT access/refresh tokens that can be revoked; users can view and edit their profile and upload an avatar; only authorized roles (platform roles member and administrator; community roles member and community admin) and content owners can modify content. | D-05, D-14 |
| T-05 | Post & Feed Module | Users can create, view, edit and delete posts with images or videos; follow and unfollow other users; like posts and add, edit and delete comments; and read a chronological feed of the users they follow. | D-06, D-14 |
| T-06 | Article Module | Users can publish, edit, delete and read long technical articles written in Markdown, assign topics and tags, and browse articles by topic or tag. | D-07, D-14 |
| T-07 | Issue Module | Users can open technical AI issues with tags, reply to them, propose solutions; the issue author can accept a solution and close or reopen the issue. | D-08, D-14 |
| T-08 | Community Module | Users can request communities, which a platform administrator approves; users join and leave them and share posts inside a community; community admins manage the members and posts of their own community; members read a community feed. | D-09, D-14 |
| T-09 | Search & Recommendation Modules | Users can search posts, articles, issues, communities and users by keyword with filters; new and edited content becomes searchable automatically. Users receive recommendations of relevant content and of people to follow. | D-02, D-10, D-11, D-14 |
| T-10 | AI Assistant Module | Users can request image/video inference and AI-generated drafts or edits of a post; every suggestion is shown for review and is published only if the user accepts or edits it. | D-12, D-14 |
| T-11 | Notification Module (optional) | Users receive real-time notifications about followed users and communities and their new posts, articles and issues, with an unread counter. | D-13, D-14 |
| T-12 | Testing & Quality Assurance | Automated unit, integration, end-to-end, performance and security tests across all modules; bug fixing. | D-15 |
| T-13 | Release & Final Demo | Release v1.0.0 on main, run the final demo and give the final presentation. | D-16, D-01 |

### 1.4 Non-functional Issues

| Quality attribute | Requirement / concern | How it will be assessed |
|---|---|---|
| Security | Passwords hashed with Argon2/bcrypt; short-lived JWT access tokens with refresh and revocation (Redis); role and ownership checks on every write endpoint; Markdown sanitized server-side; uploads limited by type, size and served through presigned URLs; secrets kept in environment variables; rate limits on login and AI endpoints. | Authorization tests for every write endpoint (WBS-4.2, WBS-12.3); baseline scan with no open high-severity findings; dependency audit in CI. |
| Performance | With 100 concurrent simulated users on the demo setup: p95 response time ≤ 300 ms for feed and CRUD endpoints and ≤ 500 ms for search; new content searchable within 5 s; AI suggestions returned within 10 s (processed asynchronously so the UI never blocks). | Load tests (WBS-12.3); timing logs for the indexing pipeline and AI calls. |
| Usability | Responsive Bootstrap layout according to device. | UI inspection and wireframe approval (WBS-3.1, WBS-3.4); multi-viewport responsive checks in browser developer tools; end-to-end user journey tests validating UI state transitions and error messaging (WBS-12.2).
| Reliability | Health checks and restart policies for every container; the platform keeps working when the model API, Elasticsearch or Kafka is down (degradation with clear messages); idempotent Kafka consumers with retries; schema changes only through Alembic migrations. | Fault-injection checks (stop a service and run the E2E suite); CI must stay green on `main`. |
| Maintainability | Modular backend: one package per module (D-05 – D-13), each layered into routers, services and repositories and owning its own tables; modules interact only through service interfaces or Kafka events; OpenAPI contract as the single source for the API; linting and formatting enforced in CI; every change reviewed through a PR. | Backend test coverage ≥ 70% enforced by the CI gate (WBS-12.1); PR review records on GitHub. |
| Responsible AI & privacy | AI never publishes autonomously; suggestions are labeled as AI-generated; only the media/text needed for a request is sent to the model API; users can delete their content and account. | E2E test proving nothing is published without user approval (WBS-12.2); review of API payloads. |
| Portability | The full system starts with a single `docker compose up` on a team laptop with 16 GB RAM. | Clean-clone start-up check before release (WBS-13.1). |

---

## 2. Project Plan — Work Breakdown Structure (WBS)

Each task from Section 1.3 is decomposed into subtasks. Sizes use the five-level scale **T = Tiny · S = Small · M = Medium · L = Large · XL = Extra-large**. Task-level sizes are derived from the summed effort of their subtasks (S ≤ 1, M ≤ 2.5, L ≤ 5, XL > 5 man-weeks).

- **T-01 Project Management & Documentation (XL)**
  - WBS-1.1 Project Plan (M)
  - WBS-1.2 Requirements Specification (M)
  - WBS-1.3 Requirements Analysis (M)
  - WBS-1.4 Design Specification (M)
  - WBS-1.5 Test Specification (M)
  - WBS-1.6 Sprint management & customer-request tracking (L)
  - WBS-1.7 Technical documentation (S)
- **T-02 Development Infrastructure (M)**
  - WBS-2.1 Repository, branching & CI pipeline (S)
  - WBS-2.2 Docker Compose environment (M)
  - WBS-2.3 Backend application skeleton (S)
  - WBS-2.4 Frontend application skeleton (S)
- **T-03 UI & Data Design (L)**
  - WBS-3.1 Design system & core-screen wireframes (M)
  - WBS-3.2 Database schema (ERD) & ORM models (M)
  - WBS-3.3 REST API contract (OpenAPI) (S)
  - WBS-3.4 Wireframes for remaining modules (M)
- **T-04 Account Module (L)**
  - WBS-4.1 Registration, login & JWT sessions (M)
  - WBS-4.2 Role-based authorization (S)
  - WBS-4.3 User profiles & avatar upload (S)
  - WBS-4.4 Account & profile UI (M)
- **T-05 Post & Feed Module (L)**
  - WBS-5.1 Post CRUD & media upload (M)
  - WBS-5.2 Follow / unfollow (S)
  - WBS-5.3 Likes & comments (S)
  - WBS-5.4 Chronological feed (M)
  - WBS-5.5 Feed, post & interaction UI (L)
- **T-06 Article Module (M)**
  - WBS-6.1 Articles backend (topics & tags) (S)
  - WBS-6.2 Article editor & reader UI (M)
- **T-07 Issue Module (M)**
  - WBS-7.1 Issues backend (replies & solutions) (M)
  - WBS-7.2 Issues UI (S)
- **T-08 Community Module (M)**
  - WBS-8.1 Communities backend (M)
  - WBS-8.2 Communities UI (S)
- **T-09 Search & Recommendation Modules (L)**
  - WBS-9.1 Search indexing pipeline (M)
  - WBS-9.2 Keyword search API & UI (M)
  - WBS-9.3 Recommendation engine (M)
  - WBS-9.4 Recommendation UI (S)
- **T-10 AI Assistant Module (L)**
  - WBS-10.1 Model API integration layer (M)
  - WBS-10.2 Image/video inference suggestions (L)
  - WBS-10.3 AI post drafting & editing suggestions (S)
  - WBS-10.4 Suggestion review UI (M)
- **T-11 Notification Module (optional) (M)**
  - WBS-11.1 Notification event service (M)
  - WBS-11.2 Real-time delivery & notification UI (M)
- **T-12 Testing & Quality Assurance (L)**
  - WBS-12.1 Test framework & CI coverage gate (S)
  - WBS-12.2 End-to-end tests (M)
  - WBS-12.3 Performance & security tests (M)
  - WBS-12.4 Bug fixing & stabilization (M)
- **T-13 Release & Final Demo (S)**
  - WBS-13.1 Release v1.0.0 & demo data (S)
  - WBS-13.2 Final demo & presentation preparation (S)

| WBS activity ID | Parent task ID | Activity / subtask | Description / completion condition | Size (T/S/M/L/XL) |
|---|---|---|---|---|
| WBS-1.1 | T-01 | Project Plan | Scope, deliverables, WBS, estimates, resources, schedule and risk plan. Done when `docs/ProjectPlan.md` is released as `project-plan-v1.0` from `docs/project-plan` and one teammate has approved the PR. | M |
| WBS-1.2 | T-01 | Requirements Specification | User stories with acceptance criteria for every WBS subtask, traceable to T-## IDs. Done when `docs/RequirementsSpec.md` is released as `requirements-spec-v1.0` by the week-6 deadline. | M |
| WBS-1.3 | T-01 | Requirements Analysis | Use-case, activity and sequence diagrams and the domain model derived from the requirements. Done when `docs/RequirementsAnalysis.md` is released as `requirements-analysis-v1.0` by the week-8 deadline. | M |
| WBS-1.4 | T-01 | Design Specification | Architecture (services, Kafka topics, Elasticsearch indices), database, API and UI design decisions. Done when `docs/DesignSpec.md` is released as `design-spec-v1.0` by the week-10 deadline. | M |
| WBS-1.5 | T-01 | Test Specification | Test strategy, test cases mapped to requirements, test environment and results. Done when `docs/TestSpec.md` is released as `test-spec-v1.0` by the week-12 deadline. | M |
| WBS-1.6 | T-01 | Sprint management & customer-request tracking | Weekly sprint planning and review, GitHub Projects board, customer-meeting notes, `customer-requests` issues within 48 h, PR review rotation. Done when every sprint is closed on the board and every customer request has a labeled issue with an assignee and status (continuous until code freeze). | L |
| WBS-1.7 | T-01 | Technical documentation | README (team, roles, setup), API reference from OpenAPI, Docker Compose setup guide and a short user guide. Done when a teammate can run the system from the README alone and the docs are merged before v1.0.0. | S |
| WBS-2.1 | T-02 | Repository, branching & CI pipeline | Monorepo layout (`backend/`, `frontend/`, `docs/`, `tests/`), branch protection, PR template, `customer-requests` label, GitHub Actions for lint and tests. Done when CI runs on every PR and `main` is protected. | S |
| WBS-2.2 | T-02 | Docker Compose environment | `docker-compose.yml` with PostgreSQL, Redis, Elasticsearch, Kafka, MinIO, backend and frontend services, health checks and an `.env` template. Done when `docker compose up` brings every service to healthy on a clean machine. | M |
| WBS-2.3 | T-02 | Backend application skeleton | FastAPI project structure, settings, SQLAlchemy session, Alembic setup, error handling, logging, health endpoint. Done when the health endpoint returns 200 inside Compose and the first migration runs. | S |
| WBS-2.4 | T-02 | Frontend application skeleton | Vite + React + Bootstrap project, routing, layout, API client with token handling, environment config. Done when the app builds in CI, is served by Compose and routes between placeholder pages. | S |
| WBS-3.1 | T-03 | Design system & core-screen wireframes | Bootstrap theme, color and typography tokens, reusable components, wireframes for sign-up, login, profile, feed and post screens (based on the charter scope). Done when the Product Owner approves the wireframes. | M |
| WBS-3.2 | T-03 | Database schema (ERD) & ORM models | ERD and SQLAlchemy models for users, roles, posts, media, follows, likes, comments, articles, tags, issues, solutions, communities, memberships and notifications; baseline migration. Done when the team has reviewed the ERD and the migration applies on an empty database. | M |
| WBS-3.3 | T-03 | REST API contract (OpenAPI) | OpenAPI specification of all REST endpoints, auth scheme, error format and pagination conventions. Done when the frontend and backend leads approve it and FastAPI docs match it. | S |
| WBS-3.4 | T-03 | Wireframes for remaining modules | Wireframes for articles, issues, communities, search, recommendations, AI suggestion review and notifications. Done when the Product Owner approves them. | M |
| WBS-4.1 | T-04 | Registration, login & JWT sessions | Registration, login, logout, password hashing (Argon2/bcrypt), JWT access and refresh tokens, Redis token-revocation list. Done when the endpoints pass unit and integration tests and revoked tokens are rejected. | M |
| WBS-4.2 | T-04 | Role-based authorization | Platform roles (member, administrator), community roles (member, community admin) and ownership checks so only authorized roles can modify content. Done when every write endpoint returns 403 for unauthorized users in tests. | S |
| WBS-4.3 | T-04 | User profiles & avatar upload | Profile view and edit, avatar upload to MinIO, bio and interest tags. Done when profile update and avatar upload work end-to-end through the API. | S |
| WBS-4.4 | T-04 | Account & profile UI | Sign-up, login, logout, profile and settings pages wired to the API. Done when a user can register, log in and edit the profile in the browser. | M |
| WBS-5.1 | T-05 | Post CRUD & media upload | Create, view, edit and delete posts with image and video upload to MinIO; ownership enforced. Done when CRUD and upload are covered by tests and media is served through presigned URLs. | M |
| WBS-5.2 | T-05 | Follow / unfollow | Follow and unfollow users; follower and following lists. Done when follow relations are correct in API tests. | S |
| WBS-5.3 | T-05 | Likes & comments | Like and unlike posts; add, edit and delete comments with ownership checks. Done when counts and comment threads are correct in tests. | S |
| WBS-5.4 | T-05 | Chronological feed | Chronological feed of followed users' posts with cursor pagination and Redis caching. Done when the feed is newest-first and meets the feed response-time target | M |
| WBS-5.5 | T-05 | Feed, post & interaction UI | Feed page, post composer with media upload, post detail, likes, comments, follow buttons, user pages. Done when all social flows are usable in the browser against the real API. | L |
| WBS-6.1 | T-06 | Articles backend (topics & tags) | Long-form Markdown articles with topics and tags; CRUD and listing by tag or topic. Done when article endpoints are tested and Markdown is sanitized server-side. | S |
| WBS-6.2 | T-06 | Article editor & reader UI | Markdown editor with preview, article reader, topic and tag browsing. Done when a user can publish, edit and read articles and filter by tag. | M |
| WBS-7.1 | T-07 | Issues backend (replies & solutions) | Issues (technical questions) with tags, replies, proposed solutions, accepted-solution marking and open/closed status; reuses the article tag taxonomy. Done when the issue life-cycle is covered by tests. | M |
| WBS-7.2 | T-07 | Issues UI | Issue list and filters, issue detail with replies, propose and accept a solution. Done when the full issue life-cycle is usable in the browser. | S |
| WBS-8.1 | T-08 | Communities backend | Community requests and review, archiving and deletion by platform administrators, join and leave, community roles (admin, member), member management by community admins with at least one admin per community, posting inside communities, community feed. Done when membership and community-admin rules are enforced in tests. | M |
| WBS-8.2 | T-08 | Communities UI | Community directory, community page, join/leave, community post composer, member list for community admins. Done when a user can manage community membership and post inside a community in the browser. | S |
| WBS-9.1 | T-09 | Search indexing pipeline | Kafka topics for content events and a consumer that indexes posts, articles, issues, communities and users into Elasticsearch. Done when created, edited or deleted content enters or leaves the index within seconds. | M |
| WBS-9.2 | T-09 | Keyword search API & UI | Keyword search across all content types with filters, highlighting and pagination, plus the search page. Done when search returns relevant results for every type and meets the search latency target. | M |
| WBS-9.3 | T-09 | Recommendation engine | Content recommendations by tag/topic similarity and interaction history; user recommendations by shared interests and follow graph. Rule-based, no model training. Done when recommendations are non-empty and relevant for seeded demo users. | M |
| WBS-9.4 | T-09 | Recommendation UI | 'Suggested for you' content and 'who to follow' widgets. Done when both widgets show live recommendations. | S |
| WBS-10.1 | T-10 | Model API integration layer | Provider-agnostic client for external model APIs: key management, timeouts, retries, rate limiting, cost logging and a mock provider. Done when the client is tested with the mock and failures degrade gracefully. | M |
| WBS-10.2 | T-10 | Image/video inference | Send user prompt and optional images to the 3rd party model API and return the API output within the AI latency target and errors are handled. | L |
| WBS-10.3 | T-10 | AI post drafting & editing suggestions | Draft a post or rewrite an existing draft from a user prompt. Suggestions are never published automatically. Done when the endpoint returns suggestions and tests show nothing is published without user action. | S |
| WBS-10.4 | T-10 | Suggestion review UI | UI that shows AI suggestions as a preview or diff and lets the user accept, edit or reject them before publishing. Done when all three flows work and rejected suggestions are discarded. | M |
| WBS-11.1 | T-11 | Notification event service (Optional) | Kafka consumer that turns follow, like, comment, community and new-content events into stored notifications. Done when a notification is created for each event type in tests. | M |
| WBS-11.2 | T-11 | Real-time delivery & notification UI (Optional) | WebSocket channel, unread counter and notification dropdown. Done when a notification appears in a second logged-in browser within 2 seconds. | M |
| WBS-12.1 | T-12 | Test framework & CI coverage gate | pytest + httpx setup with a test database, Vitest for the frontend, coverage report and CI gate, `tests/` folder structure (unit, integration, e2e, performance, security). Done when CI fails on failing tests or backend coverage below 70%. | S |
| WBS-12.2 | T-12 | End-to-end tests | Playwright scenarios for the main journeys: sign-up, post and feed, article, issue, community, search and AI suggestion review. Done when all critical journeys pass in CI against the Compose stack. | M |
| WBS-12.3 | T-12 | Performance & security tests | Load test of feed and search; baseline scan; authorization and upload-abuse tests. Done when the Sec. 1.4 targets are met (or deviations are logged as issues) and no high-severity finding is open. | M |
| WBS-12.4 | T-12 | Bug fixing & stabilization | Triage and fix defects found by tests and customer feedback, adding a regression test for each fix. Done when no critical or high-priority bug is open on the board. | M |
| WBS-13.1 | T-13 | Release v1.0.0 & demo data | Code freeze, demo data seeding, demo Compose profile, release `v1.0.0` on `main` by 1 January. Done when a clean clone plus `docker compose up` runs the demo from the release. | S |
| WBS-13.2 | T-13 | Final demo & presentation preparation | Demo script, rehearsal and final presentation slides. Done when the rehearsed demo runs end-to-end from v1.0.0 and the slides are ready. | S |

**WBS decomposition notes:**  
- Functional tasks T-04 – T-11 follow the backend module split of Sec. 1.2: the backend subtasks of each task build that task's module deliverable (WBS-4.1–4.3 → D-05; WBS-5.1–5.4 → D-06; WBS-6.1 → D-07; WBS-7.1 → D-08; WBS-8.1 → D-09; WBS-9.1–9.2 backend → D-10; WBS-9.3 → D-11; WBS-10.1–10.3 → D-12; WBS-11.1–11.2 backend → D-13), and the UI subtasks build the matching screens of D-14.
- Each functional task is split into backend and frontend subtasks, so that an API can be built and tested before its UI and so that two members can work on a feature in parallel. Larger flows (video inference, feed UI) are kept as single L activities because splitting them further would create artificial hand-offs.
- Infrastructure and design (T-02, T-03) come first because every feature depends on the Compose stack, the backend skeleton, the database schema and the API contract.
- Key dependencies: authentication (WBS-4.1) precedes all content features; role-based authorization (WBS-4.2) precedes articles, issues and communities; issues reuse the article tag taxonomy (WBS-6.1 → WBS-7.1); search indexing needs posts and issues (WBS-5.1, WBS-7.1 → WBS-9.1); later UIs reuse the feed components (WBS-5.5).
- Unit and integration tests are written together with each feature (definition of done); WBS-12.1 only sets up the tooling and the CI coverage gate early. T-12 holds the cross-cutting test activities.
- Course reports are activities of T-01 and are anchored to their course deadlines; WBS-1.6 is a level-of-effort activity that runs through the whole project.
- Optional scope (T-11) is planned last and nothing in the core scope depends on it.

---

## 3. Estimates

**FTE and man-week (units used in this plan):**  
- **1.0 FTE** is one member's full weekly availability for this project. Every member is assumed to have **10 free hours per week** for the project alongside other courses, so **1.0 FTE = 10 hours per week**.
- **1 man-week** is the work of one member at 1.0 FTE for one week, i.e. **10 hours of effort**. Effort in man-weeks is converted to hours by multiplying by 10.
- Availability is the same for every member and every week; there are no per-member or per-week exceptions.

| Size | Effort (man-weeks) | Effort (hours) |
|---|---|---|
| T | 0.25 | 2.5 |
| S | 0.5 | 5 |
| M | 1 | 10 |
| L | 2 | 20 |
| XL | 3 | 30 |

| WBS activity ID | Size | Estimated effort (man-weeks) | Estimated effort (hours) | Basis / assumptions |
|---|---|---|---|---|
| WBS-1.1 | M | 1 | 10 | Five members each draft one or two sections in one week. |
| WBS-1.2 | M | 1 | 10 | About 40 subtasks need user stories; the Product Owner writes them and two members review. |
| WBS-1.3 | M | 1 | 10 | Spread over two sprints at low allocation alongside development. |
| WBS-1.4 | M | 1 | 10 | Consolidates the ERD, OpenAPI contract and wireframes already produced in T-03. |
| WBS-1.5 | M | 1 | 10 | Test cases are derived from the acceptance criteria; results come from WBS-12.x. |
| WBS-1.6 | L | 2 | 20 | About 2 hours per week for 10 weeks (0.2 FTE); level-of-effort activity. |
| WBS-1.7 | S | 0.5 | 5 | Mostly generated from the OpenAPI spec and existing notes; one member at half allocation for one sprint. |
| WBS-2.1 | S | 0.5 | 5 | Standard setup from templates. |
| WBS-2.2 | M | 1 | 10 | Seven services, mostly official images with standard configurations. |
| WBS-2.3 | S | 0.5 | 5 | Boilerplate largely generated and reviewed by the backend lead. |
| WBS-2.4 | S | 0.5 | 5 | Boilerplate largely generated and reviewed by the frontend lead. |
| WBS-3.1 | M | 1 | 10 | Core screens only; two members for one sprint. |
| WBS-3.2 | M | 1 | 10 | About 15 entities; three members for one sprint. |
| WBS-3.3 | S | 0.5 | 5 | Endpoints follow directly from the ERD. |
| WBS-3.4 | M | 1 | 10 | Reuses the design system from WBS-3.1. |
| WBS-4.1 | M | 1 | 10 | Well-known pattern; two members for one sprint including tests. |
| WBS-4.2 | S | 0.5 | 5 | Dependency-injected permission checks reused by every module. |
| WBS-4.3 | S | 0.5 | 5 | Small CRUD extension of the user model. |
| WBS-4.4 | M | 1 | 10 | Four pages; two members for one sprint. |
| WBS-5.1 | M | 1 | 10 | Core CRUD plus object storage integration. |
| WBS-5.2 | S | 0.5 | 5 | Single relation table and three endpoints. |
| WBS-5.3 | S | 0.5 | 5 | Two small relations reusing WBS-4.2 checks. |
| WBS-5.4 | M | 1 | 10 | Query design plus cache invalidation. |
| WBS-5.5 | L | 2 | 20 | Largest UI piece; its components are reused by later UIs. |
| WBS-6.1 | S | 0.5 | 5 | Reuses post CRUD patterns, so it is Small. |
| WBS-6.2 | M | 1 | 10 | Editor component plus two pages. |
| WBS-7.1 | M | 1 | 10 | Reuses tags from WBS-6.1 and adds a solution workflow. |
| WBS-7.2 | S | 0.5 | 5 | Reuses article and comment components. |
| WBS-8.1 | M | 1 | 10 | Membership rules plus reuse of post and feed logic. |
| WBS-8.2 | S | 0.5 | 5 | Reuses feed and composer components. |
| WBS-9.1 | M | 1 | 10 | Event producers already sit next to the CRUD code; one consumer and index mappings. |
| WBS-9.2 | M | 1 | 10 | One query API and one page. |
| WBS-9.3 | M | 1 | 10 | Heuristic scoring; model training is out of scope. |
| WBS-9.4 | S | 0.5 | 5 | Two widgets reusing feed cards. |
| WBS-10.1 | M | 1 | 10 | Thin integration layer; no model development. |
| WBS-10.2 | L | 2 | 20 | Prompt plus optional images sent to a third-party model API; asynchronous handling, error handling and the latency target make it Large. |
| WBS-10.3 | S | 0.5 | 5 | Prompt plus one endpoint on top of WBS-10.1. |
| WBS-10.4 | M | 1 | 10 | One dialog flow integrated into the composer. |
| WBS-11.1 | M | 1 | 10 | Reuses the Kafka topics from WBS-9.1. |
| WBS-11.2 | M | 1 | 10 | One WebSocket endpoint and one UI component. |
| WBS-12.1 | S | 0.5 | 5 | Set up early so every feature ships with its own tests. |
| WBS-12.2 | M | 1 | 10 | About eight scenarios; Antigravity drafts scripts, members verify. |
| WBS-12.3 | M | 1 | 10 | Two tools with standard configurations. |
| WBS-12.4 | M | 1 | 10 | Reserved fixing capacity in parallel with the final test sprint. |
| WBS-13.1 | S | 0.5 | 5 | Scripted release steps. |
| WBS-13.2 | S | 0.5 | 5 | One rehearsal plus slide preparation. |
| **Total** | — | **40.5** | **405** | Core scope 38.5 man-weeks (385 h) + optional scope 2 man-weeks (20 h) |

**Effort per task:**

| Task ID | Task | Size | Effort (man-weeks) | Effort (hours) |
|---|---|---|---|---|
| T-01 | Project Management & Documentation | XL | 7.5 | 75 |
| T-02 | Development Infrastructure | M | 2.5 | 25 |
| T-03 | UI & Data Design | L | 3.5 | 35 |
| T-04 | Account Module | L | 3 | 30 |
| T-05 | Post & Feed Module | L | 5 | 50 |
| T-06 | Article Module | M | 1.5 | 15 |
| T-07 | Issue Module | M | 1.5 | 15 |
| T-08 | Community Module | M | 1.5 | 15 |
| T-09 | Search & Recommendation Modules | L | 3.5 | 35 |
| T-10 | AI Assistant Module | L | 4.5 | 45 |
| T-11 | Notification Module (optional) | M | 2 | 20 |
| T-12 | Testing & Quality Assurance | L | 3.5 | 35 |
| T-13 | Release & Final Demo | S | 1 | 10 |
| **Total** | | | **40.5** | **405** |

**Estimation method:**  
- **Size to effort.** Every WBS activity was sized relative to the others by the whole team, and each size maps to a fixed effort: **T = 0.25, S = 0.5, M = 1, L = 2, XL = 3 man-weeks** (2.5, 5, 10, 20 and 30 hours). Activity effort is therefore always the value of its size; task effort is the sum of its activities.
- **AI agent.** Antigravity is used as the coding agent for boilerplate, CRUD endpoints, UI components, test scaffolding and refactoring. It is treated as a productivity factor rather than as a team member with its own man-weeks: the size-to-effort mapping already assumes AI-assisted implementation, which we expect to cut implementation effort to roughly two thirds of manual work. Every AI-generated change still needs human review, testing and understanding, and that time is included in each estimate. Design, documentation, coordination and customer communication are estimated as human work.
- **Capacity check.** 5 members × 10 weeks × 10 hours = 500 hours (50 man-weeks) of capacity against 405 hours (40.5 man-weeks) of planned effort (81% utilization). The remaining 95 hours (9.5 man-weeks) are kept as buffer, mostly in the release week, for review rework, customer requests and exam weeks.

**Effort versus duration:** Duration = effort ÷ total FTE allocated to the activity. For example, WBS-5.5 (L, 2 man-weeks = 20 h) with one member at 1.0 FTE (10 h per week) takes 2 weeks; WBS-1.3 (M, 1 man-week = 10 h) with one member at 0.5 FTE (5 h per week) takes 2 weeks. Durations are rounded to whole weekly sprints, and allocations were chosen so that effort = duration × FTE holds for every activity.

---

## 4. Resources

### 4.1 Team Structure and Member Roles

| Member | Student ID | Role(s) | Main responsibilities |
|---|---|---|---|
| Kerem Kayabaş | 150240032 | Backend Developer / Project Manager | Sprint planning and tracking, customer-request issues, release management; backend work on the data model, posts, feed, issues, search indexing and search, and security testing. |
| Alperen Kara | 150230048 | Full-stack Developer / Product Owner | Owns the product backlog and user stories and approves wireframes; develops authentication, authorization, follows, likes and comments, articles, AI image inference, notifications and bug fixing. |
| Ali Mert Kaya | 150240022 | Full-stack Developer / Information Coordinator | Keeps team communication and shared information up to date; develops the Docker environment, backend skeleton, profiles, communities, the model API layer, AI drafting and asynchronous AI request handling, user recommendations and real-time notifications. |
| Oğuzhan Gündoğdu | 150230025 | Frontend Developer / Quality & Test Coordinator | Frontend lead (design system and all main UIs); content recommendations; defines the test strategy and reviews test cases and E2E scenarios. |
| Sami Kaan Tamer | 150220026 | Full-stack Developer / Documentation Lead | Writes and maintains all course reports and technical documentation; supports the team with environment configuration, migrations and seed data, test tooling, E2E scripts, part of the communities module, demo data and presentation slides. |
| Antigravity (AI agent) | — | AI coding agent | Generates code, tests and documentation drafts for the members' activities; every output is reviewed and merged through a member's PR. |

### 4.2 Member-to-Activity Assignment

Allocation is the share of the member's weekly capacity given to the activity for its whole duration. **1.0 FTE = 10 hours per week** (see Sec. 3), so the hours per week column is FTE × 10, and the total hours column is hours per week × activity duration. Antigravity supports every implementation activity; responsibility stays with the assigned member.

| WBS activity ID | Assigned member | Responsibility | Allocation to activity (FTE) | Hours per week | Total hours |
|---|---|---|---|---|---|
| WBS-1.1 | Kerem Kayabaş | Coordination; schedule, PERT and critical path (Sec. 5) | 0.2 | 2 | 2 |
| WBS-1.1 | Alperen Kara | Scope and deliverables (Sec. 1.1–1.2) | 0.2 | 2 | 2 |
| WBS-1.1 | Ali Mert Kaya | Functional and non-functional requirements (Sec. 1.3–1.4) | 0.2 | 2 | 2 |
| WBS-1.1 | Oğuzhan Gündoğdu | WBS and estimates (Sec. 2–3) | 0.2 | 2 | 2 |
| WBS-1.1 | Sami Kaan Tamer | Resources and risks (Sec. 4, 6); final editing | 0.2 | 2 | 2 |
| WBS-1.2 | Alperen Kara | Writes user stories as Product Owner | 0.5 | 5 | 5 |
| WBS-1.2 | Sami Kaan Tamer | Formatting, traceability table and acceptance-criteria wording | 0.5 | 5 | 5 |
| WBS-1.3 | Sami Kaan Tamer | Use-case, activity and sequence diagrams; domain model | 0.5 | 5 | 10 |
| WBS-1.4 | Sami Kaan Tamer | Writes the document from the ERD, API contract and wireframes; backend lead reviews the architecture section | 0.5 | 5 | 10 |
| WBS-1.5 | Sami Kaan Tamer | Writes test cases from acceptance criteria and fills in results; QA coordinator reviews the strategy | 0.5 | 5 | 10 |
| WBS-1.6 | Kerem Kayabaş | Sprint planning, board upkeep, customer-request issues, review rotation | 0.2 | 2 | 20 |
| WBS-1.7 | Sami Kaan Tamer | Writes and verifies README, setup and user guides | 0.5 | 5 | 5 |
| WBS-2.1 | Kerem Kayabaş | Repository rules, PR template, CI workflows | 0.5 | 5 | 5 |
| WBS-2.2 | Ali Mert Kaya | PostgreSQL, Redis, MinIO and app containers | 0.5 | 5 | 5 |
| WBS-2.2 | Sami Kaan Tamer | Elasticsearch and Kafka containers, health checks, `.env` template | 0.5 | 5 | 5 |
| WBS-2.3 | Ali Mert Kaya | Backend structure and conventions | 0.5 | 5 | 5 |
| WBS-2.4 | Oğuzhan Gündoğdu | Frontend structure and conventions | 0.5 | 5 | 5 |
| WBS-3.1 | Oğuzhan Gündoğdu | Component library and Bootstrap theme | 0.5 | 5 | 5 |
| WBS-3.1 | Alperen Kara | Screen flows and wireframes; PO approval | 0.5 | 5 | 5 |
| WBS-3.2 | Ali Mert Kaya | Relationships, constraints and review | 0.25 | 2.5 | 2.5 |
| WBS-3.2 | Kerem Kayabaş | ERD and SQLAlchemy models | 0.5 | 5 | 5 |
| WBS-3.2 | Sami Kaan Tamer | Baseline Alembic migration and seed script | 0.25 | 2.5 | 2.5 |
| WBS-3.3 | Kerem Kayabaş | Conventions, auth and error format | 0.25 | 2.5 | 2.5 |
| WBS-3.3 | Alperen Kara | Resource endpoints | 0.25 | 2.5 | 2.5 |
| WBS-3.4 | Oğuzhan Gündoğdu | Screen designs | 0.5 | 5 | 5 |
| WBS-3.4 | Alperen Kara | Flows and PO approval | 0.5 | 5 | 5 |
| WBS-4.1 | Kerem Kayabaş | Redis token revocation and security review of the auth design | 0.25 | 2.5 | 2.5 |
| WBS-4.1 | Alperen Kara | Registration, login and JWT access/refresh implementation, tests | 0.75 | 7.5 | 7.5 |
| WBS-4.2 | Alperen Kara | Permission model and checks | 0.5 | 5 | 5 |
| WBS-4.3 | Ali Mert Kaya | Profile endpoints and avatar upload | 0.5 | 5 | 5 |
| WBS-4.4 | Ali Mert Kaya | API wiring and error states | 0.25 | 2.5 | 2.5 |
| WBS-4.4 | Oğuzhan Gündoğdu | Pages and form validation | 0.75 | 7.5 | 7.5 |
| WBS-5.1 | Kerem Kayabaş | Post endpoints and validation | 0.75 | 7.5 | 7.5 |
| WBS-5.1 | Ali Mert Kaya | MinIO upload and presigned URLs | 0.25 | 2.5 | 2.5 |
| WBS-5.2 | Alperen Kara | Follow endpoints and tests | 0.5 | 5 | 5 |
| WBS-5.3 | Alperen Kara | Like and comment endpoints | 0.5 | 5 | 5 |
| WBS-5.4 | Kerem Kayabaş | Feed query and pagination | 0.5 | 5 | 5 |
| WBS-5.4 | Ali Mert Kaya | Redis caching and invalidation | 0.5 | 5 | 5 |
| WBS-5.5 | Oğuzhan Gündoğdu | All feed and post screens | 1 | 10 | 20 |
| WBS-6.1 | Alperen Kara | Article and tag endpoints | 0.5 | 5 | 5 |
| WBS-6.2 | Oğuzhan Gündoğdu | Editor, reader and tag pages | 1 | 10 | 10 |
| WBS-7.1 | Alperen Kara | Replies and reuse of the article tag taxonomy | 0.25 | 2.5 | 2.5 |
| WBS-7.1 | Kerem Kayabaş | Issue model, status workflow and accepted-solution logic | 0.75 | 7.5 | 7.5 |
| WBS-7.2 | Oğuzhan Gündoğdu | Issue pages | 0.5 | 5 | 5 |
| WBS-8.1 | Ali Mert Kaya | Membership roles and authorization | 0.5 | 5 | 5 |
| WBS-8.1 | Sami Kaan Tamer | Community posts and community feed | 0.5 | 5 | 5 |
| WBS-8.2 | Sami Kaan Tamer | Community pages | 0.5 | 5 | 5 |
| WBS-9.1 | Alperen Kara | Kafka producers and topics | 0.25 | 2.5 | 2.5 |
| WBS-9.1 | Kerem Kayabaş | Elasticsearch consumer and index mappings | 0.75 | 7.5 | 7.5 |
| WBS-9.2 | Alperen Kara | Search page UI | 0.5 | 5 | 5 |
| WBS-9.2 | Kerem Kayabaş | Search API and ranking | 0.5 | 5 | 5 |
| WBS-9.3 | Oğuzhan Gündoğdu | Content recommendations | 0.5 | 5 | 5 |
| WBS-9.3 | Ali Mert Kaya | User recommendations | 0.5 | 5 | 5 |
| WBS-9.4 | Oğuzhan Gündoğdu | Recommendation widgets | 0.5 | 5 | 5 |
| WBS-10.1 | Kerem Kayabaş | Key management and cost logging | 0.25 | 2.5 | 2.5 |
| WBS-10.1 | Ali Mert Kaya | Provider client, retries, rate limiting and prompt templates | 0.75 | 7.5 | 7.5 |
| WBS-10.2 | Alperen Kara | Prompt and image request flow, response mapping | 0.5 | 5 | 10 |
| WBS-10.2 | Ali Mert Kaya | Asynchronous job handling, error handling and latency | 0.5 | 5 | 10 |
| WBS-10.3 | Ali Mert Kaya | Drafting and editing endpoint | 0.5 | 5 | 5 |
| WBS-10.4 | Ali Mert Kaya | API integration | 0.5 | 5 | 5 |
| WBS-10.4 | Oğuzhan Gündoğdu | Review dialog and diff view | 0.5 | 5 | 5 |
| WBS-11.1 | Ali Mert Kaya | Event-to-notification rules | 0.5 | 5 | 5 |
| WBS-11.1 | Alperen Kara | Consumer and persistence | 0.5 | 5 | 5 |
| WBS-11.2 | Alperen Kara | Unread counters and event wiring | 0.25 | 2.5 | 2.5 |
| WBS-11.2 | Ali Mert Kaya | WebSocket channel and notification UI | 0.75 | 7.5 | 7.5 |
| WBS-12.1 | Sami Kaan Tamer | Test tooling, folder structure and CI coverage gate | 0.5 | 5 | 5 |
| WBS-12.2 | Oğuzhan Gündoğdu | Scenario design and review (QA coordinator) | 0.5 | 5 | 5 |
| WBS-12.2 | Sami Kaan Tamer | Playwright scenario scripts | 0.5 | 5 | 5 |
| WBS-12.3 | Kerem Kayabaş | Security tests | 0.75 | 7.5 | 7.5 |
| WBS-12.3 | Sami Kaan Tamer | Load tests | 0.25 | 2.5 | 2.5 |
| WBS-12.4 | Oğuzhan Gündoğdu | Triage and fixes in frontend modules | 0.25 | 2.5 | 2.5 |
| WBS-12.4 | Alperen Kara | Triage and fixes in backend modules | 0.75 | 7.5 | 7.5 |
| WBS-13.1 | Kerem Kayabaş | Release and tagging | 0.25 | 2.5 | 2.5 |
| WBS-13.1 | Sami Kaan Tamer | Demo data seeding and demo Compose profile | 0.25 | 2.5 | 2.5 |
| WBS-13.2 | Sami Kaan Tamer | Demo script and rehearsal | 0.25 | 2.5 | 2.5 |
| WBS-13.2 | Sami Kaan Tamer | Presentation slides | 0.25 | 2.5 | 2.5 |

**Availability or allocation constraints:**  
- Every member has the same availability: 1.0 FTE (10 hours) per week, with no per-member or per-week exceptions. No member is planned above 1.0 FTE (10 hours) in any sprint (table below).
- Sprint 9 (28 Dec–3 Jan) is planned lightly because of code freeze and the demo; its spare capacity is the main buffer.
- Kerem's development share is backend-focused because he also carries the project-management load; Oğuzhan leads the frontend; Alperen, Ali Mert and Sami Kaan Tamer take both backend and frontend activities. 

**Planned load per member (FTE per sprint; 1.0 FTE = 10 hours):**

| Member | S0 (26.10) | S1 (02.11) | S2 (09.11) | S3 (16.11) | S4 (23.11) | S5 (30.11) | S6 (07.12) | S7 (14.12) | S8 (21.12) | S9 (28.12) | Total (man-weeks) | Total (hours) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Kerem Kayabaş | 0.9 | 0.7 | 0.95 | 0.95 | 0.7 | 0.95 | 0.95 | 0.7 | 0.95 | 0.45 | 8.2 | 82 |
| Alperen Kara | 0.7 | 1 | 1 | 1 | 1 | 0.75 | 0.75 | 1 | 1 | 0.25 | 8.2 | 82 |
| Ali Mert Kaya | 0.7 | 0.75 | 1 | 0.75 | 1 | 1 | 1 | 1 | 1 | 0 | 7.95 | 79.5 |
| Oğuzhan Gündoğdu | 0.7 | 1 | 0.75 | 1 | 1 | 1 | 1 | 1 | 0.75 | 0 | 8.2 | 82 |
| Sami Kaan Tamer | 0.7 | 0.75 | 1 | 0.5 | 1 | 1 | 0 | 0.5 | 1 | 1 | 7.95 | 79.5 |
| **Team** | **3.7** | **4.2** | **4.7** | **4.2** | **4.7** | **4.7** | **3.7** | **4.2** | **4.7** | **1.7** | **40.5** | **405** |

---

## 5. Schedule

### 5.1 PERT Chart — Activity Sequence

Each box shows the scheduled start–end dates, the duration and the effort in hours. **Red boxes and arrows mark the critical path.** Dashed boxes are optional scope; WBS-1.6 is a level-of-effort activity that spans the whole project.

```mermaid
flowchart LR
    START((Start))
    FINISH((Finish))
    A1_1["<b>WBS-1.1</b><br/>Project Plan<br/>26.10 – 01.11 · 1 week<br/>Effort: 10 h"]
    A2_1["<b>WBS-2.1</b><br/>Repository, branching & CI pipeline<br/>26.10 – 01.11 · 1 week<br/>Effort: 5 h"]
    A2_2["<b>WBS-2.2</b><br/>Docker Compose environment<br/>26.10 – 01.11 · 1 week<br/>Effort: 10 h"]
    A3_1["<b>WBS-3.1</b><br/>Design system & core-screen wireframes<br/>26.10 – 01.11 · 1 week<br/>Effort: 10 h"]
    A1_2["<b>WBS-1.2</b><br/>Requirements Specification<br/>02.11 – 08.11 · 1 week<br/>Effort: 10 h"]
    A2_3["<b>WBS-2.3</b><br/>Backend application skeleton<br/>02.11 – 08.11 · 1 week<br/>Effort: 5 h"]
    A2_4["<b>WBS-2.4</b><br/>Frontend application skeleton<br/>02.11 – 08.11 · 1 week<br/>Effort: 5 h"]
    A3_2["<b>WBS-3.2</b><br/>Database schema (ERD) & ORM models<br/>02.11 – 08.11 · 1 week<br/>Effort: 10 h"]
    A3_4["<b>WBS-3.4</b><br/>Wireframes for remaining modules<br/>02.11 – 08.11 · 1 week<br/>Effort: 10 h"]
    A1_3["<b>WBS-1.3</b><br/>Requirements Analysis<br/>09.11 – 22.11 · 2 weeks<br/>Effort: 10 h"]
    A3_3["<b>WBS-3.3</b><br/>REST API contract (OpenAPI)<br/>09.11 – 15.11 · 1 week<br/>Effort: 5 h"]
    A4_1["<b>WBS-4.1</b><br/>Registration, login & JWT sessions<br/>09.11 – 15.11 · 1 week<br/>Effort: 10 h"]
    A4_4["<b>WBS-4.4</b><br/>Account & profile UI<br/>09.11 – 15.11 · 1 week<br/>Effort: 10 h"]
    A10_1["<b>WBS-10.1</b><br/>Model API integration layer<br/>09.11 – 15.11 · 1 week<br/>Effort: 10 h"]
    A12_1["<b>WBS-12.1</b><br/>Test framework & CI coverage gate<br/>09.11 – 15.11 · 1 week<br/>Effort: 5 h"]
    A4_2["<b>WBS-4.2</b><br/>Role-based authorization<br/>16.11 – 22.11 · 1 week<br/>Effort: 5 h"]
    A4_3["<b>WBS-4.3</b><br/>User profiles & avatar upload<br/>16.11 – 22.11 · 1 week<br/>Effort: 5 h"]
    A5_1["<b>WBS-5.1</b><br/>Post CRUD & media upload<br/>16.11 – 22.11 · 1 week<br/>Effort: 10 h"]
    A5_2["<b>WBS-5.2</b><br/>Follow / unfollow<br/>16.11 – 22.11 · 1 week<br/>Effort: 5 h"]
    A5_5["<b>WBS-5.5</b><br/>Feed, post & interaction UI<br/>16.11 – 29.11 · 2 weeks<br/>Effort: 20 h"]
    A1_4["<b>WBS-1.4</b><br/>Design Specification<br/>23.11 – 06.12 · 2 weeks<br/>Effort: 10 h"]
    A5_3["<b>WBS-5.3</b><br/>Likes & comments<br/>23.11 – 29.11 · 1 week<br/>Effort: 5 h"]
    A5_4["<b>WBS-5.4</b><br/>Chronological feed<br/>23.11 – 29.11 · 1 week<br/>Effort: 10 h"]
    A6_1["<b>WBS-6.1</b><br/>Articles backend (topics & tags)<br/>23.11 – 29.11 · 1 week<br/>Effort: 5 h"]
    A8_1["<b>WBS-8.1</b><br/>Communities backend<br/>23.11 – 29.11 · 1 week<br/>Effort: 10 h"]
    A6_2["<b>WBS-6.2</b><br/>Article editor & reader UI<br/>30.11 – 06.12 · 1 week<br/>Effort: 10 h"]
    A7_1["<b>WBS-7.1</b><br/>Issues backend (replies & solutions)<br/>30.11 – 06.12 · 1 week<br/>Effort: 10 h"]
    A8_2["<b>WBS-8.2</b><br/>Communities UI<br/>30.11 – 06.12 · 1 week<br/>Effort: 5 h"]
    A10_2["<b>WBS-10.2</b><br/>Image/video inference<br/>30.11 – 13.12 · 2 weeks<br/>Effort: 20 h"]
    A10_3["<b>WBS-10.3</b><br/>AI post drafting & editing suggestions<br/>30.11 – 06.12 · 1 week<br/>Effort: 5 h"]
    A7_2["<b>WBS-7.2</b><br/>Issues UI<br/>07.12 – 13.12 · 1 week<br/>Effort: 5 h"]
    A9_1["<b>WBS-9.1</b><br/>Search indexing pipeline<br/>07.12 – 13.12 · 1 week<br/>Effort: 10 h"]
    A9_3["<b>WBS-9.3</b><br/>Recommendation engine<br/>07.12 – 13.12 · 1 week<br/>Effort: 10 h"]
    A1_5["<b>WBS-1.5</b><br/>Test Specification<br/>07.12 – 20.12 · 2 weeks<br/>Effort: 10 h"]
    A9_2["<b>WBS-9.2</b><br/>Keyword search API & UI<br/>14.12 – 20.12 · 1 week<br/>Effort: 10 h"]
    A9_4["<b>WBS-9.4</b><br/>Recommendation UI<br/>14.12 – 20.12 · 1 week<br/>Effort: 5 h"]
    A10_4["<b>WBS-10.4</b><br/>Suggestion review UI<br/>14.12 – 20.12 · 1 week<br/>Effort: 10 h"]
    A11_1["<b>WBS-11.1</b><br/>Notification event service<br/>14.12 – 20.12 · 1 week<br/>Effort: 10 h"]
    A11_2["<b>WBS-11.2</b><br/>Real-time delivery & notification UI<br/>21.12 – 27.12 · 1 week<br/>Effort: 10 h"]
    A12_2["<b>WBS-12.2</b><br/>End-to-end tests<br/>21.12 – 27.12 · 1 week<br/>Effort: 10 h"]
    A12_3["<b>WBS-12.3</b><br/>Performance & security tests<br/>21.12 – 27.12 · 1 week<br/>Effort: 10 h"]
    A12_4["<b>WBS-12.4</b><br/>Bug fixing & stabilization<br/>21.12 – 27.12 · 1 week<br/>Effort: 10 h"]
    A1_7["<b>WBS-1.7</b><br/>Technical documentation<br/>14.12 – 20.12 · 1 week<br/>Effort: 5 h"]
    A13_1["<b>WBS-13.1</b><br/>Release v1.0.0 & demo data<br/>28.12 – 03.01 · 1 week<br/>Effort: 5 h"]
    A13_2["<b>WBS-13.2</b><br/>Final demo & presentation preparation<br/>28.12 – 03.01 · 1 week<br/>Effort: 5 h"]
    A1_6["<b>WBS-1.6</b><br/>Sprint management & customer-request tracking<br/>26.10 – 03.01 · 10 weeks<br/>Effort: 20 h"]
    START --> A1_1
    START --> A2_1
    START --> A2_2
    START --> A3_1
    A1_1 --> A1_2
    A1_2 --> A1_3
    A1_3 --> A1_4
    A3_3 --> A1_4
    A1_4 --> A1_5
    A1_4 --> A1_7
    A2_1 --> A2_3
    A2_2 --> A2_3
    A2_1 --> A2_4
    A2_2 --> A2_4
    A1_1 --> A3_2
    A1_2 --> A3_3
    A3_2 --> A3_3
    A3_1 --> A3_4
    A2_3 --> A4_1
    A3_2 --> A4_1
    A4_1 --> A4_2
    A4_1 --> A4_3
    A2_4 --> A4_4
    A3_1 --> A4_4
    A4_1 --> A5_1
    A4_1 --> A5_2
    A5_1 --> A5_3
    A5_1 --> A5_4
    A5_2 --> A5_4
    A4_4 --> A5_5
    A3_3 --> A5_5
    A4_2 --> A6_1
    A3_3 --> A6_1
    A6_1 --> A6_2
    A3_4 --> A6_2
    A5_5 --> A6_2
    A6_1 --> A7_1
    A7_1 --> A7_2
    A6_2 --> A7_2
    A5_1 --> A8_1
    A4_2 --> A8_1
    A8_1 --> A8_2
    A5_5 --> A8_2
    A5_1 --> A9_1
    A7_1 --> A9_1
    A9_1 --> A9_2
    A5_4 --> A9_3
    A6_1 --> A9_3
    A9_3 --> A9_4
    A5_5 --> A9_4
    A2_3 --> A10_1
    A10_1 --> A10_2
    A5_1 --> A10_2
    A10_1 --> A10_3
    A10_2 --> A10_4
    A10_3 --> A10_4
    A5_5 --> A10_4
    A5_3 --> A11_1
    A8_1 --> A11_1
    A11_1 --> A11_2
    A5_5 --> A11_2
    A2_3 --> A12_1
    A2_4 --> A12_1
    A4_3 --> A12_2
    A5_3 --> A12_2
    A7_2 --> A12_2
    A8_2 --> A12_2
    A9_2 --> A12_2
    A9_4 --> A12_2
    A10_4 --> A12_2
    A12_1 --> A12_2
    A9_2 --> A12_3
    A5_4 --> A12_3
    A9_2 --> A12_4
    A10_4 --> A12_4
    A12_2 --> A13_1
    A12_3 --> A13_1
    A12_4 --> A13_1
    A12_2 --> A13_2
    A1_5 --> FINISH
    A1_7 --> FINISH
    A11_2 --> FINISH
    A13_1 --> FINISH
    A13_2 --> FINISH
    START -.-> A1_6
    A1_6 -.-> FINISH
    classDef critical fill:#ffe1e1,stroke:#d33,stroke-width:3px;
    classDef optional fill:#f4f4f4,stroke:#888,stroke-dasharray:5 5;
    classDef loe fill:#eef4ff,stroke:#5577aa,stroke-dasharray:3 3;
    class A1_1,A2_1,A2_2,A2_3,A3_2,A4_1,A4_2,A6_1,A7_1,A9_1,A9_2,A12_2,A12_3,A12_4,A13_1,A13_2 critical;
    class A11_1,A11_2 optional;
    class A1_6 loe;
    linkStyle 0,1,2,10,11,14,18,19,20,31,36,44,45,67,71,73,75,76,77,78,82,83 stroke:#d33,stroke-width:3px;
```

**PERT notes (activity durations and dependencies):**  
Durations come from Section 3 (effort ÷ allocated FTE). ES/EF and LS/LF are the earliest and latest start/finish weeks from the forward and backward passes over the dependency network (week 0 = Sprint 0, starting 2026-10-26). The scheduled start of every activity lies between its earliest and latest start. Critical activities have no room to move. Activities off the critical path can start later than their earliest date without moving the release, and some of them were placed in later sprints only to keep every member at or below 1.0 FTE (10 hours per week). Course reports are additionally bound by their course deadlines.

| Sprint | Dates | Milestones |
|---|---|---|
| S0 | 2026-10-26 – 2026-11-01 | Project Plan due |
| S1 | 2026-11-02 – 2026-11-08 | — |
| S2 | 2026-11-09 – 2026-11-15 | Requirements Spec due (week of 9 Nov) |
| S3 | 2026-11-16 – 2026-11-22 | — |
| S4 | 2026-11-23 – 2026-11-29 | — |
| S5 | 2026-11-30 – 2026-12-06 | Requirements Analysis due (week of 30 Nov) |
| S6 | 2026-12-07 – 2026-12-13 | — |
| S7 | 2026-12-14 – 2026-12-20 | Design Spec due (week of 14 Dec) |
| S8 | 2026-12-21 – 2026-12-27 | — |
| S9 | 2026-12-28 – 2027-01-03 | Test Spec due (week of 28 Dec); code freeze & v1.0.0 (1 Jan); final demo (2 Jan) |
| — | Week of 2027-01-04 | Final presentation |

| WBS activity ID | Predecessors | Duration (weeks) | ES | EF | LS | LF | Scheduling flexibility | Scheduled start | Scheduled end |
|---|---|---|---|---|---|---|---|---|---|
| WBS-1.1 | — | 1 | 0 | 1 | 0 | 1 | Critical — must start on time | 2026-10-26 | 2026-11-01 |
| WBS-1.2 | WBS-1.1 | 1 | 1 | 2 | 2 | 3 | Fixed by course deadline | 2026-11-02 | 2026-11-08 |
| WBS-1.3 | WBS-1.2 | 2 | 2 | 4 | 4 | 6 | Flexible — can start up to one week after its earliest start | 2026-11-09 | 2026-11-22 |
| WBS-1.4 | WBS-1.3, WBS-3.3 | 2 | 4 | 6 | 6 | 8 | Flexible — can start up to one week after its earliest start | 2026-11-23 | 2026-12-06 |
| WBS-1.5 | WBS-1.4 | 2 | 6 | 8 | 8 | 10 | Flexible — can start up to one week after its earliest start | 2026-12-07 | 2026-12-20 |
| WBS-1.6 | — | 10 | 0 | 10 | — | — | Level of effort, runs through the whole project | 2026-10-26 | 2027-01-03 |
| WBS-1.7 | WBS-1.4 | 1 | 6 | 7 | 9 | 10 | Flexible — can start up to three weeks after its earliest start | 2026-12-14 | 2026-12-20 |
| WBS-2.1 | — | 1 | 0 | 1 | 0 | 1 | Critical — must start on time | 2026-10-26 | 2026-11-01 |
| WBS-2.2 | — | 1 | 0 | 1 | 0 | 1 | Critical — must start on time | 2026-10-26 | 2026-11-01 |
| WBS-2.3 | WBS-2.1, WBS-2.2 | 1 | 1 | 2 | 1 | 2 | Critical — must start on time | 2026-11-02 | 2026-11-08 |
| WBS-2.4 | WBS-2.1, WBS-2.2 | 1 | 1 | 2 | 2 | 3 | Flexible — can start up to one week after its earliest start | 2026-11-02 | 2026-11-08 |
| WBS-3.1 | — | 1 | 0 | 1 | 2 | 3 | Flexible — can start up to two weeks after its earliest start | 2026-10-26 | 2026-11-01 |
| WBS-3.2 | WBS-1.1 | 1 | 1 | 2 | 1 | 2 | Critical — must start on time | 2026-11-02 | 2026-11-08 |
| WBS-3.3 | WBS-1.2, WBS-3.2 | 1 | 2 | 3 | 3 | 4 | Flexible — can start up to one week after its earliest start | 2026-11-09 | 2026-11-15 |
| WBS-3.4 | WBS-3.1 | 1 | 1 | 2 | 5 | 6 | Flexible — can start up to four weeks after its earliest start | 2026-11-02 | 2026-11-08 |
| WBS-4.1 | WBS-2.3, WBS-3.2 | 1 | 2 | 3 | 2 | 3 | Critical — must start on time | 2026-11-09 | 2026-11-15 |
| WBS-4.2 | WBS-4.1 | 1 | 3 | 4 | 3 | 4 | Critical — must start on time | 2026-11-16 | 2026-11-22 |
| WBS-4.3 | WBS-4.1 | 1 | 3 | 4 | 7 | 8 | Flexible — can start up to four weeks after its earliest start | 2026-11-16 | 2026-11-22 |
| WBS-4.4 | WBS-2.4, WBS-3.1 | 1 | 2 | 3 | 3 | 4 | Flexible — can start up to one week after its earliest start | 2026-11-09 | 2026-11-15 |
| WBS-5.1 | WBS-4.1 | 1 | 3 | 4 | 4 | 5 | Flexible — can start up to one week after its earliest start | 2026-11-16 | 2026-11-22 |
| WBS-5.2 | WBS-4.1 | 1 | 3 | 4 | 4 | 5 | Flexible — can start up to one week after its earliest start | 2026-11-16 | 2026-11-22 |
| WBS-5.3 | WBS-5.1 | 1 | 4 | 5 | 7 | 8 | Flexible — can start up to three weeks after its earliest start | 2026-11-23 | 2026-11-29 |
| WBS-5.4 | WBS-5.1, WBS-5.2 | 1 | 4 | 5 | 5 | 6 | Flexible — can start up to one week after its earliest start | 2026-11-23 | 2026-11-29 |
| WBS-5.5 | WBS-4.4, WBS-3.3 | 2 | 3 | 5 | 4 | 6 | Flexible — can start up to one week after its earliest start | 2026-11-16 | 2026-11-29 |
| WBS-6.1 | WBS-4.2, WBS-3.3 | 1 | 4 | 5 | 4 | 5 | Critical — must start on time | 2026-11-23 | 2026-11-29 |
| WBS-6.2 | WBS-6.1, WBS-3.4, WBS-5.5 | 1 | 5 | 6 | 6 | 7 | Flexible — can start up to one week after its earliest start | 2026-11-30 | 2026-12-06 |
| WBS-7.1 | WBS-6.1 | 1 | 5 | 6 | 5 | 6 | Critical — must start on time | 2026-11-30 | 2026-12-06 |
| WBS-7.2 | WBS-7.1, WBS-6.2 | 1 | 6 | 7 | 7 | 8 | Flexible — can start up to one week after its earliest start | 2026-12-07 | 2026-12-13 |
| WBS-8.1 | WBS-5.1, WBS-4.2 | 1 | 4 | 5 | 6 | 7 | Flexible — can start up to two weeks after its earliest start | 2026-11-23 | 2026-11-29 |
| WBS-8.2 | WBS-8.1, WBS-5.5 | 1 | 5 | 6 | 7 | 8 | Flexible — can start up to two weeks after its earliest start | 2026-11-30 | 2026-12-06 |
| WBS-9.1 | WBS-5.1, WBS-7.1 | 1 | 6 | 7 | 6 | 7 | Critical — must start on time | 2026-12-07 | 2026-12-13 |
| WBS-9.2 | WBS-9.1 | 1 | 7 | 8 | 7 | 8 | Critical — must start on time | 2026-12-14 | 2026-12-20 |
| WBS-9.3 | WBS-5.4, WBS-6.1 | 1 | 5 | 6 | 6 | 7 | Flexible — can start up to one week after its earliest start | 2026-12-07 | 2026-12-13 |
| WBS-9.4 | WBS-9.3, WBS-5.5 | 1 | 6 | 7 | 7 | 8 | Flexible — can start up to one week after its earliest start | 2026-12-14 | 2026-12-20 |
| WBS-10.1 | WBS-2.3 | 1 | 2 | 3 | 4 | 5 | Flexible — can start up to two weeks after its earliest start | 2026-11-09 | 2026-11-15 |
| WBS-10.2 | WBS-10.1, WBS-5.1 | 2 | 4 | 6 | 5 | 7 | Flexible — can start up to one week after its earliest start | 2026-11-30 | 2026-12-13 |
| WBS-10.3 | WBS-10.1 | 1 | 3 | 4 | 6 | 7 | Flexible — can start up to three weeks after its earliest start | 2026-11-30 | 2026-12-06 |
| WBS-10.4 | WBS-10.2, WBS-10.3, WBS-5.5 | 1 | 6 | 7 | 7 | 8 | Flexible — can start up to one week after its earliest start | 2026-12-14 | 2026-12-20 |
| WBS-11.1 | WBS-5.3, WBS-8.1 | 1 | 5 | 6 | 8 | 9 | Flexible — can start up to three weeks after its earliest start | 2026-12-14 | 2026-12-20 |
| WBS-11.2 | WBS-11.1, WBS-5.5 | 1 | 6 | 7 | 9 | 10 | Flexible — can start up to three weeks after its earliest start | 2026-12-21 | 2026-12-27 |
| WBS-12.1 | WBS-2.3, WBS-2.4 | 1 | 2 | 3 | 7 | 8 | Flexible — can start up to five weeks after its earliest start | 2026-11-09 | 2026-11-15 |
| WBS-12.2 | WBS-4.3, WBS-5.3, WBS-7.2, WBS-8.2, WBS-9.2, WBS-9.4, WBS-10.4, WBS-12.1 | 1 | 8 | 9 | 8 | 9 | Critical — must start on time | 2026-12-21 | 2026-12-27 |
| WBS-12.3 | WBS-9.2, WBS-5.4 | 1 | 8 | 9 | 8 | 9 | Critical — must start on time | 2026-12-21 | 2026-12-27 |
| WBS-12.4 | WBS-9.2, WBS-10.4 | 1 | 8 | 9 | 8 | 9 | Critical — must start on time | 2026-12-21 | 2026-12-27 |
| WBS-13.1 | WBS-12.2, WBS-12.3, WBS-12.4 | 1 | 9 | 10 | 9 | 10 | Critical — must start on time | 2026-12-28 | 2027-01-03 |
| WBS-13.2 | WBS-12.2 | 1 | 9 | 10 | 9 | 10 | Critical — must start on time | 2026-12-28 | 2027-01-03 |

Parallel work: after the infrastructure sprint, feature backends, their UIs, the AI module and the course documents run in parallel streams; the longest chain of dependent activities determines the project length.

### 5.2 Critical Path and Total Project Duration

**Critical path (in activity order):**  
`WBS-1.1 → WBS-3.2 → WBS-4.1 → WBS-4.2 → WBS-6.1 → WBS-7.1 → WBS-9.1 → WBS-9.2 → WBS-12.2 → WBS-13.1`

| Critical-path activity ID | Duration (weeks) | Reason it is critical |
|---|---|---|
| WBS-1.1 | 1 | Fixes the scope that the database schema is built from; nothing precedes it and it cannot move. |
| WBS-3.2 | 1 | Authentication cannot start before the user and role tables exist. |
| WBS-4.1 | 1 | Every content feature and the authorization layer need authenticated users. |
| WBS-4.2 | 1 | Articles, issues and communities may only be built once write permissions are enforced. |
| WBS-6.1 | 1 | Issues reuse the article topic/tag taxonomy, so issues wait for articles. |
| WBS-7.1 | 1 | Search indexing needs every content type, and issues are the last one to be ready. |
| WBS-9.1 | 1 | The search API can only be built on top of the populated index. |
| WBS-9.2 | 1 | Search is the last core feature; E2E, performance tests and stabilization all wait for it. |
| WBS-12.2 | 1 | The release requires all critical user journeys to pass end-to-end. |
| WBS-13.1 | 1 | Release v1.0.0 must be published by code freeze (1 Jan); it ends the project. |

**Total project schedule:** **10 weeks**, from **2026-10-26** to **2027-01-03**; the final presentation follows on 2027-01-04.

**Critical-path explanation:**  
A forward pass over the PERT network gives the earliest finish of the last activities at week 10, and a backward pass from week 10 gives each activity's latest start. Activities whose earliest and latest start are the same week cannot move without moving the release; together they form the critical path. Its durations add up to 10 weeks (1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1), which is the shortest possible project duration. The network also contains activities that cannot move and run in parallel with the main chain: WBS-2.1, WBS-2.2, WBS-2.3, WBS-12.3, WBS-12.4, WBS-13.2. WBS-2.1, WBS-2.2 and WBS-2.3 form a second path of equal length into WBS-4.1; WBS-12.3 and WBS-12.4 run in parallel with WBS-12.2 into the release; WBS-13.2 runs in parallel with WBS-13.1. These are managed as critical too. WBS-1.6 is level-of-effort and excluded from the calculation. All other activities can start later than their earliest date without affecting the release, and optional T-11 is not a predecessor of any core activity. With critical activities given priority in sprint planning and about 19% of the capacity left unplanned, no delay to the release is expected.

### 5.3 Gantt Chart — Project Timeline

Red bars are on the critical path. Diamonds are course milestones.

```mermaid
gantt
    title AI Connect — Project Timeline (Sprint 0–9)
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    tickInterval 1week
    todayMarker off
    section Milestones
    Requirements Spec due :milestone, 2026-11-09, 0d
    Requirements Analysis due :milestone, 2026-11-30, 0d
    Design Spec due :milestone, 2026-12-14, 0d
    Test Spec due :milestone, 2026-12-28, 0d
    Code freeze - v1.0.0 :milestone, 2027-01-01, 0d
    Final demo :milestone, 2027-01-02, 0d
    Final presentation :milestone, 2027-01-04, 0d
    section T-01 Project Management and Documentation
    WBS-1.1 Project Plan :crit, A1_1, 2026-10-26, 7d
    WBS-1.2 Requirements Specification :A1_2, 2026-11-02, 7d
    WBS-1.3 Requirements Analysis :A1_3, 2026-11-09, 14d
    WBS-1.4 Design Specification :A1_4, 2026-11-23, 14d
    WBS-1.5 Test Specification :A1_5, 2026-12-07, 14d
    WBS-1.6 Sprint management and customer-request tracking :A1_6, 2026-10-26, 70d
    WBS-1.7 Technical documentation :A1_7, 2026-12-14, 7d
    section T-02 Development Infrastructure
    WBS-2.1 Repository, branching and CI pipeline :crit, A2_1, 2026-10-26, 7d
    WBS-2.2 Docker Compose environment :crit, A2_2, 2026-10-26, 7d
    WBS-2.3 Backend application skeleton :crit, A2_3, 2026-11-02, 7d
    WBS-2.4 Frontend application skeleton :A2_4, 2026-11-02, 7d
    section T-03 UI and Data Design
    WBS-3.1 Design system and core-screen wireframes :A3_1, 2026-10-26, 7d
    WBS-3.2 Database schema (ERD) and ORM models :crit, A3_2, 2026-11-02, 7d
    WBS-3.3 REST API contract (OpenAPI) :A3_3, 2026-11-09, 7d
    WBS-3.4 Wireframes for remaining modules :A3_4, 2026-11-02, 7d
    section T-04 Account Module
    WBS-4.1 Registration, login and JWT sessions :crit, A4_1, 2026-11-09, 7d
    WBS-4.2 Role-based authorization :crit, A4_2, 2026-11-16, 7d
    WBS-4.3 User profiles and avatar upload :A4_3, 2026-11-16, 7d
    WBS-4.4 Account and profile UI :A4_4, 2026-11-09, 7d
    section T-05 Post and Feed Module
    WBS-5.1 Post CRUD and media upload :A5_1, 2026-11-16, 7d
    WBS-5.2 Follow / unfollow :A5_2, 2026-11-16, 7d
    WBS-5.3 Likes and comments :A5_3, 2026-11-23, 7d
    WBS-5.4 Chronological feed :A5_4, 2026-11-23, 7d
    WBS-5.5 Feed, post and interaction UI :A5_5, 2026-11-16, 14d
    section T-06 Article Module
    WBS-6.1 Articles backend (topics and tags) :crit, A6_1, 2026-11-23, 7d
    WBS-6.2 Article editor and reader UI :A6_2, 2026-11-30, 7d
    section T-07 Issue Module
    WBS-7.1 Issues backend (replies and solutions) :crit, A7_1, 2026-11-30, 7d
    WBS-7.2 Issues UI :A7_2, 2026-12-07, 7d
    section T-08 Community Module
    WBS-8.1 Communities backend :A8_1, 2026-11-23, 7d
    WBS-8.2 Communities UI :A8_2, 2026-11-30, 7d
    section T-09 Search and Recommendation Modules
    WBS-9.1 Search indexing pipeline :crit, A9_1, 2026-12-07, 7d
    WBS-9.2 Keyword search API and UI :crit, A9_2, 2026-12-14, 7d
    WBS-9.3 Recommendation engine :A9_3, 2026-12-07, 7d
    WBS-9.4 Recommendation UI :A9_4, 2026-12-14, 7d
    section T-10 AI Assistant Module
    WBS-10.1 Model API integration layer :A10_1, 2026-11-09, 7d
    WBS-10.2 Image/video inference :A10_2, 2026-11-30, 14d
    WBS-10.3 AI post drafting and editing suggestions :A10_3, 2026-11-30, 7d
    WBS-10.4 Suggestion review UI :A10_4, 2026-12-14, 7d
    section T-11 Notification Module (optional)
    WBS-11.1 Notification event service :A11_1, 2026-12-14, 7d
    WBS-11.2 Real-time delivery and notification UI :A11_2, 2026-12-21, 7d
    section T-12 Testing and Quality Assurance
    WBS-12.1 Test framework and CI coverage gate :A12_1, 2026-11-09, 7d
    WBS-12.2 End-to-end tests :crit, A12_2, 2026-12-21, 7d
    WBS-12.3 Performance and security tests :crit, A12_3, 2026-12-21, 7d
    WBS-12.4 Bug fixing and stabilization :crit, A12_4, 2026-12-21, 7d
    section T-13 Release and Final Demo
    WBS-13.1 Release v1.0.0 and demo data :crit, A13_1, 2026-12-28, 7d
    WBS-13.2 Final demo and presentation preparation :crit, A13_2, 2026-12-28, 7d
```

**Schedule consistency check:**  
- **WBS ↔ estimates:** all 46 WBS activities appear with the same ID, parent task and size in Sections 2, 3, 4.2 and 5; each effort equals its size value; the totals add up to 40.5 man-weeks (405 hours).
- **Estimates ↔ resources:** for every activity, effort = duration × total allocated FTE, and the hours in Sec. 4.2 add up to the hours in Sec. 3.
- **Resources ↔ availability:** no member exceeds 1.0 FTE (10 hours) in any sprint (Sec. 4.2 load table).
- **PERT ↔ Gantt:** every activity starts after all its predecessors finish and between its earliest and latest start; the Gantt bars use exactly the scheduled dates in the Sec. 5.1 table.
- **Critical path ↔ duration:** the critical-path durations sum to 10 weeks, equal to the scheduled finish (2027-01-03).
- **Course deadlines:** each report activity ends before its deadline week (WBS-1.2 by 8 Nov, WBS-1.3 by 29 Nov, WBS-1.4 by 13 Dec, WBS-1.5 by 20 Dec) and the release ends by code freeze. Sprint 9 activities (WBS-13.1, WBS-13.2) are timed to finish by the code freeze on Friday 1 Jan; the weekend of that sprint holds the final demo (2 Jan).

---

## 6. Risks

### 6.1 Risk Impact / Probability Chart

Risks are listed by ID. The detail of each plan in Sec. 6.2 follows the risk score: high risks (score 15 or more) have detailed, multi-step plans, medium risks (8–12) a few targeted measures, and low risks (6 or less) one short measure.

| Risk ID | Risk description | Probability (1–5) | Impact (1–5) | Risk score (P × I) | Affected WBS activity ID(s) |
|---|---|---|---|---|---|
| R-01 | A member leaves the course or is unavailable for a long period. | 1 | 4 | 4 | WBS-4.x – WBS-11.x |
| R-02 | A submission is invalid because of a process mistake (release targets `main`, release deleted and recreated, PR missing). | 1 | 5 | 5 | WBS-1.1 – WBS-1.5 |
| R-03 | Local data loss (Docker volume removed), losing test or demo data. | 2 | 2 | 4 | WBS-2.2, WBS-13.1 |
| R-04 | Requirements are misunderstood and the customer is unhappy with delivered features. | 2 | 4 | 8 | WBS-1.2, WBS-3.1, WBS-3.4 |
| R-05 | Security vulnerability: authentication bypass, XSS through Markdown, or malicious file upload. | 2 | 5 | 10 | WBS-4.1, WBS-4.2, WBS-5.1, WBS-6.1, WBS-12.3 |
| R-06 | Demo environment fails on demo day. | 2 | 5 | 10 | WBS-13.1, WBS-13.2 |
| R-07 | Recommendations are poor because there is little data (cold start). | 3 | 2 | 6 | WBS-9.3, WBS-9.4 |
| R-08 | Developer laptops cannot run the full stack (Elasticsearch and Kafka memory use). | 3 | 3 | 9 | WBS-2.2, WBS-9.1, WBS-11.1 |
| R-09 | API contract drift between frontend and backend causes integration bugs. | 3 | 3 | 9 | WBS-3.3, WBS-4.4, WBS-5.5, WBS-6.2 |
| R-10 | External model API is unavailable, the quota runs out, or pricing/policy changes. | 3 | 2 | 6 | WBS-10.1 – WBS-10.4 |
| R-11 | AI-generated code (Antigravity) introduces subtle bugs or insecure code, or code the team cannot explain. | 5 | 4 | 20 | WBS-2.x – WBS-12.x |
| R-12 | Learning curve of Kafka, Elasticsearch and MinIO slows development. | 1 | 3 | 3 | WBS-2.2, WBS-9.1, WBS-9.2, WBS-11.1 |
| R-13 | Scope creep from customer requests during meetings. | 1 | 3 | 3 | WBS-1.6, all feature activities |
| R-14 | Team availability drops during midterm, quiz or other project periods. | 5 | 4 | 20 | All, especially WBS-12.x, WBS-13.x |

| Impact ↓ / Probability → | 1 (Very low) | 2 (Low) | 3 (Medium) | 4 (High) | 5 (Very high) |
|---|---|---|---|---|---|
| **1 — Very low** | — | — | — | — | — |
| **2 — Low** | — | R-03 | R-07 | — | — |
| **3 — Medium** | R-12, R-13 | — | R-08, R-09 | — | — |
| **4 — High** | R-01 | R-04 | R-10 | — | R-11, R-14 |
| **5 — Very high** | R-02 | R-05, R-06 | — | — | — |

### 6.2 Risk Mitigation / Aversion Plan

Plans are ordered from the highest to the lowest risk score.

| Risk ID | Risk score | Related WBS activity ID(s) | Mitigation / avoidance strategy | Responsible member | Contingency if risk occurs |
|---|---|---|---|---|---|
| R-11 | 20 | WBS-2.x – WBS-12.x | (1) Every change goes through a PR that another member reviews and approves; the author must be able to explain every line in the review. (2) Antigravity is used mainly for boilerplate, CRUD endpoints, UI components and test scaffolding; security-sensitive code (authentication, authorization, uploads, Markdown rendering) is written or rewritten by a member and gets an extra security review by Kerem. (3) No change is merged without tests; CI runs lint, the tests, the coverage gate and a dependency audit on every PR. (4) PRs are kept small (one activity or sub-feature) so that reviews stay thorough. (5) In each sprint review one member walks the team through a module they merged, so knowledge of AI-generated code is shared. | Oğuzhan Gündoğdu | Revert the change on `main` and add a regression test that reproduces the bug; re-implement the affected part in pairs with AI used only for suggestions; if the same module fails twice, it gets a full manual review before the release, with the fixes planned in WBS-12.4. |
| R-14 | 20 | All, especially WBS-12.x, WBS-13.x | (1) At each sprint planning, members share their midterm, quiz and project deadline dates, and the sprint's allocations are planned around them; a member's non-critical work can be moved to a week without exams/projects. (2) About 19% of the total capacity (95 of 500 hours) is kept unplanned as buffer, most of it in Sprint 9. (3) Core features and critical-path activities are front-loaded, and course reports finish before their deadline weeks. (4) Most activities have two members, so the available member can take over a larger share during the other's busy week. (5) Where possible, critical-path activities are not assigned to a member in an exam week. | Kerem Kayabaş | Move non-critical activities to the next sprint; shift effort within two-member activities to the available member; drop optional T-11 first and reduce UI polish; keep the critical path fully staffed so the release date does not move. |
| R-05 | 10 | WBS-4.1, WBS-4.2, WBS-5.1, WBS-6.1, WBS-12.3 | Established libraries for hashing and JWT; server-side Markdown sanitizing; file type and size checks; presigned URLs; baseline security scan in WBS-12.3; security review of AI-generated code. | Kerem Kayabaş | Hotfix with a regression test; disable the affected feature until fixed. |
| R-06 | 10 | WBS-13.1, WBS-13.2 | Rehearse from a clean clone of v1.0.0; pinned image versions; mock AI provider as fallback; second laptop prepared. | Oğuzhan Gündoğdu | Switch to the backup laptop or a recorded demo video. |
| R-08 | 9 | WBS-2.2, WBS-9.1, WBS-11.1 | Compose profiles (core vs. full); single-node Kafka (KRaft) and Elasticsearch with reduced heap; memory limits. | Ali Mert Kaya | Run heavy services on one shared machine or a free cloud VM. |
| R-09 | 9 | WBS-3.3, WBS-4.4, WBS-5.5, WBS-6.2 | OpenAPI is the single source of truth; generated TypeScript client; contract tests in CI. | Kerem Kayabaş | Integration session in the sprint; fixes in WBS-12.4. |
| R-04 | 8 | WBS-1.2, WBS-3.1, WBS-3.4 | Issue per customer request within 48 h with acceptance criteria; show wireframes and sprint increments in customer meetings; ask clarifying questions on issues. | Alperen Kara | Re-prioritize the backlog and use spare capacity in later sprints for rework. |
| R-10 | 6 | WBS-10.1 – WBS-10.4 | Caching and rate limits; budget alerts and a weekly check of quota usage; mock provider for tests and the demo. | Ali Mert Kaya | Switch provider or use the mock; AI features degrade gracefully without blocking posting. |
| R-07 | 6 | WBS-9.3, WBS-9.4 | Realistic seed data; fallback to popular and recent content. | Alperen Kara | Show trending content instead of personalized lists. |
| R-02 | 5 | WBS-1.1 – WBS-1.5 | Submission checklist in the PR template; a second member checks the release page. | Sami Kaan Tamer | Inform the TA at once with the PR and release links; fix within the revision window. |
| R-01 | 4 | WBS-4.x – WBS-11.x | Two members on most activities; PR reviews spread module knowledge. | Kerem Kayabaş | Redistribute the member's activities; drop optional T-11 first. |
| R-03 | 4 | WBS-2.2, WBS-13.1 | Schema in migrations and demo data in seed scripts committed to the repo. | Ali Mert Kaya | Rebuild the database from migrations and seed scripts. |
| R-12 | 3 | WBS-2.2, WBS-9.1, WBS-9.2, WBS-11.1 | Stack running from Sprint 0; shared setup notes. | Kerem Kayabaş | Fall back to synchronous indexing or PostgreSQL full-text search. |
| R-13 | 3 | WBS-1.6, all feature activities | Triage each request against the plan. | Alperen Kara | Defer low-value requests; drop optional T-11. |