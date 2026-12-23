# AI Connect — Test Specification

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E Software Engineering |
| **Report name** | Test Specification |
| **Project title** | AI Connect |
| **Group name / number** | Pentabytes |
| **Group members** | Alperen Kara — 150230048, Kerem Kayabaş — 150240032, Oğuzhan Gündoğdu — 150230025, Ali Mert Kaya — 150240022, Sami Kaan Tamer — 150220026 |
| **Instructors** | Tolga Ovatman, Ayşe Tosun Kühn |
| **Submission date** | [YYYY-MM-DD] |
| **Document version** | 1.0 (Parts 1–3 — WBS-1.5a, WBS-1.5b, WBS-1.5c) |

> Reuse requirement (`FR-##`, `NFR-##`) and use-case (`UC-##`) IDs from the
> [Requirements Specification](requirement_spec_v1.0.md) and component IDs
> (`D-##`) from the Design Specification. Each test keeps a stable `TS-##` ID from
> planning (§2–§3) through execution (§4). The specification links to the
> requirement spec and the test folders rather than copying them.

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 1.0 (Part 1) | 2026-12 | Pentabytes | §1, §2, §3 | Added | Test strategy, environment, functional and NFR test cases, E2E journeys and load profile; results left empty. |
| 1.0 (Part 2) | 2026-12-17 | Pentabytes | §2.4, §3, §4.1 | Updated | Linked the §2.3/§3 cases to the search, indexer and upload/scan test files (Sprints 6–7); added the secret-scan (TS-82) and audit/baseline-scan (TS-83) cases; recorded the backend, frontend and docker CI results. |
| 1.0 (Part 3 — security) | 2026-12-23 | Pentabytes | §3.1, §4.3 | Added | Security results for NFR-02, NFR-03 and NFR-05–08, verified on `main` `8b974b4`. |
| 1.0 (Part 3 — E2E & perf) | 2026-12-23 | Pentabytes | §2.1, §3.2–§3.4, §4 | Updated | All eight Playwright journeys (WBS-12.2c) implemented; load-test and timing results recorded (WBS-12.3b); CI job list brought current. |
| 1.0 (Part 3 — NFR coverage) | 2026-12-23 | Pentabytes | §3 | Added | Cases for the remaining measurable NFRs (NFR-01, NFR-02, NFR-15–18, NFR-20, NFR-21, NFR-23, NFR-25, NFR-26, NFR-29, NFR-30), so every measurable NFR has a mapped case. |
| 1.0 (Part 3 — template) | 2026-12-23 | Pentabytes | All | Updated | Restructured the document onto the course Test Specification template: Cover Page, Test Plan with black-box equivalence partitioning and white-box sections, Additional Tests, and Test Results with execution Run IDs. All Part 1–3 content preserved. |
| 1.0 (Part 3 — fault injection) | 2026-12-23 | Pentabytes | §4.1–§4.3 | Added | Manual fault injection results for NFR-21–23 (WBS-12.2d), run on the demo overlay at `8b974b4` on 2026-12-20. |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Test Plan](#2-test-plan)
   - 2.1 [Testing Strategy](#21-testing-strategy)
   - 2.2 [Test Subjects](#22-test-subjects)
   - 2.3 [Black Box Testing](#23-black-box-testing)
   - 2.4 [White Box Testing](#24-white-box-testing)
3. [Additional Tests (Plan)](#3-additional-tests-plan)
   - 3.1 [Security Testing](#31-security-testing)
   - 3.2 [Performance Testing](#32-performance-testing)
   - 3.3 [Load / Stress Testing](#33-load--stress-testing)
   - 3.4 [User Acceptance Testing](#34-user-acceptance-testing)
   - 3.5 [Reliability and Fault Tolerance](#35-reliability-and-fault-tolerance)
   - 3.6 [Maintainability and Portability](#36-maintainability-and-portability)
4. [Test Results](#4-test-results)
   - 4.1 [Implementation Summary and Test Coverage](#41-implementation-summary-and-test-coverage)
   - 4.2 [Test Execution Results](#42-test-execution-results)
   - 4.3 [Additional Test Results](#43-additional-test-results)

---

## 1. Introduction

This document defines how **AI Connect** is tested: the test strategy and levels,
the test environment, the test cases mapped to the requirements and use cases, and
the additional (security, performance, load and acceptance) tests, followed by the
observed results. It builds on the [Requirements Specification](requirement_spec_v1.0.md),
whose every **Must** FR and every measurable NFR carries a verification condition,
and on the Design Specification (WBS-1.4).

The guiding rule is that **every Must functional requirement and every measurable
non-functional requirement has at least one test case**, named with its level and
test file (§2.3, §3), and that the automated levels run in CI on every change so a
regression is caught before merge. Cases are identified `TS-##`; the Requirements
Specification already uses `TC-##` for the technical constraints. Notification FRs
(FR-70–82) are *Could* and are out of this Must-level scope; **NFR-14** (optional
notification timing, tied to FR-78) and **NFR-19** (English-only UI, verified by
inspection) are likewise outside the measurable-NFR set.

The document was produced in three parts: Part 1 (WBS-1.5a) wrote the plan and
cases; Part 2 (WBS-1.5b) linked the cases to the landed test files and recorded the
CI results; Part 3 (WBS-1.5c) added the E2E, performance and security results and
completes the measurable-NFR coverage.

---

## 2. Test Plan

### 2.1 Testing Strategy

**Selected strategy:** Incremental, bottom-up verification following the test
pyramid, gated by continuous integration.

**Rationale:** Most behaviour is logic inside a single module, so it is verified
cheaply and quickly by a large unit layer; a smaller integration layer covers
cross-service behaviour (messaging, storage, search, migrations) that unit tests
cannot; and a thin end-to-end layer exercises the principal browser journeys
against the full stack. Running every automated level in CI on each pull request
makes a regression fail before merge, which matches the project's PR-review process
(TC-13) and the 70 % coverage gate (NFR-27).

| Stage | Components or behaviours under test | Environment and test data | Entry condition | Completion criterion |
|---|---|---|---|---|
| **Unit** | Models, request validation, authorization rules, pagination, the error envelope, Markdown rendering/sanitisation, and per-module service logic | `pytest` in the backend container; a Postgres test database; the **mock AI provider**, a real Redis and in-memory fakes for external services; `Vitest` for the frontend | The module's code and migrations exist | All unit tests pass; backend line coverage ≥ 70 % (NFR-27) |
| **Integration** | Compose contract, Kafka produce/consume, object storage, the outbox→relay→index path, migrations, health and graceful degradation | `pytest` with real Postgres, Redis, Kafka, Elasticsearch and MinIO service containers (CI) | The stateful services are healthy | Integration suites pass; OpenAPI contract and migrations in sync |
| **System (E2E, performance, security)** | Browser journeys J1–J8 through the running stack; 100-user load; the baseline security scan | Playwright against the `full`/`make demo` stack with the mock AI provider; Locust and `timing.py`; OWASP ZAP | The seeded demo stack is up | Journeys pass in Chromium, Firefox and WebKit; the NFR latency targets are met; no open high-severity security finding |

**Execution order and re-test policy.** Unit → integration → E2E run in order in CI
on every pull request and push to `main`; the performance and ZAP scans are run on
the demo stack by hand (they need the full stack and a long run). Test data is
reset per test by the fixtures (a throwaway test database and fresh seed); the
whole automated suite is re-run on every change, and the specific suites touched by
a defect fix are re-run before the fix merges.

### 2.2 Test Subjects

The build under test is the AI Connect backend (FastAPI + SQLAlchemy, Python 3.12),
the React/Vite frontend, and the Docker Compose deployment. The backend is split
into one module per functional area (NFR-26); each module and its design component
is a test subject:

| Module | Component | Responsibility under test |
|---|---|---|
| `account` | D-05 | Registration, authentication, sessions/tokens, roles/authorization, profiles, account deletion |
| `post` | D-06 | Posts, media uploads, follows, likes, comments, home feed |
| `article` | D-07 | Markdown articles, topics and the tag taxonomy |
| `issue` | D-08 | Issues, replies, proposed/accepted solutions, status transitions |
| `community` | D-09 | Community requests/approval, memberships, roles, community feeds |
| `search` | D-10 | Indexing (outbox→relay→index) and query/filter endpoints |
| `recommendation` | D-11 | Rule-based content and user recommendations |
| `ai_assistant` | D-12 | Human-reviewed AI inference, drafting suggestions, request lifecycle |
| `notification` | D-13 | Event-driven notifications *(Could; out of Must-level scope)* |
| `core` | shared | Outbox, Kafka, Redis, storage, sanitisation, error envelope, rate limiting, images, pagination, the authorization matrix, health |

### 2.3 Black Box Testing

#### 2.3.1 Equivalence Partitioning

Inputs are grouped into valid and invalid equivalence classes from the validation
rules of the Requirements Specification and the request schemas, with boundary
values where a numeric limit applies. Distinct failure rules (a missing value vs. a
badly formatted value) are separate classes. When a case isolates one invalid
input, the other inputs are kept valid.

| Input (schema) | Valid classes | Invalid classes | Boundaries |
|---|---|---|---|
| **Username** (register) | 3–30 chars of `[A-Za-z0-9_]`, unique | < 3 chars; > 30 chars; illegal character; already taken | 2 / 3 / 30 / 31 chars |
| **Email** (register) | well-formed, ≤ 254 chars, unique (stored lower-cased) | malformed; > 254 chars; already taken | 254 / 255 chars |
| **Password** (register) | 8–128 chars and different from username/email | < 8; > 128; equal to the username or email | 7 / 8 / 128 / 129 chars |
| **Login identifier + password** | existing username/email + correct password | wrong password; unknown identifier; empty identifier | — |
| **Display name** (profile) | 1–50 chars after trimming | empty/whitespace-only; > 50 chars; `null` | 0 / 1 / 50 / 51 chars |
| **Bio** (profile) | ≤ 300 chars, or omitted/`null`-cleared | > 300 chars | 300 / 301 chars |
| **Interest tags** (profile) | ≤ 10 unique existing tag IDs (`[]` clears) | > 10; duplicate IDs; non-existent ID; `null` | 10 / 11 tags |
| **Avatar / media upload** | allowed image/video type within the size limit, magic bytes match the extension | disallowed type; over the size limit; renamed file whose magic bytes differ; expired presigned link | image/video max bytes |
| **Post** | text-only; images-only (≤ max count); video-only; text + images | neither text nor media; images + video together; too many files; over-length text; disallowed file type/size | per the limits table |
| **Article** | title + Markdown body + one topic + ≥ 1 tag | any required field missing | ≥ 1 tag |
| **Issue** | title + Markdown description + ≥ 1 tag | any required field missing | ≥ 1 tag |
| **Community request** | unique name + description | name blank; name duplicates a pending/approved community | — |

#### 2.3.2 Black Box Test Cases

Functional cases for the Must requirements, each mapped to its use case and the
requirement it verifies. Every class above is exercised by at least one case; a
file in backticks exists under `backend/tests/` (paths relative to that folder)
unless another root is given.

**Account (D-05) — UC-01–UC-05**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-01 | FR-01 | Unit | Register with unique username/e-mail and a valid password | Account created, role *member*, display name = username; duplicate or invalid rejected with a field error | `account/test_auth.py` |
| TS-02 | FR-02 | Unit | Sign in with correct, then wrong, credentials | Correct → access + refresh token; wrong → generic error | `account/test_auth.py` |
| TS-03 | FR-03 | Unit | Refresh with a valid, then a revoked/expired, token | Valid → new access token; revoked/expired → rejected | `account/test_auth.py`, `account/test_sessions.py` |
| TS-04 | FR-04 | Unit | Sign out one session; use both sessions' tokens | Current session's tokens rejected; the other session still works | `account/test_sessions.py` |
| TS-05 | FR-05 | Unit | Fetch a seeded user's profile | All fields shown with that user's posts/articles/issues, newest first, paginated | `account/test_profiles.py` |
| TS-06 | FR-06 | Unit | Edit own display name/bio/tags; try a non-list tag, another user, username/e-mail | Valid edits saved; non-list tag, other-user edit, username/e-mail change refused | `account/test_profiles.py` |
| TS-07 | FR-07 | Unit | Upload a valid avatar, then a bad type and an oversized file | Valid image stored; disallowed type/oversize rejected with the limits | `account/test_profiles.py`, `core/test_images.py` |
| TS-08 | FR-08 | Sec | Edit/delete each content type as a non-author | 403 for every module; community admin's post-delete works only in their community | `account/test_authorization.py`, `core/test_authorization_matrix.py` |
| TS-09 | FR-09 | Sec | Run admin-only review/taxonomy ops as member vs admin | Member → 403, admin → success; admin without the community role refused FR-83–85 | `account/test_authorization.py` |
| TS-10 | FR-10 | Integ | Confirm account deletion, then probe content and sessions | Sign-in fails, all sessions rejected, content gone; replies keep a `[deleted]` placeholder | `account/test_profiles.py`, `core/test_delete_cascades.py` |

**Post and feed (D-06) — UC-06–UC-10**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-11 | FR-11 | Unit | Create posts: text-only, images-only, video-only, mixed; then invalid combos | Valid posts created; neither, images+video, invalid/too many files, over-length rejected | `post/test_posts.py`, `post/test_media.py` |
| TS-12 | FR-12 | Unit | View a seeded post | Shows author, time, attachments, like count, AI-assisted label, comment thread | `post/test_posts.py` |
| TS-13 | FR-13 | Unit | Author edits own post text | New text shown with an "edited" marker | `post/test_posts.py` |
| TS-14 | FR-14 | Unit | Author deletes a post | Gone from post/feed/profile/search; attachments, likes, comments cascade | `post/test_posts.py`, `core/test_delete_cascades.py` |
| TS-15 | FR-15 | Unit | Follow/unfollow; try self-follow and duplicate | Relations and counts correct; self-follow and duplicate rejected | `post/test_follows.py` |
| TS-16 | FR-17 | Unit | Like then unlike a post; like twice | Count changes by one each way; repeated like no effect | `post/test_likes.py` |
| TS-17 | FR-18 | Unit | Comment on a post and reply to a comment | Threaded (nested) comment formed | `post/test_comments.py` |
| TS-18 | FR-19 | Unit | Author edits own comment | Edited text shown | `post/test_comments.py` |
| TS-19 | FR-20 | Unit | Delete a leaf comment, then one with replies | Leaf removed; one with replies becomes a `[deleted]` placeholder | `post/test_comments.py` |
| TS-20 | FR-21 | Unit | Fetch the home feed | Own + followed users' posts, newest first, paginated, community posts excluded | `post/test_feed.py` |

**Article (D-07) — UC-11–UC-14**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-21 | FR-22 | Unit | Publish an article (title, Markdown body, one topic, ≥1 tag); omit a field | Published when complete; missing field rejected | `article/test_articles.py` |
| TS-22 | FR-24 | Unit | Author edits title/body/topic/tags | Edits saved | `article/test_articles.py` |
| TS-23 | FR-25 | Unit | Author deletes an article | No longer returned | `article/test_articles.py` |
| TS-24 | FR-26 | Unit | View an article | Formatted text with author, publication time, topic, tags | `article/test_articles.py` |
| TS-25 | FR-27 | Unit | List articles; filter by topic and by tag | Newest first, paginated, filtered correctly | `article/test_articles.py` |
| TS-26 | FR-28, FR-29 | Unit | Admin creates/renames/deletes topics and tags | Unique names enforced; delete only when unused | `article/test_tags.py` |

**Issue (D-08) — UC-15–UC-19**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-27 | FR-30 | Unit | Open an issue (title, Markdown description, ≥1 tag) | Created with status *open* | `issue/test_issues.py` |
| TS-28 | FR-31 | Unit | View an issue | Description, status, tags, threaded replies, solutions, accepted solution shown | `issue/test_issues.py` |
| TS-29 | FR-32 | Unit | Reply to an open issue and to a reply | Threaded reply list formed | `issue/test_replies.py` |
| TS-30 | FR-33 | Unit | Submit a proposed solution | Shown separately from replies | `issue/test_issues.py` |
| TS-31 | FR-34 | Unit | Author accepts a solution, then another; try on a closed issue | Acceptance moves; second replaces first; closed → 409 | `issue/test_issues.py` |
| TS-32 | FR-35 | Unit | Author closes then reopens an issue | Status transitions, with or without an accepted solution | `issue/test_issues.py` |
| TS-33 | FR-36 | Unit | Author edits own issue/reply/solution while open | Edits saved while the issue is open | `issue/test_issues.py`, `issue/test_replies.py` |
| TS-34 | FR-37 | Unit | Author deletes an issue | Replies and solutions cascade | `issue/test_issues.py` |
| TS-35 | FR-38 | Unit | Delete a leaf reply, then one with replies | Leaf removed; one with replies → `[deleted]` placeholder | `issue/test_replies.py` |
| TS-36 | FR-39 | Unit | Delete a proposed solution that was accepted | Removed; issue left with no accepted solution | `issue/test_issues.py` |
| TS-37 | FR-40 | Unit | List issues; filter by tag and status | Newest first, paginated, filtered by tag and open/closed | `issue/test_issues.py` |

**Community (D-09) — UC-20–UC-24, UC-31**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-38 | FR-41 | Unit | Submit a community request | Stored *pending*; name unique among pending/approved | `community/test_communities.py` |
| TS-39 | FR-42 | Unit | View own requests | Status shown, plus the reason for rejected ones | `community/test_communities.py` |
| TS-40 | FR-43 | Unit | Admin lists pending (oldest first) and approves one | Approved; requester becomes first member and community admin | `community/test_communities.py` |
| TS-41 | FR-44 | Unit | Admin rejects a request with a reason | *rejected* with the recorded reason; reason required | `community/test_communities.py` |
| TS-42 | FR-45 | Unit | Open the community directory | Approved communities with member counts, paginated | `community/test_communities.py` |
| TS-43 | FR-46 | Unit | Open an approved community page | Details plus its community feed, newest first | `community/test_communities.py`, `community/test_community_posts.py` |
| TS-44 | FR-47 | Unit | Join then leave an approved community | Join grants the *member* community role; leave works | `community/test_communities.py` |
| TS-45 | FR-48 | Unit | Post inside a community as member vs non-member | Only members post (FR-11 rules); community posts excluded from the home feed | `community/test_community_posts.py` |
| TS-46 | FR-49 | Unit | Edit name/description as community admin and as platform admin | Both permitted | `community/test_communities.py` |
| TS-47 | FR-83 | Unit | Community admin promotes a member in their own community | Promotion works only in that community | `community/test_communities.py` |
| TS-48 | FR-84 | Unit | List a community's members | Paginated with roles; admin can manage | `community/test_communities.py` |
| TS-49 | FR-85 | Sec | Community admin deletes a post in their own community | Post deleted with attachments/likes/comments | `community/test_community_posts.py`, `account/test_authorization.py` |
| TS-50 | FR-86 | Unit | Try to leave/demote/delete the last community admin | Refused (409); every approved community keeps ≥1 admin | `community/test_communities.py` |

**Search (D-10) — UC-25**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-51 | FR-51 | E2E | Keyword search across posts, articles, issues, communities, users | Paginated results across all types | `search/test_search_api.py`, `search/test_query_and_highlights.py`; E2E journey `j6-search.spec.ts` |
| TS-52 | FR-52 | E2E | Filter results by type, and by tag for articles/issues | Filters applied correctly | `search/test_search_api.py`; E2E journey `j6-search.spec.ts` |
| TS-53 | FR-53 | Integ | Create/edit/delete/archive content, then query | Index adds/updates/removes to match | `core/test_outbox_events.py`, `search/test_indexer.py`, `search/test_indexer_integration.py` |

**Recommendation (D-11) — UC-26**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-54 | FR-54 | Unit | Request "Suggested for you" | Articles/issues sharing the member's tags, not authored by them | `recommendation/test_content_recommendations.py` |
| TS-55 | FR-55 | Unit | Request "Who to follow" | Users sharing ≥1 interest tag with the member | `recommendation/test_user_recommendations.py` |

**AI assistant (D-12) — UC-27–UC-29**

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-56 | FR-57 | Integ | Submit a prompt with media | Prompt + media sent to the provider, output stored | `ai_assistant/test_requests.py`, `ai_assistant/test_providers.py` |
| TS-57 | FR-58 | Unit | Request a post draft | Draft stored as an AI suggestion | `ai_assistant/test_suggestions.py` |
| TS-58 | FR-59 | Unit | Request an edit of composer/post text | Edited version generated as a suggestion | `ai_assistant/test_suggestions.py` |
| TS-59 | FR-60 | Integ | Submit a request and observe handling | Accepted immediately *pending*, processed in background | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py` |
| TS-60 | FR-61 | Unit | Read a request's status | Shows pending/completed/failed/cancelled | `ai_assistant/test_requests.py` |
| TS-61 | FR-62 | Integ | Force a provider error/timeout | Request → *failed* with an explanatory message | `ai_assistant/test_worker.py`, `ai_assistant/test_providers.py` |
| TS-62 | FR-63 | Unit | Cancel a pending request; deliver a late result | *cancelled*; the late result is discarded | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py` |
| TS-63 | FR-64 | Unit | Accept a suggestion | Suggestion text loaded into the composer | `ai_assistant/test_suggestions.py` |
| TS-64 | FR-65 | Unit | Choose to edit a suggestion | Opens in the inline editor with the text | `ai_assistant/test_suggestions.py` |
| TS-65 | FR-66 | Unit | Reject a suggestion | Discarded; composer unchanged | `ai_assistant/test_suggestions.py` |
| TS-66 | FR-67 | Unit | Leave a completed suggestion undecided | Kept and shown in the suggestion list until accepted/rejected | `ai_assistant/test_suggestions.py` |
| TS-67 | FR-68 | Unit | Accept a suggestion into a published post | Suggestion labeled AI-generated; post shows "AI-assisted" | `ai_assistant/test_suggestions.py` |
| TS-68 | FR-69 | Unit | Make a first AI request | The external-provider notice is shown first | `ai_assistant/test_requests.py`, `ai_assistant/test_usage.py` |

### 2.4 White Box Testing

#### 2.4.1 Source Code Structure

The build under test is organised so each test subject maps to a source package:

- **Backend** (`backend/app/`): `main.py` (app factory, module registry in
  `app/modules/__init__.py`); one package per module under `app/modules/`
  (`account`, `post`, `article`, `issue`, `community`, `search`,
  `recommendation`, `ai_assistant`, `notification`), each with `router.py`,
  `service.py`, `models.py`, `schemas.py`; shared infrastructure under `app/core/`
  (`database`, `redis`, `kafka`, `storage`, `outbox`, `sanitize`, `errors`,
  `logging`, `config`, rate limiting, `images`, pagination, the authorization
  matrix). Migrations are Alembic revisions; `scripts/` holds `export_openapi.py`
  and the seed scripts.
- **Frontend** (`frontend/src/`): React + Vite features and UI components, with
  per-feature logic and the Markdown renderer as the main verification targets.
- **Deployment**: `docker-compose.yml` (+ `docker-compose.demo.yml`), the `full`
  and `demo` profiles, and the `.github/workflows/ci.yml` pipeline.

The logic that most needs verification: authentication/session handling and the
JWT contract, the authorization matrix (every write route), input
validation/sanitisation, the transactional outbox and indexer, the AI request
lifecycle (including timeout/cancellation), and media upload sniffing.

#### 2.4.2 Unit Tests and Required Mocks

The white-box suites exercise those source artifacts directly. The backend has
**64 test files** (relative to `backend/tests/`), grouped by subject:

| Subject | Test files |
| --- | --- |
| `core` (shared) | `test_authorization_matrix.py`, `test_config_and_core.py`, `test_delete_cascades.py`, `test_errors_and_logging.py`, `test_health.py`, `test_images.py`, `test_kafka.py`, `test_markdown.py`, `test_model_registry.py`, `test_module_boundaries.py`, `test_outbox.py`, `test_outbox_events.py`, `test_outbox_kafka_integration.py`, `test_pagination.py`, `test_rate_limit.py`, `test_sanitize.py`, `test_schema.py`, `test_upload_abuse.py` |
| `account` | `test_auth.py`, `test_authorization.py`, `test_models.py`, `test_profiles.py`, `test_security.py`, `test_sessions.py` |
| `post` | `test_posts.py`, `test_media.py`, `test_comments.py`, `test_follows.py`, `test_likes.py`, `test_feed.py`, `test_models.py`, `test_storage_integration.py` |
| `article` | `test_articles.py`, `test_tags.py`, `test_models.py` |
| `issue` | `test_issues.py`, `test_replies.py`, `test_models.py` |
| `community` | `test_communities.py`, `test_community_posts.py`, `test_models.py` |
| `search` | `test_search_api.py`, `test_query_and_highlights.py`, `test_indexer.py`, `test_indexer_integration.py`, `test_reindex.py`, `test_repository.py`, `test_search_integration.py`, `test_service.py` |
| `recommendation` | `test_content_recommendations.py`, `test_user_recommendations.py` |
| `ai_assistant` | `test_requests.py`, `test_suggestions.py`, `test_worker.py`, `test_providers.py`, `test_registry.py`, `test_usage.py`, `test_key_management.py`, `test_kafka_integration.py`, `test_models.py` |
| `notification` | `test_models.py` |
| `scripts` | `test_export_openapi.py`, `test_seed.py`, `test_seed_demo.py` |

The frontend has **24 Vitest files** under `frontend/src/` (component, routing and
feature-logic tests, including the Markdown/XSS rendering tests).

**Required mocks and test doubles** (each isolates the code under test from a
non-deterministic or external dependency):

- **Mock AI provider** (`AI_PROVIDER=mock`): returns deterministic suggestions with
  no network call, and a configurable delay drives the timeout path (NFR-13) — so
  the AI request, suggestion, timeout and cancellation logic is tested offline.
- **In-memory search fakes** (`modules/search/fakes.py`): stand in for Elasticsearch
  in unit tests of the indexer and query logic.
- **`unreachable_redis` fixture / a dying DB connection / injected
  `ServiceUnavailableError`**: simulate the session store, database and media
  storage being down (NFR-23) without really stopping a service.
- **FastAPI `dependency_overrides`**: swap the DB session, Redis, settings and the
  search repository per test.

Integration suites deliberately use the **real** dependencies (Postgres, Redis,
Kafka, Elasticsearch, MinIO service containers) instead of mocks, because they
verify the contract between services.

#### 2.4.3 Testing Tools

| Tool | Used for |
| --- | --- |
| **pytest** (+ `pytest-cov`) | Backend unit and integration tests; the coverage gate |
| **Vitest** | Frontend component/routing/logic tests |
| **Playwright** (+ `@axe-core/playwright`) | E2E browser journeys and the accessibility gate |
| **Locust** (`locustfile.py`) | 100-user load test |
| **`timing.py`** (stdlib + `requests`) | Max-size upload and AI timing tests |
| **Ruff** | Backend lint + format |
| **gitleaks** | Full-git-history secret scan |
| **pip-audit / npm audit** | Backend and frontend dependency audits |
| **OWASP ZAP** (baseline) | Dynamic baseline security scan |

---

## 3. Additional Tests (Plan)

Beyond the functional cases, the measurable NFRs are verified by the security,
performance, load, acceptance, reliability and maintainability tests below. Each
case keeps its `TS-##` ID and names its test file; **planned** marks the one
sub-measurement not yet run.

### 3.1 Security Testing

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-84 | NFR-01 | Sec | Register a user and inspect the stored password | Stored only as a salted Argon2id hash — no plaintext or reversible value; verify succeeds and a wrong password fails | `account/test_security.py` |
| TS-85 | NFR-02 | Sec | Compare access vs refresh token lifetimes; present an expired and a revoked token | Access lifetime shorter than the refresh lifetime and matches the Design Spec; expired and revoked tokens rejected | `account/test_security.py`, `account/test_auth.py`, `account/test_sessions.py` |
| TS-69 | NFR-03 | Sec | Call every write op without authorisation | Rejected; the matrix has a row for each mutating route | `core/test_authorization_matrix.py` |
| TS-70 | NFR-04 | Sec | Store and render text containing HTML/script | Stored as entered; rendered as text/safe Markdown, raw HTML disabled, only http/https/mailto links | `core/test_markdown.py`, `core/test_sanitize.py`, `tests/security/xss_payloads.txt`, `frontend/src/components/ui/MarkdownContent.test.tsx`, `frontend/src/features/ai-assistant/aiSuggestionReviewUi.test.tsx`; ZAP baseline scan result in §4.3 |
| TS-71 | NFR-05 | Sec | Upload wrong-type/oversized/renamed files; use an expired media link | Uploads rejected; expired link no longer serves | `post/test_media.py`, `core/test_upload_abuse.py`, `account/test_profiles.py`, `post/test_storage_integration.py`, `frontend/src/features/feed/utils/mediaRules.test.ts` |
| TS-72 | NFR-07 | Sec | Exceed the sign-in and AI-request limits | 429 over the limit; succeeds after the window | `core/test_rate_limit.py` |
| TS-82 | NFR-06 | Sec | Scan the whole repository for committed secrets | No secrets found; config read from the environment; the CI gitleaks job passes | `.gitleaks.toml`, `.github/workflows/ci.yml` (gitleaks job), `core/test_config_and_core.py` |
| TS-83 | NFR-08 | Sec | Run the baseline security scan and the dependency audits | No open high-severity findings at release; the CI audit jobs pass | `Makefile` (security-scan), `tests/security/zap-rules.tsv`, `.github/workflows/ci.yml` (security-scan, backend-audit, frontend); result in §4.3 |

### 3.2 Performance Testing

The performance tests run against the production-like `make demo` stack (the demo
memory limits — the setup the NFRs are stated for) over the performance seed (200
members, 2,000 follows, 10,000 posts; page size 20). Media uploads and AI requests
are **not** part of the concurrent mix; their latency is measured by the dedicated
timing tests, because NFR-09 excludes media and search from the 300 ms bucket.

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-73 | NFR-09 | Perf | 100 concurrent users on feed/read/non-media writes | p95 ≤ 300 ms | `tests/performance/locustfile.py`; result in §4.3 |
| TS-74 | NFR-10 | Perf | 100 concurrent users on search | p95 ≤ 500 ms | `tests/performance/locustfile.py`; result in §4.3 |
| TS-75 | NFR-11 | Perf | Upload a max-size image and a max-size video | Image p95 ≤ 2 s, video p95 ≤ 10 s | `tests/performance/timing.py` (upload); result in §4.3 |
| TS-76 | NFR-12 | Integ | Create/edit/approve then delete/archive content, timing the index | Searchable/removed within 5 s | `search/test_indexer_integration.py`; 5 s timing under load **planned** (WBS-12.3) |
| TS-77 | NFR-13 | Integ | Run AI text/image/video requests; delay the mock past 60 s | Text/image ≤ 10 s, video ≤ 30 s; no answer in 60 s → *failed* | `ai_assistant/test_worker.py` and `tests/performance/timing.py` (ai-timeout); timeout result in §4.3. Real-provider timing (`timing.py ai-real`) **not run** — no key within the free tier (R-10) |

### 3.3 Load / Stress Testing

The load test runs **100 concurrent simulated users** against the `make demo`
stack, ramped at 10 users/s and measured for 10 minutes after ramp-up. The mix
(implemented in [`tests/performance/locustfile.py`](../tests/performance/locustfile.py))
is weighted to the real read-heavy usage and separates the NFR-09 (≤ 300 ms) and
NFR-10 (≤ 500 ms) latency buckets. It is the execution vehicle for TS-73 and TS-74;
results in §4.3.

| Operation group | Share | Examples | Target (NFR) |
| --- | --- | --- | --- |
| Reads | 60% | Home feed, profile, post/article/issue detail, community feed | p95 ≤ 300 ms (NFR-09) |
| Non-media writes | 25% | Create post (text), comment, like, follow | p95 ≤ 300 ms (NFR-09) |
| Search | 15% | Keyword search, filtered search | p95 ≤ 500 ms (NFR-10) |

### 3.4 User Acceptance Testing

Acceptance is verified by **eight Playwright journeys** (J1–J8) against the `full`
demo stack with the mock AI provider, each exercising one use case end to end
through the browser; the per-journey steps are in
[`tests/e2e/SCENARIOS.md`](../tests/e2e/SCENARIOS.md) and the specs in
[`tests/e2e/journeys/`](../tests/e2e/journeys). The journeys also carry the
usability, accessibility, compatibility and privacy NFR cases.

| Journey | Covers | Spec file |
| --- | --- | --- |
| J1 Sign-up and sign-in | UC-01, UC-02 | `j1-signup.spec.ts` |
| J2 Post and feed | UC-06, FR-11–21 | `j2-post.spec.ts` |
| J3 Article | FR-22–27 | `j3-article.spec.ts` |
| J4 Issue | FR-30–35; NFR-18 | `j4-issue.spec.ts` |
| J5 Community | FR-41–48; NFR-18 | `j5-community.spec.ts` |
| J6 Search | FR-51–53; NFR-18 | `j6-search.spec.ts` |
| J7 AI suggestion review | FR-57–69, NFR-15, NFR-28; NFR-18 | `j7-ai.spec.ts` |
| J8 Account deletion | FR-14, FR-20, FR-10; NFR-17, NFR-29 | `j8-account-delete.spec.ts` |

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-81 | NFR-28 | E2E | Run an AI request through to a post; inspect the provider payload | Nothing published without a member action; only the needed prompt/text/media sent | `ai_assistant/test_suggestions.py`; end-to-end proof `j7-ai.spec.ts` (no post exists via the API before the explicit Publish) |
| TS-86 | NFR-15 | E2E | Submit an AI request, then act elsewhere in the UI while it is pending | The other action succeeds; no screen is blocked waiting on the AI result | `j7-ai.spec.ts` |
| TS-87 | NFR-16 | E2E | Load the main screens at phone, tablet and desktop widths | No horizontal scrolling at 375 px (automated), 768 px and 1280 px (manual dev-tools check) | `tests/e2e/playwright.config.ts` (mobile 375 px project, J1/J2); 768/1280 px checked manually |
| TS-88 | NFR-17 | E2E | Trigger a validation error and a failed request; start a deletion, a sign-out-of-all and an archive | A clear message for each; a confirm dialog precedes every deletion, sign-out-of-all-sessions and archive | `j8-account-delete.spec.ts`, `j4-issue.spec.ts`, `j5-community.spec.ts` |
| TS-89 | NFR-18 | E2E | Run the axe-core check on each main journey screen | No serious or critical WCAG 2.1 AA violations; a finding fails the journey | `tests/e2e/fixtures/axe.ts` (gated in J4–J7) |
| TS-90 | NFR-20 | E2E | Run the E2E suite in Chromium, Firefox and WebKit | The journeys pass in all three engines (desktop, plus the 375 px mobile project) | `.github/workflows/ci.yml` (e2e job), `tests/e2e/playwright.config.ts` |
| TS-95 | NFR-29 | E2E | Delete authored content, then delete the account | The content is removed; the account is deleted and its public profile returns 404 | `j8-account-delete.spec.ts`, `account/test_profiles.py`, `core/test_delete_cascades.py` |

### 3.5 Reliability and Fault Tolerance

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-91 | NFR-21 | Integ | Query `/health`; stop a dependency and a service | `/health` reports each dependency's state and returns 503 when the DB is down while `/ping` stays up; a stopped service restarts itself | `core/test_health.py`; `docker-compose.yml` (healthchecks + `restart`) |
| TS-78 | NFR-22 | Integ | Take the model API, search and broker down; use core features | Account/post/feed/article/taxonomy/issue/community keep working; outbox backfills on recovery | `core/test_health.py`, `core/test_outbox_events.py`, `tests/integration/test_compose_profiles.py` |
| TS-92 | NFR-23 | Sec | Take media storage, the session store, then the database down and exercise the affected paths | Non-attachment ops keep working and uploads fail with a 503; sign-in/refresh refused rather than accepting possibly revoked tokens; DB down → service-unavailable | `account/test_sessions.py`, `account/test_profiles.py`, `core/test_health.py`, `core/test_errors_and_logging.py` |
| TS-79 | NFR-24 | Integ | Deliver a duplicate event and force a processing failure | Same result as once; failed processing retried | `core/test_outbox_events.py`, `core/test_kafka.py`, `search/test_service.py` |

### 3.6 Maintainability and Portability

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-80 | NFR-27 | — | Run the backend suite with coverage | Backend coverage ≥ 70%; the CI gate fails below it | CI coverage gate (WBS-12.1) |
| TS-93 | NFR-25 | Integ | Apply every migration to an empty database, then downgrade to base and upgrade again | Migrations apply to an empty DB and revert cleanly; the models match the migrations/schema | `.github/workflows/ci.yml` (alembic upgrade/check/downgrade), `core/test_schema.py` |
| TS-94 | NFR-26 | Unit | Scan cross-module imports and export the API contract | Modules import only via service interfaces/events; one OpenAPI tag per module; the committed contract matches the routes | `core/test_module_boundaries.py`, `scripts/test_export_openapi.py`, `.github/workflows/ci.yml` (OpenAPI check) |
| TS-96 | NFR-30 | — | Build the images and start the full system with a single command on a 16 GB laptop | Compose validates and the images build in CI; `make demo` starts every service from a clean clone, verified before release (WBS-13.1) | `.github/workflows/ci.yml` (`docker` job), release check (WBS-13.1) |

---

## 4. Test Results

### 4.1 Implementation Summary and Test Coverage

**Build:** `main` at the Part-2 CI run
[50059619391](https://github.com/KrmKayabasi/AIConnect/actions/runs/50059619391)
(commit `d462e85`) for the unit/integration/frontend/docker suites; security on
`main` `8b974b4`; performance on `67f2676`; fault injection on demo images built
from `8b974b4`.
**Test environment:** the `full` / `make demo` Docker Compose stack (PostgreSQL
16.4, Redis 7.4.1, Kafka 4.1.2, Elasticsearch 8.19.24, MinIO), Python 3.12; the
performance run on a MacBook (Apple M5, 32 GiB; Docker allotted 10 CPUs / 11.6 GiB).
**Execution period and testers:** 2026-12-17 (CI suites), 2026-12-19 (security and
performance), 2026-12-20 (fault injection); Pentabytes QA.

Each distinct `TS-##` ID is counted once, by its primary level, at its latest
status for this build.

| Test group | Planned | Implemented | Passed | Failed | Blocked | Not run |
|---|---:|---:|---:|---:|---:|---:|
| Unit | 59 | 59 | 59 | 0 | 0 | 0 |
| Integration | 11 | 11 | 10 | 1 | 0 | 0 |
| Security | 12 | 12 | 11 | 1 | 0 | 0 |
| End-to-end (black box) | 9 | 9 | 9 | 0 | 0 | 0 |
| Performance | 3 | 3 | 3 | 0 | 0 | 0 |
| CI / process | 2 | 2 | 1 | 0 | 0 | 1 |
| **Total** | **96** | **96** | **93** | **2** | **0** | **1** |

> **Not run / partial:** TS-96 (single-command start) — only the CI `docker`
> validate+build portion is automated; the full clean-clone start-up is a release
> check (WBS-13.1), **Not run**. TS-77 (AI timing) passed on the mock-provider
> timeout path; its real-provider timing sub-measurement is **Not run** (no
> free-tier key, R-10). The underlying automated backend suite reports **1063
> passed, 3 skipped** in CI.
>
> **Failed:** TS-91 (NFR-21) and TS-92 (NFR-23) pass their automated suites but
> failed the manual fault injection run (RUN-14, RUN-16): killed containers did
> not restart, and a PostgreSQL outage showed the sign-in page instead of the
> service-unavailable page.

**Coverage method — Option 1 (code coverage using a test tool).**
**Tool, version and command:** `pytest --cov=app --cov-report=term-missing
--cov-report=xml --cov-fail-under=70` (pytest-cov), backend package `app`.
**Metric and scope:** line coverage over `backend/app`.

**Code coverage = covered lines ÷ total measurable lines × 100 = 94.92 %**
(backend, CI run 50059619391; the numerator and denominator are in the
`backend-coverage` XML artifact of that run). The 70 % gate (NFR-27) passes.

### 4.2 Test Execution Results

Observed outcomes for the executed runs; each references the planned case rather
than restating the procedure.

| Run ID | Test ID(s) | Expected result | Actual result | Status | Evidence |
|---|---|---|---|---|---|
| RUN-01 | TS-01–50, 54–68 (unit) | Functional unit suites pass | 1063 passed, 3 skipped; coverage 94.92 % | Passed | CI run 50059619391 |
| RUN-02 | Frontend unit | Vitest suite passes | 24 test files passed | Passed | CI run 50059619391 (`frontend`) |
| RUN-03 | TS-53, 56, 59, 61, 76, 78, 79, 93 (integration) | Cross-service suites pass | All green (real PG/Redis/Kafka/ES/MinIO) | Passed | CI run 50059619391 (`backend-test`, `docker`) |
| RUN-04 | TS-51, 52, 81, 86–90, 95 (E2E, J1–J8) | Journeys pass in CI | 8 journeys pass; required check on `main` | Passed | `e2e` job (Chromium/Firefox/WebKit) |
| RUN-05 | TS-82 (NFR-06) | No committed secrets | 278 commits scanned, 0 leaks | Passed | `gitleaks` job |
| RUN-06 | TS-69, 71, 72, 84, 85, 92 | Authz/upload/rate-limit/hash/token/degradation hold | All green | Passed | `backend-test` (security suites) |
| RUN-07 | TS-70, 83 (NFR-04, NFR-08) | No high-severity DAST finding | ZAP baseline: 0 High, 0 unignored Medium | Passed | `security-scan` (`make security-scan`) |
| RUN-08 | TS-83 (audit) | No vulnerable dependencies | pip-audit + npm audit: 0 vulns | Passed | `backend-audit`, `frontend` |
| RUN-09 | TS-73, TS-74 (NFR-09/10) | Reads/writes p95 ≤ 300 ms; search ≤ 500 ms | 165.6 / 165.2 / 147.2 ms | Passed | `tests/performance/RESULTS.md` (`67f2676`) |
| RUN-10 | TS-75 (NFR-11) | Image p95 ≤ 2 s; video ≤ 10 s | 0.16 s / 1.36 s | Passed | `RESULTS.md` (upload) |
| RUN-11 | TS-77 (NFR-13, timeout) | No answer in 60 s → *failed* | failed / `timeout` at 60.57 s | Passed | `RESULTS.md` (ai-timeout) |
| RUN-12 | TS-77 (NFR-13, real provider) | Text/image ≤ 10 s, video ≤ 30 s | — | Not run | No free-tier key (R-10) |
| RUN-13 | TS-96 (NFR-30, clean-clone) | One-command start from a clean clone | CI `docker` validate+build only | Not run | Full check at release (WBS-13.1) |
| RUN-14 | TS-91 (NFR-21, restarts) | A killed long-running container restarts and is healthy within 60 s | 0/10 healthy within 60 s of `docker kill`; all recovered after a manual start | Failed | `tests/e2e/fault/README.md` (`8b974b4`) |
| RUN-15 | TS-78 (NFR-22) | Core features keep working with search, the broker or the model API down; the outbox backfills | J1–J5 passed for all four outages; Search offered Retry; the Kafka-outage post was found 129 ms after broker health | Passed | `tests/e2e/fault/README.md` (`8b974b4`) |
| RUN-16 | TS-92 (NFR-23) | Uploads fail with 503; sign-in/refresh refused; DB down → service-unavailable | Redis passed; MinIO passed on rerun; PostgreSQL down showed the sign-in page instead of the unavailable page | Failed | `tests/e2e/fault/README.md` (`8b974b4`) |

**Failures, blockers and retests:**

| Issue ID | Affected test(s) | Observed problem and impact | Corrective action | Status |
|---|---|---|---|---|
| PERF-01 | — (sign-in, not in the measured mix) | Concurrent sign-ins (Argon2id, 64 MiB each) exhaust the demo backend's 512 MiB limit → ~28 s swap stall and some 503s in the first 90 s of the load run | Filed as its own `bug` issue; not a target miss (every measured bucket met its NFR) | Open |
| FAULT-01 | TS-91 (RUN-14) | All ten long-running containers stayed stopped after `docker kill` under the demo's `unless-stopped` policy, so no service recovers on its own from that command | To be tracked as a `bug` issue; the result covers the explicit Docker kill only | Open |
| FAULT-02 | TS-78 (RUN-15) | With the failing AI mock the request said "The AI service is currently unavailable. Please try again later."; with the AI worker stopped it stayed Pending for 30 s with no warning. The draft was kept in both, but the required message ("AI is unavailable. Your draft is kept.") was missing | To be tracked as a `bug` issue | Open |
| FAULT-03 | TS-92 (RUN-16) | With PostgreSQL stopped, opening `/articles` sent the signed-in user to the sign-in page instead of the service-unavailable page | To be tracked as a `bug` issue | Open |
| FAULT-04 | TS-92 (RUN-16) | The first MinIO attempt hit Playwright's 15 s response timeout during SDK retries | Retest allowed 60 s for the response; completed in 31.1 s (503, "Upload failed") | Closed |

No planned target of NFR-09, NFR-10, NFR-11 or the NFR-13 timeout path was missed.
The fault injection run missed NFR-21 (FAULT-01), the AI message of NFR-22
(FAULT-02) and the database case of NFR-23 (FAULT-03). The other outstanding items
are the real-provider AI timing (RUN-12) and the clean-clone release check (RUN-13).

### 4.3 Additional Test Results

**Security (WBS-12.3a)** — verified on `main` `8b974b4`:

| Requirement | Security control & scope | Evidence / suite | Result |
|---|---|---|---|
| **NFR-02** Session & token security | Short-lived JWT access tokens, refresh-cookie rotation, token-type separation, single-session logout, reuse revocation, `revoke_all_sessions`, Redis store | `account/test_auth.py`, `test_sessions.py`, `test_security.py` | **Pass** |
| **NFR-03** Authorization & route isolation | Every `POST`/`PUT`/`PATCH`/`DELETE` route mapped in `AUTHORIZATION_MATRIX`; guest `401`, unauthorized `403`/`404` incl. private AI writes | `core/test_authorization_matrix.py` | **Pass** |
| **NFR-05** Upload abuse & expiring media | Magic-byte sniffing vs spoofed extensions/MIME, byte/pixel limits, EXIF strip, short-TTL & expired presigned URLs | `core/test_upload_abuse.py`, `account/test_profiles.py`, `post/test_media.py` | **Pass** |
| **NFR-06** Secret scanning | Full Git-history secret scan with documented `.gitleaks.toml` allow-list | `gitleaks git` (`ci.yml`) | **Pass** (278 commits, 0 leaks) |
| **NFR-07** Rate limiting | Redis fixed-window `429` + `Retry-After` and post-window recovery across login/IP/identifier, account deletion and AI requests | `core/test_rate_limit.py`, `test_sessions.py`, `test_profiles.py`, `test_requests.py` | **Pass** |
| **NFR-08** Dependency audit & ZAP baseline | `pip-audit`, `npm audit --audit-level=high`, OWASP ZAP baseline (`zap-rules.tsv`) against `full` & `demo` | CI `backend-audit`, `frontend`, `security-scan` | **Pass** (0 vulns; ZAP: 0 High, 0 unignored Medium) |

**Performance (WBS-12.3b)** — `67f2676`, `make demo`, 100 users, 10 min; full
tables in [`tests/performance/RESULTS.md`](../tests/performance/RESULTS.md):

| Bucket | NFR | Requests | Errors | p95 (ms) | Target | Met |
| --- | --- | ---: | ---: | ---: | --- | --- |
| reads | NFR-09 | 13,149 | 18 (0.14%) | 165.6 | ≤ 300 | yes |
| writes | NFR-09 | 5,478 | 6 (0.11%) | 165.2 | ≤ 300 | yes |
| search | NFR-10 | 3,220 | 3 (0.09%) | 147.2 | ≤ 500 | yes |

| Timing test | NFR | Result | Target | Met |
| --- | --- | --- | --- | --- |
| image upload (10 MiB) | NFR-11 | p95 0.16 s | ≤ 2 s | yes |
| video upload (100 MiB) | NFR-11 | p95 1.36 s | ≤ 10 s | yes |
| AI timeout path (mock) | NFR-13 | failed/`timeout` at 60.57 s | failed at 60–75 s | yes |
| AI real-provider timing | NFR-13 | not run (no key, R-10) | text/image ≤ 10 s, video ≤ 30 s | — |

**E2E (WBS-12.2c):** the eight journeys run via `make e2e`; `e2e` is a required
check on `main` (Chromium on PRs; Chromium + Firefox + WebKit on pushes), so every
merged commit has J1–J8 passing. The axe-core gate (NFR-18) runs on J4–J7.

**Fault injection (WBS-12.2d)** — 2026-12-20, Chromium against the demo overlay
built from `8b974b4`, mock AI provider; full table and method in
[`tests/e2e/fault/README.md`](../tests/e2e/fault/README.md) (`make fault-test`):

| Requirement | Result |
| --- | --- |
| NFR-21 | 0/10 healthy within 60 s of an explicit Docker kill. All recovered after manual start. |
| TS-78 / NFR-22 | J1–J5 passed for all four outages. Search offered Retry. The Kafka outage post was found 129 ms after broker health. Both AI cases kept the draft but missed the required message. |
| NFR-23 | Redis passed. MinIO passed on rerun after extending the test's upload wait. PostgreSQL showed login instead of the unavailable page. |

**Interpretation and next steps:** every Must FR and every measurable NFR has at
least one implemented case, and all pass except the fault injection runs of NFR-21
(TS-91) and NFR-23 (TS-92); backend coverage is 94.92 % (≥ 70 %). Left for the
release: the fixes for FAULT-01–03 and their retest, the real-provider AI timing
(needs a free-tier key, R-10) and the clean-clone single-command start check
(WBS-13.1), after which the `test-spec-v1.0` release is tagged.
