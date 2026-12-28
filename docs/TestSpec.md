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
| **Document version** | 1.0 (Parts 1–3 — WBS-1.5a–c) |

---

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 1.0 (Part 1) | 2026-12-15 | Pentabytes | §1–§3 | Added | Strategy, environment, equivalence partitions, functional/NFR cases, E2E journeys and load profile (WBS-1.5a). |
| 1.0 (Part 2) | 2026-12-17 | Pentabytes | §2.4, §3, §4.1 | Updated | Linked cases to implemented tests; added `TS-82`/`TS-83`; recorded initial CI results (WBS-1.5b). |
| 1.0 (Part 3 / Final) | 2026-12-28 | Pentabytes | All | Updated | Aligned to course template; added remaining NFR cases and security/load/E2E/fault results; refreshed CI evidence to run `51661602912` (`c8ca5d0`); aligned UC/flow labels, source maps and execution runs (WBS-1.5c). |

---

## 1. Introduction

This document specifies how **AI Connect** is tested: strategy, test subjects, black-box and white-box plans, additional (security, performance, load/stress and acceptance) plans, and observed results. It reuses requirement (`FR-##`, `NFR-##`) and use-case (`UC-##`) IDs from the [Requirements Specification](requirement_spec_v1.0.md) and component IDs (`CMP-##`, deliverables `D-##`) from the [Design Specification](design_spec_v1.0.md), keeping each `TS-##` ID stable from planning (§2–§3) through execution (§4).

**Guiding rule:** every Must functional requirement and measurable non-functional requirement has ≥ 1 `TS-##` case, mapped to its test file (§2.3, §3), with automated suites gated in CI. Notification FRs (`FR-70`–`82`, *Could*), *Should* FRs (`FR-16, 23, 50, 56, 87, 88`), `NFR-14` (notification timing) and `NFR-19` (English-only UI, by inspection) fall outside Must/measurable scope.

---

## 2. Test Plan

### 2.1 Testing Strategy

**Selected strategy:** Incremental, bottom-up verification following the test pyramid, gated by CI.

**Rationale:** Module-local logic is verified cheaply by unit tests; a smaller integration layer checks cross-service contracts (messaging, storage, search, migrations, Compose); a thin system layer exercises browser journeys, load, security and fault injection against the full stack. Automated stages run in CI on every PR (TC-13; 70% backend coverage gate, NFR-27).

| Stage | Components / behaviours | Environment and test data | Entry condition | Completion criterion |
|---|---|---|---|---|
| **Unit** | Models, validation, authz, pagination, errors, Markdown/XSS, module services | `pytest` in backend container (PostgreSQL test DB, **mock AI**, real Redis, search fakes); `Vitest` for frontend | Module code & migrations exist | Unit suites pass; backend coverage ≥ 70% (NFR-27) |
| **Integration** | Compose contract, Kafka, MinIO, outbox→relay→index, migrations, `/health`, degradation | `pytest` with real PostgreSQL, Redis, Kafka, Elasticsearch, MinIO (CI); `unittest` for Compose | Stateful containers healthy | Integration suites pass; OpenAPI & migrations synced |
| **System (E2E, perf, sec, fault)** | Browser journeys J1–J8; 100-user load & timings; ZAP baseline; container outages/kills | Playwright (`full`/`make demo`, mock AI); Locust & `timing.py`; OWASP ZAP (`make security-scan`); `make fault-test` | Seeded demo stack healthy | Journeys pass in 3 engines; latency targets met; 0 open High findings |

**Execution order and re-test policy.** Unit, integration, frontend, Docker, secret-scan and E2E CI jobs run in parallel per PR and push to `main`; performance (`make load-test`, `make perf-upload`, `make perf-ai-timeout`), ZAP (`make security-scan`) and fault injection (`make fault-test`) run manually on the demo stack. Fixtures reset test data per case; full automated suites re-run on every change and defect fix before merge.

### 2.2 Test Subjects

The build under test comprises the FastAPI + SQLAlchemy backend (Python 3.12), React/Vite frontend, and Docker Compose stack. Backend modules map to Design Specification components:

| Module | Component | Responsibility under test |
|---|---|---|
| `account` | CMP-01 (D-05) | Registration, auth, sessions/tokens, roles & authorship (`authorization.py`), profiles, account deletion |
| `post` | CMP-02 (D-06) | Posts, media uploads, follows, likes, comments, home & Latest feeds |
| `article` | CMP-03 (D-07) | Markdown articles, topics and tag taxonomy |
| `issue` | CMP-04 (D-08) | Issues, threaded replies, proposed/accepted solutions, status lifecycle |
| `community` | CMP-05 (D-09) | Community requests/approval, memberships, roles, community feeds |
| `search` | CMP-06 (D-10) | Outbox→relay→index projection and query/filter API (no `models.py`) |
| `recommendation` | CMP-07 (D-11) | Rule-based content and user recommendations (no `models.py`) |
| `ai_assistant` | CMP-08 (D-12) | Human-reviewed AI inference, drafts/edits, worker lifecycle |
| `notification` | CMP-09 (D-13) | Event-driven notifications *(Could; model stub only, out of Must scope)* |
| `health` | CMP-10 | Readiness (`/health`) and liveness (`/ping`) probes (`router.py` only) |
| `saved` | — (post-Design-Spec) | Posts, articles and issues saved for later |
| `app/core` | shared | Outbox, Kafka, Redis, storage, uploads, sanitisation, Markdown, errors, rate limits, images, pagination, config |

### 2.3 Black Box Testing

#### 2.3.1 Equivalence Partitioning

Inputs are partitioned into valid and invalid equivalence classes from Requirements Specification rules and Pydantic schemas, with explicit boundaries. Distinct failure rules form separate classes; invalid cases isolate one field while keeping others valid.

| Input (schema) | Valid classes | Invalid classes | Boundaries | Covered by |
|---|---|---|---|---|
| **Username** (register) | 3–30 chars `[A-Za-z0-9_]`, unique | < 3; > 30; illegal char; taken | 2 / 3 / 30 / 31 chars | TS-01 |
| **Email** (register) | well-formed, ≤ 254 chars, unique (lower-cased) | malformed; > 254 chars; taken | 254 / 255 chars | TS-01 |
| **Password** (register) | 8–128 chars, ≠ username/email | < 8; > 128; equals username/email | 7 / 8 / 128 / 129 chars | TS-01 |
| **Login credentials** | existing username/email + valid password | wrong password; unknown or empty identifier | — | TS-02 |
| **Display name** (profile) | 1–50 chars trimmed | empty/blank; > 50; `null` | 0 / 1 / 50 / 51 chars | TS-06 |
| **Bio** (profile) | ≤ 300 chars, omitted, or `null`/blank cleared | > 300 chars | 300 / 301 chars | TS-06 |
| **Interest tags** (profile) | ≤ 10 unique existing tag IDs (`[]` clears) | > 10; duplicates; unknown ID; `null` | 10 / 11 tags | TS-06 |
| **Avatar / media upload** | allowed image/video sniffed by magic bytes within size cap (spoofed filename/`Content-Type` ignored, stored canonically; `core/test_upload_abuse.py:203`) | disallowed payload (HTML/SVG/PDF/GIF/ELF/PE/script under allowed ext); over cap; corrupt; expired presigned link | ≤ 5 / 10 / 100 / 10 MiB (avatar / image / video / AI video) | TS-07, TS-11, TS-71 |
| **Post** | text-only; images-only; video-only; text + images; images + ≤ 1 video | empty (neither); > 1 video; > 4 attachments; text > 2,000; invalid media | text 0 / 1 / 2,000 / 2,001; files 0 / 1 / 4 / 5; videos 0 / 1 / 2 | TS-11 |
| **Article** | title + Markdown body + 1 topic + 1–5 tags | missing field; title > 200; body > 50,000; 0 or > 5 tags | title 200 / 201; body 50,000 / 50,001; tags 0 / 1 / 5 / 6 | TS-21 |
| **Issue** | title + Markdown description + 1–5 tags | missing field; title > 200; body > 50,000; 0 or > 5 tags | title 200 / 201; body 50,000 / 50,001; tags 0 / 1 / 5 / 6 | TS-27 |
| **Community request / edit** | unique name (3–80 chars) + desc (≤ 500) | blank/duplicate name; name < 3 or > 80; desc > 500 | name 2 / 3 / 80 / 81; desc 500 / 501 | TS-38, TS-46 |

