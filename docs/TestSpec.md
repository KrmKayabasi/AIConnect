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
| **Submission date** | 2026-12-28 |
| **Document version** | 1.0 (Parts 1–3 — WBS-1.5a, WBS-1.5b, WBS-1.5c) |

> Reuse requirement (`FR-##`, `NFR-##`) and use-case (`UC-##`) IDs from the
> [Requirements Specification](requirement_spec_v1.0.md) and component IDs
> (`D-##`) from the [Design Specification](design_spec_v1.0.md). Each test keeps a stable `TS-##` ID from
> planning (§2–§3) through execution (§4). The specification links to the
> requirement spec and the test folders rather than copying them.

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 1.0 (Part 1) | 2026-12-15 | Pentabytes | §1, §2, §3 | Added | Strategy, environment, cases, journeys, load profile; results empty. |
| 1.0 (Part 2) | 2026-12-17 | Pentabytes | §2.4, §3, §4.1 | Updated | Linked cases to landed test files; added TS-82/83; recorded CI results. |
| 1.0 (Part 3 — security) | 2026-12-23 | Pentabytes | §3.1, §4.3 | Added | Security results for NFR-02, 03, 05–08 on `8b974b4`. |
| 1.0 (Part 3 — E2E & perf) | 2026-12-23 | Pentabytes | §2.1, §3.2–§3.4, §4 | Updated | Eight Playwright journeys; load/timing results; CI list updated. |
| 1.0 (Part 3 — NFR coverage) | 2026-12-23 | Pentabytes | §3 | Added | Cases for the remaining measurable NFRs. |
| 1.0 (Part 3 — template) | 2026-12-23 | Pentabytes | All | Updated | Restructured onto the course template. |
| 1.0 (Part 3 — fault injection) | 2026-12-23 | Pentabytes | §4.1–§4.3 | Added | Manual fault injection for NFR-21–23 on demo `8b974b4`. |
| 1.0 (Part 3 — review fixes) | 2026-12-27 | Pentabytes | §2–§4 | Updated | PR #151: evidence → run 51661602912 (`c8ca5d0`); FR and RUN-15/TS-77 statuses; CMP IDs/counts; open defects reframed. |
| 1.0 (Part 3 — template items) | 2026-12-28 | Pentabytes | §2.3, §2.4, §4 | Updated | PR #151: UC/flow + covering-TS columns; template group summary; test-to-source map + frontend doubles; RUN-01 split. |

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

This document defines how **AI Connect** is tested: the strategy and levels, the
environment, the cases mapped to requirements and use cases, the additional
(security, performance, load, acceptance) tests, and the results. It builds on the
[Requirements Specification](requirement_spec_v1.0.md) and
[Design Specification](design_spec_v1.0.md) (WBS-1.4).

The guiding rule: **every Must functional requirement and every measurable
non-functional requirement has at least one `TS-##` case**, named with its level and
test file (§2.3, §3), with the automated levels run in CI on every change.
Notification FRs (FR-70–82) are *Could*, the *Should* FRs (FR-16, 23, 50, 56, 87,
88) are out of Must-level scope, and **NFR-14** (notification timing) and **NFR-19**
(English-only UI, by inspection) are outside the measurable-NFR set. The document
was produced in three parts (WBS-1.5a–c), per the Change Log.

---

## 2. Test Plan

### 2.1 Testing Strategy

**Selected strategy:** Incremental, bottom-up verification following the test
pyramid, gated by continuous integration.

**Rationale:** Most behaviour is module-local logic, covered cheaply by a large
unit layer; a smaller integration layer covers cross-service behaviour (messaging,
storage, search, migrations); a thin end-to-end layer exercises the main browser
journeys against the full stack. Every automated level runs in CI per pull request,
failing a regression before merge (TC-13; the 70 % coverage gate, NFR-27).

| Stage | Components or behaviours under test | Environment and test data | Entry condition | Completion criterion |
|---|---|---|---|---|
| **Unit** | Models, validation, authorization, pagination, error envelope, Markdown rendering/sanitisation, per-module service logic | `pytest` in the backend container (Postgres test DB, **mock AI provider**, real Redis, in-memory fakes); `Vitest` for the frontend | The module's code and migrations exist | All unit tests pass; backend coverage ≥ 70 % (NFR-27) |
| **Integration** | Compose contract, Kafka produce/consume, object storage, outbox→relay→index, migrations, health, graceful degradation | `pytest` with real Postgres, Redis, Kafka, Elasticsearch, MinIO containers (CI) | The stateful services are healthy | Integration suites pass; OpenAPI contract and migrations in sync |
| **System (E2E, performance, security)** | Browser journeys J1–J8 through the stack; 100-user load; the baseline security scan | Playwright against the `full`/`make demo` stack with the mock AI provider; Locust and `timing.py`; OWASP ZAP | The seeded demo stack is up | Journeys pass in all three engines; NFR latency targets met; no open high-severity finding |

**Execution order and re-test policy.** Unit, integration and E2E levels run as
parallel CI jobs on every PR and push to `main`; performance and ZAP scans run on
the demo stack by hand. Fixtures reset data per test; the whole automated suite
re-runs on every change, and a defect fix re-runs the affected suites before merge.

### 2.2 Test Subjects

The build under test is the AI Connect backend (FastAPI + SQLAlchemy, Python 3.12),
the React/Vite frontend, and the Docker Compose deployment. Each backend module
(one per functional area, NFR-26) and its design component is a test subject:

| Module | Component | Responsibility under test |
|---|---|---|
| `account` | CMP-01 (D-05) | Registration, authentication, sessions/tokens, roles/authorization, profiles, account deletion |
| `post` | CMP-02 (D-06) | Posts, media uploads, follows, likes, comments, home feed |
| `article` | CMP-03 (D-07) | Markdown articles, topics and the tag taxonomy |
| `issue` | CMP-04 (D-08) | Issues, replies, proposed/accepted solutions, status transitions |
| `community` | CMP-05 (D-09) | Community requests/approval, memberships, roles, community feeds |
| `search` | CMP-06 (D-10) | Indexing (outbox→relay→index) and query/filter endpoints (no `models.py`) |
| `recommendation` | CMP-07 (D-11) | Rule-based content and user recommendations (no `models.py`) |
| `ai_assistant` | CMP-08 (D-12) | Human-reviewed AI inference, drafting suggestions, request lifecycle |
| `notification` | CMP-09 (D-13) | Event-driven notifications *(Could; out of Must-level scope)* |
| `health` | CMP-10 | Readiness (`/health`) and liveness (`/ping`) probes (no `models.py`) |
| `saved` | — (added post-Design-Spec) | Posts, articles and issues a member saved for later |
| `app/core` | shared | Outbox, Kafka, Redis, storage, sanitisation, error envelope, rate limiting, images, pagination, the authorization matrix, health |

