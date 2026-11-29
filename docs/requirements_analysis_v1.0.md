# Software Engineering — Requirements Specification

## Cover Page

| Field | Details |
|---|---|
| Course | BLG 411E — Software Engineering |
| Report name | Requirements Specification |
| Project title | AI Connect |
| Group | Pentabytes |
| Members | Alperen Kara (150230048), Kerem Kayabaş (150240032), Oğuzhan Gündoğdu (150230025), Ali Mert Kaya (150240022), Sami Kaan Tamer (150220026) |
| Instructors | Tolga Ovatman, Ayşe Tosun Kühn |
| Submission date | 2026-11-29 |
| Version | 1.2 |

## Change Log

| Version | Date | Author(s) | Section(s) affected | Change type | Description of change |
|---|---|---|---|---|---|
| 1.0 | 2026-11-08 | Pentabytes | 1–3 | Added | Initial requirements (functional, non-functional, use cases) from Charter v1.1 and Project Plan v1.1. |
| 1.1 | 2026-11-16 | Pentabytes | 2–3 | Updated | Added the community-admin model (UT-06, FR-83–FR-87, UC-31) and the text-safety rule (NFR-04). |
| 1.2 | 2026-11-29 | Pentabytes | 1–5 | Updated | Added §4 User Interface Model and §5 Flow Diagrams; review fixes for template conformance. |

---

## 1. Introduction

AI Connect is a browser-based social platform for people interested in AI. Members post (images or a video), publish Markdown articles with topics and tags, open *issues* for proposed solutions, and join *communities* run by their own admins. Administrators review requests and keep the taxonomy; search and recommendations aid discovery. An AI assistant analyzes media and drafts or edits text, published only after the member accepts. Notifications are optional.

It specifies the functional (`FR-##`), non-functional (`NFR-##`) and technical-constraint (`TC-##`) requirements, user types, scenarios, user stories, use cases, the UI model and the flow diagrams, from the Charter v1.1, Project Plan v1.1 and the ERD (WBS-1.3, D-01). **Out of scope:** direct messaging, stories/live, native apps, payments, model training, advanced media editing, autonomous AI publishing, and admin content moderation.

**Key terms.** *Taxonomy*: admin-maintained topics and tags; members pick interest tags. *`[deleted]` placeholder*: a deleted comment/reply that has replies keeps the thread but drops its text and author. *Interaction tag*: a tag a member recently engaged with (window is a Design-Spec value). *Home feed*: own and followed non-community posts, newest first.

---

## 2. System Requirements

### 2.1 Functional Requirements

Grouped by module; `member` includes `admin`. Each entry reads as *The system* **shall** (Must) or **should** (Should/Could) do what follows. Task and deliverable mapping is in the coverage matrix (§3.4.1).

**Account — T-04 · D-05, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-01 | shall register a member from a unique username, unique e-mail and policy password; display name = username. | Must | Member created; duplicate/invalid rejected. |
| FR-02 | shall issue access + refresh tokens on correct sign-in. | Must | Wrong credentials → generic error. |
| FR-03 | shall issue a new access token for a valid, non-revoked refresh token. | Must | Revoked/expired rejected. |
| FR-04 | shall revoke the current session on sign-out; others stay. | Must | That session rejected only. |
| FR-05 | shall show a profile: name, avatar, bio, interest tags, counts, newest-first posts (incl. community), articles, issues. | Must | All fields; only that user. |
| FR-06 | shall let a member edit their name, bio and interest tags (from the list), not username/e-mail. | Must | Saved; unknown tag/foreign edit refused. |
| FR-07 | shall store an avatar within allowed type and size. | Must | Bad type/size rejected. |
| FR-08 | shall allow edit/delete of content only by its author; a community admin may delete posts in their community (FR-85). | Must | Non-author → 403. |
| FR-09 | shall let only platform admins review/archive/delete communities and manage taxonomy; name/description shared with community admins (FR-49). | Must | Member → 403. |
| FR-10 | shall delete the account and its authored content and revoke all sessions on confirmation; replies-bearing nodes → `[deleted]`; requested communities remain. | Must | Sign-in fails; content gone. |

**Post & Feed — T-05 · D-06, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-11 | shall create a post from text (≤ max), images (≤ max) or one video; text or an attachment is required. | Must | Empty/mixed/over-limit rejected. |
| FR-12 | shall show a post with author, time, attachments, likes, AI-assisted label, comments. | Must | All fields shown. |
| FR-13 | shall let an author edit their own post text, marked edited. | Must | "Edited" marker. |
| FR-14 | shall delete a post with attachments, likes, comments. | Must | Gone everywhere. |
| FR-15 | shall let a member follow/unfollow another user; no self/duplicate. | Must | Self/duplicate rejected. |
| FR-16 | should show paginated follower/following lists. | Should | Match relations. |
| FR-17 | shall let a member like/unlike, at most one like each. | Must | Count ±1; repeat no effect. |
| FR-18 | shall let a member comment or reply, forming a threaded list. | Must | Nested chronologically. |
| FR-19 | shall let an author edit their own comment. | Must | "Edited" marker. |
| FR-20 | shall delete a childless comment, else keep `[deleted]` with replies. | Must | Placeholder kept. |
| FR-21 | shall build a home feed of own + followed non-community posts, newest first, no gaps. | Must | Exactly those, no duplicates. |

**Article & Taxonomy — T-06 · D-07, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-22 | shall publish an article from title, Markdown body, one topic, ≥1 tag. | Must | Missing field rejected. |
| FR-23 | should show a live preview of rendered Markdown while writing. | Should | Matches published. |
| FR-24 | shall let an author edit their own article (title, body, topic, tags). | Must | Saved. |
| FR-25 | shall delete a member's own article. | Must | Gone from lists/search. |
| FR-26 | shall show an article formatted with author, time, topic, tags. | Must | All fields. |
| FR-27 | shall list articles newest first, paginated, filter by topic/tag. | Must | Filters exact. |
| FR-28 | shall let an admin create/rename unique topics and delete an unused topic. | Must | Duplicate/in-use refused. |
| FR-29 | shall let an admin create/rename unique tags and delete a tag unused by articles/issues/profiles. | Must | Duplicate/in-use refused. |

**Issue — T-07 · D-08, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-30 | shall open an issue (*open*) from title, Markdown description, ≥1 tag. | Must | Missing field rejected. |
| FR-31 | shall show an issue with description, status, tags, threaded replies, solutions, accepted first. | Must | Accepted highlighted. |
| FR-32 | shall let a member reply to an open issue or a reply, threaded. | Must | Closed → rejected. |
| FR-33 | shall let a member propose solutions on an open issue, shown separately. | Must | Closed → rejected. |
| FR-34 | shall let the issue author accept one solution of an open issue; a new one replaces it. | Must | Non-author refused. |
| FR-35 | shall let the issue author close/reopen; acceptance survives reopen. | Must | Life-cycle passes. |
| FR-36 | shall let authors edit their own issue, replies and solutions while open. | Must | Closed edits refused. |
| FR-37 | shall delete a member's own issue with replies and solutions. | Must | Gone everywhere. |
| FR-38 | shall delete a childless reply, else keep `[deleted]` with replies. | Must | Placeholder kept. |
| FR-39 | shall delete a member's own solution; if accepted, the issue then has none. | Must | Acceptance cleared. |
| FR-40 | shall list issues newest first, filter by tag and status. | Must | Filters exact. |

**Community — T-08 · D-09, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-41 | shall store a request (*pending*) from a name (unique among pending/approved) and description. | Must | Taken name rejected. |
| FR-42 | shall show a member their requests' status and rejection reason. | Must | Others cannot see. |
| FR-43 | shall show pending requests oldest-first; on approval set *approved*, requester → first member and admin; refuse if requester gone. | Must | Deleted requester → 409. |
| FR-44 | shall reject a request with a required reason. | Must | No reason → refused. |
| FR-45 | shall show a paginated directory of approved communities (name, description, count). | Must | Only approved shown. |
| FR-46 | shall show any member an approved community page and feed; non-members read only. | Must | Bad-state → not available. |
| FR-47 | shall let a member join an approved community (role *member*) and leave; equal rights but admin actions. | Must | Bad-state join refused. |
| FR-48 | shall let only community members post (FR-11); community posts never appear in a home feed. | Must | Non-member refused. |
| FR-49 | shall let a community admin of it or a platform admin edit its name (unique) and description. | Must | Non-admin of it refused. |
| FR-50 | should archive a community: hidden from directory/search/feeds; no joins/posts; data kept. | Should | Join/post refused. |
| FR-83 | shall let a community admin, in their community, promote a member or demote an admin (self-demote if another remains). | Must | Non-admin → 403. |
| FR-84 | shall show a paginated member list with roles; a community admin removes a member (demote an admin first; may rejoin). | Must | Remove admin → 409; non-admin → 403. |
| FR-85 | shall let a community admin delete any post in their community with attachments, likes, comments. | Must | Other-community/non-admin → 403. |
| FR-86 | shall keep ≥1 community admin; on last admin's deletion, earliest-joined member succeeds, else archive. | Must | Last-admin leave/demote → 409. |
| FR-87 | should let a platform admin delete a community with memberships and posts (no data kept). | Should | Non-platform-admin → 403. |