Every class above is exercised by ≥ 1 automated case, with **two known partition gaps**: no test covers registration email > 254 characters or an empty login identifier (`backend/tests/modules/account/test_auth.py`).

#### 2.3.2 Black Box Test Cases

Cases cover all Must functional requirements, mapped to **Requirements Specification §3.4** (`main`, `A#`, `E#`); `FR-08`/`FR-09` are cross-UC authorization rules. Unless another root is given, `core/` and `scripts/` are relative to `backend/tests/` and `<module>/` to `backend/tests/modules/`.

**Account (CMP-01) — UC-01–UC-05**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-01 | FR-01 (UC-01: main, A1, A2) | Register valid account; retry duplicates and bad password | Created (*member*, display name = username); duplicates/invalid → field error | `account/test_auth.py` |
| TS-02 | FR-02 (UC-02: main, A1) | Sign in with valid, then wrong, credentials | Valid → access + refresh token; wrong → generic error | `account/test_auth.py` |
| TS-03 | FR-03 (UC-02: main, A2) | Refresh with valid, then revoked/expired, token | Valid → new access token; revoked/expired → rejected | `account/test_auth.py`, `account/test_sessions.py` |
| TS-04 | FR-04 (UC-02: main) | Sign out one session; test both sessions' tokens | Signed-out session rejected; other session works | `account/test_sessions.py` |
| TS-05 | FR-05 (UC-04: main) | Fetch seeded user's profile | Public fields + newest-first paginated posts/articles/issues | `account/test_profiles.py` |
| TS-06 | FR-06 (UC-03: main) | Edit name/bio/tags; try unknown tag, other user, username/email change | Valid edits saved; unknown tag, other-user edit, identity change refused | `account/test_profiles.py` |
| TS-07 | FR-07 (UC-03: main, A1) | Upload valid avatar, then bad type and oversized file | Valid stored; disallowed type/oversize rejected | `account/test_profiles.py`, `core/test_images.py` |
| TS-08 | FR-08 (UC-07/12/19: E1; UC-09/18: E2; UC-31: E3) | Edit/delete each content type as non-author | 403 everywhere; community admin deletes posts only in own community | `account/test_authorization.py`, `core/test_authorization_matrix.py` |
| TS-09 | FR-09 (UC-14/21/31: E3; UC-24: E2) | Run admin review/taxonomy ops as member vs platform admin | Member → 403, admin → ok; admin without community role refused FR-83–85 | `account/test_authorization.py`, `core/test_authorization_matrix.py` |
| TS-10 | FR-10 (UC-05: main) | Confirm account deletion; probe sign-in, sessions, content | Login fails, sessions revoked, content removed; replied threads keep `[deleted]` | `account/test_profiles.py`, `issue/test_replies.py` |

**Post and feed (CMP-02) — UC-06–UC-10**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-11 | FR-11 (UC-06: main, E1, E2) | Create text/images/video/mixed posts, then invalid combos | Valid created (≤ 4 files, ≤ 1 video); empty, > 1 video, > 4 files, over-length rejected | `post/test_posts.py`, `post/test_media.py` |
| TS-12 | FR-12 (UC-10: main) | View seeded post | Author, time, media, like count, AI-assisted label, comments | `post/test_posts.py` |
| TS-13 | FR-13 (UC-07: main) | Author edits own post text | New text with "edited" marker | `post/test_posts.py` |
| TS-14 | FR-14 (UC-07: A2) | Author deletes own post | Gone from post/feed/profile/search; media, likes, comments cascade | `post/test_posts.py`, `core/test_delete_cascades.py` |
| TS-15 | FR-15 (UC-08: main, A1, E1) | Follow/unfollow; try self-follow and duplicate follow | Counts correct; self → 422; duplicate idempotent (201→200, deviates from FR-15 "rejected") | `post/test_follows.py` |
| TS-16 | FR-17 (UC-09: main, A1) | Like, unlike, like twice | Count ±1; repeated like idempotent | `post/test_likes.py` |
| TS-17 | FR-18 (UC-09: main, A2) | Comment on post and reply to comment | Nested comment thread formed | `post/test_comments.py` |
| TS-18 | FR-19 (UC-09: A3) | Author edits own comment | Updated text with "edited" marker | `post/test_comments.py` |
| TS-19 | FR-20 (UC-09: A4) | Delete leaf comment, then comment with replies | Leaf removed; parent → `[deleted]` placeholder | `post/test_comments.py` |
| TS-20 | FR-21 (UC-10: main) | Fetch home (*Following*) feed | Own + followed non-community + joined approved community posts, newest first, paginated | `post/test_feed.py` |

**Article (CMP-03) — UC-11–UC-14**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-21 | FR-22 (UC-11: main, E1) | Publish article (title, body, topic, ≥ 1 tag); omit a field | Published when complete; missing field rejected | `article/test_articles.py` |
| TS-22 | FR-24 (UC-12: main) | Author edits title/body/topic/tags | Edits saved | `article/test_articles.py` |
| TS-23 | FR-25 (UC-12: A1) | Author deletes article | Removed from article/profile/search | `article/test_articles.py` |
| TS-24 | FR-26 (UC-13: main) | View single article | Formatted text with author, time, topic, tags | `article/test_articles.py` |
| TS-25 | FR-27 (UC-13: main, A1) | List articles; filter by topic and tag | Newest first, paginated, filtered | `article/test_articles.py` |
| TS-26 | FR-28, FR-29 (UC-14: main, A1, A2, E1, E2) | Admin creates/renames/deletes topics and tags | Unique names enforced; delete refused when in use | `article/test_articles.py`, `article/test_tags.py` |

