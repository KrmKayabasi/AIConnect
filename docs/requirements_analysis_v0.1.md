# Software Engineering — Requirements Analysis

## Cover Page

| Field | Details |
|---|---|
| **Course** | BLG 411E — Software Engineering |
| **Report name** | Requirements Analysis |
| **Project title** | AI Connect |
| **Group name / number** | Pentabytes |
| **Group members** | Alperen Kara — 150230048, Kerem Kayabaş — 150240032, Oğuzhan Gündoğdu — 150230025, Ali Mert Kaya — 150240022, Sami Kaan Tamer — 150220026 |
| **Instructors** | Tolga Ovatman, Ayşe Tosun Kühn |
| **Submission date** | 2026-11-30 |
| **Document version** | 0.1 (draft) |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Domain Model](#2-domain-model)
3. [Activity Diagrams](#3-activity-diagrams)
   - [3.1 Register and Sign In](#31-register-and-sign-in)
   - [3.2 Create a Post with an AI Suggestion](#32-create-a-post-with-an-ai-suggestion)
   - [3.3 Issue Life-Cycle](#33-issue-life-cycle)
   - [3.4 Community Request](#34-community-request)
4. [Sequence Diagrams](#4-sequence-diagrams)

---

## 1. Introduction

This document is the Requirements Analysis for AI Connect. It turns the Requirements Specification into models: a **domain model** that shows the concepts the system handles and how they relate, and **activity diagrams** that show the order of the main flows, including their alternative and error paths. It is activity WBS-1.3 of task T-01 and feeds the Design Specification (WBS-1.4).

This is **part 1** of WBS-1.3. It covers the models that depend only on the Requirements Specification. The **sequence diagrams** (Section 4) are **part 2**: they are drawn in Sprint 3, once sign-in (WBS-4.1) and the AI client (WBS-10.1) exist and can be modeled from real code.

Every concept and rule here follows the Requirements Specification (v1.0) and the agreed ERD. The domain model uses the ERD's names but shows **concepts**, not database tables (no join tables, foreign keys or indexes). Diagrams use Mermaid, as in the Requirements Specification.

Each activity diagram names the use cases (`UC-##`) and functional requirements (`FR-##`) it covers.

---

## 2. Domain Model

The domain model shows the concepts of AI Connect, their attributes, and the associations and multiplicities between them. An **Administrator** is a `User` whose `role` is `admin`; it is not a separate object, so it is shown through the `Role` enumeration rather than as a subclass. A **Community request** is not a separate concept either: a `Community` *is* the request, and `status` carries it from `pending` to `approved`, `rejected` or `archived`.

```mermaid
classDiagram
    direction LR

    class User {
        +UUID id
        +String username
        +String email
        +String displayName
        +String bio
        +String avatar
        +Role role
        +DateTime aiNoticeAcknowledgedAt
    }
    class Role {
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
        +Int position
    }
    class Comment {
        +UUID id
        +String body
        +DateTime createdAt
        +DateTime editedAt
        +DateTime deletedAt
    }
    class Article {
        +UUID id
        +String title
        +String bodyMarkdown
        +ArticleStatus status
        +DateTime publishedAt
        +DateTime editedAt
    }
    class Topic {
        +UUID id
        +String name
        +String slug
    }
    class Tag {
        +UUID id
        +String name
        +String slug
    }
    class Issue {
        +UUID id
        +String title
        +String bodyMarkdown
        +IssueStatus status
        +DateTime closedAt
        +DateTime editedAt
    }
    class IssueReply {
        +UUID id
        +String body
        +DateTime createdAt
        +DateTime editedAt
        +DateTime deletedAt
    }
    class ProposedSolution {
        +UUID id
        +String bodyMarkdown
        +Boolean isAccepted
        +DateTime acceptedAt
        +DateTime editedAt
    }
    class Community {
        +UUID id
        +String name
        +String description
        +CommunityStatus status
        +String rejectionReason
        +DateTime reviewedAt
        +DateTime archivedAt
    }
    class AIRequest {
        +UUID id
        +AIRequestKind kind
        +AIRequestStatus status
        +String prompt
        +String provider
        +DateTime completedAt
    }
    class AISuggestion {
        +UUID id
        +String content
        +AISuggestionStatus status
        +DateTime decidedAt
    }
    class Notification {
        +UUID id
        +NotificationType type
        +String entityType
        +UUID entityId
        +DateTime readAt
        +DateTime createdAt
    }

    User --> Role : has
    User "1" --> "0..*" Post : authors
    User "0..1" --> "0..*" Post : likes
    User "1" --> "0..*" Article : authors
    User "1" --> "0..*" Issue : opens
    User "1" --> "0..*" AIRequest : makes
    User "1" --> "0..*" Notification : receives
    User "0..*" --> "0..*" User : follows
    User "0..*" --> "0..*" Tag : interests

    Post "1" *-- "0..*" Media : attaches
    Post "1" *-- "0..*" Comment : has
    Comment "0..1" --> "0..*" Comment : parent of
    User "0..1" --> "0..*" Comment : authors

    Topic "0..1" --> "0..*" Article : categorizes
    Article "0..*" --> "0..*" Tag : labelled with

    Issue "1" *-- "0..*" IssueReply : has
    Issue "1" *-- "0..*" ProposedSolution : has
    IssueReply "0..1" --> "0..*" IssueReply : parent of
    User "0..1" --> "0..*" IssueReply : authors
    User "1" --> "0..*" ProposedSolution : proposes
    Issue "0..*" --> "0..*" Tag : labelled with

    User "0..1" --> "0..*" Community : requests
    User "0..1" --> "0..*" Community : reviews
    User "0..*" --> "0..*" Community : member of
    Community "0..1" --> "0..*" Post : contains

    AIRequest "1" *-- "0..*" AISuggestion : produces
    AIRequest "0..*" --> "0..*" Media : analyzes
    AISuggestion "0..1" --> "0..1" Post : results in
```

**Rules carried from the Requirements Specification (Sec. 1.4 and 3.1):**

- **Administrator.** A `User` with `role = admin`. It has every member capability plus community review and taxonomy management. It is not a separate object.
- **Community request vs. community.** A `Community` begins as a member's request (`status = pending`). An administrator sets it to `approved`, `rejected` (with a `rejectionReason`) or, later, `archived`. On approval the `requests` user becomes the community's first member. A community's `name` is unique only among `pending` and `approved` communities, so a `rejected` or `archived` one frees its name.
- **Placeholder deletion.** A `Comment` or `IssueReply` that still has replies and is deleted becomes a `[deleted]` placeholder: `body` and the author link become empty and `deletedAt` is set; the replies stay. A leaf with no replies is removed entirely. That is why `authors` from `User` to `Comment`/`IssueReply` is `0..1`, not `1`.
- **Home vs. community posts.** A `Post` with no `Community` is a home-feed post; a `Post` linked to a `Community` is a community post and never appears in a home feed.
- **Edited marker.** `editedAt` is set only when the author edits the text, so an "edited" marker is distinct from other updates (close, accept, placeholder).
- **AI control.** An `AISuggestion` is published only through an explicit member action that sets its `status` to `accepted` or `edited`; the `results in` link to `Post` exists only then, and that post has `aiAssisted = true`. Nothing is published automatically.
- **At most one accepted solution.** Across an `Issue`'s `ProposedSolution`s, at most one has `isAccepted = true`.
- **Reference without ownership.** A `Notification` keeps `entityType` and `entityId` but no object link, so it survives the deletion of what it referred to.

**Enumerations used above:** `Role {member, admin}`, `MediaKind {image, video}`, `ArticleStatus {draft, published}`, `IssueStatus {open, closed}`, `CommunityStatus {pending, approved, rejected, archived}`, `AIRequestKind {media_inference, post_draft, post_edit}`, `AIRequestStatus {pending, running, completed, failed, cancelled}`, `AISuggestionStatus {pending, accepted, edited, rejected}`, `NotificationType {comment_reply, issue_reply, solution_proposed, solution_accepted, community_join, community_approved, community_rejected, …}`.

---

## 3. Activity Diagrams

Each diagram shows one main flow with its alternative and error paths. Decisions are diamonds; the labels on the outgoing arrows are the conditions.

### 3.1 Register and Sign In

**Covers:** UC-01, UC-02 · FR-01, FR-02, FR-03, FR-04

```mermaid
flowchart TD
    start([Start]) --> reg[Guest submits username, email, password]
    reg --> vreg{Valid and unique?}
    vreg -->|No: taken or weak| regerr[Show field error] --> reg
    vreg -->|Yes| create[Create account with member role] --> signin[Open sign-in page]
    signin --> creds[User submits credentials]
    creds --> rate{Within rate limit?}
    rate -->|No| ratemsg[Show try-again-later message] --> signin
    rate -->|Yes| check{Credentials correct?}
    check -->|No| cerr[Show generic error] --> signin
    check -->|Yes| issue[Issue access and refresh tokens] --> use[Use the platform]
    use --> expired{Access token expired?}
    expired -->|No| use
    expired -->|Yes| refresh{Refresh token valid and not revoked?}
    refresh -->|Yes| renew[Issue new access token] --> use
    refresh -->|No| sessexp[Show session expired] --> signin
    use --> signout[User signs out]
    signout --> revoke[Revoke this session's tokens] --> done([End])
```

**Alternative and error paths:** duplicate or weak registration data (back to the form); too many sign-in attempts (rate limit, FR-02); wrong credentials (generic error, no field hint); expired access token renewed silently with the refresh token (FR-03); revoked or expired refresh token ends the session (FR-03); sign-out revokes only the current session (FR-04).

### 3.2 Create a Post with an AI Suggestion

**Covers:** UC-06, UC-27, UC-28, UC-29 · FR-11, FR-57, FR-58, FR-59, FR-60, FR-61, FR-62, FR-63, FR-64, FR-65, FR-66, FR-67, FR-68, FR-69

```mermaid
flowchart TD
    start([Start]) --> comp[Open post composer]
    comp --> useai{Use AI help?}
    useai -->|No| write[Write post manually]
    useai -->|Yes| notice{AI notice acknowledged?}
    notice -->|No| shownotice[Show external-provider notice]
    shownotice --> ack{Acknowledged?}
    ack -->|No| write
    ack -->|Yes| submit
    notice -->|Yes| submit[Submit AI request: status pending]
    submit --> provider[Send prompt and media to model API]
    provider --> outcome{Outcome}
    outcome -->|Error or timeout| failed[Status failed, show message] --> retry{Retry?}
    retry -->|Yes| submit
    retry -->|No| write
    outcome -->|Member cancels| cancelled[Status cancelled, discard late result] --> write
    outcome -->|Success| suggestion[Store AI suggestion, labelled AI-generated]
    suggestion --> review{Accept, edit or reject?}
    review -->|Reject| discard[Discard suggestion, composer unchanged] --> write
    review -->|Edit| edited[Edit suggestion inline] --> load[Load text into composer]
    review -->|Accept| load
    load --> write
    write --> valid{Post valid? text or allowed media}
    valid -->|No| perr[Show validation error] --> write
    valid -->|Yes| publish[Publish post; set ai-assisted if from a suggestion]
    publish --> done([End])
```

**Alternative and error paths:** the member may post without AI at all; the AI notice is shown and must be acknowledged before the first request (FR-69); a provider error or timeout marks the request *failed* and offers retry or manual writing (FR-62); the member may cancel a pending request, and a late answer is discarded (FR-63); a suggestion may be accepted, edited or rejected, and a rejected one leaves the composer unchanged (FR-64 – FR-66); an invalid post (empty, or images plus a video) is rejected (FR-11); a post made from an accepted or edited suggestion carries the AI-assisted label (FR-68).

### 3.3 Issue Life-Cycle

**Covers:** UC-15, UC-16, UC-17, UC-18, UC-19 · FR-30, FR-31, FR-32, FR-33, FR-34, FR-35, FR-36

```mermaid
flowchart TD
    start([Start]) --> open[Member opens an issue with tags: status open]
    open --> act{Action on the open issue}
    act -->|Member replies| reply[Add threaded reply] --> act
    act -->|Member proposes solution| propose[Add proposed solution] --> act
    act -->|Author accepts a solution| accept[Mark one solution accepted; replace any previous] --> act
    act -->|Author edits own content| edit[Save change, mark edited] --> act
    act -->|Author closes| closed[Status closed]
    closed --> cact{Action on the closed issue}
    cact -->|Member tries to reply or propose| crej[Reject: issue is closed] --> cact
    cact -->|Author reopens| reopen[Status open; accepted solution kept] --> act
    cact -->|Done| done([End])
    act -->|Non-author tries to accept or close| arej[Reject: author only] --> act
```

**Alternative and error paths:** only the issue author can accept a solution or close/reopen the issue; any other member is refused (FR-34, FR-35); accepting a new solution replaces the previous accepted one, so at most one stays accepted (FR-34); a closed issue takes no new replies or solutions and no edits until it is reopened (FR-32, FR-33, FR-36); reopening keeps the accepted solution (FR-35).

### 3.4 Community Request

**Covers:** UC-20, UC-21 · FR-41, FR-42, FR-43, FR-44

```mermaid
flowchart TD
    start([Start]) --> submit[Member submits community name and description]
    submit --> uniq{Name free among pending and approved?}
    uniq -->|No| nerr[Show name-taken error] --> submit
    uniq -->|Yes| pending[Store request: status pending]
    pending --> review[Administrator reviews the request]
    review --> decision{Approve or reject?}
    decision -->|Reject| reason{Reason given?}
    reason -->|No| rrej[Refuse: a reason is required] --> review
    reason -->|Yes| rejected[Status rejected with reason; name freed]
    decision -->|Approve| approved[Status approved; requester becomes first member; listed and searchable]
    rejected --> notify[Requester sees the decision]
    approved --> notify
    notify --> done([End])
```

**Alternative and error paths:** a name already used by a pending or approved community is refused, and a rejected or archived community frees its name (FR-41); a rejection without a reason is refused (FR-44); on approval the requester becomes the community's first member and the community becomes listed, searchable and joinable (FR-43); the requester can always see the status and the rejection reason (FR-42).

---

## 4. Sequence Diagrams

Deferred to **WBS-1.3 part 2 (Sprint 3)**. The sequence diagrams model how the parts talk to each other for sign-in (built on WBS-4.1) and the AI request flow (built on WBS-10.1), so they are drawn once that code exists and can be modeled from it rather than guessed. They will cover at least: the sign-in and token-refresh exchange, and the asynchronous AI request → suggestion → review → publish exchange.