**Search & Recommendation — T-09 · D-02, D-10, D-11, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-51 | shall return paginated keyword results across posts, articles, issues, approved communities, users, by relevance then newest, highlighted. | Must | All types ranked. |
| FR-52 | shall filter search by type, and by tag for articles/issues. | Must | Filters exact. |
| FR-53 | shall keep the index current on create/edit/delete/archive/approval. | Must | Timing NFR-12. |
| FR-54 | shall show "Suggested for you": others' articles/issues sharing an interest/interaction tag, newest first. | Must | None is own. |
| FR-55 | shall show "Who to follow": users sharing a tag or followed by a followed user; exclude self/followed. | Must | Rules hold. |
| FR-56 | should fill empty lists with newest items and most-followed users. | Should | Non-empty for new member. |

**AI Assistant — T-10 · D-12, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-57 | shall send prompt and media to the model API; store output as a suggestion. | Must | Mock yields a suggestion. |
| FR-58 | shall generate a post draft; store as a suggestion. | Must | No post created. |
| FR-59 | shall generate an edit of composer text or a post; store with a diff. | Must | Original unchanged. |
| FR-60 | shall accept a request immediately as *pending*, process in background. | Must | Other actions work. |
| FR-61 | shall show request status (*pending/running/completed/failed/cancelled*). | Must | Status correct. |
| FR-62 | shall, on error/timeout, set *failed* with a message and allow retry. | Must | Retry → new request. |
| FR-63 | shall cancel a pending or running request (*cancelled*); discard a late result. | Must | No late suggestion. |
| FR-64 | shall load an accepted suggestion into the composer; publish nothing. | Must | No post created. |
| FR-65 | shall open a suggestion in an inline editor; load confirmed text. | Must | No post changed. |
| FR-66 | shall discard a rejected suggestion; composer unchanged. | Must | Hidden. |
| FR-67 | shall keep completed suggestions until decided; show on return. | Must | Appears on return. |
| FR-68 | shall label suggestions AI-generated and posts from them "AI-assisted". | Must | Others unlabelled. |
| FR-69 | shall warn before the first AI request; proceed only after acknowledgement. | Must | Nothing sent before. |

**Notification (optional) — T-11 · D-13, D-14**

| ID | Requirement | Pri | Accept |
|---|---|---|---|
| FR-70 | should notify a comment author of a reply (`comment_reply`). | Could | One per reply. |
| FR-71 | should notify an issue author of a reply (`issue_reply`). | Could | One per reply. |
| FR-72 | should notify an issue author of a proposed solution (`solution_proposed`). | Could | One per solution. |
| FR-73 | should notify a solution author on acceptance (`solution_accepted`). | Could | One per acceptance. |
| FR-74 | should notify a community's admins of a join (`community_join`). | Could | One per admin per join. |
| FR-75 | should notify a requester on approval (`community_approved`). | Could | One per approval. |
| FR-76 | should notify a requester on rejection, with reason (`community_rejected`). | Could | One with reason. |
| FR-77 | should send no notification for actions on one's own content. | Could | Self-reply → none. |
| FR-78 | should deliver notifications live to all of the member's sessions. | Could | Timing NFR-14. |
| FR-79 | should store offline notifications; show with the count at next sign-in. | Could | Count correct. |
| FR-80 | should reconnect and show notifications missed meanwhile. | Could | All shown. |
| FR-81 | should show a newest-first, paginated list linking to the content. | Could | Order/links correct. |
| FR-82 | should show an unread counter; mark one or all read. | Could | Resets on read. |

**Notes.** Except FR-01–FR-03, every requirement needs a signed-in user. Platform admins are seeded and never edit others' content. Markdown in article/issue text, replies and solutions is stored as entered and rendered safely (NFR-04). Design-Spec values: password policy, token lifetimes, rate limits, upload limits, post length, suggestion retention.

### 2.2 Non-functional Requirements

Each reads as *The system* **shall** (or **should** where marked optional).

| ID | Attribute | Requirement | Applies to | Verify |
|---|---|---|---|---|
| NFR-01 | Security | shall store passwords only as salted adaptive one-way hashes (Argon2/bcrypt). | FR-01, 02, 10 | DB inspection. |
| NFR-02 | Security | shall make access tokens live shorter than refresh and reject revoked/expired. | FR-02–04, 10 | Token tests. |
| NFR-03 | Security | shall authorize every write and admin operation on the server. | Whole system | Per-op tests. |
| NFR-04 | Security | shall store text as entered after normalization; render plain text as text; render Markdown without raw HTML, only `http`/`https`/`mailto` links. | Text inputs | Every payload of `tests/security/xss_payloads.txt` shows as text or is dropped; none executes. |
| NFR-05 | Security | shall accept uploads only within allowed type/size and serve media via time-limited links. | FR-07, 11, 57 | Abuse tests. |
| NFR-06 | Security | shall keep secrets out of the repo and read them from the environment. | Whole system | Secret scan. |
| NFR-07 | Security | shall rate-limit sign-in and AI requests and refuse over-limit (429). | FR-02, 57–59 | Limit test. |
| NFR-08 | Security | shall have no open high-severity findings at release. | Whole system | CI scan/audit. |
| NFR-09 | Performance | shall, for 100 users on the demo setup, keep feed/read/non-media writes p95 ≤ 300 ms. | FR-05, 12, 17, 18, 21 | Load test. |
| NFR-10 | Performance | shall, under the same load, keep search p95 ≤ 500 ms. | FR-51, 52 | Load test. |
| NFR-11 | Performance | shall, on the demo setup, keep max image upload p95 ≤ 2 s and video ≤ 10 s. | FR-07, 11 | Timing test. |
| NFR-12 | Performance | shall index/de-index content within 5 s. | FR-53 | Timing test. |
| NFR-13 | Performance | shall return AI suggestions ≤ 10 s (text/image), ≤ 30 s (video); 60 s → *failed*. | FR-57–62 | Timing/timeout test. |
| NFR-14 | Performance (opt.) | should deliver a notification to every session within 2 s. | FR-78 | Two-browser E2E. |
| NFR-15 | Usability | shall not block any screen on an AI result. | FR-60, 61 | E2E. |
| NFR-16 | Usability | shall show no horizontal scroll at phone (<768), tablet (768–991), desktop (≥992). | Whole UI | 375/768/1280 px. |
| NFR-17 | Usability | shall show a clear message per error/loading state and confirm before deletion and archiving. | Whole UI | E2E. |
| NFR-18 | Accessibility | shall meet WCAG 2.1 AA on main journeys (contrast, labels, keyboard, alt text). | Main journeys | Auto + keyboard. |
| NFR-19 | Usability | shall present the interface in English. | Whole UI | Inspection. |
| NFR-20 | Compatibility | shall support current Chrome, Edge, Firefox, Safari (desktop/mobile). | Whole UI | Cross-browser E2E. |
| NFR-21 | Reliability | shall report service health and restart after a crash. | Whole system | Auto-restart test. |
| NFR-22 | Reliability | shall keep core features (FR-01–50, 83–87) working when model/search/broker is down; missed index events catch up. | FR-01–63, 83–87 | Fault injection. |
| NFR-23 | Reliability | shall, when the media-store is down, fail uploads cleanly; when the session-store is down, refuse sign-in/refresh; when the DB is down, return "service unavailable". | Whole system | Fault injection. |
| NFR-24 | Reliability | shall process events idempotently and retry them. | FR-53, 70–76 | Duplicate/failure tests. |
| NFR-25 | Maintainability | shall change schema only via reversible versioned migrations. | Whole system | CI up/down. |
| NFR-26 | Maintainability | shall keep one module per area owning its data, interacting via services/events, with the API contract as source of truth. | Whole system | Boundary/contract tests. |
| NFR-27 | Maintainability | shall keep backend coverage ≥ 70%. | Backend | CI gate. |
| NFR-28 | Responsible AI | shall never publish AI output without a member action and send the provider only what the request needs. | FR-57–69 | E2E + payload review. |
| NFR-29 | Privacy | shall let members delete all authored content and their account. | FR-10, 14, 20, 25, 37–39 | Deletion E2E. |
| NFR-30 | Portability | shall start the full system with one command on a 16 GB laptop. | Whole system | Clean-clone check. |