### 2.3 Black Box Testing

#### 2.3.1 Equivalence Partitioning

Inputs are grouped into valid and invalid equivalence classes from the validation
rules and request schemas, with boundaries where a numeric limit applies. Distinct
failure rules are separate classes; when a case isolates one invalid input, the
others stay valid.

| Input (schema) | Valid classes | Invalid classes | Boundaries | Covered by |
|---|---|---|---|---|
| **Username** (register) | 3–30 chars of `[A-Za-z0-9_]`, unique | < 3 chars; > 30 chars; illegal character; already taken | 2 / 3 / 30 / 31 chars | TS-01 |
| **Email** (register) | well-formed, ≤ 254 chars, unique (stored lower-cased) | malformed; > 254 chars; already taken | 254 / 255 chars | TS-01 |
| **Password** (register) | 8–128 chars and different from username/email | < 8; > 128; equal to the username or email | 7 / 8 / 128 / 129 chars | TS-01 |
| **Login identifier + password** | existing username/email + correct password | wrong password; unknown identifier; empty identifier | — | TS-02 |
| **Display name** (profile) | 1–50 chars after trimming | empty/whitespace-only; > 50 chars; `null` | 0 / 1 / 50 / 51 chars | TS-06 |
| **Bio** (profile) | ≤ 300 chars, or omitted/`null`-cleared | > 300 chars | 300 / 301 chars | TS-06 |
| **Interest tags** (profile) | ≤ 10 unique existing tag IDs (`[]` clears) | > 10; duplicate IDs; non-existent ID; `null` | 10 / 11 tags | TS-06 |
| **Avatar / media upload** | allowed image/video type within the size limit, magic bytes match the extension | disallowed type; over the size limit; renamed file whose magic bytes differ; expired presigned link | image/video max bytes | TS-07, TS-11, TS-71 |
| **Post** | text-only; images-only (≤ max count); video-only; text + images; images + one video | neither text nor media; more than one video; too many files; over-length text; disallowed file type/size | per the limits table | TS-11 |
| **Article** | title + Markdown body + one topic + ≥ 1 tag | any required field missing; title > 200; body > 50,000; > 5 tags | title 200 / 201; body 50,000 / 50,001; 1–5 tags | TS-21 |
| **Issue** | title + Markdown description + ≥ 1 tag | any required field missing; title > 200; body > 50,000; > 5 tags | title 200 / 201; body 50,000 / 50,001; 1–5 tags | TS-27 |
| **Community request** | unique name (3–80 chars) + description (≤ 500) | name blank; duplicate name; name < 3 or > 80; description > 500 | name 3 / 80 / 81; description 500 / 501 | TS-38, TS-41 |

#### 2.3.2 Black Box Test Cases

Functional cases for the Must requirements, each mapped to its use case and the
requirement it verifies. The **UC / flow** column names the Requirements-Spec use
case the case exercises and whether it drives the main, alternative (alt) or
exception (exc) flow; the FR-08/FR-09 authorization cases are rules checked inside
every module's use cases rather than use cases of their own. Every class above is
exercised by at least one case, with two known gaps: there is no case for an email
over 254 characters or for an empty login identifier. Backtick file paths are
relative to `backend/tests/` unless another root is given.

**Account (D-05) — UC-01–UC-05**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-01 | FR-01 | UC-01 / main+exc | Unit | Register with a unique username/e-mail and valid password | Account created (role *member*, name = username); duplicate/invalid → field error | `account/test_auth.py` |
| TS-02 | FR-02 | UC-02 / main+exc | Unit | Sign in with correct, then wrong, credentials | Correct → access + refresh token; wrong → generic error | `account/test_auth.py` |
| TS-03 | FR-03 | UC-02 / main+exc | Unit | Refresh with a valid, then a revoked/expired, token | Valid → new access token; revoked/expired → rejected | `account/test_auth.py`, `account/test_sessions.py` |
| TS-04 | FR-04 | UC-02 / main | Unit | Sign out one session; use both sessions' tokens | That session's tokens rejected; the other still works | `account/test_sessions.py` |
| TS-05 | FR-05 | UC-04 / main | Unit | Fetch a seeded user's profile | All fields with the user's posts/articles/issues, newest first, paginated | `account/test_profiles.py` |
| TS-06 | FR-06 | UC-03 / main+exc | Unit | Edit own name/bio/tags; try a non-list tag, another user, username/e-mail | Valid edits saved; non-list tag, other-user edit, username/e-mail change refused | `account/test_profiles.py` |
| TS-07 | FR-07 | UC-03 / main+exc | Unit | Upload a valid avatar, then a bad type and an oversized file | Valid image stored; disallowed type/oversize rejected | `account/test_profiles.py`, `core/test_images.py` |
| TS-08 | FR-08 | all UCs / exc | Sec | Edit/delete each content type as a non-author | 403 everywhere; a community admin's post-delete only in their community | `account/test_authorization.py`, `core/test_authorization_matrix.py` |
| TS-09 | FR-09 | admin UCs / exc | Sec | Run admin-only review/taxonomy ops as member vs admin | Member → 403, admin → success; admin lacking the community role refused FR-83–85 | `account/test_authorization.py` |
| TS-10 | FR-10 | UC-05 / main | Integ | Confirm account deletion, then probe content and sessions | Sign-in fails, sessions rejected, content gone; replies keep a `[deleted]` placeholder | `account/test_profiles.py`, `core/test_delete_cascades.py` |