**Issue (CMP-04) — UC-15–UC-19**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-27 | FR-30 (UC-15: main, E1) | Open issue (title, Markdown + image, ≥ 1 tag); omit field | Created *open* with embedded image; missing field rejected | `issue/test_issues.py`, `issue/test_issue_images.py` |
| TS-28 | FR-31 (UC-16: main) | View single issue | Description, status, tags, replies, solutions, accepted pinned | `issue/test_issues.py` |
| TS-29 | FR-32 (UC-17: main, A1, E1) | Reply to open issue and to reply; try on closed issue | Threaded replies formed; closed rejects reply | `issue/test_replies.py` |
| TS-30 | FR-33 (UC-17: A2) | Submit proposed solution on open issue | Listed separately from replies | `issue/test_issues.py` |
| TS-31 | FR-34 (UC-19: main, A1, E2) | Accept solution, then another; try on closed issue | Second replaces first; closed → 409 | `issue/test_issues.py` |
| TS-32 | FR-35 (UC-19: main, A2, A3) | Close (with/without accepted solution) then reopen | Status transitions cleanly; accepted solution kept | `issue/test_issues.py` |
| TS-33 | FR-36 (UC-18: main, A1, E1) | Edit own issue/reply/solution while open; try closed | Saved while open; closed refuses edits | `issue/test_issues.py`, `issue/test_replies.py` |
| TS-34 | FR-37 (UC-18: A2) | Author deletes own issue | Replies and solutions cascade | `issue/test_issues.py` |
| TS-35 | FR-38 (UC-18: A3) | Delete leaf reply, then reply with children | Leaf removed; parent → `[deleted]` | `issue/test_replies.py` |
| TS-36 | FR-39 (UC-18: A4) | Delete accepted proposed solution | Removed; issue left without accepted solution | `issue/test_issues.py` |
| TS-37 | FR-40 (UC-16: main, A1) | List issues; filter by tag and status | Newest first, paginated, filtered | `issue/test_issues.py` |

**Community (CMP-05) — UC-20–UC-24, UC-31**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-38 | FR-41 (UC-20: main, A1, E1) | Submit community request; retry taken/blank name | Stored *pending*; duplicate/blank rejected | `community/test_communities.py` |
| TS-39 | FR-42 (UC-20: A2) | Requester views own requests | Status + rejection reason shown | `community/test_communities.py` |
| TS-40 | FR-43 (UC-21: main) | Admin lists pending (oldest first) and approves | Approved; requester becomes first member & community admin | `community/test_communities.py` |
| TS-41 | FR-44 (UC-21: A1, E1) | Admin rejects with/without reason | *rejected* with reason; missing reason refused | `community/test_communities.py` |
| TS-42 | FR-45 (UC-22: main) | Open community directory | Approved communities with member counts, paginated | `community/test_communities.py` |
| TS-43 | FR-46 (UC-23: main, A1) | Open approved community page | Details + newest-first community feed | `community/test_communities.py`, `community/test_community_posts.py` |
| TS-44 | FR-47 (UC-22: main, A1) | Join then leave approved community | Join grants *member*; leave removes membership | `community/test_communities.py` |
| TS-45 | FR-48 (UC-23: main, E1) | Post in community as member vs non-member | Only members post (FR-11); enters members' home feeds | `community/test_community_posts.py` |
| TS-46 | FR-49 (UC-24: main, E1) | Edit name/desc as community admin and platform admin | Both permitted; unique name enforced | `community/test_communities.py` |
| TS-47 | FR-83 (UC-31: main, A1, E3) | Community admin promotes/demotes in own community; non-admin tries | Works only in own community; outsider/platform admin → 403 | `community/test_communities.py` |
| TS-48 | FR-84 (UC-31: main, A2, E2) | List members; community admin removes member | Paginated list with roles; non-admin removed | `community/test_communities.py` |
| TS-49 | FR-85 (UC-31: A3, E3) | Community admin deletes post in own community; outsider tries | Post + media/likes/comments deleted; outsider → 403 | `community/test_community_posts.py`, `account/test_authorization.py` |
| TS-50 | FR-86 (UC-31: E1, E4; UC-22: E2) | Leave/demote/remove last admin; delete last admin's account | Leave/demote/remove → 409; delete promotes earliest member or archives | `community/test_communities.py`, `community/test_community_posts.py` |

**Search (CMP-06) — UC-25**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-51 | FR-51 (UC-25: main) | Keyword search across posts, articles, issues, communities, users | Paginated, relevance-ordered, highlighted results | `search/test_search_api.py`, `search/test_query_and_highlights.py`, `tests/e2e/journeys/j6-search.spec.ts` |
| TS-52 | FR-52 (UC-25: A1) | Filter by type, and by tag for articles/issues | Only matching items returned | `search/test_search_api.py`, `tests/e2e/journeys/j6-search.spec.ts` |
| TS-53 | FR-53 (UC-25: supporting) | Create/edit/delete/archive content and approve community, then query | Index adds, updates and removes to match | `core/test_outbox_events.py`, `search/test_indexer.py`, `search/test_indexer_integration.py` |

**Recommendation (CMP-07) — UC-26**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-54 | FR-54 (UC-26: main) | Request "Suggested for you" | Articles/issues sharing member's tags, excluding own | `recommendation/test_content_recommendations.py` |
| TS-55 | FR-55 (UC-26: main) | Request "Who to follow" | Users sharing ≥ 1 tag or 2nd-degree follows, excluding self/followed | `recommendation/test_user_recommendations.py` |

**AI assistant (CMP-08) — UC-27–UC-29**