*Demo setup* = the full system on one 16 GB laptop. Review-added values (NFR-11, 13, 16, 18, the interaction-tag window) need confirmation. Free/student API tiers only, with a mock fallback.

**Stack and constraints.** Backend: Python/FastAPI/SQLAlchemy on PostgreSQL (Alembic migrations); JWT access/refresh with a Redis revocation list and feed cache; Argon2/bcrypt hashing; MinIO with presigned URLs; Elasticsearch; Apache Kafka (content events and AI jobs); WebSocket real-time; React/Vite/Bootstrap responsive frontend; Docker Compose. Process: GitHub with reviewed PRs and CI (lint, tests, coverage, audit); free/student tiers only; code freeze 2026-12-25.

---

## 3. Use Cases

### 3.1 User Types

| ID | Actor | Description / responsibilities | Goals / typical actions | Related FRs |
|---|---|---|---|---|
| UT-01 | Guest | Unauthenticated visitor. | Register; sign in. | FR-01, 02 |
| UT-02 | Member | Registered user; authors and manages own content ("issue author"/"requester" are per-item relations). | Post, follow, like, comment; write articles and issues; join communities; search; use the AI assistant. | FR-01–82 |
| UT-04 | Administrator | Platform admin (seeded); member rights plus community review/archive/delete and taxonomy; no content moderation. | Review requests; manage topics and tags; archive or delete communities. | FR-09, 28, 29, 43, 44, 50, 87 |
| UT-05 | External Model API | Third-party AI service via the AI module; secondary actor, never initiates. | Return inference, draft or edit output. | FR-57–59 |
| UT-06 | Community Admin | A member with the *admin* role in one community (specialization of Member), by approval or promotion. | Edit the community; promote/demote admins; remove members; delete its posts. | FR-49, 83–86 |

UT-03 (old owner role) is retired. Platform and community roles are independent; a platform admin gains community rights only as a community admin. Authorship is per item (FR-08); only the issue author accepts a solution or closes/reopens (FR-34, FR-35).

### 3.2 User Scenarios

#### Personas

| ID | Name | User type | Goals and context | Relevant needs or constraints |
|---|---|---|---|---|
| P-01 | Elif | UT-02 Member | ML student; posts results and tutorials. | Quick media posts and tags. |
| P-02 | Burak | UT-02 Member | Backend dev deploying LLMs; asks and answers. | Issues, solutions and search. |
| P-03 | Selin | UT-02 Member / UT-06 Community Admin | Runs a paper-reading club; wants a community. | Community approval and moderation. |
| P-04 | Emre | UT-04 Administrator | Reviews requests; maintains taxonomy. | A clear admin review queue. |
| P-05 | Deniz | UT-01 Guest | First-time visitor. | Easy sign-up and a first follow. |

#### Scenario Narratives

Full step-by-step flows are in §3.4.

**SC-01 — Join and settle in**
Persona: P-05 — Deniz (Guest → Member). Related requirements: FR-01–07, 10, 56.
Deniz signs up, signs in and edits his profile, interest tags and avatar. His empty feed shows fallback recommendations, so he follows a user, then signs out on one device; later he deletes a throwaway account and its content.

**SC-02 — Post and converse**
Persona: P-01 — Elif. Related requirements: FR-08, 11–21.
Elif posts a chart, follows a researcher and comments on a thread. Only she can edit her own post and comments; a reply she deletes that still has children becomes a `[deleted]` placeholder.

**SC-03 — Write an article**
Persona: P-01 — Elif. Related requirements: FR-22–27.
Elif writes a tagged Markdown article with live preview and publishes it under a topic, then edits it later. Readers browse and filter articles by topic and tag.

**SC-04 — Resolve an issue**
Persona: P-02 — Burak. Related requirements: FR-30–40.
Burak opens a tagged issue, gathers replies and proposed solutions, accepts the one that works and closes it. Reopening later keeps the accepted solution.

**SC-05 — Run a community**
Persona: P-03 — Selin (Community Admin). Related requirements: FR-41–49, 83–86.
Selin's community request is approved and she becomes its first admin. She promotes a helper to admin, deletes an off-topic post, edits the description and removes a disruptive member.

**SC-06 — Discover**
Persona: P-02 — Burak. Related requirements: FR-51–56.
Burak searches across posts, articles, issues, communities and users with filters, and sees "Suggested for you" and "Who to follow" from shared tags and his follow graph.

**SC-07 — Use the AI assistant**
Persona: P-01 — Elif. Related requirements: FR-57–69.
Elif acknowledges the AI notice, runs a background inference on her image, reviews and edits the suggestion, and publishes an "AI-assisted" post. A failed request can be retried and a pending one cancelled.

**SC-08 — Administer the platform**
Persona: P-04 — Emre (Administrator). Related requirements: FR-09, 28, 29, 43, 44, 49, 50, 87.
Emre reviews the oldest pending requests, approves or rejects them with a reason, manages topics and tags, and archives or deletes a community. He cannot edit or delete members' content.

**SC-09 — Stay notified**
Persona: P-03 — Selin. Related requirements: FR-70–82.
Selin receives live notifications about replies, solutions and community activity. Those arriving while she is away appear with an unread count on return and reset when she marks them read.

#### User Stories Linked to the Project Plan

One per user-facing WBS activity; acceptance is verified via §2.1 and §3.4.

| US | WBS | SC | Story | FRs |
|---|---|---|---|---|
| US-01 | WBS-4.1 | SC-01 | As a guest, I want to register so that I can use the platform. | FR-01 |
| US-02 | WBS-4.1 | SC-01 | As a member, I want to sign in and out securely so that my session is protected. | FR-02–04 |
| US-03 | WBS-4.2 | SC-02 | As a member, I want only me to change my content so that others cannot alter it. | FR-08, 85 |
| US-04 | WBS-4.2 | SC-08 | As an administrator, I want admin-only community/taxonomy control so that the platform stays curated. | FR-09 |
| US-05 | WBS-4.3 | SC-01 | As a member, I want to edit my profile and avatar so that my identity is current. | FR-06, 07 |
| US-06 | WBS-4.3 | SC-02 | As a member, I want to view a user's profile and content so that I can learn about them. | FR-05, 16 |
| US-07 | WBS-4.3 | SC-01 | As a member, I want to delete my account and content so that I can leave. | FR-10 |
| US-08 | WBS-4.4 | SC-01 | As a member, I want clear account pages so that I can manage my account. | FR-01–07, 10 |
| US-09 | WBS-5.1 | SC-02 | As a member, I want to create/edit/delete posts with media so that I can share. | FR-11–14 |
| US-10 | WBS-5.2 | SC-02 | As a member, I want to follow/unfollow users so that I curate my feed. | FR-15, 16 |
| US-11 | WBS-5.3 | SC-02 | As a member, I want to like and comment in threads so that I can engage. | FR-17–20 |
| US-12 | WBS-5.4 | SC-02 | As a member, I want a newest-first home feed so that I see fresh posts. | FR-21 |
| US-13 | WBS-5.5 | SC-02 | As a member, I want feed/composer/post/user pages so that social flows are usable. | FR-11–21 |
| US-14 | WBS-6.1 | SC-03 | As a member, I want to publish/edit/delete articles so that I can write long-form. | FR-22, 24, 25 |
| US-15 | WBS-6.1 | SC-08 | As an administrator, I want to manage topics and tags so that content is organized. | FR-28, 29 |
| US-16 | WBS-6.2 | SC-03 | As a member, I want an editor with preview and article browsing so that writing is easy. | FR-22–27 |
| US-17 | WBS-7.1 | SC-04 | As a member, I want to open a tagged issue with replies/solutions so that I get help. | FR-30–33 |
| US-18 | WBS-7.1 | SC-04 | As an issue author, I want to accept a solution and close/reopen so that I resolve it. | FR-31, 34, 35 |
| US-19 | WBS-7.1 | SC-04 | As a member, I want to edit/delete my issue content so that I can correct it. | FR-36–39 |
| US-20 | WBS-7.2 | SC-04 | As a member, I want to browse/filter issues and run the life-cycle so that I track them. | FR-30–40 |
| US-21 | WBS-8.1 | SC-05 | As a member, I want to request a community and track status so that I can start one. | FR-41–43 |
| US-22 | WBS-8.1 | SC-08 | As an administrator, I want to approve/reject requests so that communities are vetted. | FR-43, 44 |
| US-23 | WBS-8.1 | SC-05 | As a member, I want to join, post in and read communities so that I take part. | FR-45–48 |
| US-24 | WBS-8.1 | SC-08 | As an administrator, I want to edit/archive/delete communities so that I can govern them. | FR-09, 49, 50, 87 |
| US-25 | WBS-8.2 | SC-05 | As a member, I want the directory, request form and community pages so that I navigate communities. | FR-41, 42, 45–48, 83, 84 |
| US-26 | WBS-9.1 | SC-06 | As a member, I want new content searchable quickly so that I find recent items. | FR-53 |
| US-27 | WBS-9.2 | SC-06 | As a member, I want to search all types with filters so that I find anything. | FR-51, 52 |
| US-28 | WBS-9.3 | SC-06 | As a member, I want content and people recommendations so that I discover more. | FR-54–56 |
| US-29 | WBS-9.4 | SC-06 | As a member, I want recommendation widgets so that discovery is on my home. | FR-54, 55 |
| US-30 | WBS-10.1 | SC-07 | As a member, I want background AI with graceful failure so that the UI stays responsive. | FR-60–63 |
| US-31 | WBS-10.2 | SC-07 | As a member, I want AI to analyze my image/video so that I get insights. | FR-57, 68, 69 |
| US-32 | WBS-10.3 | SC-07 | As a member, I want AI to draft/edit my text so that I write faster. | FR-58, 59 |
| US-33 | WBS-10.4 | SC-07 | As a member, I want to accept/edit/reject suggestions so that I stay in control. | FR-64–68 |
| US-34 | WBS-11.1 | SC-09 | As a member, I want to be notified of replies/solutions/communities so that I keep up. | FR-70–77 |
| US-35 | WBS-11.2 | SC-09 | As a member, I want live notifications with an unread count so that I react promptly. | FR-78–82 |
| US-36 | WBS-8.1 | SC-05 | As a community admin, I want to manage my community's members and posts so that I moderate it. | FR-08, 83–86 |