**Post and feed (D-06) — UC-06–UC-10**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-11 | FR-11 | UC-06 / main+exc | Unit | Create posts: text-only, images-only, video-only, images + one video; then invalid combos | Valid posts created (≤ 4 attachments, ≤ 1 video); neither text nor media, > 1 video, too many files, over-length rejected | `post/test_posts.py`, `post/test_media.py` |
| TS-12 | FR-12 | UC-10 / main | Unit | View a seeded post | Author, time, attachments, like count, AI-assisted label, comment thread | `post/test_posts.py` |
| TS-13 | FR-13 | UC-07 / main | Unit | Author edits own post text | New text with an "edited" marker | `post/test_posts.py` |
| TS-14 | FR-14 | UC-07 / main | Unit | Author deletes a post | Gone from post/feed/profile/search; attachments, likes, comments cascade | `post/test_posts.py`, `core/test_delete_cascades.py` |
| TS-15 | FR-15 | UC-08 / main+exc | Unit | Follow/unfollow; try self-follow and a duplicate follow | Relations/counts correct; duplicate follow idempotent (201 then 200, counts unchanged — a deviation from FR-15's "rejected"); self-follow → 422 | `post/test_follows.py` |
| TS-16 | FR-17 | UC-09 / main | Unit | Like then unlike a post; like twice | Count ±1 each way; repeated like no effect | `post/test_likes.py` |
| TS-17 | FR-18 | UC-09 / main | Unit | Comment on a post and reply to a comment | Threaded (nested) comment formed | `post/test_comments.py` |
| TS-18 | FR-19 | UC-09 / main | Unit | Author edits own comment | Edited text shown | `post/test_comments.py` |
| TS-19 | FR-20 | UC-09 / main+alt | Unit | Delete a leaf comment, then one with replies | Leaf removed; one with replies → `[deleted]` placeholder | `post/test_comments.py` |
| TS-20 | FR-21 | UC-10 / main | Unit | Fetch the home feed | Own + followed users' posts and joined approved communities' posts, newest first, paginated; non-joined communities excluded | `post/test_feed.py` |

**Article (D-07) — UC-11–UC-14**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-21 | FR-22 | UC-11 / main+exc | Unit | Publish an article (title, body, one topic, ≥1 tag); omit a field | Published when complete; missing field rejected | `article/test_articles.py` |
| TS-22 | FR-24 | UC-12 / main | Unit | Author edits title/body/topic/tags | Edits saved | `article/test_articles.py` |
| TS-23 | FR-25 | UC-12 / main | Unit | Author deletes an article | No longer returned | `article/test_articles.py` |
| TS-24 | FR-26 | UC-13 / main | Unit | View an article | Formatted text with author, time, topic, tags | `article/test_articles.py` |
| TS-25 | FR-27 | UC-13 / main+alt | Unit | List articles; filter by topic and tag | Newest first, paginated, filtered | `article/test_articles.py` |
| TS-26 | FR-28, FR-29 | UC-14 / main+exc | Unit | Admin creates/renames/deletes topics and tags | Unique names enforced; delete only when unused | `article/test_tags.py` |

**Issue (D-08) — UC-15–UC-19**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-27 | FR-30 | UC-15 / main | Unit | Open an issue (title, Markdown description with an uploaded image, ≥1 tag) | Created with status *open*; the uploaded image is embedded in the description | `issue/test_issues.py`, `issue/test_issue_images.py` |
| TS-28 | FR-31 | UC-16 / main | Unit | View an issue | Description, status, tags, replies, solutions, accepted solution | `issue/test_issues.py` |
| TS-29 | FR-32 | UC-17 / main | Unit | Reply to an open issue and to a reply | Threaded reply list formed | `issue/test_replies.py` |
| TS-30 | FR-33 | UC-17 / main | Unit | Submit a proposed solution | Shown separately from replies | `issue/test_issues.py` |
| TS-31 | FR-34 | UC-19 / main+exc | Unit | Accept a solution, then another; try on a closed issue | Acceptance moves; second replaces first; closed → 409 | `issue/test_issues.py` |
| TS-32 | FR-35 | UC-19 / main | Unit | Author closes then reopens an issue | Status transitions, with or without an accepted solution | `issue/test_issues.py` |
| TS-33 | FR-36 | UC-18 / main | Unit | Author edits own issue/reply/solution while open | Edits saved while open | `issue/test_issues.py`, `issue/test_replies.py` |
| TS-34 | FR-37 | UC-18 / main | Unit | Author deletes an issue | Replies and solutions cascade | `issue/test_issues.py` |
| TS-35 | FR-38 | UC-18 / main+alt | Unit | Delete a leaf reply, then one with replies | Leaf removed; one with replies → `[deleted]` placeholder | `issue/test_replies.py` |
| TS-36 | FR-39 | UC-18 / main | Unit | Delete an accepted proposed solution | Removed; issue left with no accepted solution | `issue/test_issues.py` |
| TS-37 | FR-40 | UC-16 / main+alt | Unit | List issues; filter by tag and status | Newest first, paginated, filtered by tag and open/closed | `issue/test_issues.py` |

**Community (D-09) — UC-20–UC-24, UC-31**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-38 | FR-41 | UC-20 / main+exc | Unit | Submit a community request | Stored *pending*; name unique among pending/approved | `community/test_communities.py` |
| TS-39 | FR-42 | UC-20 / alt | Unit | View own requests | Status shown, plus the reason for rejected ones | `community/test_communities.py` |
| TS-40 | FR-43 | UC-21 / main | Unit | Admin lists pending (oldest first) and approves one | Approved; requester becomes first member and community admin | `community/test_communities.py` |
| TS-41 | FR-44 | UC-21 / exc | Unit | Admin rejects a request with a reason | *rejected* with the reason; reason required | `community/test_communities.py` |
| TS-42 | FR-45 | UC-22 / main | Unit | Open the community directory | Approved communities with member counts, paginated | `community/test_communities.py` |
| TS-43 | FR-46 | UC-23 / main | Unit | Open an approved community page | Details plus its feed, newest first | `community/test_communities.py`, `community/test_community_posts.py` |
| TS-44 | FR-47 | UC-22 / main | Unit | Join then leave an approved community | Join grants the *member* role; leave works | `community/test_communities.py` |
| TS-45 | FR-48 | UC-23 / main+exc | Unit | Post in a community as member vs non-member | Only members post (FR-11 rules); a member's joined-community posts appear in their home feed | `community/test_community_posts.py` |
| TS-46 | FR-49 | UC-24 / main | Unit | Edit name/description as community admin and platform admin | Both permitted | `community/test_communities.py` |
| TS-47 | FR-83 | UC-31 / main | Unit | Community admin promotes a member in their own community | Works only in that community | `community/test_communities.py` |
| TS-48 | FR-84 | UC-31 / main | Unit | List a community's members | Paginated with roles; admin can manage | `community/test_communities.py` |
| TS-49 | FR-85 | UC-24 / exc | Sec | Community admin deletes a post in their own community | Post deleted with attachments/likes/comments | `community/test_community_posts.py`, `account/test_authorization.py` |
| TS-50 | FR-86 | UC-31 / exc | Unit | Try to leave/demote/delete the last community admin | Refused (409); every approved community keeps ≥1 admin | `community/test_communities.py` |

**Search (D-10) — UC-25**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-51 | FR-51 | UC-25 / main | E2E | Keyword search across posts, articles, issues, communities, users | Paginated results across all types | `search/test_search_api.py`, `search/test_query_and_highlights.py`; E2E journey `j6-search.spec.ts` |
| TS-52 | FR-52 | UC-25 / alt | E2E | Filter results by type, and by tag for articles/issues | Filters applied correctly | `search/test_search_api.py`; E2E journey `j6-search.spec.ts` |
| TS-53 | FR-53 | UC-25 / supporting | Integ | Create/edit/delete/archive content, then query | Index adds/updates/removes to match | `core/test_outbox_events.py`, `search/test_indexer.py`, `search/test_indexer_integration.py` |

**Recommendation (D-11) — UC-26**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-54 | FR-54 | UC-26 / main | Unit | Request "Suggested for you" | Articles/issues sharing the member's tags, not authored by them | `recommendation/test_content_recommendations.py` |
| TS-55 | FR-55 | UC-26 / main | Unit | Request "Who to follow" | Users sharing ≥1 interest tag with the member | `recommendation/test_user_recommendations.py` |

**AI assistant (D-12) — UC-27–UC-29**

| Case | Req. | UC / flow | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TS-56 | FR-57 | UC-27 / main | Integ | Submit a prompt with media | Prompt + media sent to the provider, output stored | `ai_assistant/test_requests.py`, `ai_assistant/test_providers.py` |
| TS-57 | FR-58 | UC-28 / main | Unit | Request a post draft | Draft stored as an AI suggestion | `ai_assistant/test_suggestions.py` |
| TS-58 | FR-59 | UC-28 / main | Unit | Request an edit of composer/post text | Edited version generated as a suggestion | `ai_assistant/test_suggestions.py` |
| TS-59 | FR-60 | UC-27 / main | Integ | Submit a request and observe handling | Accepted immediately *pending*, processed in background | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py` |
| TS-60 | FR-61 | UC-27 / main | Unit | Read a request's status | Shows pending/completed/failed/cancelled | `ai_assistant/test_requests.py` |
| TS-61 | FR-62 | UC-28 / exc | Integ | Force a provider error/timeout | Request → *failed* with an explanatory message | `ai_assistant/test_worker.py`, `ai_assistant/test_providers.py` |
| TS-62 | FR-63 | UC-28 / alt | Unit | Cancel a pending request; deliver a late result | *cancelled*; the late result is discarded | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py` |
| TS-63 | FR-64 | UC-29 / main | Unit | Accept a suggestion | Text loaded into the composer | `ai_assistant/test_suggestions.py` |
| TS-64 | FR-65 | UC-29 / alt | Unit | Choose to edit a suggestion | Opens in the inline editor with the text | `ai_assistant/test_suggestions.py` |
| TS-65 | FR-66 | UC-29 / alt | Unit | Reject a suggestion | Discarded; composer unchanged | `ai_assistant/test_suggestions.py` |
| TS-66 | FR-67 | UC-29 / alt | Unit | Leave a completed suggestion undecided | Kept in the suggestion list until accepted/rejected | `ai_assistant/test_suggestions.py` |
| TS-67 | FR-68 | UC-29 / main | Unit | Accept a suggestion into a published post | Suggestion labeled AI-generated; post shows "AI-assisted" | `ai_assistant/test_suggestions.py` |
| TS-68 | FR-69 | UC-27 / main | Unit | Make a first AI request | The external-provider notice is shown first | `ai_assistant/test_requests.py`, `ai_assistant/test_usage.py` |

The composer, diff, inline-editor and notice behaviour of TS-58, 60, 61 and 63–68
is also covered by the frontend suites `frontend/src/features/ai-assistant/aiAssistant.test.tsx`
and `aiSuggestionReviewUi.test.tsx`.

### 2.4 White Box Testing

#### 2.4.1 Source Code Structure

The build under test is organised so each test subject maps to a source package:

- **Backend** (`backend/app/`): `main.py` (app factory, module registry in
  `app/modules/__init__.py`); one package per module under `app/modules/` (the
  eleven of §2.2), each with `router.py`, `service.py`, `schemas.py` and, except
  `search`, `recommendation` and `health`, a `models.py`; shared
  infrastructure under `app/core/` (database, Redis, Kafka, storage, outbox,
  sanitisation, errors, logging, config, rate limiting, images, pagination, the
  authorization matrix). Migrations are Alembic revisions; `scripts/` holds
  `export_openapi.py`, `convert_images.py`, `ai_usage_report.py`,
  `search_latency.py`, `search_query_latency.py` and the seed scripts.
- **Frontend** (`frontend/src/`): React + Vite features and UI components;
  per-feature logic and the Markdown renderer are the main targets.
- **Deployment**: `docker-compose.yml` (+ `.demo.yml`), the `full` and `demo`
  profiles, and `.github/workflows/ci.yml`.

#### 2.4.2 Unit Tests and Required Mocks

The white-box suites exercise those artifacts directly. The backend has **68 test
files** (under `backend/tests/`), grouped by subject:

| Subject | Test files |
| --- | --- |
| `core` (shared) | `test_authorization_matrix.py`, `test_config_and_core.py`, `test_delete_cascades.py`, `test_errors_and_logging.py`, `test_health.py`, `test_images.py`, `test_kafka.py`, `test_markdown.py`, `test_model_registry.py`, `test_module_boundaries.py`, `test_outbox.py`, `test_outbox_events.py`, `test_outbox_kafka_integration.py`, `test_pagination.py`, `test_rate_limit.py`, `test_sanitize.py`, `test_schema.py`, `test_upload_abuse.py` |
| `account` | `test_auth.py`, `test_authorization.py`, `test_models.py`, `test_profiles.py`, `test_security.py`, `test_sessions.py` |
| `post` | `test_posts.py`, `test_media.py`, `test_comments.py`, `test_follows.py`, `test_likes.py`, `test_feed.py`, `test_models.py`, `test_storage_integration.py` |
| `article` | `test_articles.py`, `test_tags.py`, `test_article_images.py`, `test_models.py` |
| `issue` | `test_issues.py`, `test_replies.py`, `test_issue_images.py`, `test_models.py` |
| `community` | `test_communities.py`, `test_community_posts.py`, `test_community_covers.py`, `test_models.py` |
| `search` | `test_search_api.py`, `test_query_and_highlights.py`, `test_indexer.py`, `test_indexer_integration.py`, `test_reindex.py`, `test_repository.py`, `test_search_integration.py`, `test_service.py` |
| `recommendation` | `test_content_recommendations.py`, `test_user_recommendations.py` |
| `ai_assistant` | `test_requests.py`, `test_suggestions.py`, `test_worker.py`, `test_providers.py`, `test_registry.py`, `test_usage.py`, `test_key_management.py`, `test_kafka_integration.py`, `test_models.py` |
| `notification` | `test_models.py` |
| `saved` | `test_saved.py` |
| `scripts` | `test_export_openapi.py`, `test_seed.py`, `test_seed_demo.py` |

**Test-to-source mapping:** each `backend/tests/<module>/` suite targets the
matching source package `backend/app/modules/<module>/` (`router.py`, `service.py`,
`schemas.py` and, where present, `models.py`); the `core` suites target `app/core/`
(outbox, Kafka, Redis, storage, sanitisation, errors, rate limiting, images,
pagination, the authorization matrix) and the `scripts` suites the
`backend/scripts/` utilities.

The frontend has **34 Vitest files** under `frontend/src/` (component, routing and
feature-logic tests, including the Markdown/XSS rendering tests).

**Required mocks and test doubles** (each isolates the code under test from a
non-deterministic or external dependency):

- **Mock AI provider** (`AI_PROVIDER=mock`): deterministic suggestions, no network
  call; a configurable delay drives the timeout path (NFR-13), testing the AI
  request/suggestion/timeout/cancellation logic offline.
- **In-memory search fakes** (`modules/search/fakes.py`): stand in for Elasticsearch
  in indexer/query unit tests.
- **`unreachable_redis` / a dying DB connection / injected
  `ServiceUnavailableError`**: simulate the session store, database and media
  storage down (NFR-23) without stopping a service.
- **FastAPI `dependency_overrides`**: swap the DB session, Redis, settings and
  search repository per test.
- **Frontend doubles** (`frontend/src/test/setup.ts`): `vi.stubGlobal('fetch', …)`
  installs a default `fetch` stub per test (200 for `/health`, 401 otherwise);
  individual tests override responses with `vi.fn`, and `vi.mock` replaces modules
  (router, API client, child components). `@testing-library/react` renders and
  cleans up each test — no live network or MSW.

Integration suites use the **real** dependencies (Postgres, Redis, Kafka,
Elasticsearch, MinIO containers) instead of mocks, to verify the contracts between
services.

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

The measurable NFRs are verified by the security, performance, load, acceptance,
reliability and maintainability tests below; each keeps its `TS-##` ID and test file.

### 3.1 Security Testing

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-84 | NFR-01 | Sec | Register a user and inspect the stored password | Salted Argon2id hash only (no plaintext/reversible); verify succeeds, wrong password fails | `account/test_security.py` |
| TS-85 | NFR-02 | Sec | Compare access vs refresh token lifetimes; present an expired and a revoked token | Access lifetime < refresh and matches the Design Spec; expired/revoked rejected | `account/test_security.py`, `account/test_auth.py`, `account/test_sessions.py` |
| TS-69 | NFR-03 | Sec | Call every write op without authorisation | Rejected; the matrix has a row for each mutating route | `core/test_authorization_matrix.py` |
| TS-70 | NFR-04 | Sec | Store and render text containing HTML/script | Stored as entered; rendered as text/safe Markdown, raw HTML disabled, only http/https/mailto links | `core/test_markdown.py`, `core/test_sanitize.py`, `tests/security/xss_payloads.txt`, `frontend/src/components/ui/MarkdownContent.test.tsx`, `frontend/src/features/ai-assistant/aiSuggestionReviewUi.test.tsx`; ZAP baseline scan result in §4.3 |
| TS-71 | NFR-05 | Sec | Upload wrong-type/oversized/renamed files; use an expired media link | Uploads rejected; expired link no longer serves | `post/test_media.py`, `core/test_upload_abuse.py`, `account/test_profiles.py`, `post/test_storage_integration.py`, `frontend/src/features/feed/utils/mediaRules.test.ts` |
| TS-72 | NFR-07 | Sec | Exceed the sign-in and AI-request limits | 429 over the limit; succeeds after the window | `core/test_rate_limit.py` |
| TS-82 | NFR-06 | Sec | Scan the whole repository for committed secrets | No secrets; config from the environment; the CI gitleaks job passes | `.gitleaks.toml`, `.github/workflows/ci.yml` (gitleaks job), `core/test_config_and_core.py` |
| TS-83 | NFR-08 | Sec | Run the baseline security scan and the dependency audits | No open high-severity findings at release; the CI audit jobs pass | `Makefile` (security-scan), `tests/security/zap-rules.tsv`, `.github/workflows/ci.yml` (security-scan, backend-audit, frontend); result in §4.3 |

### 3.2 Performance Testing

The performance tests run against `make demo` over the performance seed (200
members, 2,000 follows, 10,000 posts; page size 20). Media uploads and AI requests
are **not** in the concurrent mix; their latency is measured by the timing tests
(NFR-09 excludes media and search from the 300 ms bucket).

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-73 | NFR-09 | Perf | 100 concurrent users on feed/read/non-media writes | p95 ≤ 300 ms | `tests/performance/locustfile.py`; result in §4.3 |
| TS-74 | NFR-10 | Perf | 100 concurrent users on search | p95 ≤ 500 ms | `tests/performance/locustfile.py`; result in §4.3 |
| TS-75 | NFR-11 | Perf | Upload a max-size image and a max-size video | Image p95 ≤ 2 s, video p95 ≤ 10 s | `tests/performance/timing.py` (upload); result in §4.3 |
| TS-76 | NFR-12 | Integ | Create/edit/approve then delete/archive content, timing the index | Searchable/removed within 5 s | `search/test_indexer_integration.py`; index timing measured in PR #148 (p95 ≤ 1.35 s, not under load), result RUN-17 |
| TS-77 | NFR-13 | Integ | Run AI text/image/video requests; delay the mock past 60 s | Text/image ≤ 10 s, video ≤ 30 s; no answer in 60 s → *failed* | `ai_assistant/test_worker.py` and `tests/performance/timing.py` (ai-timeout); timeout result in §4.3; real-provider timing **not run** (no free-tier key, R-10) |

### 3.3 Load / Stress Testing

The load test runs **100 concurrent users** against the `make demo` stack, ramped
at 10 users/s and measured for 10 minutes after ramp-up. The read-weighted mix
([`locustfile.py`](../tests/performance/locustfile.py)) separates the NFR-09
(≤ 300 ms) and NFR-10 (≤ 500 ms) buckets; it drives TS-73/TS-74 (results in §4.3).

| Operation group | Share | Examples | Target (NFR) |
| --- | --- | --- | --- |
| Reads | 60% | Home feed, profile, post/article/issue detail, community feed | p95 ≤ 300 ms (NFR-09) |
| Non-media writes | 25% | Create post (text), comment, like, follow | p95 ≤ 300 ms (NFR-09) |
| Search | 15% | Keyword search, filtered search | p95 ≤ 500 ms (NFR-10) |

### 3.4 User Acceptance Testing

Acceptance is verified by **eight Playwright journeys** (J1–J8) against the `full`
demo stack with the mock AI provider, each exercising one use case end to end
(steps in [`SCENARIOS.md`](../tests/e2e/SCENARIOS.md), specs in
[`journeys/`](../tests/e2e/journeys)); they also carry the usability, accessibility,
compatibility and privacy NFR cases.

| Journey | Covers | Spec file |
| --- | --- | --- |
| J1 Sign-up and sign-in | UC-01, UC-02 | `j1-signup.spec.ts` |
| J2 Post and feed | UC-06; FR-11, 12, 15, 17, 18, 21 | `j2-post.spec.ts` |
| J3 Article | FR-22, 26, 27 | `j3-article.spec.ts` |
| J4 Issue | FR-30–35; NFR-18 | `j4-issue.spec.ts` |
| J5 Community | FR-41–43, 45–48; NFR-18 | `j5-community.spec.ts` |
| J6 Search | FR-51, 52; NFR-18 | `j6-search.spec.ts` |
| J7 AI suggestion review | FR-58–61, 64, 66, 68, 69, NFR-15, NFR-28; NFR-18 | `j7-ai.spec.ts` |
| J8 Account deletion | FR-14, FR-20, FR-10; NFR-17, NFR-29 | `j8-account-delete.spec.ts` |

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-81 | NFR-28 | E2E | Run an AI request through to a post; inspect the provider payload | Nothing published without a member action; only the needed prompt/text/media sent | `ai_assistant/test_suggestions.py`; end-to-end proof `j7-ai.spec.ts` (no post exists via the API before the explicit Publish) |
| TS-86 | NFR-15 | E2E | Submit an AI request, then act elsewhere in the UI while it is pending | The other action succeeds; no screen is blocked waiting on the AI result | `j7-ai.spec.ts` |
| TS-87 | NFR-16 | E2E | Load the main screens at phone, tablet and desktop widths | No horizontal scrolling at 375 px (automated), 768 px and 1280 px (manual dev-tools check) | `tests/e2e/playwright.config.ts` (mobile 375 px project, J1/J2); 768/1280 px checked manually |
| TS-88 | NFR-17 | E2E | Trigger a validation error and a failed request; start an account deletion | A clear message for each; a confirm dialog precedes the account deletion | `j8-account-delete.spec.ts`, `account/test_profiles.py`. *Gap:* the sign-out-of-all-sessions confirmation and the community-archive confirm dialog are not covered by an automated test |
| TS-89 | NFR-18 | E2E | Run the axe-core check on each main journey screen | No serious or critical WCAG 2.1 AA violations; a finding fails the journey | `tests/e2e/fixtures/axe.ts` (gated in J4–J7) |
| TS-90 | NFR-20 | E2E | Run the E2E suite in Chromium, Firefox and WebKit | The journeys pass in all three engines (desktop, plus the 375 px mobile project) | `.github/workflows/ci.yml` (e2e job), `tests/e2e/playwright.config.ts` |
| TS-95 | NFR-29 | E2E | Delete authored content, then delete the account | The content is removed; the account is deleted and its public profile returns 404 | `j8-account-delete.spec.ts`, `account/test_profiles.py`, `core/test_delete_cascades.py` |

### 3.5 Reliability and Fault Tolerance

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-91 | NFR-21 | Integ | Query `/health`; stop a dependency and a service | `/health` reports each dependency's state and returns 503 when the DB is down while `/ping` stays up; a stopped service restarts itself | `core/test_health.py`; `docker-compose.yml` (healthchecks + `restart`) |
| TS-78 | NFR-22 | Integ | Take the model API, search and broker down; use core features | Account/post/feed/article/taxonomy/issue/community keep working; outbox backfills on recovery | `core/test_health.py`, `core/test_outbox_events.py`, `tests/integration/test_compose_profiles.py` |
| TS-92 | NFR-23 | Sec | Take media storage, the session store, then the database down and exercise the affected paths | Non-attachment ops keep working, uploads fail with 503; sign-in/refresh refused (not possibly-revoked tokens); DB down → service-unavailable | `account/test_sessions.py`, `account/test_profiles.py`, `core/test_health.py`, `core/test_errors_and_logging.py` |
| TS-79 | NFR-24 | Integ | Deliver a duplicate event and force a processing failure | Same result as once; failed processing retried | `core/test_outbox_events.py`, `core/test_kafka.py`, `search/test_service.py` |

### 3.6 Maintainability and Portability

| Case | Req. | Level | Steps | Expected | Test file |
| --- | --- | --- | --- | --- | --- |
| TS-80 | NFR-27 | — | Run the backend suite with coverage | Backend coverage ≥ 70%; the CI gate fails below it | CI coverage gate (WBS-12.1) |
| TS-93 | NFR-25 | Integ | Apply every migration to an empty database, then downgrade to base and upgrade again | Migrations apply to an empty DB and revert cleanly; the models match the migrations/schema | `.github/workflows/ci.yml` (alembic upgrade/check/downgrade), `core/test_schema.py` |
| TS-94 | NFR-26 | Unit | Scan cross-module imports and export the API contract | Modules import only via service interfaces/events; one OpenAPI tag per module; the committed contract matches the routes | `core/test_module_boundaries.py`, `scripts/test_export_openapi.py`, `.github/workflows/ci.yml` (OpenAPI check) |
| TS-96 | NFR-30 | — | Build the images and start the full system with a single command on a 16 GB laptop | Compose validates and images build in CI; `make demo` starts every service from a clean clone (verified before release, WBS-13.1) | `.github/workflows/ci.yml` (`docker` job), release check (WBS-13.1) |

---

## 4. Test Results

### 4.1 Implementation Summary and Test Coverage

**Build:** `main` at green CI run
[51661602912](https://github.com/KrmKayabasi/AIConnect/actions/runs/51661602912)
(`c8ca5d0`) for unit/integration/frontend/docker/e2e; ZAP baseline on `8b974b4`
(ZAP does not run on push); performance on `67f2676`; fault injection on demo
images from `8b974b4`.
**Test environment:** the `full` / `make demo` Compose stack (PostgreSQL 16.4,
Redis 7.4.1, Kafka 4.1.2, Elasticsearch 8.19.24, MinIO), Python 3.12; performance
on a MacBook (Apple M5, 32 GiB; Docker 10 CPUs / 11.6 GiB).
**Testers:** CI suites run automatically on each push; security (Oğuzhan Gündoğdu)
and performance (Kerem Kayabaş) on 2026-12-19; fault injection (Alperen Kara) on
2026-12-20.

Each `TS-##` ID is counted once, grouped by the specification section that defines
it — black-box functional cases (§2.3.2) and additional cases (§3) — at its latest
status for this build.

| Test group | Planned | Implemented | Passed | Failed | Blocked | Not run |
|---|---:|---:|---:|---:|---:|---:|
| Black-box functional (§2.3.2) | 68 | 68 | 68 | 0 | 0 | 0 |
| Additional — security (§3.1) | 8 | 8 | 8 | 0 | 0 | 0 |
| Additional — performance (§3.2) | 5 | 5 | 4 | 0 | 0 | 1 |
| Additional — acceptance / E2E (§3.4) | 7 | 7 | 7 | 0 | 0 | 0 |
| Additional — reliability (§3.5) | 4 | 4 | 1 | 3 | 0 | 0 |
| Additional — maintainability (§3.6) | 4 | 4 | 3 | 0 | 0 | 1 |
| **Total** | **96** | **96** | **91** | **3** | **0** | **2** |

By level, the 68 black-box cases are 58 unit, 5 integration, 2 end-to-end and 3
authorization/security checks; the additional cases add the security, performance,
acceptance, reliability and maintainability levels. The white-box layer that
implements them is the **1125 backend pytest tests** (unit + integration) and
**456 frontend Vitest tests** (§2.4.2; §4.2 RUN-01/RUN-02).

> **Not run / partial:** TS-96 (single-command start) — only the CI `docker`
> validate+build portion is automated; the clean-clone start-up is a release check
> (WBS-13.1), **Not run**. TS-77 (AI timing) — only the mock 60 s timeout path was
> exercised; the response times with a real provider were not measured (no
> free-tier key, R-10), so the case is counted **Not run**. The automated backend
> suite reports **1125 passed, 3 skipped** in CI.
>
> **Failed:** TS-78 (NFR-22) failed the fault-injection run — both AI-outage cases
> kept the draft but missed the required message (RUN-15/FAULT-02). TS-91 (NFR-21)
> and TS-92 (NFR-23) pass their automated suites but failed the manual
> fault-injection run — details in RUN-14/RUN-16 and FAULT-01/FAULT-03 (§4.2).

**Coverage method — Option 1 (code coverage via a test tool).** `pytest 9.0.3` +
`pytest-cov 7.1.0` (`requirements-dev.txt`), run as `pytest --cov=app
--cov-report=xml --cov-fail-under=70`. Metric: line coverage over `backend/app`;
excluded (per `pyproject.toml`): `_template/*`, the Alembic migrations and
`scripts/`; the frontend is measured separately by Vitest.

**Code coverage = covered ÷ measurable lines = 7,779 ÷ 8,188 = 95.00 %** (backend,
run 51661602912 on `c8ca5d0`; per-module breakdown in that run's `backend-coverage`
XML). The 70 % gate (NFR-27) passes.

### 4.2 Test Execution Results

Observed outcomes for the executed runs; each references the planned case.

| Run ID | Test ID(s) | Expected result | Actual result | Status | Evidence |
|---|---|---|---|---|---|
| RUN-01 | TS-01–50, 54–68 (functional unit) | Functional unit suites pass | 1125 passed, 3 skipped; coverage 95.00 %; per-subject split below | Passed | CI run 51661602912 (`c8ca5d0`) |
| RUN-02 | TS-70/71 (frontend) + component units | Vitest suite passes | 34 test files, 456 tests passed | Passed | CI run 51661602912 (`frontend`) |
| RUN-03 | TS-53, 56, 59, 61, 76, 78, 79, 93 (integration) | Cross-service suites pass | All green (real PG/Redis/Kafka/ES/MinIO) | Passed | CI run 51661602912 (`backend-test`, `docker`) |
| RUN-04 | TS-51, 52, 81, 86–90, 95 (E2E, J1–J8) | Journeys pass in CI | 26 passed (8 journeys × Chromium/Firefox/WebKit + the mobile project); required check on `main` | Passed | CI run 51661602912 (`e2e`, `c8ca5d0`) |
| RUN-05 | TS-82 (NFR-06) | No committed secrets | 365 commits scanned, 0 leaks | Passed | `gitleaks` job (run 51661602912, `c8ca5d0`) |
| RUN-06 | TS-69, 71, 72, 84, 85, 92 | Authz/upload/rate-limit/hash/token/degradation hold | All green | Passed | `backend-test` security suites (`8b974b4`) |
| RUN-07 | TS-70, 83 (NFR-04, NFR-08) | No high-severity DAST finding | ZAP baseline: 0 High, 0 unignored Medium | Passed | `security-scan` (`make security-scan`, `8b974b4`) |
| RUN-08 | TS-83 (audit) | No vulnerable dependencies | pip-audit + npm audit: 0 vulns (1 documented pip-audit ignore: CVE-2026-137940, Pillow `ImageMath`, unused by the backend) | Passed | `backend-audit`, `frontend` (run 51661602912, `c8ca5d0`) |
| RUN-09 | TS-73, TS-74 (NFR-09/10) | Reads/writes p95 ≤ 300 ms; search ≤ 500 ms | 165.6 / 165.2 / 147.2 ms | Passed | `tests/performance/RESULTS.md` (`67f2676`) |
| RUN-10 | TS-75 (NFR-11) | Image p95 ≤ 2 s; video ≤ 10 s | 0.16 s / 1.36 s | Passed | `RESULTS.md` (upload, `67f2676` — predates the `b54a5c5` server-side WebP encode) |
| RUN-11 | TS-77 (NFR-13, timeout) | No answer in 60 s → *failed* | failed / `timeout` at 60.57 s | Passed | `RESULTS.md` (ai-timeout) |
| RUN-12 | TS-77 (NFR-13, real provider) | Text/image ≤ 10 s, video ≤ 30 s | — | Not run | No free-tier key (R-10) |
| RUN-13 | TS-96 (NFR-30, clean-clone) | One-command start from a clean clone | CI `docker` validate+build only | Not run | Full check at release (WBS-13.1) |
| RUN-14 | TS-91 (NFR-21, restarts) | A killed long-running container restarts and is healthy within 60 s | 0/10 healthy within 60 s of `docker kill`; all recovered after a manual start | Failed | `tests/e2e/fault/README.md` (`8b974b4`) |
| RUN-15 | TS-78 (NFR-22) | Core features keep working with search, the broker or the model API down; the outbox backfills | Core features held across all four outages and the outbox backfilled (Kafka-outage post found 129 ms after recovery); but both AI-outage cases kept the draft without the required "AI is unavailable" message | Failed | `tests/e2e/fault/README.md` (`8b974b4`) |
| RUN-16 | TS-92 (NFR-23) | Uploads fail with 503; sign-in/refresh refused; DB down → service-unavailable | Redis passed; MinIO passed on rerun; PostgreSQL down showed the sign-in page instead of the unavailable page | Failed | `tests/e2e/fault/README.md` (`8b974b4`) |
| RUN-17 | TS-76 (NFR-12, index timing) | Content searchable/removed within 5 s | p95 1344 ms (create), 1233 ms (edit), 1201 ms (delete) over 50 posts | Passed | PR #148 (not under load; predates the freeze) |

**RUN-01 per-subject split** (one CI run, 51661602912; every subject's suite green;
the 1125 total is their sum — per-subject suite counts in §2.4.2):

| Subject | Functional cases | Backend suites |
| --- | --- | --- |
| `account` | TS-01–10 | 6 files |
| `post` | TS-11–20 | 8 files |
| `article` | TS-21–26 | 4 files |
| `issue` | TS-27–37 | 4 files |
| `community` | TS-38–50 | 4 files |
| `search` | TS-53 (TS-51/52 are E2E, RUN-04) | 8 files |
| `recommendation` | TS-54–55 | 2 files |
| `ai_assistant` | TS-56–68 | 9 files |
| `core` (shared) | authz/markdown/outbox/health across cases | 18 files |
| `notification` / `saved` / `scripts` | model / saved-items / seed + OpenAPI | 1 / 1 / 3 files |

**Failures, blockers and retests:**

| Issue ID | Affected test(s) | Observed problem and impact | Corrective action | Status | Retest build / run |
|---|---|---|---|---|---|
| PERF-01 | — (sign-in, not in the measured mix) | Concurrent sign-ins (Argon2id, 64 MiB each) exhaust the demo backend's 512 MiB → ~28 s swap stall and some 503s in the load run's first 90 s | Known v1.0 limitation, not a target miss (every bucket met its NFR); a `bug` issue to be opened and linked | Open | — |
| FAULT-01 | TS-91 (RUN-14) | All ten long-running containers stayed stopped after `docker kill` under `unless-stopped`, so none self-recovers from that command | Known v1.0 open defect; covers explicit `docker kill` only — on an OOM crash the backend self-restarts (`RESULTS.md`: `oom`/`die`/`start`) | Open | — |
| FAULT-02 | TS-78 (RUN-15) | Both AI cases kept the draft but missed the required "AI is unavailable" message: the failing mock showed different copy; the stopped worker left the request Pending ~30 s with no warning | Known v1.0 open defect | Open | — |
| FAULT-03 | TS-92 (RUN-16) | With PostgreSQL stopped, opening `/articles` sent the signed-in user to the sign-in page instead of the service-unavailable page | Known v1.0 open defect | Open | — |
| FAULT-04 | TS-92 (RUN-16) | The first MinIO attempt hit Playwright's 15 s response timeout during SDK retries | Retest allowed 60 s for the response; completed in 31.1 s (503, "Upload failed") | Resolved | `8b974b4` / RUN-16 rerun |

No performance or timeout target was missed; the open items are FAULT-01–03,
RUN-12 and RUN-13.

### 4.3 Additional Test Results

**Security (WBS-12.3a)** — verified on `main` `8b974b4`; control, scope and suites
per the §3.1 cases:

- **NFR-02** session & token security (TS-85) — **Pass**
- **NFR-03** authorization matrix over every mutating route (TS-69) — **Pass**
- **NFR-05** upload abuse & expiring media (TS-71) — **Pass**
- **NFR-06** full-history secret scan (TS-82) — **Pass** (365 commits, 0 leaks)
- **NFR-07** rate limiting (TS-72) — **Pass**
- **NFR-08** dependency audit + ZAP baseline (TS-83) — **Pass** (0 vulns; 1 documented pip-audit ignore, CVE-2026-137940/Pillow; ZAP 0 High, 0 unignored Medium)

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
| content index timing (not under load) | NFR-12 | p95 ≤ 1.35 s (create/edit/delete, PR #148) | ≤ 5 s | yes (RUN-17) |
| AI timeout path (mock) | NFR-13 | failed/`timeout` at 60.57 s | failed at 60–75 s | yes |
| AI real-provider timing | NFR-13 | not run (no key, R-10) | text/image ≤ 10 s, video ≤ 30 s | — |

**E2E (WBS-12.2c):** the eight journeys run via `make e2e`; `e2e` is a required
check on `main` (Chromium on PRs; all three engines on pushes), so every merged
commit has J1–J8 passing. The axe-core gate (NFR-18) runs on J4–J7.

**Fault injection (WBS-12.2d)** — 2026-12-20, Chromium against the demo overlay
from `8b974b4` (mock AI); method and table in
[`tests/e2e/fault/README.md`](../tests/e2e/fault/README.md) (`make fault-test`).
Outcomes are RUN-14–16 and FAULT-01–04 in §4.2: core features held across all four
NFR-22 outages, while the NFR-21 restart check and the PostgreSQL NFR-23 case
failed and both AI cases kept the draft without the required message. *Evidence
limitation:* captured on `8b974b4`; on frozen `main` (`c8ca5d0`) `outages.spec.ts`
still uses pre-redesign selectors, so it was not re-run on the frozen build.

**Interpretation and next steps:** every Must FR and measurable NFR has ≥ 1
implemented case; all pass except the NFR-21 (TS-91), NFR-22 (TS-78) and NFR-23
(TS-92) fault-injection runs, kept as known v1.0 open defects (FAULT-01–03) under
the freeze. Backend coverage is 95.00 %. The real-provider AI timing (RUN-12, R-10)
and the clean-clone start check (RUN-13, WBS-13.1) remain Not run. `test-spec-v1.0`
is tagged on `docs/test-spec`.