| Case | Req. (UC/flow) | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-56 | FR-57 (UC-27: main) | Submit prompt with media | Prompt + media sent to provider; output stored as suggestion | `ai_assistant/test_requests.py`, `ai_assistant/test_providers.py` |
| TS-57 | FR-58 (UC-28: main) | Request post draft | Draft stored as suggestion; no post created | `ai_assistant/test_suggestions.py` |
| TS-58 | FR-59 (UC-28: A1) | Request edit of composer/post text | Edited suggestion stored with diff | `ai_assistant/test_suggestions.py` |
| TS-59 | FR-60 (UC-27/28: main) | Submit AI request and observe processing | Accepted *pending* immediately; processed in background | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py`, `ai_assistant/test_kafka_integration.py` |
| TS-60 | FR-61 (UC-27/28: main) | Inspect request status across states | Shows *pending*, *completed*, *failed*, *cancelled* | `ai_assistant/test_requests.py` |
| TS-61 | FR-62 (UC-27/28: E1) | Force provider error or timeout | Request → *failed* with message; retryable | `ai_assistant/test_worker.py`, `ai_assistant/test_providers.py` |
| TS-62 | FR-63 (UC-27: A2; UC-28: A3) | Cancel pending request; deliver late result | Marked *cancelled*; late result discarded | `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py` |
| TS-63 | FR-64 (UC-29: main) | Accept suggestion | Loaded into composer; nothing published | `ai_assistant/test_suggestions.py` |
| TS-64 | FR-65 (UC-29: A1) | Edit suggestion before accepting | Inline editor opens; confirmed text loads into composer | `ai_assistant/test_suggestions.py` |
| TS-65 | FR-66 (UC-29: A2) | Reject suggestion | Discarded; composer unchanged | `ai_assistant/test_suggestions.py` |
| TS-66 | FR-67 (UC-29: A3) | Leave completed suggestion undecided across navigation | Retained in suggestion list until decided | `ai_assistant/test_suggestions.py` |
| TS-67 | FR-68 (UC-29: main) | Publish post from accepted/edited suggestion | Suggestion labeled AI-generated; post shows "AI-assisted" | `ai_assistant/test_suggestions.py` |
| TS-68 | FR-69 (UC-27: A1) | Attempt first AI request before acknowledging notice | Notice shown; blocked until acknowledged | `ai_assistant/test_requests.py` |

Frontend composer, polling, cancel, diff, inline-editor and disclosure behaviour for `TS-58` and `TS-60`–`TS-68` is also covered by `frontend/src/features/ai-assistant/aiAssistant.test.tsx` and `aiSuggestionReviewUi.test.tsx`.

### 2.4 White Box Testing

#### 2.4.1 Source Code Structure

- **Backend (`backend/app/`):** `main.py`, registry `app/modules/__init__.py`, and eleven packages under `app/modules/` (§2.2). `health` contains only `router.py`; all other modules include `router.py`, `service.py`, `repository.py`, `schemas.py` and (except `search`, `recommendation`) `models.py` (`account` adds `authorization.py`, `security.py`, `sessions.py`, `dependencies.py`). Shared infrastructure lives in `app/core/` (`config`, `database`, `deps`, `errors`, `images`, `kafka`, `logging`, `markdown`, `middleware`, `models`, `outbox`, `outbox_relay`, `pagination`, `rate_limit`, `redis`, `sanitize`, `schemas`, `storage`, `uploads`). Migrations live in `backend/alembic/versions/`; CLI utilities live in `backend/scripts/` (`export_openapi.py`, `convert_images.py`, `ai_usage_report.py`, `search_latency.py`, `search_query_latency.py`, `seed.py`, `seed_demo.py`, `seed_performance.py`).
- **Frontend (`frontend/src/`):** React + Vite modules under `app/`, `components/` (`ui/`, `studio/`, `motion/`), `features/` (nine feature modules) and `shared/` (`api/`, `components/`, `editor/`, `hooks/`, `utils/`).
- **Deployment & CI:** `docker-compose.yml` (`app` and `full` profiles), `docker-compose.demo.yml` overlay, `Makefile`, and `.github/workflows/ci.yml`.

#### 2.4.2 Unit Tests and Required Mocks

**Backend & Compose test-to-source map** — 68 `pytest` files (`backend/tests/core/`, `backend/tests/modules/<module>/`, `backend/tests/scripts/`) plus 1 Compose test (`tests/integration/`):

| Subject | Source package | Test files |
|---|---|---|
| `core` | `app/core/`, `account/authorization.py`, `modules/health/` | `test_authorization_matrix.py`, `test_config_and_core.py`, `test_delete_cascades.py`, `test_errors_and_logging.py`, `test_health.py`, `test_images.py`, `test_kafka.py`, `test_markdown.py`, `test_model_registry.py`, `test_module_boundaries.py`, `test_outbox.py`, `test_outbox_events.py`, `test_outbox_kafka_integration.py`, `test_pagination.py`, `test_rate_limit.py`, `test_sanitize.py`, `test_schema.py`, `test_upload_abuse.py` |
| `account` | `app/modules/account/` | `test_auth.py`, `test_authorization.py`, `test_models.py`, `test_profiles.py`, `test_security.py`, `test_sessions.py` |
| `post` | `app/modules/post/` | `test_posts.py`, `test_media.py`, `test_comments.py`, `test_follows.py`, `test_likes.py`, `test_feed.py`, `test_models.py`, `test_storage_integration.py` |
| `article` | `app/modules/article/` | `test_articles.py`, `test_tags.py`, `test_article_images.py`, `test_models.py` |
| `issue` | `app/modules/issue/` | `test_issues.py`, `test_replies.py`, `test_issue_images.py`, `test_models.py` |
| `community` | `app/modules/community/` | `test_communities.py`, `test_community_posts.py`, `test_community_covers.py`, `test_models.py` |
| `search` | `app/modules/search/` | `test_search_api.py`, `test_query_and_highlights.py`, `test_indexer.py`, `test_indexer_integration.py`, `test_reindex.py`, `test_repository.py`, `test_search_integration.py`, `test_service.py` |
| `recommendation` | `app/modules/recommendation/` | `test_content_recommendations.py`, `test_user_recommendations.py` |
| `ai_assistant` | `app/modules/ai_assistant/` | `test_requests.py`, `test_suggestions.py`, `test_worker.py`, `test_providers.py`, `test_registry.py`, `test_usage.py`, `test_key_management.py`, `test_kafka_integration.py`, `test_models.py` |
| `notification` | `app/modules/notification/` | `test_models.py` |
| `saved` | `app/modules/saved/` | `test_saved.py` |
| `scripts` | `backend/scripts/` | `test_export_openapi.py`, `test_seed.py`, `test_seed_demo.py` |
| `compose` | `docker-compose.yml`, `docker-compose.demo.yml` | `tests/integration/test_compose_profiles.py` |

**Frontend test-to-source map** (all 34 Vitest files under `frontend/src/`):

| Source package (`frontend/src/`) | Test files |
|---|---|
| `app/` | `queryClient.test.tsx`, `router.test.tsx` |
| `components/studio/` | `ThreadPath.test.tsx`, `reading.test.tsx`, `studio.test.tsx` |
| `components/ui/` | `MarkdownContent.test.tsx`, `ui.test.tsx` |
| `features/account/` | `account.test.tsx`, `api/accountApi.test.ts`, `auth.test.tsx`, `motion.test.tsx` |
| `features/ai-assistant/` | `aiAssistant.test.tsx`, `aiSuggestionReviewUi.test.tsx` |
| `features/article/` | `article.test.tsx`, `hooks/useArticleOutline.test.ts` |
| `features/community/` | `community.test.tsx` |
| `features/feed/` | `api/feedApi.test.ts`, `components/HomeTour.test.tsx`, `components/ImageCompare.test.tsx`, `feed.test.tsx`, `feedInteractions.test.tsx`, `utils/mediaRules.test.ts`, `utils/postFormat.test.ts` |
| `features/issue/` | `issue.test.tsx` |
| `features/recommendation/` | `recommendation.test.tsx` |
| `features/search/` | `search.test.tsx` |
| `shared/` | `api/client.test.ts`, `api/upload.test.ts`, `editor/markdownCommands.test.ts`, `hooks/useFileDrop.test.tsx`, `utils/avatarUrl.test.ts`, `utils/initials.test.ts`, `utils/navigation.test.ts`, `utils/validators.test.ts` |

**Required mocks and test doubles:**

- **Mock AI provider (`AI_PROVIDER=mock`):** deterministic responses with configurable fail/delay modes for offline lifecycle, retry, cancel and timeout (`NFR-13`) tests.
- **In-memory search fakes (`backend/tests/modules/search/fakes.py`):** emulate Elasticsearch (`dynamic: strict`, boosts, HTML-escaped highlights) and Kafka in search unit tests.
- **Failure doubles:** `unreachable_redis`, failing DB sessions and injected `ServiceUnavailableError` simulate Redis, PostgreSQL and MinIO outages (`NFR-23`) without stopping services.
- **FastAPI `dependency_overrides`:** swap DB, Redis, settings and search repository per unit test; integration tests run against real PostgreSQL, Redis, Kafka, Elasticsearch and MinIO containers.
- **Frontend doubles (`frontend/src/test/setup.ts`):** `vi.stubGlobal('fetch', …)` installs a default `fetch` stub (`200` `/health`, `401` otherwise), overridden via `vi.fn`; six feature tests use `vi.mock` strictly for `@shared/api/upload`, `@shared/api/client`, `feedApi`, and `@features/account`. `@testing-library/react` cleans up each test without MSW or live network calls.

#### 2.4.3 Testing Tools

The tools below execute automated unit, integration, browser, performance and security suites and enforce CI gates (coverage ≥ 70%, zero lint/type errors, zero open High findings).

| Tool | Used for |
|---|---|
| **pytest** (+ `pytest-cov`) | Backend unit/integration suites and 70% coverage gate |
| **Vitest** (+ Testing Library) | Frontend component, routing and feature-logic tests |
| **Playwright** (+ `@axe-core/playwright`) | E2E journeys (J1–J8), fault specs and WCAG 2.1 AA gate |
| **Locust** (`locustfile.py`) | 100-user concurrent load test |
| **`timing.py` / `search_latency.py`** | Upload, AI timeout and index-freshness latency checks |
| **Ruff / ESLint / TypeScript** | Lint, formatting and static type gates |
| **gitleaks / pip-audit / npm audit** | Full-history secret scan and dependency audits |
| **OWASP ZAP** (baseline) | Dynamic web and OpenAPI baseline security scan |

---

## 3. Additional Tests (Plan)

Measurable NFRs are planned under security (§3.1), performance (§3.2), load/stress and reliability (§3.3), and acceptance and operational quality (§3.4).

### 3.1 Security Testing

Security controls (`NFR-01`–`NFR-08`) run via `pytest` security suites, Vitest XSS/media tests, CI `gitleaks`/`pip-audit`/`npm audit`, and manual OWASP ZAP (`make security-scan` on `full` stack); pass criteria require zero authz/XSS/upload/rate-limit bypasses, zero leaked secrets and zero open high-severity findings.

| Case | Req. | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-84 | NFR-01 | Register user and inspect stored hash | Salted Argon2id hash only; valid verifies, wrong fails | `account/test_security.py` |
| TS-85 | NFR-02 | Compare token TTLs; present expired/revoked tokens | Access TTL < refresh TTL; expired/revoked rejected | `account/test_security.py`, `account/test_auth.py`, `account/test_sessions.py` |
| TS-69 | NFR-03 | Call every write route without authorization | Refused; every mutating route covered in matrix | `core/test_authorization_matrix.py` |
| TS-70 | NFR-04 | Store and render `tests/security/xss_payloads.txt` | Stored literally; safe text/Markdown rendering, no raw HTML, http/https/mailto only | `core/test_markdown.py`, `core/test_sanitize.py`, `article/test_articles.py`, `issue/test_issues.py`, `post/test_comments.py`, `search/test_query_and_highlights.py`, `frontend/src/components/ui/MarkdownContent.test.tsx`, `frontend/src/features/ai-assistant/aiSuggestionReviewUi.test.tsx`, `frontend/src/features/search/search.test.tsx`, ZAP (§4.3) |
| TS-71 | NFR-05 | Upload bad-type/oversized/disguised files; fetch expired link | Bad uploads → 422; expired presigned URL → 403 | `post/test_media.py`, `core/test_upload_abuse.py`, `account/test_profiles.py`, `post/test_storage_integration.py`, `frontend/src/features/feed/utils/mediaRules.test.ts` |
| TS-72 | NFR-07 | Exceed sign-in and AI rate limits | 429 over limit; succeeds after window | `core/test_rate_limit.py`, `account/test_sessions.py`, `ai_assistant/test_requests.py` |
| TS-82 | NFR-06 | Scan full git history; test placeholder guards | 0 leaks; production rejects placeholder keys | `.gitleaks.toml`, `.github/workflows/ci.yml` (`gitleaks`), `core/test_config_and_core.py`, `account/test_security.py`, `ai_assistant/test_key_management.py` |
| TS-83 | NFR-08 | Run ZAP baseline (`make security-scan`) and audits | 0 open High vulns; 0 unignored ZAP Medium/High | `Makefile`, `tests/security/zap-rules.tsv`, `.github/workflows/ci.yml` (`security-scan`, `backend-audit`, `frontend`) |

### 3.2 Performance Testing

Performance tests run on `make demo` with the performance seed (200 members, 2,000 follows, 10,000 posts; page size 20) via Locust, `timing.py` and `backend/scripts/search_latency.py`. Media uploads and AI requests are timed outside the concurrent mix; pass criteria are the bounds of `NFR-09`–`NFR-13`.

| Case | Req. | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-73 | NFR-09 | 100 concurrent users on feed, reads, non-media writes | p95 ≤ 300 ms | `tests/performance/locustfile.py` |
| TS-74 | NFR-10 | 100 concurrent users on keyword/filtered search | p95 ≤ 500 ms | `tests/performance/locustfile.py` |
| TS-75 | NFR-11 | Upload 20 × 10 MiB images and 20 × 100 MiB videos | Image p95 ≤ 2 s; video p95 ≤ 10 s | `tests/performance/timing.py` (`upload`) |
| TS-76 | NFR-12 | Create/edit/delete content and time index visibility | Searchable/removed ≤ 5 s | `search/test_indexer_integration.py`, `backend/scripts/search_latency.py` |
| TS-77 | NFR-13 | Run AI requests; delay mock past 60 s | Text/image ≤ 10 s, video ≤ 30 s; > 60 s → *failed* (`timeout`) | `ai_assistant/test_worker.py`, `tests/performance/timing.py` (`ai-timeout`); real provider not run (R-10) |

### 3.3 Load/Stress Testing

**Concurrent load:** Locust drives **100 users** on `make demo` (10 users/s ramp, 10 min measured) using a read-weighted mix (`tests/performance/locustfile.py`) separating `NFR-09` and `NFR-10` for `TS-73`/`TS-74`.

| Operation group | Share | Examples | Target (NFR) |
|---|---:|---|---|
| Reads | 60% | Home feed, profile, post/article/issue detail, community feed | p95 ≤ 300 ms (NFR-09) |
| Non-media writes | 25% | Text post, comment, like, follow | p95 ≤ 300 ms (NFR-09) |
| Search | 15% | Keyword and filtered search | p95 ≤ 500 ms (NFR-10) |

**Stress, fault injection and reliability (`NFR-21`–`NFR-24`):** Service crashes, dependency outages and duplicate/failed events are tested by `pytest` degradation/outbox suites and manual Docker fault injection (`make fault-test`, `tests/e2e/fault/run_faults.sh`, `tests/e2e/fault/outages.spec.ts` on `aic-fault`). Pass criteria: restart healthy ≤ 60 s (`NFR-21`), core features work + outbox backfills (`NFR-22`), fail-closed sessions and explicit unavailable UI (`NFR-23`), idempotent retries (`NFR-24`).

| Case | Req. | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-91 | NFR-21 | Query `/health`, `/ping`; `docker kill` long-running containers | `/health` reports deps (503 DB down), `/ping` 200; killed services healthy ≤ 60 s | `core/test_health.py`, `docker-compose.yml`, `tests/e2e/fault/run_faults.sh` |
| TS-78 | NFR-22 | Stop ES, Kafka, AI worker or fail AI mock during core flows | Core features work; AI keeps draft with required copy; outbox backfills | `core/test_health.py`, `core/test_outbox_events.py`, `search/test_search_integration.py`, `ai_assistant/test_requests.py`, `ai_assistant/test_worker.py`, `tests/e2e/fault/run_faults.sh`, `tests/e2e/fault/outages.spec.ts` |
| TS-92 | NFR-23 | Stop MinIO, Redis, PostgreSQL and exercise affected paths | Text posts work, upload → 503; Redis down → 503 auth; DB down → unavailable page | `account/test_sessions.py`, `account/test_profiles.py`, `post/test_posts.py`, `core/test_health.py`, `tests/e2e/fault/run_faults.sh`, `tests/e2e/fault/outages.spec.ts` |
| TS-79 | NFR-24 | Deliver duplicate event; inject transient failure | Same state as once; failed processing retried | `core/test_outbox_events.py`, `core/test_kafka.py`, `search/test_service.py` |

### 3.4 User Acceptance Testing

Acceptance runs **eight Playwright journeys** (`make e2e` on `full` demo stack, mock AI, Chromium/Firefox/WebKit + 375 px mobile; specs in [`tests/e2e/SCENARIOS.md`](../tests/e2e/SCENARIOS.md)) plus CI maintainability and release gates (`NFR-25`–`27`, `NFR-30`). Pass criteria: all journeys green with 0 serious/critical axe-core findings, coverage ≥ 70%, reversible migrations, clean boundaries and clean-clone startup.

- **J1–J4 (`tests/e2e/journeys/`):** `j1-signup.spec.ts` (UC-01/02), `j2-post.spec.ts` (FR-11, 12, 15, 17, 18, 21), `j3-article.spec.ts` (FR-22, 26, 27), `j4-issue.spec.ts` (FR-30–35, NFR-18).
- **J5–J8 (`tests/e2e/journeys/`):** `j5-community.spec.ts` (FR-21, 41–43, 45–48, NFR-18), `j6-search.spec.ts` (FR-51, 52, NFR-18), `j7-ai.spec.ts` (FR-58–60, 64, 66, 68, 69, NFR-15/18/28), `j8-account-delete.spec.ts` (FR-10, 14, 20, NFR-17/29).

| Case | Req. | Steps | Expected | Test file |
|---|---|---|---|---|
| TS-81 | NFR-28 | Run AI request through publish; query API pre-Publish | 0 posts before Publish; only chosen prompt/media sent | `ai_assistant/test_suggestions.py`, `tests/e2e/journeys/j7-ai.spec.ts` |
| TS-86 | NFR-15 | Submit AI draft; like peer post in second tab while pending | Like succeeds (`aria-pressed=true`); UI stays responsive | `tests/e2e/journeys/j7-ai.spec.ts` |
| TS-87 | NFR-16 | Exercise screens at 375 px, 768 px and 1280 px | No horizontal overflow. *Caveat:* automated 375 px runs J1–J2 only without `scrollWidth` assertion; 768/1280 px lack a `RUN-##` | `tests/e2e/playwright.config.ts` (`mobile` 375 px, J1/J2) |
| TS-88 | NFR-17 | Trigger errors and comment/post/account deletions | Clear messages & confirm dialogs. *Gap:* sign-out-all and archive dialogs unautomated | `tests/e2e/journeys/j8-account-delete.spec.ts`, `account/test_profiles.py` |
| TS-89 | NFR-18 | Run axe-core WCAG 2.1 AA scan on journey screens | 0 serious/critical violations. *Caveat:* `axe.ts` scans `#aic-main` on J4–J7 only (shell/post-card excluded); keyboard walkthrough unautomated | `tests/e2e/fixtures/axe.ts` (J4–J7) |
| TS-90 | NFR-20 | Run E2E across Chromium, Firefox, WebKit | All journeys pass in 3 desktop engines + mobile | `.github/workflows/ci.yml` (`e2e`), `tests/e2e/playwright.config.ts` |
| TS-95 | NFR-29 | Delete comment, post, account; fetch public profile | Content deleted; public profile returns 404 | `tests/e2e/journeys/j8-account-delete.spec.ts`, `account/test_profiles.py`, `core/test_delete_cascades.py` |
| TS-80 | NFR-27 | Run backend `pytest` with coverage gate | Line coverage ≥ 70%; CI fails below threshold | `.github/workflows/ci.yml` (`backend-test`), `Makefile` (`test-backend-cov`) |
| TS-93 | NFR-25 | Run `alembic upgrade head`, `check`, `downgrade base`, `upgrade head` | Clean reversible migrations; models match schema | `.github/workflows/ci.yml` (`backend-test`), `core/test_schema.py` |
| TS-94 | NFR-26 | Scan cross-module imports; diff exported OpenAPI/Markdown | No private cross-module imports; 1 tag/module; contract synced | `core/test_module_boundaries.py`, `core/test_health.py`, `scripts/test_export_openapi.py`, `.github/workflows/ci.yml` |
| TS-96 | NFR-30 | Validate Compose, build images, run `make demo` from clean clone | CI validates/builds; clean-clone start verified at release (WBS-13.1) | `.github/workflows/ci.yml` (`docker`), `tests/integration/test_compose_profiles.py`, WBS-13.1 |