Internal/technical activities (T-01–T-03, T-12, T-13) have no user story; they are covered by the NFRs, technical constraints and deliverables.

---

### 3.3 Use Case Diagrams

Mermaid flowchart notation: actors are rectangles, use cases rounded nodes in the system boundary, and «include»/«extend»/"is a" are dashed labelled arrows. A whole-system diagram is followed by one per module; coverage is in matrix 3.4.1.


#### 3.3.1 Whole-System Use Case Diagram

```mermaid
flowchart LR
    Guest["UT-01 Guest"]
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]
    ModelAPI["UT-05 External Model API"]
    CAdmin["UT-06 Community Admin"]

    subgraph System["AI Connect"]
        UC01(["UC-01: Register account"])
        UC02(["UC-02: Sign in / sign out"])
        UC03(["UC-03: Manage own profile"])
        UC04(["UC-04: View user profile"])
        UC05(["UC-05: Delete account"])
        UC06(["UC-06: Create post"])
        UC07(["UC-07: Edit or delete own post"])
        UC08(["UC-08: Follow / unfollow user"])
        UC09(["UC-09: Like and comment"])
        UC10(["UC-10: Read home feed"])
        UC11(["UC-11: Publish article"])
        UC12(["UC-12: Edit or delete own article"])
        UC13(["UC-13: Browse and read articles"])
        UC15(["UC-15: Open issue"])
        UC16(["UC-16: Browse and filter issues"])
        UC17(["UC-17: Reply / propose solution"])
        UC18(["UC-18: Edit or delete own issue content"])
        UC19(["UC-19: Manage issue status"])
        UC20(["UC-20: Request community"])
        UC22(["UC-22: Join / leave community"])
        UC23(["UC-23: Post in community and read its feed"])
        UC25(["UC-25: Search content"])
        UC26(["UC-26: View recommendations"])
        subgraph AIBox[" "]
            UC27(["UC-27: Get AI media inference"])
            UC28(["UC-28: Get AI draft or edit"])
            UC29(["UC-29: Review AI suggestion"])
        end
        UC30(["UC-30: Receive notifications (optional)"])
        UC14(["UC-14: Manage topics and tags"])
        UC21(["UC-21: Review community request"])
        UC24(["UC-24: Manage community"])
        UC31(["UC-31: View/manage community members"])
    end

    Admin -.->|is a| Member
    CAdmin -.->|is a| Member

    Guest --> UC01
    Guest --> UC02
    Member --> UC02
    Member --> UC03
    Member --> UC04
    Member --> UC05
    Member --> UC06
    Member --> UC07
    Member --> UC08
    Member --> UC09
    Member --> UC10
    Member --> UC11
    Member --> UC12
    Member --> UC13
    Member --> UC15
    Member --> UC16
    Member --> UC17
    Member --> UC18
    Member --> UC19
    Member --> UC20
    Member --> UC22
    Member --> UC23
    Member --> UC25
    Member --> UC26
    Member --> UC27
    Member --> UC28
    Member --> UC29
    Member --> UC30
    Member --> UC31
    Admin --> UC14
    Admin --> UC21
    Admin --> UC24
    CAdmin --> UC24
    CAdmin --> UC31
    UC29 -.->|«extend»| UC27
    UC29 -.->|«extend»| UC28
    UC26 -.->|«extend»| UC10
    UC08 -.->|«extend»| UC26
    UC27 --- ModelAPI
    UC28 --- ModelAPI
```

*Whole system: guests register and sign in; members use every feature; administrators and community admins specialize Member. The review step (UC-29) extends the AI requests (UC-27/UC-28), which call the Model API.*

#### 3.3.2 Functionality-Specific Use Case Diagram — Account

```mermaid
flowchart LR
    Guest["UT-01 Guest"]
    Member["UT-02 Member"]

    subgraph Account["Account Module"]
        UC01(["UC-01: Register account"])
        UC02(["UC-02: Sign in / sign out"])
        UC03(["UC-03: Manage own profile"])
        UC04(["UC-04: View user profile"])
        UC05(["UC-05: Delete account"])
    end

    Guest --> UC01
    Guest --> UC02
    Member --> UC02
    Member --> UC03
    Member --> UC04
    Member --> UC05
```

*Account: a guest registers and signs in; a member views and edits their profile and may delete the account.*
**Functionality covered:** T-04 (FR-01–10, UC-01–05).

#### 3.3.3 Functionality-Specific Use Case Diagram — Post & Feed

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph PostFeed["Post & Feed Module"]
        UC06(["UC-06: Create post"])
        UC07(["UC-07: Edit or delete own post"])
        UC08(["UC-08: Follow / unfollow user"])
        UC09(["UC-09: Like and comment"])
        UC10(["UC-10: Read home feed"])
    end

    Member --> UC06
    Member --> UC07
    Member --> UC08
    Member --> UC09
    Member --> UC10
```

*Post & Feed: a member creates and manages posts, follows users, likes and comments, and reads the home feed.*
**Functionality covered:** T-05 (FR-11–21, UC-06–10).

#### 3.3.4 Functionality-Specific Use Case Diagram — Articles and Taxonomy

```mermaid
flowchart LR
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]

    subgraph Articles["Article Module"]
        UC11(["UC-11: Publish article"])
        UC12(["UC-12: Edit or delete own article"])
        UC13(["UC-13: Browse and read articles"])
        UC14(["UC-14: Manage topics and tags"])
    end

    Admin -.->|is a| Member
    Member --> UC11
    Member --> UC12
    Member --> UC13
    Admin --> UC14
```

*Articles & Taxonomy: members publish, edit and read articles; an administrator manages topics and tags.*
**Functionality covered:** T-06 (FR-22–29, UC-11–14).

#### 3.3.5 Functionality-Specific Use Case Diagram — Issues

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Issues["Issue Module"]
        UC15(["UC-15: Open issue"])
        UC16(["UC-16: Browse and filter issues"])
        UC17(["UC-17: Reply / propose solution"])
        UC18(["UC-18: Edit or delete own issue content"])
        UC19(["UC-19: Manage issue status"])
    end

    Member --> UC15
    Member --> UC16
    Member --> UC17
    Member --> UC18
    Member --> UC19
```

*Issues: a member opens, browses, answers and manages the status of issues.*
**Functionality covered:** T-07 (FR-30–40, UC-15–19).

#### 3.3.6 Functionality-Specific Use Case Diagram — Communities

```mermaid
flowchart LR
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]
    CAdmin["UT-06 Community Admin"]

    subgraph Communities["Community Module"]
        UC20(["UC-20: Request community"])
        UC21(["UC-21: Review community request"])
        UC22(["UC-22: Join / leave community"])
        UC23(["UC-23: Post in community and read its feed"])
        UC24(["UC-24: Manage community"])
        UC31(["UC-31: View/manage community members"])
    end

    Admin -.->|is a| Member
    CAdmin -.->|is a| Member
    Member --> UC20
    Member --> UC22
    Member --> UC23
    Admin --> UC21
    Admin --> UC24
    CAdmin --> UC24
    CAdmin --> UC31
    Member --> UC31
```

*Communities: members request, join and post; an administrator reviews requests and, with a community admin, manages a community (UC-24); a community admin also manages its members.*
**Functionality covered:** T-08 (FR-41–50, 83–87, UC-20–24, 31).

