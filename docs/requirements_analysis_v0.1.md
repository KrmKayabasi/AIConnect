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
| **Document version** | 0.2 (draft) |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Use Case Diagrams](#2-use-case-diagrams)
   - [2.1 Whole-System Use Case Diagram](#21-whole-system-use-case-diagram)
   - [2.2 Account](#22-account)
   - [2.3 Post & Feed](#23-post--feed)
   - [2.4 Articles and Taxonomy](#24-articles-and-taxonomy)
   - [2.5 Issues](#25-issues)
   - [2.6 Communities](#26-communities)
   - [2.7 Search and Recommendations](#27-search-and-recommendations)
   - [2.8 AI Assistant](#28-ai-assistant)
   - [2.9 Notifications](#29-notifications)
3. [Domain Model](#3-domain-model)
4. [Activity Diagrams](#4-activity-diagrams)
   - [4.1 Register and Sign In](#41-register-and-sign-in)
   - [4.2 Create a Post with an AI Suggestion](#42-create-a-post-with-an-ai-suggestion)
   - [4.3 Issue Life-Cycle](#43-issue-life-cycle)
   - [4.4 Community Request](#44-community-request)
5. [Sequence Diagrams](#5-sequence-diagrams)
   - [5.1 Sign In, Token Refresh and Sign-Out](#51-sign-in-token-refresh-and-sign-out)
   - [5.2 Create a Post with Media](#52-create-a-post-with-media)
   - [5.3 Delete Account](#53-delete-account)
   - [5.4 AI Suggestion Request](#54-ai-suggestion-request)

---

## 1. Introduction

This document is the Requirements Analysis for AI Connect. It turns the Requirements Specification into models: the **use case diagrams** that frame who uses the system and for what, a **domain model** that shows the concepts the system handles and how they relate, **activity diagrams** that show the order of the main flows (with their alternative and error paths), and **sequence diagrams** that show how the parts talk to each other. It is activity WBS-1.3 of task T-01 and feeds the Design Specification (WBS-1.4).

WBS-1.3 was done in two parts. **Part 1** covered the models that depend only on the Requirements Specification: the domain model (Section 3) and the activity diagrams (Section 4). **Part 2** adds the **sequence diagrams** (Section 5) and brings the **use case diagrams** (Section 2) into this document from the Requirements Specification, as the report template expects. The sequence diagrams were drawn in Sprint 3, once sign-in (WBS-4.1), the AI provider client (WBS-10.1) and media storage (WBS-5.1b) were merged, so they model real code rather than guesses. Where a flow is not merged yet, the diagram follows the agreed endpoint catalogue and says so.

Every concept and rule here follows the Requirements Specification (v1.0) and the agreed ERD. The domain model uses the ERD's names but shows **concepts**, not database tables (no join tables, foreign keys or indexes). The use case diagrams are reproduced from Section 3.3 of the Requirements Specification; the detailed use case texts are not repeated here and remain in Section 3.4 of that document. Diagrams use Mermaid, as in the Requirements Specification.

Each diagram names the use cases (`UC-##`) and functional requirements (`FR-##`) it covers. The sequence diagrams also name the real modules, services and dependencies (file and function names), so the Design Specification can reuse them.

---

## 2. Use Case Diagrams

The use case diagrams frame who uses AI Connect and for what. They are reproduced from **Section 3.3 of the Requirements Specification (v1.0)**, as the report template expects them in this document; the detailed use case texts are **not** repeated here and remain in **Section 3.4** of that document. Each diagram names the Project Plan task, functional requirements and use cases it covers.

The notation follows the Requirements Specification: actors are rectangles, use cases are rounded nodes inside the system boundary, and «include», «extend» and actor generalization ("is a") are labels on dashed arrows. The use case model is unchanged since the Requirements Specification and stays consistent with the domain model (Section 3), the ERD and the merged code: the only roles are `member` and `admin` (an administrator "is a" member), and communities have no owner.

### 2.1 Whole-System Use Case Diagram

**Covers:** tasks T-04 – T-11 · FR-01 – FR-82 · UC-01 – UC-30

```mermaid
flowchart LR
    Guest["UT-01 Guest"]
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]
    ModelAPI["UT-05 External Model API"]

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
        subgraph AIGroup[" "]
            UC27(["UC-27: Get AI media inference"])
            UC28(["UC-28: Get AI draft or edit"])
            UC29(["UC-29: Review AI suggestion"])
        end
        UC30(["UC-30: Receive notifications (optional)"])
        UC14(["UC-14: Manage topics and tags"])
        UC21(["UC-21: Review community request"])
        UC24(["UC-24: Manage community"])
    end

    Admin -.->|is a| Member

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
    Member --> UC30
    Admin --> UC14
    Admin --> UC21
    Admin --> UC24
    UC27 -.->|«include»| UC29
    UC28 -.->|«include»| UC29
    UC27 --- ModelAPI
    UC28 --- ModelAPI
```

**Notes:** Guests can only register and sign in; administrators inherit every member use case and add UC-14, UC-21 and UC-24; the External Model API takes part in UC-27 and UC-28. Both AI use cases «include» UC-29, because every suggestion is reviewed before it can be used. To keep this diagram readable, the «extend» relationships are drawn in the module diagrams (Sections 2.7 and 2.8). Registration ends on the sign-in page (UC-01 → UC-02), which is an ordering, not a UML relationship.

### 2.2 Account

**Covers:** T-04 · FR-01 – FR-10 · UC-01 – UC-05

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

**Notes:** Uploading an avatar is a step of UC-03. Authorization (FR-08, FR-09) is checked inside the use cases of every module, not a use case of its own. UC-02 and UC-05 are detailed as sequence diagrams in Sections 5.1 and 5.3.

### 2.3 Post & Feed

**Covers:** T-05 · FR-11 – FR-21 · UC-06 – UC-10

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

**Notes:** Attaching media is an optional step of UC-06, detailed as a sequence diagram in Section 5.2. AI help for UC-06 and UC-07 is shown in Section 2.8.

### 2.4 Articles and Taxonomy

**Covers:** T-06 · FR-22 – FR-29 · UC-11 – UC-14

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

**Notes:** The live Markdown preview and server-side sanitization are always performed in UC-11 and UC-12, so they are steps of those flows rather than separate use cases.

### 2.5 Issues

**Covers:** T-07 · FR-30 – FR-40 · UC-15 – UC-19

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

**Notes:** UC-18 is available only to the author of the content and UC-19 only to the issue author. These are authorship checks (FR-08), not separate actors. The issue life-cycle is detailed as an activity diagram in Section 4.3.

### 2.6 Communities

**Covers:** T-08 · FR-41 – FR-50 · UC-20 – UC-24

```mermaid
flowchart LR
    Member["UT-02 Member"]
    Admin["UT-04 Administrator"]

    subgraph Communities["Community Module"]
        UC20(["UC-20: Request community"])
        UC21(["UC-21: Review community request"])
        UC22(["UC-22: Join / leave community"])
        UC23(["UC-23: Post in community and read its feed"])
        UC24(["UC-24: Manage community"])
    end

    Admin -.->|is a| Member
    Member --> UC20
    Member --> UC22
    Member --> UC23
    Admin --> UC21
    Admin --> UC24
```

**Notes:** A community becomes joinable only after UC-21 approves the request made in UC-20 (see the activity diagram in Section 4.4). Communities have no owner, so only administrators change them (UC-24).

### 2.7 Search and Recommendations

**Covers:** T-09 · FR-51 – FR-56 · UC-25 – UC-26

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph SearchRec["Search & Recommendation Modules"]
        UC25(["UC-25: Search content"])
        UC26(["UC-26: View recommendations"])
        UC10(["UC-10: Read home feed"])
        UC08(["UC-08: Follow / unfollow user"])
    end

    Member --> UC25
    Member --> UC26
    UC26 -.->|«extend»| UC10
    UC08 -.->|«extend»| UC26
```

**Notes:** UC-10 and UC-08 belong to the Post & Feed module and are drawn here only to show the «extend» relationships: recommendations extend the home feed when it is empty, and following a user from the "Who to follow" widget extends UC-26. Filtering search results is an alternative flow of UC-25. Automatic indexing (FR-53) is a background behavior, not a use case.

### 2.8 AI Assistant

**Covers:** T-10 · FR-57 – FR-69 · UC-27 – UC-29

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
    UC27 -.->|«include»| UC29
    UC28 -.->|«include»| UC29
    UC27 --- ModelAPI
    UC28 --- ModelAPI
```

The second diagram shows where AI help plugs into posting:

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Posting["AI help while posting"]
        UC06(["UC-06: Create post"])
        UC07(["UC-07: Edit or delete own post"])
        UC27(["UC-27: Get AI media inference"])
        UC28(["UC-28: Get AI draft or edit"])
    end

    Member --> UC06
    Member --> UC07
    UC27 -.->|«extend»| UC06
    UC28 -.->|«extend»| UC06
    UC28 -.->|«extend»| UC07
```

**Notes:** Every suggestion passes through UC-29 before it can be used; the model API never publishes content. AI help is optional while creating a post (UC-27 and UC-28 «extend» UC-06) and while editing one (UC-28 «extends» UC-07). The request-through-provider flow is detailed as a sequence diagram in Section 5.4.

### 2.9 Notifications

**Covers:** T-11 (optional) · FR-70 – FR-82 · UC-30

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Notif["Notification Module (optional)"]
        UC30(["UC-30: Receive notifications"])
    end

    Member --> UC30
```

**Notes:** Notifications are created by the system from events in other use cases (UC-09, UC-17, UC-19, UC-21, UC-22). Marking notifications as read is a step of UC-30. This module is optional (T-11).

---

## 3. Domain Model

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

## 4. Activity Diagrams

Each diagram shows one main flow with its alternative and error paths. Decisions are diamonds; the labels on the outgoing arrows are the conditions.

### 4.1 Register and Sign In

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

### 4.2 Create a Post with an AI Suggestion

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

### 4.3 Issue Life-Cycle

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

### 4.4 Community Request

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

## 5. Sequence Diagrams

The sequence diagrams model how the parts of AI Connect talk to each other for four core flows. They use the real module, service and dependency names — file names such as `account/service.py` and function names such as `sessions.rotate` — so the Design Specification (WBS-1.4) can reuse them. Calls are solid arrows and returns are dashed; alternatives, options and loops use Mermaid `alt`/`opt`/`loop` fragments. Every REST path is under `/api/v1`.

Each diagram marks what is **merged** (modeled from the backend code on `main`) and what is **planned** (modeled from the agreed [endpoint catalogue](../api/endpoints.md), because the implementing PR is not merged yet):

- **5.1 Sign in, token refresh, sign-out** — merged (WBS-4.1).
- **5.2 Create a post with media** — the upload and presigned URL are merged (WBS-5.1b); publishing the post follows the catalogue (WBS-5.1a, not merged).
- **5.3 Delete account** — follows the catalogue (UC-05, WBS-4.3, not merged); the session-revocation and object-deletion steps it relies on already exist.
- **5.4 AI suggestion request** — the provider client (retries, timeout, throttle, cost logging) is merged (WBS-10.1); the asynchronous worker and the request endpoint are planned (WBS-10.2).

### 5.1 Sign In, Token Refresh and Sign-Out

**Covers:** UC-02 · FR-02, FR-03, FR-04, NFR-07 · **merged** (WBS-4.1)
**Code:** `account/router.py`, `account/service.py`, `account/sessions.py` (Redis Lua scripts), `account/security.py`, `core/rate_limit.py`.

```mermaid
sequenceDiagram
    autonumber
    actor M as Member
    participant R as account/router.py
    participant S as account/service.py
    participant RL as core/rate_limit.py
    participant SEC as account/security.py
    participant SS as account/sessions.py
    participant RD as Redis session store
    participant DB as PostgreSQL

    note over M,DB: Sign in — POST /auth/login (FR-02)
    M->>R: POST /auth/login (identifier, password)
    R->>S: service.login(db, redis, data, client_ip)
    S->>RL: rate_limit.enforce(login rule, keys ip and identifier)
    alt over the limit (NFR-07)
        RL-->>M: 429 rate_limited with Retry-After
    else within the limit
        S->>DB: repository.get_by_identifier(identifier)
        DB-->>S: user or none
        S->>SEC: verify_password(password, hash or DUMMY_PASSWORD_HASH)
        alt invalid username, email or password
            SEC-->>M: 401 invalid_credentials
        else valid
            S->>SS: sessions.create(sid, user.id, refresh_jti, ttl)
            SS->>RD: HSET session, SADD user set, EXPIRE
            S->>SEC: create_access_token and create_refresh_token
            S-->>R: AuthResult(access token, refresh token)
            R-->>M: 200 AccessTokenResponse, Set-Cookie refresh_token (HttpOnly, SameSite=Strict)
        end
    end

    note over M,DB: Refresh with token rotation — POST /auth/refresh (FR-03)
    M->>R: POST /auth/refresh (refresh_token cookie)
    R->>S: service.refresh(db, redis, refresh_token)
    S->>SEC: decode_token(expected=refresh) returns sub, sid, jti
    S->>DB: repository.get_by_id(sub)
    S->>SS: sessions.rotate(sid, user.id, presented jti, new jti, ttl)
    SS->>RD: HMGET session, compare stored refresh_jti
    alt jti is current (RotateResult.ROTATED)
        RD-->>SS: HSET new jti, EXPIRE
        S->>SEC: create_access_token and create_refresh_token (new jti)
        R-->>M: 200 AccessTokenResponse, rotated refresh cookie
    else jti already used (RotateResult.REUSED)
        RD-->>SS: DEL session, SREM user set
        S->>S: log warning "refresh token reuse detected"
        S-->>M: 401 token_invalid (session ended)
    else no such session (RotateResult.MISSING)
        S-->>M: 401 token_invalid
    end

    note over M,DB: Sign out — POST /auth/logout (FR-04)
    M->>R: POST /auth/logout (Bearer access token)
    R->>S: service.logout(redis, token)
    S->>SEC: decode_token(expected=access) returns sub, sid
    S->>SS: sessions.delete(sid, sub)
    SS->>RD: DEL this session only, SREM user set
    alt session belonged to the user
        R-->>M: 204, clear refresh cookie (other sessions stay signed in)
    else not found
        S-->>M: 401 token_invalid
    end
```

**Notes:** The Redis session store (`account/sessions.py`) runs atomic Lua scripts. Rotation is single-use: a refresh token whose `jti` is not the one currently stored ends the whole session, which detects refresh-token reuse (FR-03). Sign-out removes only this `sid`, so other devices stay signed in (FR-04). Every session call raises `ServiceUnavailableError` (503) when Redis is down and never treats an unreachable store as a live session (NFR-23).

### 5.2 Create a Post with Media

**Covers:** UC-06 · FR-11, FR-57, FR-68 · upload **merged** (WBS-5.1b), publish **planned** (WBS-5.1a, follows the catalogue)
**Code:** `post/media.py`, `core/uploads.py`, `core/storage.py` (MinIO). The `POST /posts` step is not built; it follows `docs/api/endpoints.md`.

```mermaid
sequenceDiagram
    autonumber
    actor M as Member
    participant MED as post/media.py
    participant UP as core/uploads.py
    participant ST as core/storage.py
    participant OS as MinIO object store
    participant DB as PostgreSQL
    participant PR as post/router.py

    note over M,DB: Step 1 — Upload media (MERGED, WBS-5.1b) — POST /media (FR-11, FR-57)
    M->>MED: POST /media (multipart file) via create_media_endpoint, CurrentUser
    MED->>UP: uploads.check_upload(file, allowed_kinds, size limits)
    note right of UP: sniff_type reads magic bytes, not the file name or Content-Type; size is capped while streaming
    alt unsupported type or over limit
        UP-->>M: 422 validation_error (UploadRejected)
    else accepted
        UP-->>MED: DetectedFile, buffer, size
        MED->>UP: uploads.media_object_key(owner_id, extension)
        MED->>ST: storage.put_object(key, buffer, size, content_type)
        ST->>OS: put_object on the in-cluster endpoint
        alt object store unreachable
            OS-->>M: 503 service_unavailable
        else stored
            MED->>DB: INSERT media with post_id NULL (unattached), commit
            MED->>ST: storage.presigned_get_url(key)
            ST->>OS: sign a time-limited GET URL on the public host (MEDIA_URL_TTL_SECONDS)
            MED-->>M: 201 MediaResponse (id, kind, content_type, size_bytes, url)
        end
    end

    note over M,PR: Step 2 — Publish post (PLANNED, WBS-5.1a; follows the catalogue) — POST /posts (FR-11, FR-48, FR-68)
    M->>PR: POST /posts (body?, media_ids?, community_id?, ai_suggestion_id?)
    note right of PR: validate nonblank text or an attachment; images or exactly one video; media must be caller-owned and unattached
    PR->>DB: INSERT post, set media.post_id in media_ids order
    opt community_id supplied
        PR->>DB: require the caller is a joined member of the approved community
    end
    opt ai_suggestion_id supplied
        PR->>PR: claim a caller-owned accepted or edited suggestion (single-use)
        note right of PR: 409 conflict if already consumed; sets ai_assisted = true; AI public API sets suggestion.resulting_post_id
    end
    PR-->>M: 201 PostResponse
    note over M,OS: To display media, the browser GETs each short-lived presigned URL straight from MinIO; object keys are never exposed.
```

**Notes:** Uploading and publishing are two separate steps: media is stored and recorded as an unattached row first (`post_id` is NULL), then a later `POST /posts` attaches it by `media_ids`. The presigned URL is a short-lived **GET** URL for reading the object, signed for the public host; the browser never receives the object key, and uploads go through the API, not a presigned PUT (`core/storage.py`). Media can be attached only by its owner and only once (one post per object).

### 5.3 Delete Account

**Covers:** UC-05 · FR-10 · **planned** (WBS-4.3, follows the catalogue)
**Code:** `account/service.py` (`revoke_all_sessions` and `core/storage.py` `delete_objects` already exist); the `POST /users/me/deletion` endpoint and `delete_user_content` are not built. Order and transaction boundary follow `docs/api/endpoints.md` and are a Design Spec decision.

```mermaid
sequenceDiagram
    autonumber
    actor M as Member
    participant R as account/router.py
    participant S as account/service.py
    participant SEC as account/security.py
    participant DB as PostgreSQL
    participant SS as account/sessions.py
    participant RD as Redis session store
    participant ST as core/storage.py
    participant OS as MinIO object store

    note over M,OS: Delete account — POST /users/me/deletion (UC-05, FR-10, WBS-4.3)
    note over R,S: PLANNED: the endpoint and delete_user_content are not built yet; revoke_all_sessions (WBS-4.1b) and storage.delete_objects (WBS-5.1b) already exist
    M->>R: POST /users/me/deletion (password) with Bearer token
    R->>S: load current user
    S->>SEC: verify_password(password, user.password_hash)
    alt wrong password
        SEC-->>M: 401 invalid_credentials (no data changed)
    else re-authenticated
        S->>S: delete_user_content(user) in one transaction (planned)
        S->>DB: collect avatar_key and the owned media object keys
        S->>DB: apply thread placeholder rules (comments and issue replies with children become [deleted]; leaves removed)
        S->>DB: delete authored content; cascade memberships, likes, media rows and comment trees
        note right of DB: communities.requested_by and reviewed_by are ON DELETE SET NULL, so those communities survive
        S->>DB: DELETE user row, commit
        S->>SS: revoke_all_sessions(user.id)
        SS->>RD: DEL every session of the user, DEL user set
        note right of RD: all of the user's access tokens stop working at once
        S->>ST: storage.delete_objects(collected keys)
        ST->>OS: remove_object for each key
        R-->>M: 204, clear refresh cookie
    end
```

**Notes:** Deletion re-authenticates with the current password in the same request; a wrong password returns 401 and changes nothing (the password is write-only and never logged). The catalogue requires that a successful deletion revoke **all** of the member's sessions, remove their authored content and media, and apply the thread-placeholder rules before removing the user. Communities the member requested or reviewed are kept because those foreign keys are `ON DELETE SET NULL` (consistent with the domain model, Section 3).

### 5.4 AI Suggestion Request

**Covers:** UC-27, UC-28, UC-29 · FR-57 – FR-66, FR-69, R-10 · provider client **merged** (WBS-10.1), worker and endpoint **planned** (WBS-10.2)
**Code (merged):** `providers/factory.py` (`get_provider`), `providers/base.py` (`ModelProvider.generate`, `SlidingWindowThrottle`), `providers/_http.py` (`execute_http_request`), `providers/mock.py`, `providers/errors.py`, `ai_assistant/service.py` (`AIUsageService.record`, `compute_cost_usd`). The request endpoint and the worker follow `docs/api/endpoints.md`.

```mermaid
sequenceDiagram
    autonumber
    actor M as Member
    participant R as ai_assistant/router.py
    participant S as ai_assistant/service.py
    participant F as providers/factory.py
    participant P as providers/base.py ModelProvider
    participant H as providers/_http.py
    participant API as External Model API
    participant DB as PostgreSQL

    note over M,DB: Submit request — POST /ai/requests (PLANNED, WBS-10.2; follows the catalogue) — UC-27, UC-28 (FR-57 to FR-62, FR-69)
    M->>R: POST /ai/requests (kind, prompt, media_ids?, source_text?, model_id?, provider?)
    note right of R: kind is media_inference, post_draft or post_edit; the AI notice must be acknowledged (Account public API) or 403
    R->>DB: INSERT ai_requests with status=pending
    R-->>M: 201 AIRequestResponse (status=pending) — returns without waiting

    note over S,API: Worker (PLANNED, WBS-10.2) picks up the pending request and runs the provider client (MERGED, WBS-10.1)
    S->>DB: UPDATE ai_requests status=running
    S->>F: get_provider(settings)
    alt AI_PROVIDER = mock
        F-->>S: MockProvider (deterministic, FR-61)
    else real provider with an API key
        F-->>S: OpenAI / NVIDIA / Anthropic / Google provider
    else no API key configured
        F-->>S: UnconfiguredProvider (NFR-22)
    end
    S->>P: generate(ProviderRequest with prompt, source_text, media)
    P->>P: SlidingWindowThrottle.acquire()
    alt process rate limit exceeded
        P-->>S: raise ProviderRateLimited
    else within the throttle
        P->>H: execute_http_request(timeout_seconds, max_retries)
        loop retry on timeout, 429, 5xx or network error (exponential backoff + jitter)
            H->>API: POST inference request
            API-->>H: response or error
        end
    end
    alt success
        P-->>S: ProviderResult (text, model, input_tokens, output_tokens, latency_ms)
        S->>DB: AIUsageService.record writes provider, model, tokens, cost_usd, latency (cost log, R-10)
        S->>DB: INSERT ai_suggestion status=pending; UPDATE request status=completed, completed_at
        note right of S: emits one ai_call log line (success); the prompt and provider errors are never logged
    else failure (ProviderTimeout / ProviderUnavailable / ProviderBadResponse / ProviderRateLimited)
        P-->>S: raise ProviderError (error_code, retryable)
        S->>DB: AIUsageService.record writes provider and error_code
        S->>DB: UPDATE request status=failed, completed_at
        note right of S: emits one ai_call log line (failure); retry is a new POST /ai/requests (FR-62)
    end

    opt member cancels while pending or running (FR-63)
        M->>R: PUT /ai/requests/{id}/status (cancelled)
        R->>DB: UPDATE request status=cancelled
        note right of DB: a late provider result for a cancelled request creates no suggestion
    end

    note over M,DB: Review the suggestion — UC-29 (included by UC-27 and UC-28) — PATCH /ai/suggestions/{id} (FR-64 to FR-66, FR-68)
    M->>R: PATCH /ai/suggestions/{id} (accepted / edited / rejected, content?)
    R->>DB: UPDATE suggestion status and decided_at
    note right of R: nothing is published here; a post is created only by POST /posts with ai_suggestion_id (Section 5.2)
```

**Notes:** Creating a request returns **201 pending** at once and does not wait for the provider; the asynchronous worker that moves it `pending → running → completed/failed` is **WBS-10.2 and not built yet** (shown as planned). The merged provider client (WBS-10.1) selects a mock or real provider through `get_provider`, enforces a process-level rate limit (`SlidingWindowThrottle`), bounds each call with a timeout and retries transient failures with exponential backoff (`execute_http_request`), and logs provider, model, tokens, cost and latency onto the `ai_requests` row (`AIUsageService.record`, the five statuses `pending`/`running`/`completed`/`failed`/`cancelled`). No suggestion is ever published automatically: a post is created only by a later `POST /posts` carrying `ai_suggestion_id` (Section 5.2).