---

## 4. Test Results

### 4.1 Implementation Summary and Test Coverage

**Build:** Frozen `main` at CI run [51661602912](https://github.com/KrmKayabasi/AIConnect/actions/runs/51661602912) (`c8ca5d0`, 2026-12-24) for automated suites; ZAP (`RUN-07`) and fault injection (`RUN-14`–`16`) on `8b974b4`; load/timing (`RUN-09`–`11`) on `67f2676`; index timing (`RUN-17`) on `bd0b738` (PR #148).  
**Test environment:** `full`/`make demo` Compose stack (PostgreSQL 16.4, Redis 7.4.1, Kafka 4.1.2, Elasticsearch 8.19.24, MinIO), Python 3.12, Node (`frontend/.nvmrc`); load on Apple M5 (32 GiB; Docker 10 CPUs / 11.6 GiB).  
**Execution period and tester(s):** 2026-12-09–2026-12-24 — `RUN-17` (2026-12-09) & `RUN-09`–`11` (2026-12-19), Kerem Kayabaş; ZAP `RUN-07` (2026-12-20), Oğuzhan Gündoğdu; fault injection `RUN-14`–`16` (2026-12-20), Alperen Kara; CI `RUN-01`–`06`/`08` (2026-12-24), automated on push.

Each distinct `TS-##` (`TS-01`–`96`) is counted once at its latest observed status:

| Test group | Planned | Implemented | Passed | Failed | Blocked | Not run |
|---|---:|---:|---:|---:|---:|---:|
| Integration | —* | —* | —* | —* | —* | —* |
| Black box | 68 | 68 | 68 | 0 | 0 | 0 |
| Unit | —* | —* | —* | —* | —* | —* |
| Additional tests | 28 | 28 | 23 | 3 | 0 | 2 |
| **Total** | **96** | **96** | **91** | **3** | **0** | **2** |

*\*Unit and integration tests carry no separate `TS-##` IDs to avoid double-counting: 1,125 passing backend `pytest` tests (+ 3 skipped `@pytest.mark.real_provider` smoke tests in `ai_assistant/test_providers.py`) and 456 passing frontend `Vitest` tests realize the 96 cases above (§2.4.2; §4.2 `RUN-01a`–`h`, `RUN-02`, `RUN-03`, `RUN-06`).*

> **Exceptions:** **3 Failed** — `TS-91` (`RUN-14`/`FAULT-01`), `TS-78` (`RUN-15`/`FAULT-02`), `TS-92` (`RUN-16c`/`FAULT-03`) passed automated suites (`RUN-03`/`06`) but failed manual fault injection on `8b974b4`. **2 Not run** — `TS-77` (`RUN-12`, no key, R-10) and `TS-96` (`RUN-13`, WBS-13.1). Details in §4.2.

#### Option 1 — Code Coverage Using a Test Tool

**Tool, version, and command:** `pytest 9.0.3` + `pytest-cov 7.1.0` (`backend/requirements-dev.txt`): `pytest --cov=app --cov-report=term-missing --cov-report=xml --cov-fail-under=70`.  
**Metric and scope:** Line coverage over `backend/app`. `backend/pyproject.toml` sets `source = ["app"]` (`alembic/` and `scripts/` are outside scope) and omits only `app/modules/_template/*`. Frontend coverage runs separately via `npm run test:coverage`.

**Code coverage (%) = 7,779 ÷ 8,188 × 100 = 95.00%** (backend, CI run `51661602912` on `c8ca5d0`; 70% gate `NFR-27` / `TS-80` passes). Per-module breakdown from a local CI-equivalent Docker run on `c8ca5d0` (`backend/coverage.xml`; 1,125 passed, 3 skipped; 3 timing-dependent lines below CI's 7,779, exact CI XML in run `51661602912`):

| Package / module | Covered | Measurable | Coverage |
|---|---:|---:|---:|
| `app` (root & registry) | 61 | 63 | 96.83% |
| `app/core` | 1,324 | 1,440 | 91.94% |
| `account` | 759 | 775 | 97.94% |
| `ai_assistant` | 1,501 | 1,653 | 90.80% |
| `article` | 540 | 549 | 98.36% |
| `community` | 659 | 673 | 97.92% |
| `health` | 46 | 47 | 97.87% |
| `issue` | 690 | 696 | 99.14% |
| `notification` | 34 | 34 | 100.00% |
| `post` | 1,271 | 1,356 | 93.73% |
| `recommendation` | 104 | 104 | 100.00% |
| `saved` | 122 | 128 | 95.31% |
| `search` | 665 | 670 | 99.25% |
| **Total (local `c8ca5d0`)** | **7,776** | **8,188** | **94.97%** |

### 4.2 Test Execution Results

Observed outcomes by run. `RUN-01a`–`RUN-01h` report per-module backend unit cases (with cross-service integration cases in `RUN-03` and security suites in `RUN-06`), all executed in one 68-file `backend-test` CI job on run `51661602912` (`c8ca5d0`, 1,125 passed, 3 skipped `@pytest.mark.real_provider`, 95.00% coverage).

| Run ID | Test ID(s) | Expected result | Actual result | Status | Evidence / defect ID |
|---|---|---|---|---|---|
| RUN-01a | TS-01–07 | Account suites pass (6 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01b | TS-11–20 | Post & feed suites pass (8 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01c | TS-21–26 | Article suites pass (4 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01d | TS-27–37 | Issue suites pass (4 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01e | TS-38–48, 50 | Community suites pass (4 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01f | TS-54, 55 (+ TS-51/52 unit) | Search & rec suites pass (10 files) | Green | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01g | TS-57, 58, 60, 62–68 | AI suites pass (9 files) | Green (3 live smoke tests skipped) | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-01h | TS-80, 94 | Core, scripts, saved & notification (23 files); boundaries, OpenAPI, ≥ 70% cov pass | 95.00% (7,779/8,188); boundaries & OpenAPI clean | Passed | CI `51661602912` (`c8ca5d0`) |
| RUN-02 | TS-58, 60–68, 70, 71 (frontend) | Vitest suite passes (AI UI, XSS, media + components) | 34 files, 456 tests passed | Passed | CI `51661602912` (`frontend`) |
| RUN-03 | TS-10, 53, 56, 59, 61, 76, 78, 79, 91, 93 | Cross-service, Compose, migrations, `/health` pass | All green (real PG/Redis/Kafka/ES/MinIO + Compose) | Passed | CI `51661602912` (`backend-test`, `docker`) |
| RUN-04 | TS-51, 52, 81, 86–90, 95 | E2E J1–J8 pass across 3 engines + mobile 375 px | 26 passed (8 × 3 desktop + 2 mobile); required check | Passed | CI `51661602912` (`e2e`) |
| RUN-05 | TS-82 (history) | 0 committed secrets in git history | 365 commits scanned, 0 leaks | Passed | CI `51661602912` (`gitleaks`) |
| RUN-06 | TS-08, 09, 49, 69–72, 82 (guards), 84, 85, 92 | Backend authz, XSS, upload, rate-limit, secret guards, hash, token, NFR-23 unit pass | All green | Passed | CI `51661602912` (`backend-test`) |
| RUN-07 | TS-70, 83 | 0 High or unignored Medium ZAP alerts | ZAP baseline: 0 High, 0 unignored Medium | Passed | `make security-scan` (`8b974b4`, 2026-12-20) |
| RUN-08 | TS-83 | 0 vulnerable dependencies | `pip-audit` + `npm audit`: 0 vulns (1 ignore: `CVE-2026-137940`, unused Pillow `ImageMath`) | Passed | CI `51661602912` (`backend-audit`, `frontend`) |
| RUN-09 | TS-73, 74 | Reads/writes p95 ≤ 300 ms; search ≤ 500 ms | 165.6 / 165.2 / 147.2 ms (100 users, 10 min) | Passed | `RESULTS.md` (`67f2676`, `PERF-01`) |
| RUN-10 | TS-75 | Image p95 ≤ 2 s; video ≤ 10 s | 0.16 s / 1.36 s | Passed | `RESULTS.md` (`67f2676`, pre-`b54a5c5` WebP) |
| RUN-11 | TS-77 (timeout) | No answer in 60 s → *failed* (`timeout`) | `failed` / `timeout` at 60.57 s | Passed | `RESULTS.md` (`ai-timeout`, `67f2676`) |
| RUN-12 | TS-77 (real provider) | Text/image ≤ 10 s, video ≤ 30 s | — | Not run | No free-tier key (R-10) |
| RUN-13 | TS-96 (clean clone) | Single-command `make demo` start | CI `docker` validate + build only | Not run | Deferred to WBS-13.1 |
| RUN-14 | TS-91 (restarts) | Killed containers restart healthy ≤ 60 s | 0/10 healthy in 60 s of `docker kill`; manual start recovered | Failed | `tests/e2e/fault/README.md` (`8b974b4`), `FAULT-01` |
| RUN-15 | TS-78 (outages) | Core holds on ES/Kafka/AI outage; backfill; AI copy | ES & Kafka passed (129 ms backfill); AI outages missed required copy | Failed | `tests/e2e/fault/README.md` (`8b974b4`), `FAULT-02` |
| RUN-16a | TS-92 (MinIO initial) | Text post ok; upload → 503 + "Upload failed" | Timed out at Playwright 15 s wait during SDK retries | Failed | `tests/e2e/fault/README.md` (`8b974b4`), `FAULT-04` |
| RUN-16b | TS-92 (MinIO retest) | Text post ok; upload → 503 + "Upload failed" | 503 + "Upload failed" in 31.1 s (60 s wait); text post ok | Passed | `tests/e2e/fault/README.md` (`8b974b4`, resolves `FAULT-04`) |
| RUN-16c | TS-92 (Redis & PG) | Redis → 503 auth; PG → unavailable page | Redis passed (503); PG sent `/articles` to sign-in page | Failed | `tests/e2e/fault/README.md` (`8b974b4`), `FAULT-03` |
| RUN-17 | TS-76 (index timing) | Searchable/removed ≤ 5 s | p95 1,344 / 1,233 / 1,201 ms (create/edit/delete, n = 50) | Passed | PR #148 (`bd0b738`, `search_latency.py`, idle) |

**Failures, blockers, and retests:**

| Defect / issue ID | Affected test ID(s) | Observed problem and impact | Corrective action | Retest build / run | Current status |
|---|---|---|---|---|---|
| PERF-01 | — (sign-in ramp, outside mix) | Concurrent Argon2id logins (64 MiB each) hit demo backend 512 MiB cap → ~28 s swap stall, 27 transient 503s in first 90 s | Known v1.0 demo limitation (all NFR-09/10 targets met); file GitHub `bug` issue post-freeze | — | Open |
| FAULT-01 | TS-91 (RUN-14) | 10/10 containers stayed stopped after `docker kill` under `unless-stopped` | Open v1.0 defect under freeze (`docker kill` only; OOM restarts per `RESULTS.md`); file GitHub issue | — | Open |
| FAULT-02 | TS-78 (RUN-15) | Both AI outages kept draft but missed "AI is unavailable. Your draft is kept." (different copy / 30 s Pending) | Open v1.0 defect under freeze; file GitHub issue | — | Open |
| FAULT-03 | TS-92 (RUN-16c) | PostgreSQL stopped → `/articles` redirected signed-in user to sign-in instead of unavailable page | Open v1.0 defect under freeze; file GitHub issue | — | Open |
| FAULT-04 | TS-92 (RUN-16a) | Initial MinIO outage hit 15 s Playwright wait during SDK retries | Raised wait to 60 s; passed in 31.1 s (503, "Upload failed") | `8b974b4` / `RUN-16b` | Resolved |

**Summary of failures and limitations:** All automated CI suites pass on `c8ca5d0`. Five evidence limits bound conclusions on frozen `c8ca5d0`: (1) `RUN-09`–`11` ran on `67f2676` (and `RUN-10` predates `b54a5c5` server-side WebP re-encoding); (2) `RUN-12` (`TS-77` real-provider latency) was skipped for lack of a free-tier key (R-10); (3) `RUN-13` (`TS-96` clean-clone `make demo`) is deferred to WBS-13.1; (4) `RUN-07` (ZAP) and `RUN-14`–`16` (`FAULT-01`–`03`) ran on `8b974b4`, and `outages.spec.ts` retains pre-redesign selectors so was not re-run on `c8ca5d0`; (5) `RUN-17` (`TS-76` index timing) ran on `bd0b738` without concurrent load.

### 4.3 Additional Test Results

**Security (§3.1):** automated controls verified on `c8ca5d0` (CI `51661602912`); ZAP on `8b974b4` (`2026-12-20`):

- **NFR-01** (`TS-84`, `RUN-06`): **Passed** — Argon2id salted hashing verified.
- **NFR-02** (`TS-85`, `RUN-06`): **Passed** — token TTL ordering and expiry/revocation verified.
- **NFR-03** (`TS-69`, `RUN-06`): **Passed** — write-route authz matrix green.
- **NFR-04** (`TS-70`, `RUN-02`, `RUN-06`, `RUN-07`): **Passed** — XSS payloads safe in backend Markdown/sanitisation and frontend; 0 ZAP XSS alerts.
- **NFR-05** (`TS-71`, `RUN-02`, `RUN-06`): **Passed** — magic-byte sniffing, size caps, presigned TTL expiry verified.
- **NFR-06** (`TS-82`, `RUN-05`, `RUN-06`): **Passed** — 365 commits scanned, 0 leaks; placeholder guards green.
- **NFR-07** (`TS-72`, `RUN-06`): **Passed** — login and AI rate limits return 429 and reset.
- **NFR-08** (`TS-83`, `RUN-07`, `RUN-08`): **Passed** — `pip-audit` (1 ignore: `CVE-2026-137940`) & `npm audit` 0 vulns; ZAP 0 High, 0 unignored Medium.

**Performance and Load/Stress (§3.2, §3.3):** from `67f2676` ([`tests/performance/RESULTS.md`](../tests/performance/RESULTS.md)) and `bd0b738` (`RUN-17`):

| Bucket / Timing | Test ID | Run ID | NFR | Measured | Target | Met |
|---|---|---|---|---|---|---|
| Reads (13,149 reqs, 0.14% err) | TS-73 | RUN-09 | NFR-09 | p95 165.6 ms | ≤ 300 ms | Yes |
| Writes (5,478 reqs, 0.11% err) | TS-73 | RUN-09 | NFR-09 | p95 165.2 ms | ≤ 300 ms | Yes |
| Search (3,220 reqs, 0.09% err) | TS-74 | RUN-09 | NFR-10 | p95 147.2 ms | ≤ 500 ms | Yes |
| Image upload (10 MiB, n = 20) | TS-75 | RUN-10 | NFR-11 | p95 0.16 s | ≤ 2 s | Yes |
| Video upload (100 MiB, n = 20) | TS-75 | RUN-10 | NFR-11 | p95 1.36 s | ≤ 10 s | Yes |
| Index freshness (n = 50, idle) | TS-76 | RUN-03, RUN-17 | NFR-12 | p95 ≤ 1.35 s | ≤ 5 s | Yes |
| AI timeout (mock slow) | TS-77 | RUN-11 | NFR-13 | `timeout` 60.57 s | failed 60–75 s | Yes |
| AI real-provider latency | TS-77 | RUN-12 | NFR-13 | Not run (R-10) | ≤ 10 s / ≤ 30 s | — |

**Reliability & fault tolerance (§3.3):** `TS-79` (`NFR-24`, `RUN-03`) **Passed**. `TS-91` (`NFR-21`, `RUN-03`, `RUN-14`), `TS-78` (`NFR-22`, `RUN-03`, `RUN-15`) and `TS-92` (`NFR-23`, `RUN-06`, `RUN-16a`–`RUN-16c`) passed automated suites on `c8ca5d0` but **Failed** manual fault injection on `8b974b4` (`FAULT-01`–`03`; `FAULT-04` resolved in `RUN-16b` — see §4.2 and [`tests/e2e/fault/README.md`](../tests/e2e/fault/README.md)).

**User Acceptance, Maintainability & Portability (§3.4):**

- **UAT (`RUN-04`, `c8ca5d0`):** 26/26 Playwright checks passed (Chromium, Firefox, WebKit + mobile 375 px) — **Passed** for `TS-81` (`NFR-28`), `TS-86` (`NFR-15`), `TS-87` (`NFR-16`, J1–J2 mobile / no `scrollWidth` / unrecorded 768 & 1280 px caveat), `TS-88` (`NFR-17`, delete dialogs; sign-out-all & archive unautomated), `TS-89` (`NFR-18`, 0 serious/critical axe-core findings in `#aic-main` on J4–J7; shell/post-card & keyboard caveat), `TS-90` (`NFR-20`), `TS-95` (`NFR-29`, profile 404).
- **Maintainability & portability:** `TS-80` (`NFR-27`, `RUN-01h`) **Passed** (95.00% ≥ 70%); `TS-93` (`NFR-25`, `RUN-03`) **Passed** (Alembic round-trip); `TS-94` (`NFR-26`, `RUN-01h`) **Passed** (boundaries & OpenAPI diff); `TS-96` (`NFR-30`, `RUN-13`) **Not run** (CI `docker` build passed; clean-clone start in WBS-13.1).

**Interpretation and next steps:** All Must FRs and measurable NFRs have implemented cases; 91/96 pass and backend coverage is 95.00% on `c8ca5d0`. Open tracking items are `FAULT-01`–`03` and `PERF-01` (GitHub issues to be filed post-freeze), `RUN-12` (R-10) and `RUN-13` (WBS-13.1). Tag `test-spec-v1.0` on `docs/test-spec` after PR review and merge.