#### 3.3.7 Functionality-Specific Use Case Diagram — Search and Recommendations

```mermaid
flowchart LR
    Member["UT-02 Member"]
    UC08(["UC-08: Follow / unfollow user (Post & Feed)"])
    UC10(["UC-10: Read home feed (Post & Feed)"])

    subgraph SearchRec["Search & Recommendation Modules"]
        UC25(["UC-25: Search content"])
        UC26(["UC-26: View recommendations"])
    end

    Member --> UC25
    Member --> UC26
    UC26 -.->|«extend»| UC10
    UC08 -.->|«extend»| UC26
```

*Search & Recommendation: a member searches and views recommendations; recommendations (UC-26) extend the home feed (UC-10), and following (UC-08) extends recommendations. UC-08/UC-10 are owned by Post & Feed.*
**Functionality covered:** T-09 (FR-51–56, UC-25, 26).

#### 3.3.8 Functionality-Specific Use Case Diagram — AI Assistant

```mermaid
flowchart LR
    Member["UT-02 Member"]
    ModelAPI["UT-05 External Model API"]

    subgraph AI["AI Assistant Module"]
        UC27(["UC-27: Get AI media inference"])
        UC28(["UC-28: Get AI draft or edit"])
        UC29(["UC-29: Review AI suggestion"])
    end

    Member --> UC27
    Member --> UC28
    Member --> UC29
    UC29 -.->|«extend»| UC27
    UC29 -.->|«extend»| UC28
    UC27 --- ModelAPI
    UC28 --- ModelAPI
```

*AI Assistant: a member requests inference or a draft/edit and reviews the suggestion; the review (UC-29) extends UC-27/UC-28, which call the Model API.*
**Functionality covered:** T-10 (FR-57–69, UC-27–29).

#### 3.3.9 Functionality-Specific Use Case Diagram — Notifications (optional)

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Notif["Notification Module (optional)"]
        UC30(["UC-30: Receive notifications"])
    end

    Member --> UC30
