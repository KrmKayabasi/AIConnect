# Software Engineering — Requirements Specification

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E — Software Engineering |
| **Report name** | Requirements Specification |
| **Project title** | AI Connect |
| **Group name / number** | Pentabytes |
| **Group members** | Alperen Kara — 150230048, Kerem Kayabaş — 150240032, Oğuzhan Gündoğdu — 150230025, Ali Mert Kaya — 150240022, Sami Kaan Tamer — 150220026 |
| **Instructors** | Tolga Ovatman, Ayşe Tosun Kühn |
| **Submission date** | 2026-11-08 |
| **Document version** | 1.0 |

**Revision history:**

| Version | Date | Changes |
|---|---|---|
| 1.0 | 2026-11-08 | First release (`requirements-spec-v1.0`). |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Requirements](#2-system-requirements)
   - [2.1 Functional Requirements](#21-functional-requirements)
   - [2.2 Non-functional Requirements](#22-non-functional-requirements)
3. [Use Cases](#3-use-cases)
   - [3.1 User Types](#31-user-types)
   - [3.2 User Scenarios](#32-user-scenarios)
   - [3.3 Use Case Diagrams](#33-use-case-diagrams)
   - [3.4 Use Cases](#34-use-cases)

---

## 1. Introduction

### 1.1 Project Overview

AI Connect is a browser-based social media platform for people interested in artificial intelligence: students, researchers, developers and hobbyists. On the platform, users can:

- share short posts with images or videos,
- publish longer technical articles organized by topics and tags,
- open *issues* to discuss concrete AI problems and collect proposed solutions,
- join groups built around shared interests.

Keyword search and rule-based recommendations help users find relevant content and people. An AI assistant uses external model APIs to analyze uploaded images and videos and to suggest post drafts or edits. A suggestion is published only after the user reviews and accepts it. Real-time notifications are an optional feature.

### 1.2 Purpose of This Document

This document specifies what the AI Connect system must do (functional requirements) and the quality conditions it must meet (non-functional requirements). The requirements are derived from the Project Charter (v1.1) and the Project Plan (v1.1). It is deliverable WBS-1.2 of task T-01 and belongs to deliverable D-01.

The document has three goals:

- to give the customer and the team a shared, verifiable description of the system before analysis and design begin,
- to make every planned task traceable to requirements, user stories and use cases,
- to provide the acceptance conditions from which the Test Specification (WBS-1.5) will derive its test cases.

### 1.3 Document Structure

- **Section 2** lists the functional requirements (`FR-##`), grouped by backend module and linked to Project Plan tasks (`T-##`) and deliverables (`D-##`), followed by the non-functional requirements (`NFR-##`).
- **Section 3.1** defines the user types (`UT-##`) and their access rights.
- **Section 3.2** introduces personas (`P-##`), narrative scenarios (`SC-##`) and user stories (`US-##`) for each WBS activity (`WBS-#.#`).
- **Section 3.3** contains the whole-system use case diagram and one diagram per module.
- **Section 3.4** contains the coverage matrix and a detailed specification of every use case (`UC-##`).

### 1.4 Definitions and Abbreviations

| Term | Meaning |
|---|---|
| Post | A short piece of user content: text, optionally with images or a video. |
| Article | A long-form technical text written in Markdown, with one topic and one or more tags. |
| Issue | A technical AI question or problem opened for community discussion. It has replies, proposed solutions and an open/closed status. |
| Proposed solution | An answer to an issue that is explicitly marked as a candidate solution. The issue author may accept it. |
| Group | A community space with an owner and members, a group feed and group posts. |
| AI suggestion | Text returned by the AI Assistant (an inference result, draft or edit). It is never published without an explicit user action. |
| Feed | A newest-first list of posts from the users a member follows. |
| JWT | JSON Web Token, used for access and refresh tokens. |
| p95 | 95th-percentile response time. |
| MoSCoW | Priority scale: **Must** (required for release), **Should** (important but not release-blocking), **Could** (optional, dropped first). |

---

## 2. System Requirements

### 2.1 Functional Requirements

Requirements are grouped by the backend module (and the matching screens in D-14) that implement them.

#### Account Module — T-04

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-01 | T-04 | D-05, D-14 | The system shall create a new member account when a guest submits a unique username, a unique e-mail address and a password that meets the password policy. | Must | Integration test: valid data creates an account. A duplicate username or e-mail, or an invalid password, is rejected with a field-specific error. |
| FR-02 | T-04 | D-05, D-14 | The system shall issue a JWT access token and a refresh token when a registered user signs in with correct credentials. | Must | Correct credentials return both tokens. Wrong credentials return 401 with a generic message. |
| FR-03 | T-04 | D-05, D-14 | The system shall issue a new access token when a client presents a valid, non-revoked refresh token. | Must | Test: a valid refresh token returns a new access token. A revoked or expired one returns 401. |
| FR-04 | T-04 | D-05, D-14 | The system shall revoke the user's tokens when the user signs out. | Must | After sign-out, requests with the old tokens return 401. |
| FR-05 | T-04 | D-05, D-14 | The system shall display a user's profile (display name, avatar, bio, interest tags, follower and following counts) when a member opens it. | Must | The profile endpoint and page show all listed fields for a seeded user. |
| FR-06 | T-04 | D-05, D-14 | The system shall let a member edit their own display name, bio and interest tags. | Must | The edit is saved and shown on the profile. Editing another user's profile returns 403. |
| FR-07 | T-04 | D-05, D-14 | The system shall store an uploaded image as the member's avatar when the file type and size are within the allowed limits. | Must | A valid image becomes the avatar and is served via a presigned URL. Wrong type or oversized files are rejected. |
| FR-08 | T-04 | D-05 | The system shall allow content to be modified or deleted only by its owner or by a user whose role (group owner within their group, administrator) grants that right. | Must | For every write endpoint of every module, a test confirms that an unauthorized user receives 403. |
| FR-09 | T-04 | D-05, D-14 | The system shall let an administrator delete any post, comment, article, issue, reply, solution or group. | Should | An administrator can delete another user's content. The content disappears from feeds, lists and search. |
| FR-10 | T-04 | D-05, D-14 | The system shall delete a member's account and the content the member owns when the member confirms account deletion. | Should | After confirmation, sign-in fails and the user's content is no longer returned by any endpoint. |

#### Post & Feed Module — T-05

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-11 | T-05 | D-06, D-14 | The system shall create a post when a member submits text, optionally with one or more images or one video within the allowed type and size limits. | Must | A post with text, images or video is created. Media is stored in MinIO and served via presigned URLs. Invalid media is rejected. |
| FR-12 | T-05 | D-06, D-14 | The system shall display a post with its author, creation time, media, like count and comments when a member opens it. | Must | The post detail endpoint and page return all listed fields. |
| FR-13 | T-05 | D-06, D-14 | The system shall let the author edit the text of their own post and mark it as edited. | Must | The updated text is shown with an "edited" marker. Edits by other users return 403. |
| FR-14 | T-05 | D-06, D-14 | The system shall delete a post and its media, likes and comments when its author (or an administrator) deletes it. | Must | The deleted post is no longer returned by the post, feed or search endpoints. |
| FR-15 | T-05 | D-06, D-14 | The system shall let a member follow and unfollow another user. A member cannot follow themselves or the same user twice. | Must | Follow relations and counts are correct in API tests. Self-follow and duplicate follow are rejected. |
| FR-16 | T-05 | D-06, D-14 | The system shall show the follower and following lists of a user. | Should | The lists match the follow relations in the test data. |
| FR-17 | T-05 | D-06, D-14 | The system shall let a member like and unlike a post, with at most one like per member per post. | Must | The like count changes by exactly one per like/unlike. A repeated like has no effect. |
| FR-18 | T-05 | D-06, D-14 | The system shall let a member add comments to a post and edit or delete their own comments. | Must | Comment threads are correct in tests. Editing or deleting another user's comment returns 403. |
| FR-19 | T-05 | D-06, D-14 | The system shall show each member a feed of posts by the users they follow, ordered newest first and loaded page by page with cursor pagination. | Must | The feed is strictly newest-first, has no duplicates or gaps across pages, and meets NFR-05. |

#### Article Module — T-06

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-20 | T-06 | D-07, D-14 | The system shall publish an article when a member submits a title, a Markdown body, one topic and one or more tags. | Must | The article is stored and listed under its topic and tags. Missing title, body or topic is rejected. |
| FR-21 | T-06 | D-07, D-14 | The system shall show a live preview of the rendered Markdown while a member writes or edits an article. | Should | The preview updates as the text changes and matches the published rendering. |
| FR-22 | T-06 | D-07, D-14 | The system shall let the author edit or delete their own article. | Must | Edits and deletion by the author succeed. Attempts by other members return 403. |
| FR-23 | T-06 | D-07, D-14 | The system shall render a published article as formatted text after removing unsafe Markdown/HTML on the server. | Must | Script tags, event handlers and `javascript:` links in the input are absent from the stored and rendered article (see NFR-03). |
| FR-24 | T-06 | D-07, D-14 | The system shall list articles filtered by a selected topic or tag. | Must | Filtering by topic or tag returns exactly the matching articles in the seeded data. |

#### Issue Module — T-07

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-25 | T-07 | D-08, D-14 | The system shall open a new issue with status *open* when a member submits a title, a description and one or more tags from the shared tag taxonomy. | Must | The issue is created as *open* with the given tags. Missing fields are rejected. |
| FR-26 | T-07 | D-08, D-14 | The system shall let members add replies to an open issue. | Must | Replies appear in chronological order. Replying to a closed issue is rejected. |
| FR-27 | T-07 | D-08, D-14 | The system shall let members submit proposed solutions to an open issue, shown separately from ordinary replies. | Must | Proposed solutions are stored and listed separately from replies. |
| FR-28 | T-07 | D-08, D-14 | The system shall let only the issue author mark one proposed solution as accepted. Marking another solution replaces the previous one. | Must | Exactly one accepted solution exists after each acceptance. Non-authors receive 403. |
| FR-29 | T-07 | D-08, D-14 | The system shall let the issue author close an open issue and reopen a closed one. | Must | The full life-cycle open → reply → propose → accept → close → reopen passes in tests. |
| FR-30 | T-07 | D-08, D-14 | The system shall list issues filtered by tag and by status (open/closed). | Must | Filters return exactly the matching issues in the seeded data. |

#### Group Module — T-08

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-31 | T-08 | D-09, D-14 | The system shall create a group with a unique name and a description and make its creator the group owner. | Must | The group is created and the creator has the *owner* role. A duplicate name is rejected. |
| FR-32 | T-08 | D-09, D-14 | The system shall show a directory of groups with name, description and member count. | Must | The directory lists all seeded groups with correct counts. |
| FR-33 | T-08 | D-09, D-14 | The system shall let a member join a group and leave a group they belong to. The owner cannot leave their own group. | Must | Membership changes are correct in tests. An owner's leave request is rejected. |
| FR-34 | T-08 | D-09, D-14 | The system shall let only group members create posts inside the group. | Must | A member's group post is created. A non-member receives 403. |
| FR-35 | T-08 | D-09, D-14 | The system shall show group members a newest-first feed of the group's posts. | Must | The group feed contains only that group's posts, newest first. |
| FR-36 | T-08 | D-09, D-14 | The system shall let the group owner edit the group's details, remove members, delete posts in the group and delete the group. | Must | The owner's actions succeed. The same actions by an ordinary member return 403. |

#### Search & Recommendation Modules — T-09

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-37 | T-09 | D-10, D-14 | The system shall return paginated search results for a keyword across posts, articles, issues, groups and users, with matching terms highlighted. | Must | Searching seeded keywords returns results of every content type with highlights, within NFR-06. |
| FR-38 | T-09 | D-10, D-14 | The system shall let the user filter search results by content type (and by tag where the type has tags). | Must | Each filter returns only matching results. |
| FR-39 | T-09 | D-02, D-10 | The system shall automatically add, update or remove content in the search index when it is created, edited or deleted. | Must | Created/edited content becomes searchable and deleted content disappears within 5 s (NFR-07). |
| FR-40 | T-09 | D-11, D-14 | The system shall show each member a "Suggested for you" list of content selected by tag/topic similarity to their interests and interaction history. | Must | The list is non-empty and relevant for every seeded demo user. |
| FR-41 | T-09 | D-11, D-14 | The system shall show each member a "Who to follow" list of users selected by shared interests and the follow graph, excluding users already followed. | Must | The list is non-empty for seeded users and excludes the user and already-followed users. |
| FR-42 | T-09 | D-11 | The system shall fall back to popular and recent content and users when there is not enough data for personalized recommendations. | Should | A new user with no interactions still receives non-empty lists. |

#### AI Assistant Module — T-10

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-43 | T-10 | D-12, D-14 | The system shall send a member's prompt and attached image(s) or video to the external model API and return the model's output (e.g. a description or caption) as an AI suggestion. | Must | With the mock provider and with a real provider, an inference request returns a suggestion within NFR-08. |
| FR-44 | T-10 | D-12, D-14 | The system shall generate a post draft from a member's prompt and return it as an AI suggestion. | Must | A draft request returns a suggestion. No post is created. |
| FR-45 | T-10 | D-12, D-14 | The system shall generate an edited version of an existing draft or post according to a member's instruction and return it as an AI suggestion, shown as a diff against the original. | Must | An edit request returns a suggestion and a diff. The original content is unchanged. |
| FR-46 | T-10 | D-12, D-14 | The system shall let the member accept, edit or reject each AI suggestion before anything is published, and shall discard rejected suggestions. | Must | Accept and edit put the text in the composer for publishing. Reject discards it. Tests prove no endpoint publishes content without an explicit user action. |
| FR-47 | T-10 | D-12, D-14 | The system shall label every AI suggestion as AI-generated in the review interface. | Must | Every suggestion shown in the UI carries the label. |
| FR-48 | T-10 | D-12, D-14 | The system shall process AI requests asynchronously, show their status (pending, completed, failed) and display an explanatory message when a request fails or the model API is unavailable. | Must | With the provider stopped or timing out, the UI shows a failure message and the rest of the platform keeps working. |

#### Notification Module (optional) — T-11

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-49 | T-11 | D-13 | The system shall create a notification for the affected member when they are followed, when their content is liked or commented on, when a group event concerns them, and when a followed user or joined group publishes a new post, article or issue. | Could | In tests, one notification is created for each event type. |
| FR-50 | T-11 | D-13, D-14 | The system shall deliver new notifications in real time to a signed-in member's open browser sessions. | Could | A notification appears in a second signed-in browser within 2 s (NFR-09). |
| FR-51 | T-11 | D-13, D-14 | The system shall show an unread notification counter and let the member mark notifications as read. | Could | The counter increases for new notifications and decreases when they are marked as read. |

**Functional requirement notes:**

- **Non-functional tasks.** T-01 (Documentation), T-02 (Infrastructure), T-03 (UI & Data Design), T-12 (Testing) and T-13 (Release) do not add user-visible behavior. They are covered by the non-functional requirements in Section 2.2 and by deliverables D-01 – D-04, D-15 and D-16. T-02 also supports FR-39 through the Kafka/Elasticsearch pipeline in D-02.
- **Authentication.** Every requirement except FR-01 and FR-02 requires a signed-in user. Guests can only register and sign in (see the assumptions in Section 2.2).
- **Shared tag taxonomy.** Articles (FR-20) and issues (FR-25) use the same tag taxonomy, owned by the Article module (D-07).
- **Deletion cascades.** Deleting content (FR-09, FR-10, FR-14, FR-22, FR-36) also removes it from feeds, recommendations and the search index (FR-39).
- **Limits.** The exact upload type/size limits, token lifetimes and password policy will be set in the Design Specification (WBS-1.4). This document requires only that they exist and are enforced.
- **AI suggestions** are stored as suggestions only (D-12). They become content only through the normal post-creation flow (FR-11) after the user accepts or edits them (FR-46).

### 2.2 Non-functional Requirements

| Requirement ID | Quality attribute | Non-functional requirement (natural language) | Applies to | Verification / measurement |
|---|---|---|---|---|
| NFR-01 | Security | The system shall store passwords only as Argon2 or bcrypt hashes. | FR-01, FR-02 | Code review and a database inspection test: no plaintext or reversible passwords. |
| NFR-02 | Security | The system shall use short-lived JWT access tokens with refresh tokens, keep revoked tokens in Redis, and check role and ownership on every write endpoint. | Whole system, FR-02 – FR-04, FR-08 | Authorization tests for every write endpoint (WBS-4.2, WBS-12.3). Revoked tokens return 401. |
| NFR-03 | Security | The system shall sanitize Markdown on the server before storage, accept uploads only within allowed types and sizes, and serve media only through presigned URLs. | FR-07, FR-11, FR-20 – FR-23 | XSS and upload-abuse tests (WBS-12.3). |
| NFR-04 | Security | The system shall keep secrets (API keys, database credentials, JWT keys) in environment variables, never in the repository, and shall rate-limit the sign-in and AI endpoints. | Whole system, FR-02, FR-43 – FR-45 | Repository secret scan. A test exceeding the limit receives 429. Baseline security scan with no open high-severity findings. Dependency audit in CI. |
| NFR-05 | Performance | With 100 concurrent simulated users on the demo setup, the system shall answer feed and CRUD requests with p95 ≤ 300 ms. | FR-11 – FR-19, FR-20 – FR-36 | Load test (WBS-12.3). |
| NFR-06 | Performance | With 100 concurrent simulated users on the demo setup, the system shall answer search requests with p95 ≤ 500 ms. | FR-37, FR-38 | Load test (WBS-12.3). |
| NFR-07 | Performance | The system shall make created or edited content searchable, and remove deleted content from search, within 5 s. | FR-39 | Timing logs of the indexing pipeline. Integration test. |
| NFR-08 | Performance | The system shall return AI suggestions within 10 s and process them asynchronously so that the user interface never blocks while waiting. | FR-43 – FR-45, FR-48 | Timing logs of AI calls. E2E test confirming the UI stays responsive. |
| NFR-09 | Performance (optional) | The system shall deliver a notification to a signed-in client within 2 s of the triggering event. | FR-50 | E2E test with two signed-in browsers. |
| NFR-10 | Usability | The web interface shall use a responsive Bootstrap layout that is usable at phone, tablet and desktop widths. | UT-01 – UT-04, D-14 | Wireframe approval (WBS-3.1, WBS-3.4). Multi-viewport checks in browser developer tools. |
| NFR-11 | Usability | The web interface shall show a clear message for every validation error, failed request and loading state, and shall ask for confirmation before irreversible actions (deletions). | UT-01 – UT-04, D-14 | E2E journey tests checking UI state transitions and error messages (WBS-12.2). |
| NFR-12 | Reliability | Every container shall have a health check and a restart policy. | Whole system, D-02 | `docker compose ps` shows all services healthy. A killed container restarts. |
| NFR-13 | Reliability | The system shall keep its core features working, with clear degradation messages, when the model API, Elasticsearch or Kafka is unavailable. | Whole system, FR-37 – FR-48 | Fault injection: stop each service and run the E2E suite. |
| NFR-14 | Reliability | Kafka consumers shall be idempotent and retry failed messages, and the database schema shall change only through Alembic migrations. | FR-39, FR-49, D-04 | Duplicate-message tests. Migrations apply cleanly on an empty database. |
| NFR-15 | Maintainability | The backend shall be split into one package per module (D-05 – D-13), each layered into routers, services and repositories. Modules shall interact only through service interfaces or Kafka events, and the OpenAPI specification shall be the single source of truth for the API. | Whole system | Architecture review. Lint and format checks in CI. Every change reviewed in a PR. |
| NFR-16 | Maintainability | Backend test coverage shall be at least 70%, enforced by a CI gate. | Whole system, D-15 | CI coverage gate (WBS-12.1). |
| NFR-17 | Responsible AI | The system shall never publish AI output without explicit user approval, shall label AI suggestions as AI-generated, and shall send to the model API only the media and text needed for the request. | FR-43 – FR-47 | E2E test proving nothing is published without approval (WBS-12.2). Review of API payloads. |
| NFR-18 | Privacy | Users shall be able to delete their own content and their account. | FR-10, FR-14, FR-18, FR-22 | E2E test of content and account deletion. |
| NFR-19 | Portability | The full system shall start with a single `docker compose up` on a team laptop with 16 GB RAM. | Whole system, D-02, D-16 | Clean-clone start-up check before release (WBS-13.1). |

**Non-functional requirement notes / assumptions:**

- **Demo setup** means the Docker Compose stack of D-02 running on a single team laptop with 16 GB RAM. All performance targets apply to this setup with demo seed data.
- **Concurrent simulated users** means load-test virtual users performing a mix of feed, CRUD and search requests.
- **Supported environment.** The system is a web application accessed through a current desktop or mobile web browser. Native applications are out of scope. The exact browser versions to test will be agreed in the Test Specification.
- **External constraints.** Only free or student tiers of model APIs are used. A mock provider replaces the real one in tests and serves as a fallback during the demo.
- **Guest access.** This document assumes that all content requires sign-in and guests can only register or sign in. This will be confirmed with the Product Owner.

---

## 3. Use Cases

### 3.1 User Types

| User type ID | User type / actor | Description and responsibilities | Goals / typical actions | Related requirement ID(s) |
|---|---|---|---|---|
| UT-01 | Guest | An unauthenticated visitor of the web application. | Register an account. Sign in. | FR-01, FR-02 |
| UT-02 | Member | A registered, signed-in user: a student, researcher, developer or hobbyist interested in AI. Owns the content they create. Becomes the *issue author* of the issues they open. | Manage profile. Post, follow, like and comment. Read the feed. Write articles. Open and answer issues. Join groups. Search. Use AI suggestions. Receive notifications. | FR-03 – FR-08, FR-10 – FR-35, FR-37 – FR-51 |
| UT-03 | Group Owner | A member who created a group. Has all member rights plus management rights in their own group. | Edit group details. Remove members. Delete posts in the group. Delete the group. | FR-31, FR-33, FR-36 |
| UT-04 | Administrator | A platform moderator with an assigned administrator role. Has all member rights plus moderation rights. | Remove inappropriate content anywhere on the platform. | FR-08, FR-09 |
| UT-05 | External Model API | A third-party AI model service accessed through the AI Assistant module (D-12). It is a secondary actor and never initiates interaction. | Receive prompts and media. Return inference, draft or edit output. | FR-43 – FR-45, FR-48 |

**Access or role distinctions:**

- Group Owner (UT-03) and Administrator (UT-04) are specializations of Member (UT-02). They inherit every member right.
- **Ownership** is checked per item. A member can edit or delete only their own posts, comments, articles, issues, replies and solutions. Only the issue author can accept a solution and close or reopen the issue.
- **Group Owner** rights apply only inside the groups the user owns.
- **Administrator** rights apply platform-wide but are limited to deletion (moderation). Administrators do not edit other users' content.
- Members are expected to use the system frequently (daily posting and reading). Administrators act occasionally, usually in response to inappropriate content.

### 3.2 User Scenarios

#### Personas

| Persona ID | Name | User type | Background |
|---|---|---|---|
| P-01 | Elif Yılmaz | UT-02 Member | Fourth-year computer engineering student doing machine-learning research. Posts results and short tutorials several times a week. |
| P-02 | Burak Demir | UT-02 Member | Backend developer learning to deploy large language models. Uses the platform mainly to ask and answer technical questions. |
| P-03 | Selin Aydın | UT-03 Group Owner | Research assistant who runs a weekly AI paper-reading group with students from several universities. |
| P-04 | Emre Koç | UT-04 Administrator | Member of the platform team responsible for moderation. |
| P-05 | Deniz Arslan | UT-01 Guest | Hobbyist who has heard about AI Connect and is visiting it for the first time. |

#### Scenarios

**SC-01 — Joining AI Connect**  
**Persona:** P-05 — Deniz Arslan  
**Related requirements:** FR-01 – FR-07, FR-10

Deniz opens AI Connect for the first time and wants an account to follow AI discussions. Deniz fills in the sign-up form, but the chosen username is already taken. The system highlights the field and asks for another username. After changing it, Deniz is registered and signs in. On the profile page, Deniz adds a short bio, selects the interest tags "computer vision" and "robotics", and uploads a photo as the avatar. The profile now shows the new information. In the account settings Deniz also sees that the account and all of its content can be deleted at any time, after a confirmation step. At the end of the session Deniz signs out on the shared library computer, and the session can no longer be used.

**SC-02 — Sharing a result with followers**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-11 – FR-19

Elif has just trained a model and wants to share a chart of the results. Elif opens the post composer, writes a short description, attaches the chart image and publishes the post. It appears immediately on Elif's profile and in followers' feeds. Scrolling through the feed, Elif sees a post from a researcher Elif does not follow yet, opens the researcher's profile and follows them. Elif likes the post and writes a comment, then notices a typo and edits the comment. Later Elif fixes a typo in the original post, which is now marked as edited. Scrolling further, older posts load page by page.

**SC-03 — Writing a tutorial article**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-20 – FR-24

Elif wants to write a longer tutorial on fine-tuning small vision models. Elif opens the article editor, writes the text in Markdown with code blocks and checks the live preview. Elif selects the topic "Computer Vision" and the tags "fine-tuning" and "pytorch", then publishes. Other members browsing the "fine-tuning" tag see the article in the list and read it in its formatted form. A week later Elif updates the article with a new section.

**SC-04 — Getting help with a deployment problem**  
**Persona:** P-02 — Burak Demir  
**Related requirements:** FR-25 – FR-30

Burak's language model crashes with an out-of-memory error on a small GPU. Burak opens an issue describing the setup and the error and tags it "llm" and "deployment". Other members reply with questions, and two of them submit proposed solutions. Burak tries both, and the second one (quantizing the model) works. Burak marks that solution as accepted and closes the issue. When someone else filters the issue list by the "deployment" tag and the *closed* status, they find the issue with the accepted solution highlighted.

**SC-05 — Running a paper-reading group**  
**Persona:** P-03 — Selin Aydın  
**Related requirements:** FR-31 – FR-36

Selin wants a single place for the reading group's discussions. Selin creates the group "Weekly Paper Club" with a description and becomes its owner. Students find the group in the group directory and join it. Every week Selin posts the paper to read inside the group, and members discuss it in the group feed. When a member posts unrelated advertising, Selin deletes the post and removes the member from the group.

**SC-06 — Finding content and people**  
**Persona:** P-02 — Burak Demir  
**Related requirements:** FR-37 – FR-42

Burak wants to learn more about model quantization. Burak types "quantization" into the search bar. The results include posts, articles, issues and a user, with the keyword highlighted. Burak filters the results to articles only and opens one. On the home page, the "Suggested for you" widget now shows related articles, and "Who to follow" suggests the author of the article. Burak follows the author from the widget.

**SC-07 — Writing a post with AI help**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-43 – FR-48

Elif uploads a photo of a robot demo and asks the AI assistant to describe what is happening in it. While the request is processing, Elif keeps scrolling the feed. A few seconds later a suggestion appears, clearly labeled as AI-generated. Elif edits one sentence and accepts it, and the text is placed in the composer. Elif then asks the assistant to make the text shorter, sees the changes as a diff, and rejects the suggestion because it lost an important detail. The rejected suggestion is discarded. Elif publishes the post manually. Nothing was published without Elif's action.

**SC-08 — Removing inappropriate content**  
**Persona:** P-04 — Emre Koç  
**Related requirements:** FR-08, FR-09

Emre is told that an article contains offensive content. Emre opens the article as an administrator, confirms the problem and deletes it. The article disappears from the article lists, search results and recommendations. An ordinary member who tries the same deletion request on someone else's content receives an "access denied" message.

**SC-09 — Staying up to date (optional feature)**  
**Persona:** P-03 — Selin Aydın  
**Related requirements:** FR-49 – FR-51

While Selin is reading an article, a notification badge appears at the top of the page: a member of the reading group has posted, and someone has commented on Selin's last post. Selin opens the notification list, follows the links and marks the notifications as read. The unread counter returns to zero.

#### User Stories Linked to the Project Plan

| User story ID | Scenario ID | Project Plan WBS activity ID | User story | Acceptance criteria | Related requirement ID(s) |
|---|---|---|---|---|---|
| US-01 | SC-01 | WBS-4.1 | As a guest, I want to register with a username, e-mail and password so that I can take part in the community. | Valid data creates an account. Duplicate or invalid data shows a field-specific error. | FR-01 |
| US-02 | SC-01 | WBS-4.1 | As a member, I want to sign in and sign out so that my account is used only by me. | Correct credentials sign me in. After sign-out my old session no longer works. | FR-02 – FR-04 |
| US-03 | SC-08 | WBS-4.2 | As a member, I want only myself (or authorized roles) to be able to change my content so that others cannot alter what I wrote. | Edit or delete attempts by unauthorized users are refused with an error. | FR-08 |
| US-04 | SC-08 | WBS-4.2 | As an administrator, I want to delete inappropriate content so that the platform stays safe. | Deleted content disappears from all lists, feeds and search. | FR-09 |
| US-05 | SC-01 | WBS-4.3 | As a member, I want to edit my profile and upload an avatar so that others know who I am and what I am interested in. | Bio, interest tags and avatar are saved and shown. Invalid images are rejected. | FR-05 – FR-07, FR-10 |
| US-06 | SC-01 | WBS-4.4 | As a guest or member, I want clear sign-up, sign-in and profile pages so that I can manage my account in the browser. | All account actions can be done in the browser with clear validation messages. | FR-01 – FR-07 |
| US-07 | SC-02 | WBS-5.1 | As a member, I want to create, edit and delete posts with images or videos so that I can share my work. | Posts with media are published. Only the author can edit or delete them. | FR-11 – FR-14 |
| US-08 | SC-02 | WBS-5.2 | As a member, I want to follow and unfollow users so that I see posts from people I care about. | Follow state and counts update correctly. Self-follow is impossible. | FR-15, FR-16 |
| US-09 | SC-02 | WBS-5.3 | As a member, I want to like and comment on posts so that I can react to and discuss them. | One like per post. I can edit and delete only my own comments. | FR-17, FR-18 |
| US-10 | SC-02 | WBS-5.4 | As a member, I want a newest-first feed of the people I follow so that I can catch up quickly. | The feed is newest-first, loads page by page and responds quickly. | FR-19 |
| US-11 | SC-02 | WBS-5.5 | As a member, I want feed, composer, post and user pages so that all social actions are easy in the browser. | Every social flow works in the browser against the real API. | FR-11 – FR-19 |
| US-12 | SC-03 | WBS-6.1 | As a member, I want to publish Markdown articles with a topic and tags so that my longer tutorials are organized and easy to find. | The article is saved, sanitized and listed under its topic and tags. | FR-20, FR-22 – FR-24 |
| US-13 | SC-03 | WBS-6.2 | As a member, I want an editor with live preview and pages to browse articles by tag so that writing and reading articles is comfortable. | The preview matches the published article. The tag filter shows only matching articles. | FR-21, FR-23, FR-24 |
| US-14 | SC-04 | WBS-7.1 | As a member, I want to open a tagged issue and receive replies and proposed solutions so that the community can help me solve a technical problem. | The issue is created as open. Replies and solutions are listed separately. | FR-25 – FR-27 |
| US-15 | SC-04 | WBS-7.1 | As an issue author, I want to accept a solution and close or reopen my issue so that others can see which answer worked. | Only I can accept. Exactly one accepted solution exists. Status changes correctly. | FR-28, FR-29 |
| US-16 | SC-04 | WBS-7.2 | As a member, I want to browse and filter issues by tag and status so that I can find problems I can help with or that are already solved. | Filters return exactly the matching issues. The full life-cycle works in the browser. | FR-30 |
| US-17 | SC-05 | WBS-8.1 | As a member, I want to create a group and manage its membership so that my community has its own space. | The creator becomes owner. Only the owner can remove members or delete the group. | FR-31, FR-36 |
| US-18 | SC-05 | WBS-8.1 | As a member, I want to join groups, post in them and read the group feed so that I can take part in topic communities. | Only members can post. The group feed shows only group posts. | FR-33 – FR-35 |
| US-19 | SC-05 | WBS-8.2 | As a member, I want a group directory and group pages so that I can find and use groups in the browser. | I can find, join, leave and post in a group in the browser. | FR-32 – FR-36 |
| US-20 | SC-06 | WBS-9.1 | As a member, I want my new or edited content to become searchable right away so that others can find it. | Changes appear in or disappear from search within 5 s. | FR-39 |
| US-21 | SC-06 | WBS-9.2 | As a member, I want to search all content types by keyword with filters so that I can quickly find what I need. | Results of every type are returned with highlights and correct filtering. | FR-37, FR-38 |
| US-22 | SC-06 | WBS-9.3 | As a member, I want recommendations of content and people so that I discover relevant material without searching. | Lists are non-empty and relevant, with a fallback for new users. | FR-40 – FR-42 |
| US-23 | SC-06 | WBS-9.4 | As a member, I want "Suggested for you" and "Who to follow" widgets so that recommendations are visible on my home page. | Both widgets show live recommendations. | FR-40, FR-41 |
| US-24 | SC-07 | WBS-10.1 | As a member, I want AI features to fail gracefully so that a model-provider problem never blocks my normal use of the platform. | A provider outage shows a clear message. Posting and reading still work. | FR-48 |
| US-25 | SC-07 | WBS-10.2 | As a member, I want the AI to analyze my image or video with my prompt so that I get a description or caption idea for my post. | A labeled suggestion is returned within 10 s. Errors are reported. | FR-43, FR-47, FR-48 |
| US-26 | SC-07 | WBS-10.3 | As a member, I want the AI to draft a post or edit my draft so that I can write better posts faster. | A draft or edit suggestion is returned. Nothing is published automatically. | FR-44, FR-45 |
| US-27 | SC-07 | WBS-10.4 | As a member, I want to accept, edit or reject each AI suggestion so that I stay in control of what I publish. | All three actions work. Rejected suggestions are discarded. | FR-46, FR-47 |
| US-28 | SC-09 | WBS-11.1 | As a member, I want to be notified about follows, likes, comments, group activity and new content from people I follow so that I do not miss relevant activity. | One notification is created for each event type. | FR-49 |
| US-29 | SC-09 | WBS-11.2 | As a member, I want notifications to appear immediately with an unread counter so that I notice them while using the site. | A notification reaches an open browser within 2 s. The counter is correct. | FR-50, FR-51 |

**WBS activities without user stories:** the following activities are internal or technical and have no direct end-user goal. Their outcomes are covered by non-functional requirements and deliverables.

| Project Plan WBS activity ID | Reason no user story is needed | Covered by |
|---|---|---|
| WBS-1.1 – WBS-1.7 | Project management and course documentation; no system behavior. | D-01 |
| WBS-2.1 | Repository, branching and CI setup used only by the team. | NFR-15, NFR-16 |
| WBS-2.2 | Docker Compose environment; technical prerequisite for all features. | NFR-12, NFR-19 |
| WBS-2.3, WBS-2.4 | Backend and frontend skeletons that later modules build on. | NFR-15 |
| WBS-3.1, WBS-3.4 | Design system and wireframes; design inputs approved by the Product Owner, realized through the UI stories above. | NFR-10, D-03 |
| WBS-3.2, WBS-3.3 | Database schema and OpenAPI contract; internal design artifacts. | NFR-14, NFR-15, D-04 |
| WBS-12.1 – WBS-12.4 | Testing and stabilization; they verify the requirements rather than add new ones. | NFR-16, all verification columns, D-15 |
| WBS-13.1, WBS-13.2 | Release, demo data and presentation. | NFR-19, D-16 |

### 3.3 Use Case Diagrams

Diagrams use Mermaid flowchart notation, which renders on GitHub. Actors are shown as rectangles, use cases as rounded nodes, and the system boundary as a subgraph. Dashed arrows labeled «include» or «extend» show relationships between use cases. Dashed arrows labeled "is a" show actor generalization.

#### 3.3.1 Whole-System Use Case Diagram

```mermaid
flowchart LR
    Guest["UT-01 Guest"]
    Member["UT-02 Member"]
    Owner["UT-03 Group Owner"]
    Admin["UT-04 Administrator"]
    ModelAPI["UT-05 External Model API"]

    subgraph System["AI Connect"]
        UC01(["UC-01: Register account"])
        UC02(["UC-02: Sign in / sign out"])
        UC03(["UC-03: Manage profile"])
        UC04(["UC-04: Remove inappropriate content"])
        UC05(["UC-05: Create post"])
        UC06(["UC-06: Edit or delete own post"])
        UC07(["UC-07: Follow / unfollow user"])
        UC08(["UC-08: Like and comment"])
        UC09(["UC-09: Read feed"])
        UC10(["UC-10: Publish article"])
        UC11(["UC-11: Browse and read articles"])
        UC12(["UC-12: Open issue"])
        UC13(["UC-13: Reply / propose solution"])
        UC14(["UC-14: Accept solution and close issue"])
        UC15(["UC-15: Create group"])
        UC16(["UC-16: Join / leave group"])
        UC17(["UC-17: Post in group and read group feed"])
        UC18(["UC-18: Manage group"])
        UC19(["UC-19: Search content"])
        UC20(["UC-20: View recommendations"])
        UC21(["UC-21: Get AI media inference"])
        UC22(["UC-22: Get AI draft or edit"])
        UC23(["UC-23: Review AI suggestion"])
        UC24(["UC-24: Receive notifications (optional)"])
    end

    Owner -.->|is a| Member
    Admin -.->|is a| Member

    Guest --> UC01
    Guest --> UC02
    Member --> UC02
    Member --> UC03
    Member --> UC05
    Member --> UC06
    Member --> UC07
    Member --> UC08
    Member --> UC09
    Member --> UC10
    Member --> UC11
    Member --> UC12
    Member --> UC13
    Member --> UC14
    Member --> UC15
    Member --> UC16
    Member --> UC17
    Member --> UC19
    Member --> UC20
    Member --> UC21
    Member --> UC22
    Member --> UC24
    Owner --> UC18
    Admin --> UC04
    UC21 -.->|«include»| UC23
    UC22 -.->|«include»| UC23
    UC21 --- ModelAPI
    UC22 --- ModelAPI
```

**Whole-system diagram notes:**

- **Actors.** Guests can only register and sign in. All other use cases require a signed-in member. Group Owner and Administrator inherit all member use cases and add UC-18 and UC-04.
- **Secondary actor.** The External Model API takes part in UC-21 and UC-22.
- **«include».** Both AI use cases include UC-23, because every AI suggestion must be reviewed before it can be published.
- **Coverage.** Every functional task T-04 – T-11 is represented: T-04 by UC-01 – UC-04, T-05 by UC-05 – UC-09, T-06 by UC-10 – UC-11, T-07 by UC-12 – UC-14, T-08 by UC-15 – UC-18, T-09 by UC-19 – UC-20, T-10 by UC-21 – UC-23 and T-11 by UC-24.

#### 3.3.2 Functionality-Specific Use Case Diagram — Account

```mermaid
flowchart LR
    Guest["UT-01 Guest"]
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]

    subgraph Account["Account Module"]
        UC01(["UC-01: Register account"])
        UC02(["UC-02: Sign in / sign out"])
        UC03(["UC-03: Manage profile"])
        UC04(["UC-04: Remove inappropriate content"])
        Avatar(["Upload avatar"])
        DelAcc(["Delete account"])
    end

    Admin -.->|is a| Member
    Guest --> UC01
    Guest --> UC02
    Member --> UC02
    Member --> UC03
    Admin --> UC04
    Avatar -.->|«extend»| UC03
    DelAcc -.->|«extend»| UC03
```

**Functionality covered:** T-04 / FR-01 – FR-10 / UC-01 – UC-04  
**Diagram notes:** Uploading an avatar and deleting the account are optional extensions of profile management. UC-04 also relies on the authorization rule FR-08, which applies to every module.

#### 3.3.3 Functionality-Specific Use Case Diagram — Post & Feed

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph PostFeed["Post & Feed Module"]
        UC05(["UC-05: Create post"])
        UC06(["UC-06: Edit or delete own post"])
        UC07(["UC-07: Follow / unfollow user"])
        UC08(["UC-08: Like and comment"])
        UC09(["UC-09: Read feed"])
        Media(["Attach image / video"])
    end

    Member --> UC05
    Member --> UC06
    Member --> UC07
    Member --> UC08
    Member --> UC09
    Media -.->|«extend»| UC05
```

**Functionality covered:** T-05 / FR-11 – FR-19 / UC-05 – UC-09  
**Diagram notes:** Attaching media is an optional extension of creating a post. Likes and comments are started from a post in the feed or on the post detail page.

#### 3.3.4 Functionality-Specific Use Case Diagram — Articles

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Articles["Article Module"]
        UC10(["UC-10: Publish article"])
        UC11(["UC-11: Browse and read articles"])
        Preview(["Preview Markdown"])
        Sanitize(["Sanitize Markdown"])
    end

    Member --> UC10
    Member --> UC11
    UC10 -.->|«include»| Sanitize
    Preview -.->|«extend»| UC10
```

**Functionality covered:** T-06 / FR-20 – FR-24 / UC-10 – UC-11  
**Diagram notes:** Server-side sanitizing is always performed when an article is published or edited («include»). Previewing is optional («extend»).

#### 3.3.5 Functionality-Specific Use Case Diagram — Issues

```mermaid
flowchart LR
    Member["UT-02 Member"]
    Author["Issue author (UT-02)"]

    subgraph Issues["Issue Module"]
        UC12(["UC-12: Open issue"])
        UC13(["UC-13: Reply / propose solution"])
        UC14(["UC-14: Accept solution and close issue"])
        Reopen(["Reopen issue"])
    end

    Author -.->|is a| Member
    Member --> UC12
    Member --> UC13
    Author --> UC14
    Reopen -.->|«extend»| UC14
```

**Functionality covered:** T-07 / FR-25 – FR-30 / UC-12 – UC-14  
**Diagram notes:** The issue author is the member who opened the issue. Only that member can accept solutions and close or reopen the issue.

#### 3.3.6 Functionality-Specific Use Case Diagram — Groups

```mermaid
flowchart LR
    Member["UT-02 Member"]
    Owner["UT-03 Group Owner"]

    subgraph Groups["Group Module"]
        UC15(["UC-15: Create group"])
        UC16(["UC-16: Join / leave group"])
        UC17(["UC-17: Post in group and read group feed"])
        UC18(["UC-18: Manage group"])
    end

    Owner -.->|is a| Member
    Member --> UC15
    Member --> UC16
    Member --> UC17
    Owner --> UC18
```

**Functionality covered:** T-08 / FR-31 – FR-36 / UC-15 – UC-18  
**Diagram notes:** A member who completes UC-15 becomes the Group Owner of that group.

#### 3.3.7 Functionality-Specific Use Case Diagram — Search & Recommendations

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph SearchRec["Search & Recommendation Modules"]
        UC19(["UC-19: Search content"])
        UC20(["UC-20: View recommendations"])
        Filter(["Filter results"])
    end

    Member --> UC19
    Member --> UC20
    Filter -.->|«extend»| UC19
```

**Functionality covered:** T-09 / FR-37 – FR-42 / UC-19 – UC-20  
**Diagram notes:** Automatic indexing (FR-39) is a background system behavior triggered by content changes, so it is not a use case of its own. It is a post-condition of the content use cases (UC-05, UC-06, UC-10, UC-12, UC-15).

#### 3.3.8 Functionality-Specific Use Case Diagram — AI Assistant

```mermaid
flowchart LR
    Member["UT-02 Member"]
    ModelAPI["UT-05 External Model API"]

    subgraph AI["AI Assistant Module"]
        UC21(["UC-21: Get AI media inference"])
        UC22(["UC-22: Get AI draft or edit"])
        UC23(["UC-23: Review AI suggestion"])
    end

    Member --> UC21
    Member --> UC22
    Member --> UC23
    UC21 -.->|«include»| UC23
    UC22 -.->|«include»| UC23
    UC21 --- ModelAPI
    UC22 --- ModelAPI
```

**Functionality covered:** T-10 / FR-43 – FR-48 / UC-21 – UC-23  
**Diagram notes:** Every suggestion passes through UC-23 before it can be used. The model API never publishes content.

#### 3.3.9 Functionality-Specific Use Case Diagram — Notifications (optional)

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Notif["Notification Module (optional)"]
        UC24(["UC-24: Receive notifications"])
        MarkRead(["Mark notifications as read"])
    end

    Member --> UC24
    MarkRead -.->|«extend»| UC24
```

**Functionality covered:** T-11 / FR-49 – FR-51 / UC-24  
**Diagram notes:** Notifications are created by the system from events produced by other modules' use cases (follow, like, comment, group activity, new content).

### 3.4 Use Cases

#### 3.4.1 Use Case Coverage Matrix

| Project Plan task ID | Functional requirement ID(s) | Use case ID(s) | Scenario ID(s) |
|---|---|---|---|
| T-01 | — (non-functional task, D-01) | — | — |
| T-02 | FR-39 (indexing infrastructure); NFR-12, NFR-19 | UC-19 (supporting) | SC-06 |
| T-03 | — (design task; NFR-10, NFR-14, NFR-15) | — | — |
| T-04 | FR-01 – FR-10 | UC-01, UC-02, UC-03, UC-04 | SC-01, SC-08 |
| T-05 | FR-11 – FR-19 | UC-05, UC-06, UC-07, UC-08, UC-09 | SC-02 |
| T-06 | FR-20 – FR-24 | UC-10, UC-11 | SC-03 |
| T-07 | FR-25 – FR-30 | UC-12, UC-13, UC-14 | SC-04 |
| T-08 | FR-31 – FR-36 | UC-15, UC-16, UC-17, UC-18 | SC-05 |
| T-09 | FR-37 – FR-42 | UC-19, UC-20 | SC-06 |
| T-10 | FR-43 – FR-48 | UC-21, UC-22, UC-23 | SC-07 |
| T-11 (optional) | FR-49 – FR-51 | UC-24 | SC-09 |
| T-12 | — (verifies all FRs; NFR-16) | — | — |
| T-13 | — (release; NFR-19) | — | — |

#### 3.4.2 UC-01 — Register Account

| Field | Description |
|---|---|
| **Use case ID** | UC-01 |
| **Use case name** | Register account |
| **Goal / Purpose** | A guest creates a member account in order to take part in the community. |
| **Actor(s)** | UT-01 — Guest |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-01 |

**Pre-condition(s):**  
The guest is not signed in and has opened the sign-up page.

**Main success flow:**

1. **Actor:** Enters a username, an e-mail address and a password, and submits the form.
2. **System:** Validates that all fields are filled, that the username and e-mail are unique and that the password meets the policy.
3. **System:** Stores the account with a hashed password and the *member* role.
4. **System:** Confirms the registration and redirects the guest to the sign-in page.

**Alternative flows:**

- **A1 — Username or e-mail already used (branches from step 2):**
  1. The system finds an existing account with the same username or e-mail.
  2. The system marks the field and asks for another value.
  3. The flow returns to step 1.
- **A2 — Password does not meet the policy (branches from step 2):**
  1. The system shows the password rules next to the field.
  2. The flow returns to step 1.

**Exception / error flows (if applicable):**

- **E1 — Server or database unavailable (occurs at step 3):** The system shows a "please try again later" message. No account is created, and the entered data (except the password) is kept in the form.

**Post-condition(s):**  
A new member account exists and the user can sign in with it (UC-02).

#### 3.4.3 UC-02 — Sign In / Sign Out

| Field | Description |
|---|---|
| **Use case ID** | UC-02 |
| **Use case name** | Sign in and sign out |
| **Goal / Purpose** | A user starts an authenticated session to use the platform and ends it securely. |
| **Actor(s)** | UT-01 — Guest (sign in), UT-02 — Member (sign out) |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-02, FR-03, FR-04 |

**Pre-condition(s):**  
The user has a registered account. For sign-in the user is not signed in. For sign-out the user is signed in.

**Main success flow:**

1. **Actor:** Enters a username or e-mail and a password on the sign-in page.
2. **System:** Verifies the credentials.
3. **System:** Issues an access token and a refresh token and opens the user's feed.
4. **System:** While the user works, silently renews the access token with the refresh token when it expires.
5. **Actor:** Selects "Sign out".
6. **System:** Revokes the tokens and returns to the sign-in page.

**Alternative flows:**

- **A1 — Wrong credentials (branches from step 2):**
  1. The system shows a generic "incorrect username or password" message without revealing which part was wrong.
  2. The flow returns to step 1.
- **A2 — Refresh token expired or revoked (branches from step 4):**
  1. The system cannot renew the session.
  2. The user is sent to the sign-in page with a "session expired" message. The use case restarts at step 1.

**Exception / error flows (if applicable):**

- **E1 — Too many sign-in attempts (occurs at step 2):** The system rejects further attempts for a period (rate limit, NFR-04) and shows a message saying when to try again.

**Post-condition(s):**  
After sign-in the user holds valid tokens and can use member features. After sign-out the old tokens are rejected.

#### 3.4.4 UC-03 — Manage Profile

| Field | Description |
|---|---|
| **Use case ID** | UC-03 |
| **Use case name** | Manage profile |
| **Goal / Purpose** | A member views and updates their public profile so that others can see who they are and what they are interested in. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-05, FR-06, FR-07, FR-10 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens their own profile and selects "Edit profile".
2. **System:** Shows the current display name, bio, interest tags and avatar in an edit form.
3. **Actor:** Changes the fields and optionally selects a new avatar image.
4. **System:** Validates the input and the image type and size, saves the changes and stores the avatar.
5. **System:** Shows the updated profile.

**Alternative flows:**

- **A1 — Invalid avatar file (branches from step 4):**
  1. The image has a disallowed type or exceeds the size limit.
  2. The system rejects the image with an explanatory message and keeps the other changes in the form.
  3. The flow returns to step 3.
- **A2 — Delete account (branches from step 2):**
  1. The member selects "Delete account".
  2. The system asks for confirmation and warns that the member's content will be removed.
  3. On confirmation, the system deletes the account and its content, revokes the tokens and shows the sign-up page. The use case ends.
- **A3 — Viewing another user's profile (branches from step 1):**
  1. The member opens another user's profile.
  2. The system shows it read-only, without the edit option. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Storage unavailable (occurs at step 4):** The avatar upload fails with a message. The text changes are saved and the old avatar is kept.

**Post-condition(s):**  
The profile shows the new information. If A2 happened, the account no longer exists.

#### 3.4.5 UC-04 — Remove Inappropriate Content

| Field | Description |
|---|---|
| **Use case ID** | UC-04 |
| **Use case name** | Remove inappropriate content |
| **Goal / Purpose** | An administrator removes content that violates platform rules so that the platform stays safe. |
| **Actor(s)** | UT-04 — Administrator |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-08, FR-09 |

**Pre-condition(s):**  
The administrator is signed in with the *administrator* role, and the content item exists.

**Main success flow:**

1. **Actor:** Opens the post, comment, article, issue, reply, solution or group to be removed.
2. **System:** Shows the item with a "Delete" action available to the administrator.
3. **Actor:** Selects "Delete" and confirms.
4. **System:** Checks the administrator role, deletes the item and removes it from feeds, lists, recommendations and the search index.
5. **System:** Confirms the deletion.

**Alternative flows:**

- **A1 — Administrator cancels (branches from step 3):**
  1. The administrator cancels the confirmation dialog.
  2. Nothing is deleted. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — User without the required role (occurs at step 4):** If a user without administrator or ownership rights sends the delete request, the system returns 403, shows "access denied" and changes nothing.
- **E2 — Item already deleted (occurs at step 4):** The system reports that the item no longer exists.

**Post-condition(s):**  
The item no longer appears anywhere on the platform.

#### 3.4.6 UC-05 — Create Post

| Field | Description |
|---|---|
| **Use case ID** | UC-05 |
| **Use case name** | Create post |
| **Goal / Purpose** | A member shares a short post, optionally with images or a video, with their followers. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-11, FR-12, FR-39 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the post composer and writes the post text.
2. **Actor:** Optionally attaches images or a video.
3. **System:** Validates the media type and size and uploads the media.
4. **Actor:** Selects "Publish".
5. **System:** Stores the post, shows it on the member's profile and in followers' feeds, and publishes a post event for indexing.

**Alternative flows:**

- **A1 — Use AI help (branches from step 1):**
  1. The member requests an AI draft or media inference (UC-21 or UC-22).
  2. After review (UC-23), the accepted text is placed in the composer.
  3. The flow continues at step 2.
- **A2 — Text-only post (branches from step 2):**
  1. The member attaches no media.
  2. The flow continues at step 4.

**Exception / error flows (if applicable):**

- **E1 — Invalid media (occurs at step 3):** The system rejects the file with a message stating the allowed types and sizes. The text is kept.
- **E2 — Empty post (occurs at step 4):** The system does not publish and asks for text or media.

**Post-condition(s):**  
The post exists, appears newest-first in followers' feeds, and becomes searchable within 5 s.

#### 3.4.7 UC-06 — Edit or Delete Own Post

| Field | Description |
|---|---|
| **Use case ID** | UC-06 |
| **Use case name** | Edit or delete own post |
| **Goal / Purpose** | A member corrects or removes a post they published. |
| **Actor(s)** | UT-02 — Member (post author) |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-08, FR-13, FR-14 |

**Pre-condition(s):**  
The member is signed in and is the author of the post.

**Main success flow:**

1. **Actor:** Opens the post and selects "Edit".
2. **System:** Shows the post text in an editable field.
3. **Actor:** Changes the text and saves.
4. **System:** Verifies ownership, stores the new text, marks the post as edited and updates the search index.

**Alternative flows:**

- **A1 — Delete the post (branches from step 1):**
  1. The member selects "Delete" and confirms.
  2. The system deletes the post with its media, likes and comments and removes it from feeds and search.
  3. The use case ends.
- **A2 — Cancel editing (branches from step 3):**
  1. The member cancels. The post is unchanged and the use case ends.

**Exception / error flows (if applicable):**

- **E1 — Not the author (occurs at step 4 or A1.2):** The system returns 403 and shows "access denied". Nothing changes.

**Post-condition(s):**  
The post shows the new text with an "edited" marker, or it no longer exists.

#### 3.4.8 UC-07 — Follow / Unfollow User

| Field | Description |
|---|---|
| **Use case ID** | UC-07 |
| **Use case name** | Follow or unfollow a user |
| **Goal / Purpose** | A member controls whose posts appear in their feed. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-15, FR-16 |

**Pre-condition(s):**  
The member is signed in and is viewing another user's profile, a post or a "Who to follow" widget.

**Main success flow:**

1. **Actor:** Selects "Follow" on another user.
2. **System:** Creates the follow relation, updates the follower and following counts and changes the button to "Unfollow".
3. **System:** Includes the followed user's posts in the member's feed from now on.

**Alternative flows:**

- **A1 — Unfollow (branches from step 1):**
  1. The member is already following the user and selects "Unfollow".
  2. The system removes the relation, updates the counts and stops including the user's posts in the feed.
- **A2 — View follower lists (branches from step 1):**
  1. The member opens a user's follower or following list.
  2. The system shows the list. The member may follow users from it (return to step 1).

**Exception / error flows (if applicable):**

- **E1 — Self-follow or duplicate follow (occurs at step 2):** The system rejects the request and the state does not change.

**Post-condition(s):**  
The follow relation and the counts reflect the member's choice, and the feed content changes accordingly.

#### 3.4.9 UC-08 — Like and Comment on a Post

| Field | Description |
|---|---|
| **Use case ID** | UC-08 |
| **Use case name** | Like and comment on a post |
| **Goal / Purpose** | A member reacts to and discusses a post. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-17, FR-18 |

**Pre-condition(s):**  
The member is signed in and the post exists.

**Main success flow:**

1. **Actor:** Selects "Like" on a post.
2. **System:** Records the like and increases the like count by one.
3. **Actor:** Writes a comment and submits it.
4. **System:** Stores the comment and shows it under the post.

**Alternative flows:**

- **A1 — Unlike (branches from step 1):**
  1. The member has already liked the post and selects the like button again.
  2. The system removes the like and decreases the count by one.
- **A2 — Edit or delete own comment (branches from step 4):**
  1. The member selects "Edit" or "Delete" on their own comment.
  2. The system verifies ownership and updates or removes the comment.

**Exception / error flows (if applicable):**

- **E1 — Empty comment (occurs at step 4):** The system does not save the comment and asks for text.
- **E2 — Changing another user's comment (occurs at A2.2):** The system returns 403 and nothing changes.

**Post-condition(s):**  
The like count and the comment thread reflect the member's actions.

#### 3.4.10 UC-09 — Read Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-09 |
| **Use case name** | Read the chronological feed |
| **Goal / Purpose** | A member catches up with the latest posts of the users they follow. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-19 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the home page.
2. **System:** Shows the first page of posts from followed users, newest first.
3. **Actor:** Scrolls to the end of the page.
4. **System:** Loads the next page using the cursor, without duplicates or gaps.
5. **Actor:** Opens a post to see its details, likes and comments.

**Alternative flows:**

- **A1 — Member follows nobody (branches from step 2):**
  1. The feed is empty.
  2. The system shows an explanatory message and the "Who to follow" recommendations (UC-20).
- **A2 — End of feed (branches from step 4):**
  1. There are no older posts. The system shows an "end of feed" indicator.

**Exception / error flows (if applicable):**

- **E1 — Loading fails (occurs at step 2 or 4):** The system shows an error message with a "retry" option. Posts already loaded stay visible.

**Post-condition(s):**  
The member has seen the latest posts of followed users in chronological order.

#### 3.4.11 UC-10 — Publish Article

| Field | Description |
|---|---|
| **Use case ID** | UC-10 |
| **Use case name** | Publish article |
| **Goal / Purpose** | A member publishes a long technical article so that others can learn from it. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-20, FR-21, FR-22, FR-23 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the article editor and enters a title and a Markdown body.
2. **System:** Shows a live preview of the rendered Markdown.
3. **Actor:** Selects one topic and one or more tags, and selects "Publish".
4. **System:** Validates the fields and sanitizes the Markdown on the server.
5. **System:** Stores the article, lists it under its topic and tags, and publishes an event for indexing.

**Alternative flows:**

- **A1 — Edit an existing article (branches from step 1):**
  1. The author opens one of their own articles and selects "Edit".
  2. The editor opens with the current content. The flow continues at step 2.
- **A2 — Delete own article (branches from step 1):**
  1. The author selects "Delete" on their article and confirms.
  2. The system deletes it and removes it from lists and search. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Missing title, body or topic (occurs at step 4):** The system marks the missing fields and does not publish.
- **E2 — Unsafe content (occurs at step 4):** Unsafe HTML or scripts are removed. The article is saved without them.
- **E3 — Not the author (occurs at A1/A2):** Edit or delete by another member returns 403.

**Post-condition(s):**  
The sanitized article is published, browsable by topic and tag, and searchable within 5 s.

#### 3.4.12 UC-11 — Browse and Read Articles

| Field | Description |
|---|---|
| **Use case ID** | UC-11 |
| **Use case name** | Browse and read articles |
| **Goal / Purpose** | A member finds and reads articles on a topic of interest. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-23, FR-24 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the articles page.
2. **System:** Lists recent articles with title, author, topic and tags.
3. **Actor:** Selects a topic or a tag.
4. **System:** Shows only the articles with that topic or tag.
5. **Actor:** Opens an article.
6. **System:** Shows the rendered article.

**Alternative flows:**

- **A1 — No matching articles (branches from step 4):**
  1. The system shows "no articles found" and offers to clear the filter.
  2. The flow returns to step 2.
- **A2 — Tag selected from inside an article (branches from step 6):**
  1. The member clicks a tag on the article.
  2. The flow continues at step 4 with that tag.

**Exception / error flows (if applicable):**

- **E1 — Article deleted meanwhile (occurs at step 6):** The system shows "this article is no longer available".

**Post-condition(s):**  
The member has found and read the desired article. No data is changed.

#### 3.4.13 UC-12 — Open Issue

| Field | Description |
|---|---|
| **Use case ID** | UC-12 |
| **Use case name** | Open issue |
| **Goal / Purpose** | A member asks the community for help with a technical AI problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-25, FR-30 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the issues page and selects "New issue".
2. **Actor:** Enters a title and a description and selects tags from the shared taxonomy.
3. **System:** Validates the input and creates the issue with status *open*, with the member as issue author.
4. **System:** Shows the new issue and lists it on the issues page.

**Alternative flows:**

- **A1 — Search existing issues first (branches from step 1):**
  1. The member filters the list by tag and status to check whether the problem was already solved.
  2. If a solved issue is found, the member reads it and the use case ends. Otherwise the flow continues at step 1.

**Exception / error flows (if applicable):**

- **E1 — Missing fields or no tag (occurs at step 3):** The system marks the missing fields and does not create the issue.

**Post-condition(s):**  
An open issue exists with the member as its author and is listed and searchable.

#### 3.4.14 UC-13 — Reply to an Issue / Propose a Solution

| Field | Description |
|---|---|
| **Use case ID** | UC-13 |
| **Use case name** | Reply to an issue or propose a solution |
| **Goal / Purpose** | A member helps another member solve a technical problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-26, FR-27 |

**Pre-condition(s):**  
The member is signed in and the issue is *open*.

**Main success flow:**

1. **Actor:** Opens the issue.
2. **System:** Shows the description, the replies and the proposed solutions.
3. **Actor:** Writes a reply and submits it.
4. **System:** Stores the reply and shows it in chronological order.

**Alternative flows:**

- **A1 — Propose a solution (branches from step 3):**
  1. The member writes an answer and submits it as a proposed solution.
  2. The system stores it and shows it in the solutions section.

**Exception / error flows (if applicable):**

- **E1 — Issue closed (occurs at step 4 or A1.2):** The system rejects the reply or solution and explains that the issue is closed.
- **E2 — Empty text (occurs at step 4 or A1.2):** The system asks for text and saves nothing.

**Post-condition(s):**  
The reply or proposed solution is attached to the issue and visible to all members.

#### 3.4.15 UC-14 — Accept Solution and Close Issue

| Field | Description |
|---|---|
| **Use case ID** | UC-14 |
| **Use case name** | Accept a solution and close the issue |
| **Goal / Purpose** | The issue author marks the answer that solved the problem and closes the discussion. |
| **Actor(s)** | UT-02 — Member (issue author) |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-28, FR-29 |

**Pre-condition(s):**  
The member is signed in, is the author of the issue, and the issue has at least one proposed solution.

**Main success flow:**

1. **Actor:** Selects "Accept" on a proposed solution.
2. **System:** Verifies that the actor is the issue author, marks the solution as accepted and highlights it.
3. **Actor:** Selects "Close issue".
4. **System:** Sets the status to *closed*.

**Alternative flows:**

- **A1 — Change the accepted solution (branches from step 1):**
  1. Another solution is already accepted.
  2. The system replaces it with the new one, so exactly one solution stays accepted.
- **A2 — Close without accepting (branches from step 1):**
  1. The author closes the issue without accepting a solution. The flow continues at step 4.
- **A3 — Reopen (branches from step 4):**
  1. Later, the author selects "Reopen".
  2. The system sets the status to *open* and allows replies and solutions again.

**Exception / error flows (if applicable):**

- **E1 — Not the issue author (occurs at step 2 or 4):** The system returns 403. The accept and close actions are not shown to other members.

**Post-condition(s):**  
The issue shows the accepted solution (if any) and has the status chosen by the author.

#### 3.4.16 UC-15 — Create Group

| Field | Description |
|---|---|
| **Use case ID** | UC-15 |
| **Use case name** | Create group |
| **Goal / Purpose** | A member creates a dedicated space for a community. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-31 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Selects "Create group" in the group directory.
2. **Actor:** Enters a group name and a description and submits.
3. **System:** Checks that the name is unique, creates the group and assigns the member the *owner* role.
4. **System:** Opens the new group page.

**Alternative flows:**

- **A1 — Name already taken (branches from step 3):**
  1. The system asks for another name.
  2. The flow returns to step 2.

**Exception / error flows (if applicable):**

- **E1 — Missing name or description (occurs at step 3):** The system marks the missing fields and does not create the group.

**Post-condition(s):**  
The group exists and is listed in the directory, and its creator is its Group Owner.

#### 3.4.17 UC-16 — Join / Leave Group

| Field | Description |
|---|---|
| **Use case ID** | UC-16 |
| **Use case name** | Join or leave a group |
| **Goal / Purpose** | A member becomes part of a community or leaves one. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-32, FR-33 |

**Pre-condition(s):**  
The member is signed in and the group exists.

**Main success flow:**

1. **Actor:** Opens the group directory.
2. **System:** Lists the groups with name, description and member count.
3. **Actor:** Opens a group and selects "Join".
4. **System:** Adds the member to the group and shows the group feed and composer.

**Alternative flows:**

- **A1 — Leave group (branches from step 3):**
  1. The member is already in the group and selects "Leave".
  2. The system removes the membership. The member can no longer post in the group.

**Exception / error flows (if applicable):**

- **E1 — Owner tries to leave (occurs at A1.2):** The system rejects the request and explains that the owner must delete the group instead.

**Post-condition(s):**  
The membership and the member count reflect the member's choice.

#### 3.4.18 UC-17 — Post in a Group and Read the Group Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-17 |
| **Use case name** | Post in a group and read the group feed |
| **Goal / Purpose** | A group member shares content with the group and follows the group's discussion. |
| **Actor(s)** | UT-02 — Member (group member) |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-34, FR-35 |

**Pre-condition(s):**  
The member is signed in and belongs to the group.

**Main success flow:**

1. **Actor:** Opens the group page.
2. **System:** Shows the group feed, newest first.
3. **Actor:** Writes a post in the group composer, optionally with media, and publishes it.
4. **System:** Stores the post as a group post and shows it at the top of the group feed.

**Alternative flows:**

- **A1 — Only reading (branches from step 3):**
  1. The member scrolls the group feed without posting. Older posts load page by page.

**Exception / error flows (if applicable):**

- **E1 — Not a member (occurs at step 3 or 4):** The composer is not shown. A direct request returns 403 with a "join the group to post" message.

**Post-condition(s):**  
The group post is visible to all group members in the group feed.

#### 3.4.19 UC-18 — Manage Group

| Field | Description |
|---|---|
| **Use case ID** | UC-18 |
| **Use case name** | Manage group |
| **Goal / Purpose** | The group owner keeps the group organized and free of unwanted content. |
| **Actor(s)** | UT-03 — Group Owner |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-08, FR-36 |

**Pre-condition(s):**  
The user is signed in and is the owner of the group.

**Main success flow:**

1. **Actor:** Opens the group's management page.
2. **System:** Shows the group details and the member list.
3. **Actor:** Edits the description and saves.
4. **System:** Verifies the owner role and stores the change.

**Alternative flows:**

- **A1 — Remove a member (branches from step 3):**
  1. The owner selects "Remove" next to a member and confirms.
  2. The system removes the membership.
- **A2 — Delete a group post (branches from step 3):**
  1. The owner deletes an unwanted post in the group feed and confirms.
  2. The system deletes the post.
- **A3 — Delete the group (branches from step 3):**
  1. The owner selects "Delete group" and confirms.
  2. The system deletes the group, its memberships and posts. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Not the owner (occurs at step 4 or any alternative):** The system returns 403 and makes no change.

**Post-condition(s):**  
The group's details, members and posts reflect the owner's actions, or the group no longer exists.

#### 3.4.20 UC-19 — Search Content

| Field | Description |
|---|---|
| **Use case ID** | UC-19 |
| **Use case name** | Search content |
| **Goal / Purpose** | A member finds posts, articles, issues, groups or users by keyword. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 (and T-02 for the indexing infrastructure) |
| **Related functional requirement(s)** | FR-37, FR-38, FR-39 |

**Pre-condition(s):**  
The member is signed in. The search index is kept up to date automatically by FR-39.

**Main success flow:**

1. **Actor:** Enters a keyword in the search bar.
2. **System:** Returns the first page of matching results of all content types, with the keyword highlighted.
3. **Actor:** Selects a content-type filter (and optionally a tag).
4. **System:** Shows only the matching results.
5. **Actor:** Opens a result.

**Alternative flows:**

- **A1 — No results (branches from step 2):**
  1. The system shows "no results" and suggests checking the spelling or removing filters.
- **A2 — More results (branches from step 4):**
  1. The member moves to the next page. The system shows it.

**Exception / error flows (if applicable):**

- **E1 — Search service unavailable (occurs at step 2):** The system shows "search is temporarily unavailable". Other features keep working (NFR-13).

**Post-condition(s):**  
The member has found and opened relevant content. No data is changed.

#### 3.4.21 UC-20 — View Recommendations

| Field | Description |
|---|---|
| **Use case ID** | UC-20 |
| **Use case name** | View recommendations |
| **Goal / Purpose** | A member discovers relevant content and people to follow without searching. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 |
| **Related functional requirement(s)** | FR-40, FR-41, FR-42 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the home page.
2. **System:** Shows the "Suggested for you" widget based on the member's interests and interactions.
3. **System:** Shows the "Who to follow" widget based on shared interests and the follow graph, excluding users already followed.
4. **Actor:** Opens a suggested item or follows a suggested user (UC-07).

**Alternative flows:**

- **A1 — New member without data (branches from step 2):**
  1. The system has too little data for personalization.
  2. Both widgets show popular and recent content and users instead.

**Exception / error flows (if applicable):**

- **E1 — Recommendations unavailable (occurs at step 2 or 3):** The widgets are hidden or show a short message. The rest of the page loads normally.

**Post-condition(s):**  
The member has seen relevant suggestions and may have opened content or followed users.

#### 3.4.22 UC-21 — Get AI Media Inference

| Field | Description |
|---|---|
| **Use case ID** | UC-21 |
| **Use case name** | Get AI inference for an image or video |
| **Goal / Purpose** | A member gets an AI description or caption suggestion for media they want to post. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-43, FR-47, FR-48 |

**Pre-condition(s):**  
The member is signed in and is in the post composer.

**Main success flow:**

1. **Actor:** Attaches one or more images or a video, writes a prompt (e.g. "describe this demo") and selects "Ask AI".
2. **System:** Validates the media, creates an asynchronous AI request and shows it as *pending*. The member can keep using the site.
3. **System:** Sends the prompt and only the required media to the External Model API.
4. **External Model API:** Returns its output.
5. **System:** Stores the output as an AI suggestion, marks the request *completed* and notifies the member in the composer.
6. **System:** Starts the review of the suggestion (includes UC-23).

**Alternative flows:**

- **A1 — Member cancels while pending (branches from step 2):**
  1. The member cancels the request.
  2. The system discards the request and any later result. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Model API error, timeout or quota exceeded (occurs at step 4):** The system marks the request *failed* and shows a clear message. The member can retry or continue writing the post manually.
- **E2 — Rate limit reached (occurs at step 2):** The system rejects the request with a "try again later" message.
- **E3 — Invalid media (occurs at step 2):** The system rejects the file with a message stating the allowed types and sizes.

**Post-condition(s):**  
An AI suggestion labeled as AI-generated is waiting for review. Nothing has been published.

#### 3.4.23 UC-22 — Get AI Draft or Edit

| Field | Description |
|---|---|
| **Use case ID** | UC-22 |
| **Use case name** | Get an AI-generated post draft or edit |
| **Goal / Purpose** | A member gets help writing a new post or improving an existing draft. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-44, FR-45, FR-47, FR-48 |

**Pre-condition(s):**  
The member is signed in and is in the post composer (empty or containing a draft).

**Main success flow:**

1. **Actor:** Writes a prompt (e.g. "write a short post about my new tutorial") and selects "Generate draft".
2. **System:** Creates an asynchronous AI request and shows it as *pending*.
3. **System:** Sends the prompt to the External Model API.
4. **External Model API:** Returns a draft.
5. **System:** Stores it as an AI suggestion and starts the review (includes UC-23).

**Alternative flows:**

- **A1 — Edit an existing draft or post (branches from step 1):**
  1. The composer already contains text. The member writes an instruction (e.g. "make it shorter") and selects "Suggest edit".
  2. The system sends the text and the instruction to the External Model API.
  3. The returned version is stored as a suggestion and shown as a diff against the original. The flow continues at step 5.

**Exception / error flows (if applicable):**

- **E1 — Model API error, timeout or quota exceeded (occurs at step 4):** The request is marked *failed* with a clear message. The member's text is unchanged.
- **E2 — Rate limit reached (occurs at step 2):** The system rejects the request with a "try again later" message.

**Post-condition(s):**  
A draft or edit suggestion labeled as AI-generated is waiting for review. The original text is unchanged and nothing has been published.

#### 3.4.24 UC-23 — Review AI Suggestion

| Field | Description |
|---|---|
| **Use case ID** | UC-23 |
| **Use case name** | Review an AI suggestion |
| **Goal / Purpose** | A member decides what happens to an AI suggestion, so that AI output is never published without their approval. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-46, FR-47 |

**Pre-condition(s):**  
An AI suggestion produced by UC-21 or UC-22 is waiting for review.

**Main success flow:**

1. **System:** Shows the suggestion labeled as AI-generated (as a preview, or as a diff for edits) with "Accept", "Edit" and "Reject" options.
2. **Actor:** Selects "Accept".
3. **System:** Places the suggested text in the post composer. Nothing is published yet.
4. **Actor:** Publishes the post through the normal flow (UC-05, step 4).

**Alternative flows:**

- **A1 — Edit before accepting (branches from step 2):**
  1. The member selects "Edit" and changes the suggested text.
  2. The system places the edited text in the composer. The flow continues at step 4.
- **A2 — Reject (branches from step 2):**
  1. The member selects "Reject".
  2. The system discards the suggestion and leaves the composer unchanged. The use case ends.
- **A3 — Leave without deciding (branches from step 2):**
  1. The member closes the composer.
  2. The suggestion is not published and is discarded. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Publishing fails (occurs at step 4):** The text stays in the composer and the error from UC-05 is shown.

**Post-condition(s):**  
Content is published only if the member explicitly accepted or edited the suggestion and then published it. Rejected or abandoned suggestions are discarded.

#### 3.4.25 UC-24 — Receive Notifications (optional)

| Field | Description |
|---|---|
| **Use case ID** | UC-24 |
| **Use case name** | Receive notifications |
| **Goal / Purpose** | A member is informed immediately about activity that concerns them. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-11 |
| **Related functional requirement(s)** | FR-49, FR-50, FR-51 |

**Pre-condition(s):**  
The member is signed in with the site open. The notification module is enabled (optional scope).

**Main success flow:**

1. **System:** Detects an event concerning the member: a new follower, a like or comment on the member's content, group activity, or new content from a followed user or joined group.
2. **System:** Creates a notification and delivers it to the member's open browser sessions within 2 s.
3. **System:** Increases the unread counter.
4. **Actor:** Opens the notification dropdown and selects a notification.
5. **System:** Opens the related content and marks the notification as read, decreasing the counter.

**Alternative flows:**

- **A1 — Member offline (branches from step 2):**
  1. The member has no open session.
  2. The notification is stored and shown, with the unread counter, at the next sign-in.
- **A2 — Mark all as read (branches from step 4):**
  1. The member selects "Mark all as read".
  2. The system marks all notifications as read and resets the counter.

**Exception / error flows (if applicable):**

- **E1 — Real-time connection lost (occurs at step 2):** The system reconnects automatically. Missed notifications are loaded after reconnection.

**Post-condition(s):**  
The member has received the notification, and its read state and the unread counter are correct.