```

*Notifications (optional): a member receives typed notifications of others' actions.*
**Functionality covered:** T-11 (FR-70–82, UC-30).

---

### 3.4 Use Cases

#### 3.4.1 Coverage Matrix

| Task | FRs | Use cases | Deliverables | Scenarios |
|---|---|---|---|---|
| T-01 | — | — | D-01 | — |
| T-02 | — | — | D-02 | — |
| T-03 | — | — | D-03, D-04 | — |
| T-04 | FR-01–10 | UC-01–05 | D-05, D-14 | SC-01, 02, 08 |
| T-05 | FR-11–21 | UC-06–10 | D-06, D-14 | SC-02 |
| T-06 | FR-22–29 | UC-11–14 | D-07, D-14 | SC-03, 08 |
| T-07 | FR-30–40 | UC-15–19 | D-08, D-14 | SC-04 |
| T-08 | FR-41–50, 83–87 | UC-20–24, 31 | D-09, D-14 | SC-05, 08 |
| T-09 | FR-51–56 | UC-25, 26 | D-02, D-10, D-11, D-14 | SC-01, 06 |
| T-10 | FR-57–69 | UC-27–29 | D-12, D-14 | SC-07 |
| T-11 | FR-70–82 | UC-30 | D-13, D-14 | SC-09 |
| T-12 | — | — | D-15 | — |
| T-13 | — | — | D-16, D-01 | — |

T-01–T-03, T-12 and T-13 are non-functional tasks with no FR/UC; they deliver documentation (D-01), infrastructure (D-02), UI/data design (D-03, D-04), tests (D-15) and release (D-16), verified by the NFRs and technical constraints. Every functional task ships its backend deliverable plus the web frontend (D-14).

#### 3.4.2 Use-Case Summary

Each row gives actor, FRs, pre-condition, main flow, key alternative/exception and post-condition. One use case per module (UC-02, 06, 11, 19, 25, 29, 30, 31) is expanded in §3.4.3.

| UC | Name | Actor | FRs | Pre | Main flow | Alt / exception | Post |
|---|---|---|---|---|---|---|---|
| UC-01 | Register account | Guest | FR-01 | On sign-up | Submit username/e-mail/password → validate → create member (name=username) → open sign-in. | Taken/weak input → field error. | Member exists; no session. |
| UC-03 | Manage own profile | Member | FR-06, 07 | Signed in | Edit name/bio/interest tags/avatar → validate → save. | Invalid avatar → previous kept. | Profile saved. |
| UC-04 | View user profile | Member | FR-05, 16 | Signed in | Open user → identity, counts, Follow, newest-first content (paged). | Deleted user → unavailable. | No change. |
| UC-05 | Delete account | Member | FR-10, 53, 86 | Signed in | Confirm with password → delete account and content (replies-bearing → `[deleted]`) → revoke sessions, de-index. | Cancel → nothing; last admin → succession/archive. | Account and content gone. |
| UC-07 | Edit/delete own post | Member (author) | FR-08, 13, 14, 53 | Author | Edit text → marked, re-indexed; or delete (with media, likes, comments). | Non-author → 403. | Post updated or removed. |
| UC-08 | Follow/unfollow | Member | FR-15 | Sees a user | Follow → relation, counts, posts enter feed; unfollow reverses. | Self/duplicate → rejected. | Follow relation updated. |
| UC-09 | Like and comment | Member | FR-08, 17–20 | Sees post | Like (±1) → comment/reply threaded → edit/delete own (→ remove or `[deleted]`). | Empty → none; other's → refused. | Like/comment saved. |
| UC-10 | Read home feed | Member | FR-12, 21 | Signed in | Open home → own+followed non-community posts, newest first, no gaps → open a thread. | Empty → prompt + recommendations. | No change. |
| UC-12 | Edit/delete own article | Member (author) | FR-08, 24, 25, 53 | Author | Edit fields → save; or delete → gone from lists/search. | Non-author → refused. | Article updated or removed. |
| UC-13 | Browse/read articles | Member | FR-26, 27 | Signed in | List newest first → filter by topic/tag → open one formatted. | Deleted → unavailable. | No change. |
| UC-14 | Manage topics/tags | Administrator | FR-09, 28, 29 | Platform admin | Create/rename a unique topic/tag → appears in pickers → delete an unused one. | Duplicate/in-use/non-admin → refused. | Taxonomy updated. |
| UC-15 | Open issue | Member | FR-30, 53 | Signed in | Write title + Markdown + tags → submit → store *open*, list, index. | Missing field → rejected. | Issue *open*, indexed. |
| UC-16 | Browse/filter issues | Member | FR-31, 40 | Signed in | List newest first → filter by tag/status → open with replies/solutions, accepted first. | Deleted → unavailable. | No change. |
| UC-17 | Reply / propose solution | Member | FR-32, 33, 53 | Issue *open* | Reply threaded, or propose a solution (separate) → store, index. | Closed/empty → refused. | Reply/solution saved. |
| UC-18 | Edit/delete issue content | Member (author) | FR-08, 36–39 | Author; edit needs *open* | Edit own issue/reply/solution; or delete (reply → `[deleted]`, solution clears acceptance). | Non-author or closed edit → refused. | Content edited or removed. |
| UC-20 | Request community | Member | FR-41–43 | Signed in | Submit name + description → check name → store *pending* (reviewed in UC-21). | Name taken → rejected. | Request *pending*. |
| UC-21 | Review request | Administrator | FR-09, 43, 44, 53 | Platform admin | Open pending (oldest) → approve (active, requester admin) or reject with a reason. | Deleted requester → 409; non-admin → refused. | Request approved/rejected. |
| UC-22 | Join/leave community | Member | FR-45–47, 86 | Approved community | Join (role member, count +1); leave keeps posts; non-members read only. | Bad-state join; last admin leave → 409. | Membership updated. |
| UC-23 | Post in / read community | Member | FR-11, 46, 48, 53 | Member to post | Read feed → a member posts (FR-11) → in community feed/profile/search, never home feed. | Non-member/archived → refused. | Community post stored. |
| UC-24 | Manage community | Administrator; Community Admin | FR-09, 49, 50, 53, 87 | Admin of it / platform admin | Edit name (unique)/description; platform admin may archive (keep data) or delete (remove data). | Non-admin edit/archive/delete, duplicate → refused. | Community updated/archived/deleted. |
| UC-26 | View recommendations | Member | FR-54–56 | Signed in | Open home → "Suggested for you"/"Who to follow" by shared tags/follow graph, excluding self/followed. | None → newest + most-followed. | No change. |
| UC-27 | AI media inference | Member; Model API | FR-57, 60–63, 67, 69 | Media attached | Acknowledge notice → *pending*, background → API → store suggestion → review (UC-29). | Error/timeout → *failed*; cancel → *cancelled*; no notice → nothing sent. | Suggestion stored or request ended. |
| UC-28 | AI draft or edit | Member; Model API | FR-58–63, 67, 69 | Notice acknowledged | Request a draft or edit → *pending*, background → store suggestion (edit as diff) → review (UC-29); no post changed. | Error/timeout → *failed*; cancel → *cancelled*. | Suggestion stored or request ended. |

#### 3.4.3 Detailed Use Cases

One detailed use case per module (Template §3.4), with Actor/System steps and alternative (A) / exception (E) flows; the rest are summarised in §3.4.2.

##### UC-02 — Sign in / out
| Field | Value |
|---|---|
| Goal | Authenticate a member and end sessions securely |
| Actors | UT-01 Guest, UT-02 Member |
| Task · FRs | T-04 · FR-02–04 |

**Pre-condition:** the actor has a registered account.
**Main flow:** 1. **Actor:** enters an identifier (username or e-mail) and password. 2. **System:** verifies credentials, issues access + refresh tokens and opens the home feed. 3. **Actor:** keeps using the app; the client renews the access token via the refresh token. 4. **Actor:** signs out. 5. **System:** revokes the current session only.
**A1 (step 3):** a valid, non-revoked refresh token yields a new access token.
**E1 (step 2):** bad credentials show a generic error; too many attempts return 429 with a retry wait; a revoked or expired refresh token forces re-authentication.
**Post-condition:** a session is active, or the current session is revoked.

##### UC-06 — Create post
| Field | Value |
|---|---|
| Goal | Publish a post to the author's feeds and search |
| Actors | UT-02 Member |
| Task · FRs | T-05 · FR-11, 12, 21, 53, 68 |

**Pre-condition:** signed in.
**Main flow:** 1. **Actor:** writes text and/or attaches images or one video. 2. **System:** validates length, type and size and uploads media. 3. **Actor:** publishes. 4. **System:** stores the post, shows it in the home feed and profile and indexes it.
**A1 (step 1):** the member runs the AI assistant (UC-27/28) and loads an accepted suggestion, which marks the post AI-assisted (FR-68).
**E1 (step 2):** an empty post, images and a video together, or over-limit input is rejected with a message; the text is kept.
**Post-condition:** a post is live and indexed, or nothing is created.

##### UC-11 — Publish article
| Field | Value |
|---|---|
| Goal | Publish a Markdown article under a topic and tags |
| Actors | UT-02 Member |
| Task · FRs | T-06 · FR-22, 23, 53 |

**Pre-condition:** signed in.
**Main flow:** 1. **Actor:** writes a title and Markdown body with live preview and picks one topic and at least one tag. 2. **Actor:** publishes. 3. **System:** validates the fields and taxonomy, stores the article, lists it and indexes it.
**A1 (step 1):** the author keeps editing a draft before publishing.
**E1 (step 2):** a missing field or an unknown topic/tag is rejected; input is kept.
**Post-condition:** the article is published and searchable, or nothing is stored.

##### UC-19 — Manage issue status
| Field | Value |
|---|---|
| Goal | Let the issue author accept a solution and open/close the issue |
| Actors | UT-02 Member (issue author) |
| Task · FRs | T-07 · FR-31, 34, 35 |

**Pre-condition:** the actor authored an open issue with proposed solutions.
**Main flow:** 1. **Actor:** accepts one proposed solution. 2. **System:** marks it accepted and shows it first. 3. **Actor:** closes the issue. 4. **System:** sets the status to closed. 5. **Actor:** later reopens it. 6. **System:** reopens the issue, keeping the accepted solution.
**A1 (step 1):** accepting a different solution replaces the previous acceptance.
**E1 (any step):** an action by a non-author is refused.
**Post-condition:** the issue's status and accepted solution are updated.

##### UC-25 — Search content
| Field | Value |
|---|---|
| Goal | Find content and people across the platform |
| Actors | UT-02 Member |
| Task · FRs | T-09 · FR-51–53 |

**Pre-condition:** signed in.
**Main flow:** 1. **Actor:** enters a keyword. 2. **System:** returns ranked, highlighted results across posts, articles, issues, approved communities and users. 3. **Actor:** filters by type, and by tag for articles and issues.
**A1 (step 3):** the member narrows the results to a single type.
**E1 (step 2):** no match shows a "no results" state.
**Post-condition:** results are displayed; no data changes.

##### UC-29 — Review AI suggestion
| Field | Value |
|---|---|
| Goal | Decide on a completed AI suggestion without auto-publishing |
| Actors | UT-02 Member |
| Task · FRs | T-10 · FR-64–68 |

**Pre-condition:** a completed suggestion exists.
**Main flow:** 1. **Actor:** opens the suggestion. 2. **Actor:** accepts it. 3. **System:** loads it into the composer (labelled AI-assisted); the post is published later via UC-06/07.
**A1 (step 2):** the member edits the suggestion inline and confirms. **A2 (step 2):** the member rejects it and the composer is unchanged.
**E1 (any step):** opening or cancelling the editor records no decision.
**Post-condition:** the decision is recorded; nothing is published automatically.

##### UC-30 — Receive notifications
| Field | Value |
|---|---|
| Goal | Deliver typed notifications of others' actions |
| Actors | UT-02 Member |
| Task · FRs | T-11 · FR-70–82 |

**Pre-condition:** signed in.
**Main flow:** 1. **System:** another user acts on the member's content. 2. **System:** creates one typed notification and raises the unread counter. 3. **System:** delivers it live to the member's sessions. 4. **Actor:** opens the list and marks items read.
**A1 (step 3):** if the member is offline, the notification is stored and shown with the count on reconnect.
**E1 (step 1):** an action on one's own content creates no notification.
**Post-condition:** the notification is shown and may be marked read.

##### UC-31 — View/manage community members
| Field | Value |
|---|---|
| Goal | View a community's roster and let its admin manage members and posts |
| Actors | UT-02 Member, UT-06 Community Admin |
| Task · FRs | T-08 · FR-08, 83–86 |

**Pre-condition:** signed in; the community is approved.
**Main flow:** 1. **Actor (any member):** opens the paginated member list with roles. 2. **Actor (community admin):** promotes a member or demotes an admin. 3. **Community admin:** removes a member (who may rejoin). 4. **Community admin:** deletes any post in the community.
**A1 (step 2):** a community admin self-demotes while another admin remains.
**E1 (steps 2–4):** a non-admin management action returns 403; removing an admin before demotion, or removing the last admin, returns 409.
**Post-condition:** the roster is shown; roles, membership and posts are updated.

---

## 4. User Interface Model

The wireframe boards are under `design/wireframes/` (notes in the [wireframe pack](design/wireframes.md)); boards 01–09 are from WBS-3.1 and boards 10–13 from WBS-3.4a. Ten representative screens cover the most important workflows (Template §4). The table maps each screen to its user story (§3.2), Project Plan component (D-##; every screen also ships in the web frontend, D-14) and related use case / FR IDs; each is detailed below.

| Screen ID | Screen name | User story ID(s) | Component(s) | Related UC / FR |
|---|---|---|---|---|
| UI-01 | Sign up | US-01, US-08 | D-05, D-14 | UC-01; FR-01 |
| UI-02 | Log in | US-02, US-08 | D-05, D-14 | UC-02; FR-02 |
| UI-03 | Profile (own & other) | US-06, US-07, US-09, US-10 | D-05, D-06, D-14 | UC-04, 05, 07, 08; FR-05, 08, 10, 13–16 |
| UI-04 | Edit profile | US-05 | D-05, D-14 | UC-03; FR-06, 07 |
| UI-05 | Home feed | US-09, US-11, US-12, US-13 | D-06, D-14 | UC-07, 09, 10; FR-08, 12–14, 17, 21 |
| UI-06 | Post composer | US-09, US-13, US-30, US-31, US-32, US-33 | D-06, D-12, D-14 | UC-06, 27–29; FR-11, 57–69 |
| UI-07 | Post detail | US-09, US-11, US-13 | D-06, D-14 | UC-07, 09; FR-08, 12–14, 17–20 |
| UI-08 | Article list & detail | US-14, US-16 | D-07, D-14 | UC-12, 13; FR-08, 24–27 |
| UI-09 | Article editor | US-14, US-16 | D-07, D-14 | UC-11, 12; FR-22–24 |
| UI-10 | Taxonomy admin | US-04, US-15 | D-07, D-14 | UC-14; FR-09, 28, 29 |

Boards 02, 03, 07 and 08 are indicative WBS-3.1 drafts; where the text below adds detail (an identifier login, a Settings link, the AI review, threaded comments), the prose and the use cases are authoritative.

### 4.1 UI-01 — Sign up

![Sign up](design/wireframes/01-sign-up.png)

A guest submits username, e-mail and password (display name = username, so there is no display-name field). Reached from the landing page and the Log in link. Per-field validation flags duplicates or weak input; on success the sign-in page opens (UC-01).

### 4.2 UI-02 — Log in

![Log in](design/wireframes/02-log-in.png)

A guest signs in with an identifier (username or e-mail) and password. Reached from Sign up or any protected route. A generic error hides which field was wrong; a rate-limited attempt shows a retry wait (UC-02).

### 4.3 UI-03 — Profile (own & other)

![Profile](design/wireframes/03-own-profile.png)

Shows identity, counts, interest tags and newest-first posts, articles and issues. The owner sees Edit profile, Settings (account deletion) and per-post Edit/Delete; another user's profile shows a Follow/Following toggle that rolls back on failure. A deleted user is unavailable (UC-04, 05, 07, 08).

### 4.4 UI-04 — Edit profile

![Edit profile](design/wireframes/05-edit-profile.png)

The member edits name, bio and interest tags and uploads an avatar. Reached from the own profile. An invalid avatar type or size is rejected and the previous one kept (UC-03).

### 4.5 UI-05 — Home feed

![Home feed](design/wireframes/06-home-feed.png)

Newest-first own and followed posts with Like, Comments, own-post Edit/Delete and Load more. The entry screen after sign-in; an empty feed shows a prompt and recommendations (UC-07, 09, 10).

### 4.6 UI-06 — Post composer

![Post composer](design/wireframes/07-post-composer.png)

The member writes text and attaches images or one video. The AI entry shows the first-use notice (FR-69) and the accept/edit/reject review; a failed request can be retried (UC-06, 27–29).

### 4.7 UI-07 — Post detail

![Post detail](design/wireframes/08-post-detail.png)

One post with its media, Like and a threaded comment list with Reply; the author sees Edit/Delete on the post and on own comments. Reached from the feed or a profile (UC-07, 09).

### 4.8 UI-08 — Article list & detail

![Article detail](design/wireframes/11-article-detail.png)

A paginated article list filters by topic and tag; opening one shows the formatted article with author, topic and tags, and the author's Edit/Delete. A deleted article is unavailable (UC-12, 13).

### 4.9 UI-09 — Article editor

![Article editor](design/wireframes/12-article-editor.png)

A Markdown editor with live preview and topic/tag pickers for publishing or editing an article. Reached from the article list or a member's own article. A missing title, topic or tag is rejected (UC-11, 12).

### 4.10 UI-10 — Taxonomy admin

![Taxonomy admin](design/wireframes/13-taxonomy-admin.png)

An administrator creates, renames and deletes unused topics and tags. A duplicate name shows an inline error; deleting an in-use item is refused with the usage counts the API reports (UC-14).

---

## 5. Flow Diagrams

### 5.1 General Data Model

The schema lives in one PostgreSQL database, owned per module; the full columns, keys and constraints are in the [ERD](design/ERD.md).

```mermaid
erDiagram
    roles {
      smallint id PK
      varchar name UK
    }
    users {
      uuid id PK
      smallint role_id FK
      varchar username UK
      varchar email UK
    }
    user_interests {
      uuid user_id PK, FK
      uuid tag_id PK, FK
    }
    posts {
      uuid id PK
      uuid author_id FK
      uuid community_id FK
      boolean ai_assisted
    }
    media {
      uuid id PK
      uuid owner_id FK
      uuid post_id FK
      varchar object_key UK
    }
    follows {
      uuid follower_id PK, FK
      uuid followee_id PK, FK
    }
    post_likes {
      uuid post_id PK, FK
      uuid user_id PK, FK
    }
    comments {
      uuid id PK
      uuid post_id FK
      uuid author_id FK
      uuid parent_id FK
    }
    topics {
      uuid id PK
      varchar name UK
      varchar slug UK
    }
    tags {
      uuid id PK
      varchar slug UK
      varchar name
    }
    articles {
      uuid id PK
      uuid author_id FK
      uuid topic_id FK
      varchar status
    }
    article_tags {
      uuid article_id PK, FK
      uuid tag_id PK, FK
    }
    issues {
      uuid id PK
      uuid author_id FK
      varchar status
    }
    issue_tags {
      uuid issue_id PK, FK
      uuid tag_id PK, FK
    }
    issue_replies {
      uuid id PK
      uuid issue_id FK
      uuid author_id FK
      uuid parent_id FK
    }
    issue_solutions {
      uuid id PK
      uuid issue_id FK
      uuid author_id FK
      boolean is_accepted
    }
    communities {
      uuid id PK
      uuid requested_by FK
      uuid reviewed_by FK
      varchar status
    }
    community_memberships {
      uuid community_id PK, FK
      uuid user_id PK, FK
      varchar role
    }
    notifications {
      uuid id PK
      uuid recipient_id FK
      uuid actor_id FK
      uuid event_id UK
      varchar type
    }
    ai_requests {
      uuid id PK
      uuid user_id FK
      varchar kind
      varchar status
    }
    ai_request_media {
      uuid request_id PK, FK
      uuid media_id PK, FK
    }
    ai_suggestions {
      uuid id PK
      uuid request_id FK
      uuid resulting_post_id FK
      varchar status
    }
    roles ||--o{ users : "assigned to"
    users ||--o{ user_interests : has
    tags ||--o{ user_interests : "chosen as"
    users ||--o{ posts : writes
    communities |o--o{ posts : contains
    users ||--o{ media : uploads
    posts |o--o{ media : attaches
    users ||--o{ follows : follower
    users ||--o{ follows : followee
    users ||--o{ post_likes : gives
    posts ||--o{ post_likes : receives
    posts ||--o{ comments : has
    users |o--o{ comments : writes
    comments |o--o{ comments : "replies to"
    topics |o--o{ articles : categorizes
    users ||--o{ articles : writes
    articles ||--o{ article_tags : has
    tags ||--o{ article_tags : labels
    users ||--o{ issues : opens
    issues ||--o{ issue_tags : has
    tags ||--o{ issue_tags : labels
    issues ||--o{ issue_replies : has
    users |o--o{ issue_replies : writes
    issue_replies |o--o{ issue_replies : "replies to"
    issues ||--o{ issue_solutions : has
    users ||--o{ issue_solutions : proposes
    users |o--o{ communities : requests
    users |o--o{ communities : reviews
    communities ||--o{ community_memberships : has
    users ||--o{ community_memberships : joins
    users ||--o{ notifications : receives
    users |o--o{ notifications : triggers
    users ||--o{ ai_requests : makes
    ai_requests ||--o{ ai_request_media : uses
    media ||--o{ ai_request_media : "input to"
    ai_requests ||--o{ ai_suggestions : produces
    posts |o--o{ ai_suggestions : "published as"
```

**Key points.** The platform role is a separate `roles` table (`users.role_id`: `member`/`admin`). `community_memberships` carries a **community role** (`member`/`admin`) per UT-06/FR-83–FR-87/UC-31 (see the ERD). A `community` row *is* the request: `pending` → `approved` or `rejected`, and `approved` → `archived`. `media` is uploaded then attached to one post; `comments`/`issue_replies` thread and become `[deleted]` placeholders; `ai_requests` is also the cost log; an `ai_suggestion` links to a post only once published. **Keys:** primary keys are UUIDs except `roles` (`smallint`) and the seven composite-PK join tables (`user_interests`, `follows`, `post_likes`, `article_tags`, `issue_tags`, `community_memberships`, `ai_request_media`), whose PK is the pair of FKs shown. Author FKs on `comments` and `issue_replies` are nullable (`ON DELETE SET NULL`) so a `[deleted]` placeholder keeps the thread (FR-10, FR-20, FR-38); `issue_solutions.author_id` is `ON DELETE CASCADE` (not nullable); `posts.community_id` is null for a home-feed post; `communities.requested_by`/`reviewed_by` are nullable.

**Data dictionary (core items).**

| Item | Type | Meaning |
|---|---|---|
| `users.role_id` | FK → `roles` | platform role: `member` or `admin` |
| `community_memberships.role` | enum | community role: `member` or `admin` (independent of platform role) |
| `posts.community_id` | FK, nullable | null = home-feed post; set = community post |
| `posts.ai_assisted` | boolean | true when the post came from an accepted AI suggestion |
| `comments.deleted_at` / `author_id` | timestamp / FK nullable | `[deleted]` placeholder when `deleted_at` set and `author_id` null |
| `media.object_key` | varchar UK | MinIO object key for the uploaded file |
| `notifications.event_id` | uuid UK | Kafka event id for idempotent delivery |
| `*.status` | enum | `articles` draft/published · `issues` open/closed · `communities` pending/approved/rejected/archived · `ai_requests` pending/running/completed/failed/cancelled · `ai_suggestions` pending/accepted/edited/rejected |
| 7 join tables | composite PK | `user_interests`, `follows`, `post_likes`, `article_tags`, `issue_tags`, `community_memberships`, `ai_request_media` are keyed by their FK pair |

### 5.2 Important Data Considerations

| Exchange | Mechanism | Reason | Constraints |
|---|---|---|---|
| Client ↔ API | JSON over HTTPS, OpenAPI-typed | Typed contracts | Unknown fields rejected (422) |
| Media upload | `multipart/form-data` to `POST /media` and `PUT /users/me/avatar` | Streams binary | Type from magic bytes; size cap |
| Media delivery | Presigned GET URLs (MinIO) | Keeps keys private | Time-limited; public host |
| Notifications | WebSocket, JSON frames | Server push | Token in first frame; origin check |
| Pagination | Opaque cursor (page numbers for search/admin) | Stable order | `limit` 1–50 |
| AI calls | JSON over HTTPS to the model API | One provider-agnostic client | Timeout; bounded retries; cost logged |
| Content events | JSON messages on Apache Kafka | Decoupled search indexing and notifications | Idempotent via `event_id` (Kafka; NFR-24) |
| AI jobs | JSON job on Apache Kafka | Decoupled background AI worker | Idempotent by `request_id` (Kafka) |

Each choice keeps modules decoupled: the typed JSON contract and Kafka events let search, notifications and the AI client evolve behind the API without changing callers (NFR-26).

### 5.3 Data Flow Diagrams

Convention: rectangles = external entities, stadiums = processes, cylinders = data stores and the Kafka event log; every arrow is labelled with the data that flows.

#### 5.3.1 Level 0 — Context

```mermaid
flowchart LR
    Guest[Guest]
    Member[Member]
    CAdmin[Community Admin]
    Admin[Administrator]
    API[External Model API]
    System([AI Connect])
    Guest -->|registration and sign-in| System
    System -->|tokens and pages| Guest
    Member -->|posts, media, articles, issues, communities, AI requests| System
    System -->|feeds, profiles, suggestions, notifications| Member
    CAdmin -->|member and post management| System
    System -->|member lists and results| CAdmin
    Admin -->|reviews and taxonomy| System
    System -->|review queue and results| Admin
    System -->|prompt and media| API
    API -->|suggestion and usage| System
```

Guests exchange only registration and sign-in. Members submit content and AI requests and receive feeds, profiles, suggestions and notifications. Community admins send member and post management and receive member lists and results; administrators send reviews and taxonomy and receive the review queue and results. The external Model API receives a prompt and media and returns a suggestion and usage.

#### 5.3.2 Level 1 — Processes and stores

```mermaid
flowchart TB
    Guest[Guest]
    Member[Member]
    CAdmin[Community Admin]
    Admin[Administrator]
    API[External Model API]
    subgraph AIConnect[AI Connect]
        P1([P1 Account and Auth])
        P2([P2 Posts and Feed])
        P3([P3 Articles and Taxonomy])
        P4([P4 Issues])
        P5([P5 Communities])
        P6([P6 Search])
        P7([P7 Recommendations])
        P8([P8 AI Assistance])
        P9([P9 Notifications])
        D1[(D1 PostgreSQL)]
        D2[(D2 Redis)]
        D3[(D3 MinIO)]
        D4[(D4 Search index)]
        K[(K Kafka events and AI jobs)]
    end

    Guest -->|credentials| P1
    P1 -->|confirmation, tokens| Guest
    Member -->|credentials, profile, avatar, AI notice ack| P1
    P1 -->|tokens, profile| Member
    P1 -->|sessions| D2
    D2 -->|sessions| P1
    P1 -->|users, roles| D1
    D1 -->|users, roles| P1
    P1 -->|avatar bytes| D3
    D3 -->|avatar bytes| P1
    P1 -->|content events| K
    P1 -->|notice state| P8

    Member -->|posts, media, likes, comments, follows, feed request| P2
    CAdmin -->|post deletion| P2
    P2 -->|deletion result| CAdmin
    P2 -->|role check| P5
    P5 -->|role decision| P2
    P2 -->|feed, posts, comments, media URLs, follower lists| Member
    P2 -->|posts, comments, follows, likes, media| D1
    D1 -->|posts, comments, follows, likes, media| P2
    P2 -->|media bytes| D3
    D3 -->|media bytes| P2
    P2 -->|feed cache| D2
    D2 -->|cached feed| P2
    P2 -->|content events| K

    Member -->|articles| P3
    Admin -->|taxonomy| P3
    P3 -->|articles, taxonomy| Member
    P3 -->|taxonomy| Admin
    P3 -->|articles, taxonomy| D1
    D1 -->|articles, taxonomy| P3
    P3 -->|content events| K

    Member -->|issues, replies, solutions| P4
    P4 -->|issues, replies, solutions| Member
    P4 -->|issue rows| D1
    D1 -->|issue rows| P4
    P4 -->|content events| K

    Member -->|community actions| P5
    CAdmin -->|member management| P5
    Admin -->|reviews, edit/archive/delete| P5
    P5 -->|community pages, member lists| Member
    P5 -->|member lists, results| CAdmin
    P5 -->|review queue, results| Admin
    P5 -->|communities, memberships| D1
    D1 -->|communities, memberships| P5
    P5 -->|content events| K

    Member -->|query| P6
    P6 -->|search hits| Member
    K -->|content events| P6
    P6 -->|index writes| D4
    D4 -->|search hits| P6

    Member -->|recommendation request| P7
    P7 -->|recommendations| Member
    P1 -->|user candidates| P7
    P3 -->|article candidates| P7
    P4 -->|issue candidates| P7

    Member -->|AI request, cancel, review decision| P8
    P8 -->|suggestions, job receipt, error or 429, accepted text| Member
    P8 -->|AI job| K
    K -->|AI job| P8
    P8 -->|requests, suggestions, cost| D1
    D1 -->|requests, suggestions| P8
    P8 -->|rate counter| D2
    D2 -->|rate counter| P8
    D3 -->|media bytes| P8
    P8 -->|prompt, media| API
    API -->|suggestion, usage| P8

    K -->|content events| P9
    Member -->|notification reads, mark read| P9
    P9 -->|notifications| Member
    P9 -->|notifications| D1
    D1 -->|notifications| P9
```

Guests reach only P1. Every process reads and writes its own rows in D1 (PostgreSQL); sessions, the feed cache and AI rate limits live in D2 (Redis) and media bytes in D3 (MinIO), each store returning what a process reads. Content changes publish events to Kafka (K), which also carries AI jobs to the P8 worker; only P6 (Search) indexes content events into D4 and P9 (Notifications) consumes them, so both stay current without cross-module writes (Kafka; D-10, NFR-24). P7 (Recommendations) and P8 (AI) own no content tables: P7 gets candidates from the owning content processes and P8 reads the AI-notice state from P1 (Account), per module ownership (NFR-26).

#### 5.3.3 Level 2 — AI Assistance (P8)

```mermaid
flowchart TB
    Member[Member]
    API[External Model API]
    P1[P1 Account]
    D1[(D1 PostgreSQL)]
    D2[(D2 Redis)]
    D3[(D3 MinIO)]
    K[(K Kafka AI jobs)]
    subgraph P8[P8 AI Assistance]
        P81([8.1 Admit and store request])
        P82([8.2 Run provider client])
        P83([8.3 Record cost and usage])
        P84([8.4 Store and decide suggestion])
    end
    Member -->|kind, prompt, source text, media ids| P81
    P1 -->|notice state| P81
    D2 -->|rate count| P81
    P81 -->|rate increment| D2
    D1 -->|request status| P81
    P81 -->|pending request| D1
    P81 -->|job receipt, error or 429| Member
    P81 -->|AI job| K
    K -->|AI job| P82
    Member -->|cancel| P82
    P82 -->|cancel ack| Member
    D3 -->|media bytes| P82
    P82 -->|prompt, media| API
    API -->|result, error, usage| P82
    P82 -->|tokens, cost, latency| P83
    P83 -->|cost log| D1
    P82 -->|running/completed/cancelled status| D1
    P82 -->|suggestion| P84
    D1 -->|undecided suggestion, source text| P84
    P84 -->|suggestion, status| D1
    P84 -->|suggestion for review| Member
    Member -->|review decision| P84
    P84 -->|accepted or edited text| Member
```

**Notes.** Admission (8.1) checks the AI notice (FR-69, via Account) and the Redis rate limit (NFR-07), stores the request, returns a job receipt and dispatches an AI job on Kafka (K); the worker (8.2) consumes the job, reads media and calls the provider (timeout, retries), writing `running`/`completed`/`failed`/`cancelled` status; 8.3 logs cost; 8.4 stores the suggestion and loads undecided ones on return (FR-67). A member may cancel a pending or running request (FR-63). Nothing publishes automatically — a post is created later via P2.
