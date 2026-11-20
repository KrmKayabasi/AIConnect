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
| **Submission date** | 2026-11-30 |
| **Document version** | 1.2 |
| **Revision note** | v1.2 adds Section 4 (User Interface Model) and Section 5 (Flow Diagrams) and trims the prose of Sections 1–3 to meet the 7,500-word limit. v1.1 added community admins (UT-06, FR-83–FR-87, US-36, UC-31). No requirement was removed. |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Requirements](#2-system-requirements) — [2.1 Functional](#21-functional-requirements), [2.2 Non-functional](#22-non-functional-requirements), [2.3 Technical Constraints](#23-technical-constraints)
3. [Use Cases](#3-use-cases) — [3.1 User Types](#31-user-types), [3.2 User Scenarios](#32-user-scenarios), [3.3 Use Case Diagrams](#33-use-case-diagrams), [3.4 Use Cases](#34-use-cases)
4. [User Interface Model](#4-user-interface-model)
5. [Flow Diagrams](#5-flow-diagrams) — [5.1 Data Model](#51-general-data-model), [5.2 Data Considerations](#52-important-data-considerations), [5.3 Data Flow Diagrams](#53-data-flow-diagrams)

---
## 1. Introduction

### 1.1 Project Overview

AI Connect is a browser-based social platform for people interested in artificial intelligence — students, researchers, developers and hobbyists. Members share short posts (with images or a video), publish Markdown articles organized by topics and tags, open *issues* to discuss AI problems and collect proposed solutions, and request and join *communities*. Platform administrators review community requests and maintain the shared taxonomy; each approved community is run by its own community admins. Keyword search and rule-based recommendations help members find content and people. An AI assistant uses external model APIs to analyze uploaded media and suggest post drafts or edits; a suggestion is published only after the member accepts it. Real-time notifications are optional.

**Out of scope** (Project Charter): direct messaging; stories and live broadcasting; native mobile/desktop apps; monetization and payments; model development or training (only external model APIs are used); advanced media editing; autonomous AI publishing; moderation of user content by platform administrators (community admins moderate only inside their own community).

### 1.2 Purpose of This Document

This document specifies what AI Connect must do (functional requirements), the quality conditions it must meet (non-functional requirements) and the technical constraints it is built under, derived from the Project Charter (v1.1), the Project Plan (v1.1) and the agreed ERD. It is activity WBS-1.2 of task T-01 (deliverable D-01). It gives the customer and the team a shared, verifiable description of the system before design, makes every planned task traceable to requirements, user stories and use cases, and provides the acceptance conditions from which the Test Specification (WBS-1.5) derives its test cases.

### 1.3 Document Structure

Section 2 lists the functional requirements (`FR-##`, grouped by module), the non-functional requirements (`NFR-##`) and the technical constraints (`TC-##`). Section 3 defines the user types (`UT-##`), the personas, scenarios and user stories (`P-##`, `SC-##`, `US-##`), the use case diagrams, and the detailed use cases (`UC-##`) with their coverage matrix. Section 4 presents the user interface model, and Section 5 the flow diagrams (data model, data considerations and data-flow diagrams).

### 1.4 Definitions and Abbreviations
| Term | Meaning |
|---|---|
| Post | A short piece of member content: text, one or more images, or one video. It appears either on the platform or inside a community. |
| Article | A long-form technical text written in Markdown, with one topic and one or more tags. |
| Issue | A technical AI question or problem opened for discussion. It has threaded replies, proposed solutions, at most one accepted solution, and an open/closed status. |
| Proposed solution | An answer to an issue that is explicitly marked as a candidate solution. The issue author may accept it. |
| Topic | One entry of a fixed list of broad subject areas (e.g. "Computer Vision"). Every article has exactly one topic. Topics are created and maintained only by administrators. |
| Tag | One entry of the shared tag list (e.g. "fine-tuning", "llm"). Articles and issues carry one or more tags, and members choose their interest tags from the same list. Tags are created and maintained only by administrators. Members choose from existing tags and cannot create new ones. |
| Taxonomy | The topic list and the tag list together. |
| Interest tags | The tags a member selects on their profile to describe their interests. |
| Interaction tags | The tags of the articles and issues a member published, replied to or proposed a solution on in the last 30 days. Used by recommendations. |
| Community | A space for members with a shared interest. It has a community feed, community posts, members and at least one community admin. |
| Community admin | A member with the *admin* community role in one community. In that community only, they edit its name and description, promote and demote community admins, remove members and delete posts. The community role is separate from the platform role: being a platform administrator does not make anyone a community admin, and a community admin has no extra rights outside their community. |
| Community request | A member's request to create a community. It is *pending* until a platform administrator approves it (*approved*, the community becomes active and the requester its first community admin) or rejects it with a recorded reason (*rejected*). |
| Archived community | A community a platform administrator has archived, or that the system archived because its last community admin's account was deleted and no member was left. It is hidden from the directory and search and accepts no new members or posts. Its data is kept. |
| `[deleted]` placeholder | What remains when a comment or issue reply that still has replies is deleted. The author and text are removed, and the replies under it stay visible. |
| AI suggestion | Text returned by the AI assistant (an inference result, draft or edit). It is never published without an explicit member action. |
| AI-assisted label | A label shown on a published post that was created from an accepted or edited AI suggestion. |
| Home feed | A newest-first list of the member's own posts and the posts of the users they follow. Community posts are excluded. |
| Access token / refresh token | Credentials issued at sign-in. A short-lived access token authorizes requests. A longer-lived refresh token obtains new access tokens. |
| Presigned URL | A time-limited link through which stored media is served (see TC-06). |
| Cursor pagination | Loading a list page by page using a pointer to the last item seen, so that new items do not cause duplicates or gaps (see TC-05). |
| Mock provider | A stand-in for the external model API that returns fixed answers, used in tests and as a demo fallback. |
| Demo setup | The full system running on a single team laptop with 16 GB RAM, with demo seed data (see the notes in Section 2.2). |
| Moderation | Removing or editing other users' content because it breaks platform rules. Platform administrators do not moderate. Community admins moderate only inside their own community, by deleting posts and removing members (FR-84, FR-85). Nobody edits another user's content. |
| Sanitization | Removing unsafe HTML, scripts and links from user text on the server before it is stored. |
| p95 | 95th-percentile response time. |
| MoSCoW | Priority scale: **Must** (required for release), **Should** (important but not release-blocking), **Could** (optional, dropped first). |
| Gherkin | The `Given / When / Then` format used for acceptance criteria in Section 3.2. |

---

## 2. System Requirements

### 2.1 Functional Requirements

Requirements are grouped by the module (and the matching screens in D-14) that implements them. A requirement says what the system does, not which technology does it; technologies are listed in Section 2.3.

#### Account Module — T-04

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-01 | T-04 | D-05, D-14 | The system shall create a member account when a guest submits a unique username, a unique e-mail address and a password that meets the password policy. The display name is set to the username. | Must | Valid data creates an account with the *member* role and display name = username. A duplicate username or e-mail, or an invalid password, is rejected with a field-specific error. |
| FR-02 | T-04 | D-05, D-14 | The system shall issue an access token and a refresh token when a registered user signs in with correct credentials. | Must | Correct credentials return both tokens. Wrong credentials are rejected with a generic message that does not say which field was wrong. |
| FR-03 | T-04 | D-05, D-14 | The system shall issue a new access token when a client presents a valid, non-revoked refresh token. | Must | A valid refresh token returns a new access token. A revoked or expired one is rejected. |
| FR-04 | T-04 | D-05, D-14 | The system shall revoke the tokens of the current session when the user signs out. Sessions on other devices stay signed in. | Must | After sign-out, requests with that session's tokens are rejected. A second session of the same user keeps working. |
| FR-05 | T-04 | D-05, D-14 | The system shall display a user's profile with display name, avatar, bio, interest tags, follower and following counts, and newest-first, paginated lists of the user's posts (including posts in approved communities), articles and issues. | Must | For a seeded user, the profile shows every listed field and exactly that user's posts, articles and issues, newest first. |
| FR-06 | T-04 | D-05, D-14 | The system shall let a member edit their own display name, bio and interest tags, choosing interest tags from the existing tag list. The username and e-mail address cannot be changed. | Must | Edits are saved and shown on the profile. A tag that is not in the tag list is rejected. Editing another user's profile, or changing username or e-mail, is refused. |
| FR-07 | T-04 | D-05, D-14 | The system shall store an uploaded image as the member's avatar when its file type and size are within the allowed limits. | Must | A valid image becomes the avatar. A disallowed type or an oversized file is rejected with a message stating the limits. |
| FR-08 | T-04 | D-05 | The system shall allow a post, comment, article, issue, issue reply or proposed solution to be edited or deleted only by its author. A community admin may also delete any post in their own community, together with its comments (FR-85). | Must | For every edit and delete operation of every module, a test confirms that a user who is not the author is refused (403). A community admin's post deletion succeeds only inside their own community, and their edits of other members' posts are refused. |
| FR-09 | T-04 | D-05 | The system shall allow only platform administrators to review community requests, archive and delete communities (FR-50, FR-87), and manage topics and tags. Editing a community's name and description is shared with that community's admins (FR-49). The platform role gives no other community-admin right. | Must | For every platform administrator operation, a test confirms that a member is refused (403) and a platform administrator succeeds. A platform administrator who is not a community admin of a community is refused the actions of FR-83 – FR-85 there. |
| FR-10 | T-04 | D-05, D-14 | The system shall delete a member's account, revoke all of the member's sessions and delete the content the member authored when the member confirms account deletion. Comments and issue replies that have replies follow the `[deleted]` placeholder rule. Communities the member requested remain. | Must | After confirmation, sign-in fails, all sessions are rejected, and the member's content is no longer returned by any operation. Replies under the member's comments and issue replies stay visible under a `[deleted]` placeholder. |

#### Post & Feed Module — T-05

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-11 | T-05 | D-06, D-14 | The system shall create a post when a member submits text up to the maximum post length, or attachments, or both. Attachments are either one or more images up to the allowed number or exactly one video, within the allowed types and sizes. At least text or one attachment is required. | Must | Posts with text only, images only, a video only, or text plus attachments are created. A post with neither, with images and a video together, or with invalid or too many files, or text over the limit, is rejected with a message. |
| FR-12 | T-05 | D-06, D-14 | The system shall display a single post with its author, creation time, attachments, like count, AI-assisted label (if any) and comment thread. | Must | The post page shows every listed field for a seeded post. |
| FR-13 | T-05 | D-06, D-14 | The system shall let the author edit the text of their own post and mark the post as edited. | Must | The new text is shown with an "edited" marker. |
| FR-14 | T-05 | D-06, D-14 | The system shall delete a post together with its attachments, likes and comments when its author deletes it. | Must | The deleted post is no longer returned by the post, feed, profile or search operations. |
| FR-15 | T-05 | D-06, D-14 | The system shall let a member follow and unfollow another user. A member cannot follow themselves or follow the same user twice. | Must | Follow relations and counts are correct. Self-follow and duplicate follow are rejected. |
| FR-16 | T-05 | D-06, D-14 | The system shall show a user's follower and following lists, paginated. | Should | The lists match the follow relations in the seeded data. |
| FR-17 | T-05 | D-06, D-14 | The system shall let a member like and unlike a post, with at most one like per member per post. | Must | Each like or unlike changes the count by exactly one. A repeated like has no effect. |
| FR-18 | T-05 | D-06, D-14 | The system shall let a member add a comment to a post or reply to an existing comment, forming a threaded (nested) comment list. | Must | Comments and replies appear under their parent in chronological order. |
| FR-19 | T-05 | D-06, D-14 | The system shall let the author edit the text of their own comment. | Must | The new text is shown with an "edited" marker. |
| FR-20 | T-05 | D-06, D-14 | The system shall remove a comment when its author deletes it and it has no replies. If it has replies, the system shall replace it with a permanent `[deleted]` placeholder and keep the replies. | Must | Deleting a comment without replies removes it. Deleting a comment with replies leaves `[deleted]` with all replies still shown. |
| FR-21 | T-05 | D-06, D-14 | The system shall show each member a home feed of their own posts and the posts of the users they follow, excluding community posts, newest first and paginated without duplicates or gaps. | Must | The feed contains exactly the member's own and followed users' non-community posts, strictly newest first, with no duplicates or gaps across pages. |

#### Article Module and Taxonomy — T-06

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-22 | T-06 | D-07, D-14 | The system shall publish an article when a member submits a title, a Markdown body, one topic and one or more tags from the taxonomy. | Must | The article is stored and listed under its topic and tags. A missing title, body, topic or tag is rejected. |
| FR-23 | T-06 | D-07, D-14 | The system shall show a live preview of the rendered Markdown whenever a member writes or edits an article. | Should | The preview updates as the text changes and matches the rendering of the published article. |
| FR-24 | T-06 | D-07, D-14 | The system shall let the author edit the title, body, topic and tags of their own article. | Must | The edits are saved and shown. |
| FR-25 | T-06 | D-07, D-14 | The system shall delete an article when its author deletes it. | Must | The article is no longer returned by the article, profile or search operations. |
| FR-26 | T-06 | D-07, D-14 | The system shall display a single article as formatted text with its author, publication time, topic and tags. | Must | The article page shows every listed field for a seeded article. |
| FR-27 | T-06 | D-07, D-14 | The system shall list articles newest first, paginated, and filter the list by a selected topic or tag. | Must | The unfiltered list shows all articles newest first. A topic or tag filter shows exactly the matching articles. |
| FR-28 | T-06 | D-07, D-14 | The system shall let an administrator create and rename topics with unique names, and delete a topic that no article uses. | Must | A new or renamed topic is available in the article editor. A duplicate name is rejected. Deleting a topic in use is refused with the number of articles using it. |
| FR-29 | T-06 | D-07, D-14 | The system shall let an administrator create and rename tags with unique names, and delete a tag that no article, issue or profile uses. | Must | A new or renamed tag is available in every tag picker. A duplicate name is rejected. Deleting a tag in use is refused with the number of items using it. |

#### Issue Module — T-07

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-30 | T-07 | D-08, D-14 | The system shall open a new issue with status *open* when a member submits a title, a Markdown description and one or more tags from the taxonomy. | Must | The issue is created as *open* with the given tags. Missing fields are rejected. |
| FR-31 | T-07 | D-08, D-14 | The system shall display a single issue with its description, status, tags, threaded replies and proposed solutions, showing the accepted solution (if any) highlighted at the top of the solutions. | Must | The issue page shows every listed part. The accepted solution is highlighted and listed first. |
| FR-32 | T-07 | D-08, D-14 | The system shall let members reply to an open issue or to an existing reply, forming a threaded reply list. | Must | Replies appear under their parent in chronological order. Replying to a closed issue is rejected. |
| FR-33 | T-07 | D-08, D-14 | The system shall let members submit proposed solutions to an open issue, shown separately from replies. | Must | Proposed solutions are listed separately from replies. Proposing on a closed issue is rejected. |
| FR-34 | T-07 | D-08, D-14 | The system shall let the issue author mark one proposed solution of an open issue as accepted. Marking another solution replaces the previous one. | Must | Exactly one accepted solution exists after each acceptance. A non-author is refused. |
| FR-35 | T-07 | D-08, D-14 | The system shall let the issue author close an open issue, with or without an accepted solution, and reopen a closed issue. An accepted solution stays accepted when the issue is reopened. | Must | The life-cycle open → reply → propose → accept → close → reopen passes. The accepted solution is unchanged after reopening. |
| FR-36 | T-07 | D-08, D-14 | The system shall let authors edit their own issue (title, description, tags), issue replies and proposed solutions while the issue is open. | Must | Edits on an open issue are saved and marked as edited. Edits on a closed issue are refused. |
| FR-37 | T-07 | D-08, D-14 | The system shall delete an issue together with all of its replies and proposed solutions when its author deletes it. | Must | The issue is no longer returned by the issue, profile or search operations. |
| FR-38 | T-07 | D-08, D-14 | The system shall remove an issue reply when its author deletes it and it has no replies. If it has replies, the system shall replace it with a permanent `[deleted]` placeholder and keep the replies. | Must | Deleting a reply without replies removes it. Deleting a reply with replies leaves `[deleted]` with all replies still shown. |
| FR-39 | T-07 | D-08, D-14 | The system shall delete a proposed solution when its author deletes it. If it was the accepted solution, the issue then has no accepted solution. | Must | The solution disappears. When it was accepted, the issue shows no accepted solution. |
| FR-40 | T-07 | D-08, D-14 | The system shall list issues newest first, paginated, and filter the list by tag and by status (open/closed). | Must | The unfiltered list shows all issues newest first. Filters show exactly the matching issues. |

#### Community Module — T-08

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-41 | T-08 | D-09, D-14 | The system shall store a community request with status *pending* when a member submits a community name and a description. The name must be unique among pending and approved communities. | Must | The request is stored as *pending*. A name already used by a pending or approved community is rejected. The name of a rejected community can be reused. |
| FR-42 | T-08 | D-09, D-14 | The system shall show a member the status of their own community requests, and the rejection reason for rejected ones. | Must | The requester sees *pending*, *approved* or *rejected* and the recorded reason. Other members do not see pending or rejected requests. |
| FR-43 | T-08 | D-09, D-14 | The system shall show administrators the pending community requests, oldest first, and set a request to *approved* when a platform administrator approves it. The requester becomes the community's first member and first community admin. If the requester's account no longer exists, the approval is refused. | Must | After approval the community is listed in the directory, searchable and joinable, and the requester is a member with the community admin role. Approving a request whose requester was deleted is refused (409). |
| FR-44 | T-08 | D-09, D-14 | The system shall set a community request to *rejected* and record the administrator's reason when an administrator rejects it. A reason is required. | Must | The request is *rejected* with the reason stored. Rejecting without a reason is refused. The rejected community is never listed or searchable. |
| FR-45 | T-08 | D-09, D-14 | The system shall show a directory of approved communities with name, description and member count, paginated. | Must | The directory lists exactly the approved, non-archived communities with correct member counts. |
| FR-46 | T-08 | D-09, D-14 | The system shall show any member an approved community's page with its details and its community feed (the community's posts, newest first, paginated). Non-members can read but not post. | Must | Members and non-members see the page and feed. Pending, rejected and archived communities show "not available". |
| FR-47 | T-08 | D-09, D-14 | The system shall let a member join an approved community and leave a community they belong to. Joining gives the *member* community role, never the admin role. All members have equal rights except the community-admin actions (FR-49, FR-83 – FR-85). | Must | Membership and member count change correctly. A member who joins has the *member* role. Joining a pending, rejected or archived community is refused. The last community admin cannot leave (FR-86). |
| FR-48 | T-08 | D-09, D-14 | The system shall let only community members create posts inside a community, following the post rules of FR-11. Community posts appear in the community feed, on the author's profile and in search, but not in any home feed. | Must | A member's community post is created and shown in the community feed. A non-member is refused. The post never appears in a home feed. |
| FR-49 | T-08 | D-09, D-14 | The system shall let a community admin of the community or a platform administrator edit an approved community's name and description. The name must stay unique among pending and approved communities. | Must | Edits by a community admin or a platform administrator are saved and shown. A duplicate name is rejected. A member who is not a community admin of that community is refused. |
| FR-50 | T-08 | D-09, D-14 | The system shall archive a community when an administrator archives it. An archived community and its posts are no longer listed, searchable or shown in feeds, it accepts no joins or posts, and its data is kept. | Should | After archiving, the community and its posts disappear from the directory, search, profiles and feeds. Join and post attempts are refused. The data remains in the database. |
| FR-83 | T-08 | D-09, D-14 | The system shall let a community admin, in their own community only, promote a member of that community to community admin and demote a community admin to member. A community admin may demote themselves while another community admin remains. Apart from approval (FR-43), promotion is the only way to become a community admin. | Must | A promoted member can perform the community-admin actions, and a demoted admin no longer can. A member who is not a community admin of that community, including a platform administrator, is refused (403). |
| FR-84 | T-08 | D-09, D-14 | The system shall show any member a paginated list of a community's members with their community roles, and let a community admin remove a member from their own community. A community admin must be demoted before they can be removed. A removed member can join again. | Must | The list shows every member with the correct role. After removal the membership is gone and the member count decreases by one, and the removed member can join again. Removing a community admin is refused (409). A non-admin is refused (403). |
| FR-85 | T-08 | D-09, D-14 | The system shall let a community admin delete any post in their own community, together with its attachments, likes and comments. | Must | The deleted post is no longer returned by any operation, as in FR-14. A community admin of another community, or a platform administrator who is not a community admin of this one, is refused (403). Posts outside communities cannot be deleted this way. |
| FR-86 | T-08 | D-09, D-14 | The system shall keep at least one community admin in every approved community. The last community admin cannot leave, be demoted or be removed until another member is promoted. If the last community admin's account is deleted, the longest-standing member (the earliest to join) becomes community admin; if no member is left, the community is archived. | Must | Leaving, demoting or removing the last community admin is refused (409) with a message. After the last admin's account is deleted, the earliest-joined remaining member is a community admin, or the community is archived when no member remains. |
| FR-87 | T-08 | D-09, D-14 | The system shall delete a community, together with its memberships and its community posts (with their attachments, likes and comments), when a platform administrator deletes it and confirms. Unlike archiving (FR-50), no data is kept. | Should | After deletion, the community and its posts are no longer returned by any operation, including the directory, search, profiles and feeds. A member or a community admin who is not a platform administrator is refused (403). |

#### Search & Recommendation Modules — T-09

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-51 | T-09 | D-10, D-14 | The system shall return paginated search results for a keyword across posts (including posts in approved communities), articles, issues, approved communities and users. Results are ordered by relevance to the keyword, then newest first, with matching terms highlighted. | Must | Searching seeded keywords returns results of every content type, in relevance order, with highlights. |
| FR-52 | T-09 | D-10, D-14 | The system shall let the user filter search results by content type, and by tag for articles and issues. | Must | Each filter returns only matching results. |
| FR-53 | T-09, T-02 | D-02, D-10 | The system shall automatically add, update or remove content in the search index when content is created, edited, deleted or archived, or when a community is approved. | Must | Created, edited and approved items become searchable. Deleted and archived items disappear. Timing is checked by NFR-12. |
| FR-54 | T-09 | D-11, D-14 | The system shall show each member a "Suggested for you" list of articles and issues, not authored by the member, that share at least one tag with the member's interest tags or interaction tags, newest first. | Must | For seeded users, every listed item shares at least one tag with the user's interest or interaction tags, and none is the user's own. |
| FR-55 | T-09 | D-11, D-14 | The system shall show each member a "Who to follow" list of users who share at least one interest tag with the member or are followed by at least one user the member follows. It excludes the member and users already followed. | Must | For seeded users, every listed user meets one of the two rules, and the member and already-followed users never appear. |
| FR-56 | T-09 | D-11 | The system shall fill an empty "Suggested for you" list with the newest articles and issues, and an empty "Who to follow" list with the users who have the most followers, when no item meets the rules of FR-54 or FR-55. | Should | A new member with no interest or interaction tags sees non-empty lists made of the newest items and the most-followed users. |

#### AI Assistant Module — T-10

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-57 | T-10 | D-12, D-14 | The system shall send a member's prompt and attached images or video to the external model API and store the model's output (e.g. a description or caption) as an AI suggestion. | Must | With the mock provider, an inference request produces a stored suggestion. |
| FR-58 | T-10 | D-12, D-14 | The system shall generate a post draft from a member's prompt and store it as an AI suggestion. | Must | A draft request produces a stored suggestion. No post is created. |
| FR-59 | T-10 | D-12, D-14 | The system shall generate an edited version of the text in the post composer, or of an existing post the member is editing, according to the member's instruction. It stores the result as an AI suggestion shown as a difference (diff) against the original. | Must | An edit request produces a suggestion and a diff. The original text and post are unchanged. |
| FR-60 | T-10 | D-12, D-14 | The system shall accept an AI request (FR-57 – FR-59) immediately with status *pending* and process it in the background, so that the member can keep working. | Must | The request returns at once with status *pending*, and other actions work while it is processed. |
| FR-61 | T-10 | D-12, D-14 | The system shall show the status of each of the member's AI requests (*pending*, *completed*, *failed* or *cancelled*) in the composer. | Must | Each status is shown correctly in the composer when the mock provider is set to succeed, fail or be cancelled. |
| FR-62 | T-10 | D-12, D-14 | The system shall set an AI request to *failed* and show an explanatory message when the model API returns an error, is unavailable or does not answer within the timeout. The member can retry. | Must | With the provider stopped or delayed past the timeout, the request becomes *failed* with a message, and a retry creates a new request. |
| FR-63 | T-10 | D-12, D-14 | The system shall let the member cancel a pending AI request, set it to *cancelled* and discard any result that arrives later. | Must | After cancelling, the request is *cancelled* and no suggestion appears, even if the provider answers later. |
| FR-64 | T-10 | D-12, D-14 | The system shall load the suggestion text into the composer when the member accepts an AI suggestion. A draft fills the composer, and an edit replaces the text it was made from. Nothing is published. | Must | After accepting, the composer contains the suggestion and no post has been created or changed. |
| FR-65 | T-10 | D-12, D-14 | The system shall open the suggestion in an inline editor when the member chooses to edit it, and load the edited text into the composer when the member confirms. | Must | The edited text appears in the composer, and no post has been created or changed. |
| FR-66 | T-10 | D-12, D-14 | The system shall discard an AI suggestion and leave the composer unchanged when the member rejects it. | Must | The suggestion is marked rejected, no longer shown, and the composer text is unchanged. |
| FR-67 | T-10 | D-12, D-14 | The system shall keep completed AI suggestions until the member accepts or rejects them, and show them in the composer's suggestion list when the member returns, also after leaving the page. | Must | A suggestion completed while the member was on another page is shown in the composer's suggestion list on return. |
| FR-68 | T-10 | D-12, D-14 | The system shall label every AI suggestion as AI-generated, and show an "AI-assisted" label on every published post created from an accepted or edited suggestion. | Must | Every suggestion carries the AI-generated label. A post published from a suggestion shows "AI-assisted". A post written without one does not. |
| FR-69 | T-10 | D-12, D-14 | The system shall tell a member, before their first AI request, that the prompt and attached media are sent to an external AI provider, and process AI requests only after the member acknowledges the notice. | Must | A member who has not acknowledged sees the notice and no request is sent. After acknowledgment, requests proceed and the notice is not shown again. |

#### Notification Module (optional) — T-11

| Requirement ID | Related task ID(s) | Related deliverable ID(s) | Functional requirement (natural language) | Priority | Verification / acceptance condition |
|---|---|---|---|---|---|
| FR-70 | T-11 | D-13 | The system shall notify a member when another user replies to the member's comment (`comment_reply`). | Could | One notification is created per reply. |
| FR-71 | T-11 | D-13 | The system shall notify an issue author when another user replies to their issue (`issue_reply`). | Could | One notification is created per reply. |
| FR-72 | T-11 | D-13 | The system shall notify an issue author when another user proposes a solution to their issue (`solution_proposed`). | Could | One notification is created per proposed solution. |
| FR-73 | T-11 | D-13 | The system shall notify a solution's author when the issue author accepts that solution (`solution_accepted`). | Could | One notification is created per acceptance. |
| FR-74 | T-11 | D-13 | The system shall notify the member who requested a community when another member joins it (`community_join`). | Could | One notification is created per join. |
| FR-75 | T-11 | D-13 | The system shall notify the requester when their community request is approved (`community_approved`). | Could | One notification is created per approval. |
| FR-76 | T-11 | D-13 | The system shall notify the requester, including the reason, when their community request is rejected (`community_rejected`). | Could | One notification with the reason is created per rejection. |
| FR-77 | T-11 | D-13 | The system shall not create a notification for an action a member performs on their own content. | Could | Replying to one's own comment or issue creates no notification. |
| FR-78 | T-11 | D-13, D-14 | The system shall deliver new notifications in real time to all of the member's open browser sessions. | Could | A notification appears in two signed-in browsers of the same member (timing: NFR-14). |
| FR-79 | T-11 | D-13, D-14 | The system shall store notifications created while the member has no open session and show them, with the unread count, at the member's next sign-in. | Could | Notifications created while signed out appear after the next sign-in with the correct unread count. |
| FR-80 | T-11 | D-13, D-14 | The system shall reconnect automatically after a lost real-time connection and then show the notifications created while it was disconnected. | Could | After a forced disconnect and reconnect, every notification created in between is shown. |
| FR-81 | T-11 | D-13, D-14 | The system shall show a member's notifications in a newest-first, paginated list, each linking to the related content. | Could | The list order and links are correct for seeded notifications. |
| FR-82 | T-11 | D-13, D-14 | The system shall show an unread notification counter and let the member mark one notification or all notifications as read. | Could | The counter increases for each new notification and decreases or resets when notifications are marked as read. |


**Functional requirement notes:**

- **Non-functional tasks.** T-01–T-03, T-12 and T-13 add no user-visible behavior; they are covered by Sections 2.2–2.3 and the deliverables. T-02 also supports FR-53 through the event and indexing infrastructure (D-02).
- **Authentication.** Every requirement except FR-01–FR-03 needs a signed-in user; guests can only register and sign in.
- **Platform administrators** are created by seeding, have all member rights plus FR-09, have no community-admin rights unless they are a community admin of that community, and never edit or delete other users' content or accounts (moderation is out of scope).
- **Community admins** act only inside their own community (FR-49, FR-83–FR-86); a member becomes one by approval of their own request (FR-43) or by promotion (FR-83).
- **Shared taxonomy** (maintained under FR-28, FR-29, owned by the Article module D-07) serves articles (FR-22), issues (FR-30) and interest tags (FR-06).
- **Markdown** is allowed in article bodies, issue descriptions, issue replies and proposed solutions; all other user text is plain and every text is sanitized (NFR-04).
- **Closed issues** are read-only (no new replies, solutions or edits), except the author deleting their own content (FR-37–FR-39).
- **Deletion and archiving cascade:** removed or archived content also disappears from feeds, profiles, recommendations and the search index (FR-53).
- **Values set in the Design Specification (WBS-1.4):** password policy; access/refresh token lifetimes; sign-in and AI rate limits; allowed upload types and sizes; maximum images per post; maximum post length; AI suggestion retention period.
- **AI suggestions** become content only through the normal post flow (FR-11, FR-13) after the member accepts or edits them (FR-64, FR-65).

### 2.2 Non-functional Requirements

| Requirement ID | Quality attribute | Non-functional requirement (natural language) | Applies to | Verification / measurement |
|---|---|---|---|---|
| NFR-01 | Security | The system shall store passwords only as salted hashes produced by an adaptive one-way hashing algorithm (TC-04). | FR-01, FR-02 | Code review and a database inspection test: no plaintext or reversible passwords. |
| NFR-02 | Security | The system shall give access tokens a fixed lifetime shorter than that of refresh tokens, and shall reject revoked or expired tokens. | FR-02 – FR-04, FR-10 | Tests with expired and revoked tokens are rejected. The lifetimes match the values set in the Design Specification. |
| NFR-03 | Security | The system shall check authorization on the server for every create, edit, delete and administrator operation. | FR-08, FR-09, FR-83 – FR-87, every write operation | Authorization tests for every write operation (WBS-4.2, WBS-12.3). |
| NFR-04 | Security | The system shall sanitize all user-supplied text on the server before storing it, removing unsafe HTML, scripts and links. Markdown is rendered without unsafe content, and plain text is escaped on output. | FR-06, FR-11, FR-18, FR-19, FR-22, FR-24, FR-30, FR-32, FR-33, FR-36, FR-41, FR-49, FR-83 – FR-86 | XSS tests with script tags, event handlers and `javascript:` links in every text field (WBS-12.3): none survive storage or rendering. |
| NFR-05 | Security | The system shall accept uploads only within the allowed types and sizes and serve stored media only through time-limited links. | FR-07, FR-11, FR-57 | Upload-abuse tests (wrong type, oversized, renamed files) are rejected. An expired media link no longer works. |
| NFR-06 | Security | The system shall keep secrets (API keys, database credentials, signing keys) out of the source repository and read them from environment configuration. | Whole system | A secret scan of the repository finds no secrets. |
| NFR-07 | Security | The system shall limit the rate of sign-in attempts and AI requests per user, and refuse requests over the limit with a "try again later" message. | FR-02, FR-57 – FR-59 | A test exceeding the limit is refused (429) and succeeds again after the limit window. |
| NFR-08 | Security | The system shall have no open high-severity findings in the baseline security scan or the dependency audit at release. | Whole system | Baseline scan (WBS-12.3) and dependency audit in CI. |
| NFR-09 | Performance | With 100 concurrent simulated users on the demo setup, the system shall answer feed, read and non-media write operations with p95 ≤ 300 ms. | FR-01 – FR-50, FR-54 – FR-56 and FR-83 – FR-87, except media uploads and search | Load test (WBS-12.3). |
| NFR-10 | Performance | With 100 concurrent simulated users on the demo setup, the system shall answer search requests with p95 ≤ 500 ms. | FR-51, FR-52 | Load test (WBS-12.3). |
| NFR-11 | Performance | On the demo setup, the system shall complete an image upload at the maximum allowed size with p95 ≤ 2 s and a video upload at the maximum allowed size with p95 ≤ 10 s. | FR-07, FR-11 | Upload timing test (WBS-12.3). |
| NFR-12 | Performance | The system shall make created, edited or approved content searchable, and remove deleted or archived content from search, within 5 s. | FR-53 | Timing logs of the indexing pipeline. Integration test. |
| NFR-13 | Performance | The system shall return AI suggestions for text and image requests within 10 s and for video requests within 30 s. A request with no provider answer within 60 s is marked *failed*. | FR-57 – FR-62 | Timing logs of AI requests with the real provider. Timeout test with a delayed mock provider. |
| NFR-14 | Performance (optional) | The system shall deliver a notification to every open session of the recipient within 2 s of the triggering event. | FR-78 | E2E test with two signed-in browsers. |
| NFR-15 | Usability | The web interface shall stay usable while AI requests are processed: no screen is blocked waiting for an AI result. | FR-60, FR-61 | E2E test performing other actions while an AI request is pending. |
| NFR-16 | Usability | The web interface shall be usable without horizontal scrolling at phone (< 768 px), tablet (768 – 991 px) and desktop (≥ 992 px) widths. | D-14 | Wireframe approval (WBS-3.1, WBS-3.4). Checks at 375, 768 and 1280 px in browser developer tools. |
| NFR-17 | Usability | The web interface shall show a clear message for every validation error, failed request and loading state, and shall ask for confirmation before every deletion, sign-out of all sessions and archiving. | D-14 | E2E journey tests checking UI states and messages (WBS-12.2). |
| NFR-18 | Accessibility | The main user journeys shall meet WCAG 2.1 level AA for colour contrast, form labels, keyboard operation and text alternatives for images. | D-14 | Automated accessibility check of each main screen with no serious violations, plus a keyboard-only walkthrough of the E2E journeys. |
| NFR-19 | Usability | The interface shall be in English. | D-14 | UI inspection. |
| NFR-20 | Compatibility | The web interface shall work in the current versions of Chrome, Edge, Firefox and Safari on desktop and mobile. | D-14 | The E2E suite passes in Chromium, Firefox and WebKit. |
| NFR-21 | Reliability | Every service of the system shall report its health and restart automatically after a crash. | Whole system, D-02 | All services report healthy after start-up. A stopped service restarts by itself. |
| NFR-22 | Reliability | When the model API, the search engine or the event broker is unavailable, the account, post, feed, article, taxonomy, issue and community features (FR-01 – FR-50, FR-83 – FR-87) shall keep working. Unavailable features show a clear message. Content created while the event broker is unavailable shall be indexed once it is back. | FR-01 – FR-50, FR-51 – FR-63, FR-83 – FR-87 | Fault injection: stop each service and run the E2E suite. After restoring the event broker, content created during the outage becomes searchable. |
| NFR-23 | Reliability | When media storage is unavailable, operations without attachments shall keep working and uploads shall fail with a message. When the session store is unavailable, sign-in and token refresh shall be refused with a message rather than accepting possibly revoked tokens. When the database is unavailable, the system shall show a "service unavailable" page. | FR-02 – FR-04, FR-07, FR-11 | Fault injection: stop each service and check the stated behavior. |
| NFR-24 | Reliability | Processing the same content event more than once shall have the same result as processing it once, and failed event processing shall be retried. | FR-53, FR-70 – FR-76 | Tests that deliver duplicate events and simulate processing failures. |
| NFR-25 | Maintainability | The database schema shall change only through versioned migrations that apply to an empty database and can be reverted. | D-04 | CI applies all migrations to an empty database. Upgrade and downgrade tests. |
| NFR-26 | Maintainability | The backend shall be split into one module per functional area (D-05 – D-13), each owning its own data. Modules shall interact only through service interfaces or events. The API contract shall be the single source of truth for the API. | Whole system | Module-boundary tests. Contract tests between frontend and backend. |
| NFR-27 | Maintainability | Backend test coverage shall be at least 70%. | Whole system, D-15 | CI coverage gate (WBS-12.1). |
| NFR-28 | Responsible AI | The system shall never publish AI output without an explicit member action, and shall send to the model API only the prompt, text and media needed for the request. | FR-57 – FR-69 | E2E test proving nothing is published without approval (WBS-12.2). Review of the payloads sent to the provider. |
| NFR-29 | Privacy | Members shall be able to delete all content they authored and their account. | FR-10, FR-14, FR-20, FR-25, FR-37 – FR-39 | E2E tests of content deletion and account deletion. |
| NFR-30 | Portability | The full system shall start with a single command on a team laptop with 16 GB RAM. | Whole system, D-02, D-16 | Clean-clone start-up check before release (WBS-13.1). |

**Non-functional requirement notes / assumptions:**

- **Demo setup** means the full system running on a single team laptop with 16 GB RAM. All performance targets apply to this setup. The size of the demo seed data and the load-test request mix are fixed in the Test Specification (WBS-1.5).
- **Concurrent simulated users** means load-test virtual users performing a mix of feed, read, write and search requests.
- **Core features** in NFR-22 are FR-01 – FR-50 and FR-83 – FR-87. When the database itself is unavailable, no feature can work, so NFR-23 requires only a clear "service unavailable" page.
- **Values added during team review.** These values were introduced in response to review and need team confirmation:
  - upload targets (NFR-11),
  - video AI target and the 60 s timeout (NFR-13),
  - screen widths, taken from the Bootstrap breakpoints of TC-10 (NFR-16),
  - accessibility level (NFR-18),
  - the 30-day interaction window (Section 1.4).
- **External constraints.** Only free or student tiers of model APIs are used. A mock provider replaces the real one in tests and serves as a fallback during the demo.


### 2.3 Technical Constraints

These are decisions the team has already made, from the Project Charter and Project Plan. They limit how the requirements above may be implemented, but they are not themselves user-visible behavior.

| Constraint ID | Area | Constraint | Supports |
|---|---|---|---|
| TC-01 | Backend | Python with FastAPI. Data access with SQLAlchemy. | NFR-26 |
| TC-02 | Database | PostgreSQL. Schema migrations with Alembic. | NFR-25 |
| TC-03 | Sessions | JWT access and refresh tokens. The revocation list is kept in Redis (the session store). | FR-02 – FR-04, NFR-02, NFR-23 |
| TC-04 | Password hashing | Argon2 or bcrypt. | NFR-01 |
| TC-05 | Feed | Cursor pagination. Feed caching in Redis. | FR-21, NFR-09 |
| TC-06 | Media storage | MinIO object storage. Media served through presigned URLs. | FR-07, FR-11, NFR-05 |
| TC-07 | Search | Elasticsearch. | FR-51 – FR-53 |
| TC-08 | Events | Apache Kafka (the event broker) for content events. | FR-53, FR-70 – FR-76, NFR-24 |
| TC-09 | Real-time delivery | WebSocket connections. | FR-78 – FR-80 |
| TC-10 | Frontend | React, Vite and Bootstrap. A responsive layout based on Bootstrap breakpoints. | NFR-16 |
| TC-11 | AI | External model APIs only, through a provider-agnostic client with a mock provider. No model training. | FR-57 – FR-63 |
| TC-12 | Deployment | Docker containers started with Docker Compose. | NFR-21, NFR-30 |
| TC-13 | Process | GitHub for code and tracking. Every change goes through a pull request reviewed by a teammate. CI runs lint, tests, the coverage gate and the dependency audit. | NFR-08, NFR-27 |
| TC-14 | Budget | No monetary budget: only free or student tiers of tools and model APIs. | TC-11 |
| TC-15 | Schedule | Fixed course deadlines. Release `v1.0.0` by 2027-01-01. | D-16 |

---


---

## 3. Use Cases

### 3.1 User Types

| User type ID | User type / actor | Description and responsibilities | Goals / typical actions | Related requirement ID(s) |
|---|---|---|---|---|
| UT-01 | Guest | An unauthenticated visitor of the web application. | Register an account. Sign in. | FR-01 – FR-03 |
| UT-02 | Member | A registered, signed-in user: a student, researcher, developer or hobbyist interested in AI. Authors and manages their own content. The member who opens an issue is its *issue author*, and the member who requests a community is its *requester*. These are relations to a content item, not separate user types. | Manage profile. Post, follow, like and comment. Read the home feed. Write articles. Open, answer and manage issues. Request, join and post in communities. Search. View recommendations. Use AI suggestions. Receive notifications. | FR-04 – FR-08, FR-10 – FR-27, FR-30 – FR-42, FR-45 – FR-48, FR-51 – FR-82, FR-84 (member list) |
| UT-04 | Administrator | A platform administrator whose account is created by seeding. Has all member rights plus platform administrator rights. Has no community-admin rights in a community unless they are a community admin of it, and does not moderate other users' content. | Review community requests (approve, or reject with a reason). Edit, archive and delete communities. Manage topics and tags. | FR-09, FR-28, FR-29, FR-43, FR-44, FR-49 (shared with UT-06), FR-50, FR-87 |
| UT-05 | External Model API | A third-party AI model service reached through the AI Assistant module (D-12). A secondary actor that never starts an interaction. | Receive prompts and media. Return inference, draft or edit output. | FR-57 – FR-62 |
| UT-06 | Community Admin | A member with the *admin* community role in one community: a specialization of Member (UT-02) per community. Becomes community admin when their own community request is approved, or when another community admin of that community promotes them. Has no extra rights in other communities or elsewhere on the platform. | Edit the community's name and description. Promote members and demote community admins. Remove members. Delete posts in the community. Keep at least one community admin. | FR-08, FR-49, FR-83 – FR-86 |

**Access or role distinctions:**

- **Unused ID.** UT-03 (the earlier owner role) was replaced by UT-06 Community Admin. The ID is not reused.
- **Administrator vs. Member.** Administrator (UT-04) is a specialization of Member (UT-02) and inherits every member right.
- **Two kinds of role.** The platform role (*member* or *admin*) applies to the whole platform; the community role (*member* or *admin*) applies to one community. Community Admin (UT-06) is a specialization of Member (UT-02) in that community only. One person can be a community admin in one community and an ordinary member in another. A platform administrator gets community-admin rights only by becoming a community admin of that community.
- **Authorship.** Authorship is checked per item. Only the author of a post, comment, article, issue, issue reply or proposed solution can edit or delete it, except that a community admin may also delete posts in their own community (FR-08, FR-85). Only the issue author can accept a solution and close or reopen the issue (FR-34, FR-35).
- **Communities.** Members of a community have equal rights except the community-admin actions (FR-47). Community admins and platform administrators can edit a community (FR-49). Only platform administrators review requests, archive and delete communities (FR-09, FR-87). Every approved community keeps at least one community admin (FR-86).
- **No moderation outside communities.** Platform administrators cannot edit or delete other users' content or accounts. Community admins can delete posts and remove members only inside their own community, and cannot edit anyone's content.
- **Frequency of use.** Members are expected to use the system daily. Administrators act occasionally, mainly when community requests are waiting. Community admins act when their community needs it.


### 3.2 User Scenarios

#### 3.2.1 Personas

| Persona ID | Name | User type | Background |
|---|---|---|---|
| P-01 | Elif Yılmaz | UT-02 Member | Fourth-year computer engineering student doing machine-learning research. Posts results and short tutorials several times a week. |
| P-02 | Burak Demir | UT-02 Member | Backend developer learning to deploy large language models. Uses the platform mainly to ask and answer technical questions. |
| P-03 | Selin Aydın | UT-02 Member; UT-06 Community Admin of "Weekly Paper Club" (SC-05) | Research assistant who runs a weekly AI paper-reading club with students from several universities and wants a community for it. |
| P-04 | Emre Koç | UT-04 Administrator | Member of the platform team. Reviews community requests and maintains the topics and tags. |
| P-05 | Deniz Arslan | UT-01 Guest | Hobbyist who has heard about AI Connect and is visiting it for the first time. |

#### 3.2.2 Scenarios

Each scenario links a persona to the requirements it exercises; the formal steps are in the use cases of Section 3.4.

- **SC-01 — Joining AI Connect** (P-05; FR-01–FR-07, FR-10, FR-56): a guest signs up (fixing a taken username), edits their profile, sees fallback recommendations, and signs out on a shared computer while another device stays signed in.
- **SC-02 — Sharing a result** (P-01; FR-08, FR-11–FR-21): a member posts a chart, follows a researcher from "Who to follow", likes and comments, and a deleted comment that has a reply leaves a `[deleted]` placeholder.
- **SC-03 — Writing a tutorial article** (P-01; FR-22–FR-27): a member writes a Markdown article with a live preview, tags and publishes it, and others filter by tag to read it.
- **SC-04 — Getting deployment help** (P-02; FR-30–FR-40): a member opens a tagged issue, receives threaded replies and two proposed solutions, accepts the one that works and closes it, then reopens it later with the accepted solution kept.
- **SC-05 — Starting a community** (P-03; FR-41–FR-49, FR-83–FR-86): a member's community is approved (making them its first community admin), members join and post inside it, and the admin promotes a helper, deletes an off-topic post and removes a member.
- **SC-06 — Finding content and people** (P-02; FR-51–FR-56): a keyword search returns ranked, highlighted results across content types, and the home page recommends content and people by shared tags.
- **SC-07 — Writing a post with AI help** (P-01; FR-57–FR-69): a member acknowledges the AI notice, runs a background request, edits the suggestion, publishes an "AI-assisted" post, and simply retries a later failed request.
- **SC-08 — Curating the platform** (P-04; FR-08, FR-09, FR-28, FR-29, FR-43, FR-44, FR-49, FR-50, FR-83–FR-85, FR-87): a platform administrator approves and rejects requests, fixes a name, archives and deletes communities and manages the taxonomy, but cannot touch members' content or a community they do not admin.
- **SC-09 — Staying up to date** (P-03; FR-70–FR-82): notifications reach two devices and wait while the member is away, appearing with the correct unread count that resets on mark-all-read.

#### 3.2.3 User Stories Linked to the Project Plan

Each user-facing WBS activity has a user story, linked to its scenario and requirements. The detailed acceptance criteria are verified through the acceptance conditions in Section 2.1 and the use cases in Section 3.4.

| User story ID | Task ID | WBS activity ID | Scenario ID | Priority | User story | Related requirement ID(s) |
|---|---|---|---|---|---|---|
| US-01 | T-04 | WBS-4.1 | SC-01 | Must | As a guest, I want to register with a username, e-mail and password so that I can take part in the community. | FR-01 |
| US-02 | T-04 | WBS-4.1 | SC-01 | Must | As a registered user, I want to sign in and sign out so that only I can use my account. | FR-02 – FR-04 |
| US-03 | T-04 | WBS-4.2 | SC-02 | Must | As a member, I want only myself to be able to change or delete my content so that nobody can alter what I wrote. | FR-08, FR-85 |
| US-04 | T-04 | WBS-4.2 | SC-08 | Must | As an administrator, I want community review, archiving and taxonomy management to be available only to platform administrators so that members cannot change the platform's structure. | FR-09 |
| US-05 | T-04 | WBS-4.3 | SC-01 | Must | As a member, I want to edit my profile and upload an avatar so that others know who I am and what I am interested in. | FR-06, FR-07 |
| US-06 | T-04 | WBS-4.3 | SC-02 | Must | As a member, I want to view a user's profile with their posts, articles and issues so that I can decide whether to follow them. | FR-05, FR-16 |
| US-07 | T-04 | WBS-4.3 | SC-01 | Must | As a member, I want to delete my account and my content so that my data does not stay on the platform. | FR-10 |
| US-08 | T-04 | WBS-4.4 | SC-01 | Must | As a guest or member, I want clear sign-up, sign-in, profile and settings pages so that I can manage my account in the browser. | FR-01 – FR-07, FR-10 |
| US-09 | T-05 | WBS-5.1 | SC-02 | Must | As a member, I want to create, edit and delete posts with text, images or a video so that I can share my work. | FR-11 – FR-14 |
| US-10 | T-05 | WBS-5.2 | SC-02 | Must | As a member, I want to follow and unfollow users so that I see posts from people I care about. | FR-15, FR-16 |
| US-11 | T-05 | WBS-5.3 | SC-02 | Must | As a member, I want to like posts and discuss them in comment threads so that I can react to and talk about them. | FR-17 – FR-20 |
| US-12 | T-05 | WBS-5.4 | SC-02 | Must | As a member, I want a newest-first home feed of my own posts and the people I follow so that I can catch up quickly. | FR-21 |
| US-13 | T-05 | WBS-5.5 | SC-02 | Must | As a member, I want feed, composer, post and user pages so that all social actions are easy in the browser. | FR-11 – FR-21 |
| US-14 | T-06 | WBS-6.1 | SC-03 | Must | As a member, I want to publish, edit and delete Markdown articles with a topic and tags so that my tutorials are organized and easy to find. | FR-22, FR-24, FR-25 |
| US-15 | T-06 | WBS-6.1 | SC-08 | Must | As an administrator, I want to manage topics and tags so that articles, issues and profiles use one consistent taxonomy. | FR-28, FR-29 |
| US-16 | T-06 | WBS-6.2 | SC-03 | Must | As a member, I want an editor with live preview and pages to browse and read articles so that writing and reading articles is comfortable. | FR-22 – FR-27 |
| US-17 | T-07 | WBS-7.1 | SC-04 | Must | As a member, I want to open a tagged issue and receive threaded replies and proposed solutions so that the community can help me solve a technical problem. | FR-30 – FR-33 |
| US-18 | T-07 | WBS-7.1 | SC-04 | Must | As an issue author, I want to accept a solution and close or reopen my issue so that others can see which answer worked. | FR-31, FR-34, FR-35 |
| US-19 | T-07 | WBS-7.1 | SC-04 | Must | As an author, I want to edit and delete my own issues, replies and solutions so that I can correct or withdraw what I wrote. | FR-36 – FR-39 |
| US-20 | T-07 | WBS-7.2 | SC-04 | Must | As a member, I want to browse and filter issues and handle the whole issue life-cycle in the browser so that I can find, ask and solve problems easily. | FR-30 – FR-40 |
| US-21 | T-08 | WBS-8.1 | SC-05 | Must | As a member, I want to request a new community and follow the status of my request so that people who share my interest get their own community. | FR-41 – FR-43 |
| US-22 | T-08 | WBS-8.1 | SC-08 | Must | As an administrator, I want to approve or reject community requests so that only suitable communities become active. | FR-43, FR-44 |
| US-23 | T-08 | WBS-8.1 | SC-05 | Must | As a member, I want to join communities, post in them and read their feeds so that I can take part in communities about my interests. | FR-45 – FR-48 |
| US-24 | T-08 | WBS-8.1 | SC-08 | Must | As an administrator, I want to edit, archive and delete communities, with each community's admins also able to edit their own community, so that community details stay correct and closed communities disappear. | FR-09, FR-49, FR-50, FR-87 |
| US-25 | T-08 | WBS-8.2 | SC-05 | Must | As a member, I want a community directory, request form and community pages so that I can find, request, join and use communities in the browser. | FR-41, FR-42, FR-45 – FR-48, FR-83, FR-84 |
| US-26 | T-09 | WBS-9.1 | SC-06 | Must | As a member, I want new or changed content to become searchable right away so that others can find it. | FR-53 |
| US-27 | T-09 | WBS-9.2 | SC-06 | Must | As a member, I want to search all content types by keyword with filters so that I can quickly find what I need. | FR-51, FR-52 |
| US-28 | T-09 | WBS-9.3 | SC-06 | Must | As a member, I want recommendations of content and people that match my interests so that I discover material without searching. | FR-54 – FR-56 |
| US-29 | T-09 | WBS-9.4 | SC-06 | Must | As a member, I want "Suggested for you" and "Who to follow" widgets on my home page so that recommendations are always in view. | FR-54, FR-55 |
| US-30 | T-10 | WBS-10.1 | SC-07 | Must | As a member, I want AI requests to run in the background and fail gracefully so that a provider problem never blocks my normal use of the platform. | FR-60 – FR-63 |
| US-31 | T-10 | WBS-10.2 | SC-07 | Must | As a member, I want the AI to analyze my image or video with my prompt so that I get a description or caption idea for my post. | FR-57, FR-68, FR-69 |
| US-32 | T-10 | WBS-10.3 | SC-07 | Must | As a member, I want the AI to draft a post or edit my text so that I can write better posts faster. | FR-58, FR-59 |
| US-33 | T-10 | WBS-10.4 | SC-07 | Must | As a member, I want to accept, edit or reject each AI suggestion so that I stay in control of what I publish. | FR-64 – FR-68 |
| US-34 | T-11 | WBS-11.1 | SC-09 | Could | As a member, I want to be notified about replies to my comments and issues, solution activity and my communities so that I do not miss what concerns me. | FR-70 – FR-77 |
| US-35 | T-11 | WBS-11.2 | SC-09 | Could | As a member, I want notifications to appear immediately, wait for me while I am away, and show an unread counter so that I notice them. | FR-78 – FR-82 |
| US-36 | T-08 | WBS-8.1 | SC-05 | Must | As a community admin, I want to manage my community's members, admins and posts so that the community stays on topic and never loses its last admin. | FR-08, FR-83 – FR-86 |

#### 3.2.4 WBS Activities Without User Stories

These activities are internal or technical and have no direct end-user goal. Their outcomes are covered by non-functional requirements, technical constraints and deliverables.

| Task ID | Project Plan WBS activity ID | Reason no user story is needed | Covered by |
|---|---|---|---|
| T-01 | WBS-1.1 – WBS-1.7 | Project management and course documentation; no system behavior. | D-01 |
| T-02 | WBS-2.1 | Repository, branching and CI setup used only by the team. | TC-13, NFR-27 |
| T-02 | WBS-2.2 | Container environment; a technical prerequisite for all features. | TC-12, NFR-21, NFR-30 |
| T-02 | WBS-2.3, WBS-2.4 | Backend and frontend skeletons that later modules build on. | TC-01, TC-10, NFR-26 |
| T-03 | WBS-3.1, WBS-3.4 | Design system and wireframes. Design inputs approved by the Product Owner and realized through the UI stories above. | NFR-16 – NFR-19, D-03 |
| T-03 | WBS-3.2, WBS-3.3 | Database schema and API contract; internal design artifacts. | NFR-25, NFR-26, D-04 |
| T-12 | WBS-12.1 – WBS-12.4 | Testing and stabilization. They verify the requirements rather than add new ones. | NFR-27, all verification columns, D-15 |
| T-13 | WBS-13.1, WBS-13.2 | Release, demo data and presentation. | NFR-30, D-16 |

---

### 3.3 Use Case Diagrams

The diagrams use Mermaid flowchart notation: actors are rectangles, use cases are rounded nodes inside the system boundary, and «include», «extend» and actor generalization ("is a") are dashed, labelled arrows. The whole-system diagram is followed by one diagram per module, and each names the task, FR IDs and use cases it covers. The detailed behaviour of every use case is in Section 3.4; «include»/«extend» relationships are shown on the arrows.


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
        UC31(["UC-31: Manage community members"])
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
    Member --> UC30
    Admin --> UC14
    Admin --> UC21
    Admin --> UC24
    CAdmin --> UC24
    CAdmin --> UC31
    UC27 -.->|«include»| UC29
    UC28 -.->|«include»| UC29
    UC27 --- ModelAPI
    UC28 --- ModelAPI
```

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
**Functionality covered:** T-04 / FR-01 – FR-10 / UC-01 – UC-05  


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
**Functionality covered:** T-05 / FR-11 – FR-21 / UC-06 – UC-10  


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
**Functionality covered:** T-06 / FR-22 – FR-29 / UC-11 – UC-14  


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
**Functionality covered:** T-07 / FR-30 – FR-40 / UC-15 – UC-19  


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
        UC31(["UC-31: Manage community members"])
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
```
**Functionality covered:** T-08 / FR-41 – FR-50, FR-83 – FR-87 / UC-20 – UC-24, UC-31  


#### 3.3.7 Functionality-Specific Use Case Diagram — Search and Recommendations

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
**Functionality covered:** T-09 / FR-51 – FR-56 / UC-25 – UC-26  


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
**Functionality covered:** T-10 / FR-57 – FR-69 / UC-27 – UC-29  


#### 3.3.9 Functionality-Specific Use Case Diagram — Notifications (optional)

```mermaid
flowchart LR
    Member["UT-02 Member"]

    subgraph Notif["Notification Module (optional)"]
        UC30(["UC-30: Receive notifications"])
    end

    Member --> UC30
```
**Functionality covered:** T-11 / FR-70 – FR-82 / UC-30  


---

### 3.4 Use Cases

#### 3.4.1 Use Case Coverage Matrix

| Project Plan task ID | Functional requirement ID(s) | Use case ID(s) | Scenario ID(s) |
|---|---|---|---|
| T-01 | — (non-functional task, D-01) | — | — |
| T-02 | FR-53 (with T-09); NFR-21, NFR-30; TC-12 | UC-25 (supporting) | SC-06 |
| T-03 | — (design task; NFR-16, NFR-25, NFR-26) | — | — |
| T-04 | FR-01 – FR-10 | UC-01, UC-02, UC-03, UC-04, UC-05 | SC-01, SC-02, SC-08 |
| T-05 | FR-11 – FR-21 | UC-06, UC-07, UC-08, UC-09, UC-10 | SC-02 |
| T-06 | FR-22 – FR-29 | UC-11, UC-12, UC-13, UC-14 | SC-03, SC-08 |
| T-07 | FR-30 – FR-40 | UC-15, UC-16, UC-17, UC-18, UC-19 | SC-04 |
| T-08 | FR-41 – FR-50, FR-83 – FR-87 | UC-20, UC-21, UC-22, UC-23, UC-24, UC-31 | SC-05, SC-08 |
| T-09 | FR-51 – FR-56 | UC-25, UC-26 | SC-01, SC-06 |
| T-10 | FR-57 – FR-69 | UC-27, UC-28, UC-29 | SC-07 |
| T-11 (optional) | FR-70 – FR-82 | UC-30 | SC-09 |
| T-12 | — (verifies all FRs; NFR-27) | — | — |
| T-13 | — (release; NFR-30) | — | — |


#### 3.4.2 UC-01 — Register Account

| Field | Description |
|---|---|
| **Use case ID** | UC-01 |
| **Use case name** | Register account |
| **Goal / Purpose** | A guest creates a member account to take part in the community. |
| **Actor(s)** | UT-01 — Guest |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-01 |

**Pre-condition(s):** The guest is not signed in and is on the sign-up page.
**Main success flow:** (1) The guest submits a username, e-mail and password. (2) The system validates the fields, the uniqueness of username and e-mail, and the password policy. (3) It stores the account with the *member* role and display name = username. (4) It confirms and opens the sign-in page (UC-02).
**Alternatives:** A1 (step 2) username or e-mail already used → the field is marked and the flow returns to step 1. A2 (step 2) password fails the policy → the rules are shown and the flow returns to step 1.
**Exceptions:** E1 (step 3) service unavailable → "try again later"; no account is created; entered data except the password is kept.
**Post-condition(s):** A member account exists and the user can sign in.

#### 3.4.3 UC-02 — Sign In / Sign Out

| Field | Description |
|---|---|
| **Use case ID** | UC-02 |
| **Use case name** | Sign in and sign out |
| **Goal / Purpose** | A user starts an authenticated session to use the platform and later ends it securely. |
| **Actor(s)** | UT-01 — Guest (sign in), UT-02 — Member (sign out) |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-02, FR-03, FR-04 |

**Pre-condition(s):** The user has an account; for sign-in they are signed out, for sign-out signed in.
**Main success flow:** (1) The user enters a username or e-mail and password. (2) The system verifies the credentials. (3) It issues an access and a refresh token and opens the home feed. (4) It renews the access token from the refresh token while the user works. (5) The user signs out. (6) The system revokes this session's tokens; other devices stay signed in.
**Alternatives:** A1 (step 2) wrong credentials → generic error, return to step 1. A2 (step 4) refresh token expired or revoked → "session expired", return to step 1.
**Exceptions:** E1 (step 2) too many attempts → refused for the rate-limit window with a retry time. E2 (step 3/4) session store unavailable → sign-in or renewal refused.
**Post-condition(s):** After sign-in the user holds valid tokens; after sign-out this session's tokens are rejected.

#### 3.4.4 UC-03 — Manage Own Profile

| Field | Description |
|---|---|
| **Use case ID** | UC-03 |
| **Use case name** | Manage own profile |
| **Goal / Purpose** | A member updates their public profile so that others can see who they are and what interests them. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-06, FR-07, FR-08 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens their profile and selects "Edit profile". (2) The system shows an edit form (username and e-mail read-only). (3) The member changes display name, bio and interest tags and optionally a new avatar. (4) The system validates the input and the image, saves the changes and stores the avatar. (5) It shows the updated profile.
**Alternatives:** A1 (step 4) invalid avatar type/size → rejected with the limits; other changes kept; return to step 3.
**Exceptions:** E1 (step 4) media storage unavailable → the text changes are saved and the old avatar kept.
**Post-condition(s):** The profile shows the new display name, bio, interest tags and avatar.

#### 3.4.5 UC-04 — View User Profile

| Field | Description |
|---|---|
| **Use case ID** | UC-04 |
| **Use case name** | View a user profile |
| **Goal / Purpose** | A member learns about a user and their contributions, for example to decide whether to follow them. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-05, FR-16 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens a user's profile from a post, search result, recommendation or list. (2) The system shows the identity, bio, interest tags, follower/following counts and a Follow/Unfollow button. (3) It shows the user's posts (including approved-community posts), articles and issues newest first. (4) The member scrolls to the end of a list. (5) The next page loads without duplicates.
**Alternatives:** A1 open the follower/following list (paged). A2 own profile → "Edit profile" (UC-03) instead of Follow. A3 Follow/Unfollow (UC-08).
**Exceptions:** E1 (step 2) user deleted → "this user is no longer available".
**Post-condition(s):** The member has seen the user's details and content; nothing is changed.

#### 3.4.6 UC-05 — Delete Account

| Field | Description |
|---|---|
| **Use case ID** | UC-05 |
| **Use case name** | Delete account |
| **Goal / Purpose** | A member removes their account and the content they authored from the platform. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-10, FR-53, FR-86 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens account settings and selects "Delete account". (2) The system warns that the account and all authored content will be deleted and asks for confirmation. (3) The member confirms. (4) The system deletes the account and the member's posts, articles, issues and proposed solutions; comments and issue replies without replies are removed, and those with replies become `[deleted]` placeholders. (5) It revokes all sessions, removes the content from search and shows the sign-up page.
**Alternatives:** A1 (step 3) the member cancels → nothing is deleted.
**Exceptions:** E1 (step 4) service unavailable → error; the account is not deleted and can be retried.
**Post-condition(s):** Sign-in fails, none of the member's content is shown, and requested communities remain. If the member was a last community admin, the longest-standing member becomes admin, or the community is archived if none remain (FR-86).

#### 3.4.7 UC-06 — Create Post

| Field | Description |
|---|---|
| **Use case ID** | UC-06 |
| **Use case name** | Create post |
| **Goal / Purpose** | A member shares a short post with text, images or a video. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-11, FR-12, FR-21, FR-53, FR-68 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member writes text and/or attaches images or one video in the composer. (2) The system validates the attachments' type, size and number and uploads them. (3) The member selects "Publish". (4) The system stores the post and shows it newest-first in the member's and followers' home feeds and on the profile. (5) It makes the post searchable.
**Alternatives:** A1 AI help — the member requests an inference, draft or edit (UC-27/UC-28), reviews it (UC-29); accepted text enters the composer and a post made from it carries the "AI-assisted" label. A2 posting inside a community → UC-23.
**Exceptions:** E1 (step 2) invalid attachments (mixed media, disallowed type, oversized, too many) → rejected with the rules; text kept. E2 (step 3) empty or over-long post → not published. E3 (step 2) media storage unavailable → the member can still publish text alone.
**Post-condition(s):** The post exists, appears in the relevant home feeds and the profile, and is searchable within 5 s.

#### 3.4.8 UC-07 — Edit or Delete Own Post

| Field | Description |
|---|---|
| **Use case ID** | UC-07 |
| **Use case name** | Edit or delete own post |
| **Goal / Purpose** | A member corrects or removes a post they published. |
| **Actor(s)** | UT-02 — Member (post author) |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-08, FR-13, FR-14, FR-53 |

**Pre-condition(s):** The member is signed in and is the post's author.
**Main success flow:** (1) The member opens the post and selects "Edit". (2) The system shows the text editable. (3) The member changes the text and saves. (4) The system checks authorship, stores the text, marks the post edited and updates the index.
**Alternatives:** A1 AI edit (UC-28/UC-29) replaces the text in the field. A2 delete → the post, with attachments, likes and comments, is removed from feeds, profile and search. A3 cancel → unchanged.
**Exceptions:** E1 not the author → refused; nothing changes.
**Post-condition(s):** The post shows the new text with an "edited" marker, or no longer exists anywhere.

#### 3.4.9 UC-08 — Follow / Unfollow User

| Field | Description |
|---|---|
| **Use case ID** | UC-08 |
| **Use case name** | Follow or unfollow a user |
| **Goal / Purpose** | A member controls whose posts appear in their home feed. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-15 |

**Pre-condition(s):** The member is signed in and sees another user.
**Main success flow:** (1) The member selects "Follow". (2) The system creates the relation, updates both counts and shows "Unfollow". (3) The user's non-community posts now appear in the member's home feed.
**Alternatives:** A1 unfollow → the relation is removed, counts update and the posts stop appearing.
**Exceptions:** E1 self-follow or duplicate follow → rejected; nothing changes.
**Post-condition(s):** The follow relation, counts and home feed reflect the choice.

#### 3.4.10 UC-09 — Like and Comment on a Post

| Field | Description |
|---|---|
| **Use case ID** | UC-09 |
| **Use case name** | Like and comment on a post |
| **Goal / Purpose** | A member reacts to and discusses a post. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-08, FR-17, FR-18, FR-19, FR-20 |

**Pre-condition(s):** The member is signed in and can see the post.
**Main success flow:** (1) The member likes the post. (2) The system records the like and increases the count by one. (3) The member writes a comment and submits. (4) The system stores it and shows it in the thread.
**Alternatives:** A1 unlike → like removed, count −1. A2 reply to a comment → shown nested. A3 edit own comment → shown with an "edited" marker. A4 delete own comment → removed if it has no replies, else replaced by `[deleted]` with replies kept.
**Exceptions:** E1 empty comment → nothing saved. E2 another user's comment → edit/delete refused.
**Post-condition(s):** The like count and comment thread reflect the member's actions.

#### 3.4.11 UC-10 — Read Home Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-10 |
| **Use case name** | Read the home feed |
| **Goal / Purpose** | A member catches up with their own latest posts and those of the users they follow. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-12, FR-21 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens the home page. (2) The system shows their own and followed users' non-community posts, newest first. (3) The member scrolls to the end. (4) The next page loads without duplicates or gaps. (5) The member opens a post for its full thread (UC-09).
**Alternatives:** A1 empty feed → a welcome prompt to create a first post and follow people, with recommendations (UC-26).
**Exceptions:** E1 feed load fails → a Retry action; pagination retries without losing loaded posts.
**Post-condition(s):** The member has seen the current feed; nothing is changed.

#### 3.4.12 UC-11 — Publish Article

| Field | Description |
|---|---|
| **Use case ID** | UC-11 |
| **Use case name** | Publish article |
| **Goal / Purpose** | A member publishes a long technical article so that others can learn from it. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-22, FR-23, FR-53 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member writes a title and a Markdown body, with a live preview, and picks one topic and one or more tags. (2) The member publishes. (3) The system validates the fields and taxonomy references, sanitizes the body and stores the article. (4) It lists the article under its topic and tags and makes it searchable.
**Alternatives:** A1 the member keeps editing with the preview before publishing.
**Exceptions:** E1 missing title, body, topic or tag → rejected with a message. E2 an unknown topic or tag → rejected.
**Post-condition(s):** The article is published, listed and searchable within 5 s.

#### 3.4.13 UC-12 — Edit or Delete Own Article

| Field | Description |
|---|---|
| **Use case ID** | UC-12 |
| **Use case name** | Edit or delete own article |
| **Goal / Purpose** | An author keeps their article correct or withdraws it. |
| **Actor(s)** | UT-02 — Member (article author) |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-08, FR-23, FR-24, FR-25, FR-53 |

**Pre-condition(s):** The member is signed in and is the article's author.
**Main success flow:** (1) The author opens their article and selects "Edit". (2) The system shows the title, body, topic and tags editable with a preview. (3) The author changes them and saves. (4) The system checks authorship, sanitizes and stores the changes and updates the index.
**Alternatives:** A1 delete → the article is removed from lists, the profile and search.
**Exceptions:** E1 not the author → refused. E2 an unknown topic or tag → rejected.
**Post-condition(s):** The article shows the new content, or no longer exists anywhere.

#### 3.4.14 UC-13 — Browse and Read Articles

| Field | Description |
|---|---|
| **Use case ID** | UC-13 |
| **Use case name** | Browse and read articles |
| **Goal / Purpose** | A member finds and reads articles on a subject of interest. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-26, FR-27 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens the article list, newest first. (2) The member filters by a topic or tag. (3) The system shows the matching articles. (4) The member opens one. (5) The system shows it formatted with author, date, topic and tags.
**Alternatives:** A1 scroll to the end → the next page loads without duplicates.
**Exceptions:** E1 the article was deleted → "no longer available".
**Post-condition(s):** The member has read the selected article; nothing is changed.

#### 3.4.15 UC-14 — Manage Topics and Tags

| Field | Description |
|---|---|
| **Use case ID** | UC-14 |
| **Use case name** | Manage topics and tags |
| **Goal / Purpose** | An administrator keeps the shared taxonomy consistent so that content and interests can be organized and matched. |
| **Actor(s)** | UT-04 — Administrator |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-09, FR-28, FR-29 |

**Pre-condition(s):** A platform administrator is signed in.
**Main success flow:** (1) The administrator opens the taxonomy page. (2) They create or rename a topic or tag with a unique name. (3) The system stores it and makes it available in the editors and pickers. (4) They delete a topic or tag that nothing uses. (5) The system removes it.
**Alternatives:** A1 rename only.
**Exceptions:** E1 duplicate name → rejected. E2 deleting a topic or tag in use → refused with the number of items using it. E3 a non-administrator opens the page → access refused (403).
**Post-condition(s):** The taxonomy reflects the administrator's changes and stays consistent across the platform.

#### 3.4.16 UC-15 — Open Issue

| Field | Description |
|---|---|
| **Use case ID** | UC-15 |
| **Use case name** | Open issue |
| **Goal / Purpose** | A member asks the community for help with a technical AI problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-30, FR-53 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member writes a title and a Markdown description and picks one or more tags. (2) The member submits. (3) The system validates the fields, sanitizes the description and stores the issue with status *open*. (4) It lists the issue and makes it searchable.
**Alternatives:** A1 the member browses similar issues first (UC-16).
**Exceptions:** E1 missing title, description or tag → rejected.
**Post-condition(s):** An *open* issue exists, is listed and is searchable within 5 s.

#### 3.4.17 UC-16 — Browse and Filter Issues

| Field | Description |
|---|---|
| **Use case ID** | UC-16 |
| **Use case name** | Browse and filter issues |
| **Goal / Purpose** | A member finds issues they can help with, or that already have a solution. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-31, FR-40 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens the issue list, newest first. (2) The member filters by tag and by status (open/closed). (3) The system shows the matching issues. (4) The member opens one and sees its description, status, tags, threaded replies and solutions, with any accepted solution highlighted first.
**Alternatives:** A1 scroll to the end → the next page loads without duplicates.
**Exceptions:** E1 the issue was deleted → "no longer available".
**Post-condition(s):** The member has found and read the chosen issue; nothing is changed.

#### 3.4.18 UC-17 — Reply to an Issue / Propose a Solution

| Field | Description |
|---|---|
| **Use case ID** | UC-17 |
| **Use case name** | Reply to an issue or propose a solution |
| **Goal / Purpose** | A member helps another member solve a technical problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-32, FR-33, FR-53 |

**Pre-condition(s):** The member is signed in and the issue is *open*.
**Main success flow:** (1) The member writes a reply (Markdown). (2) The system sanitizes and stores it, shown threaded. (3) Alternatively the member submits a proposed solution. (4) The system stores it, listed separately from replies.
**Alternatives:** A1 reply to an existing reply → shown nested under it.
**Exceptions:** E1 the issue is closed → replies and solutions refused. E2 empty content → nothing saved.
**Post-condition(s):** The reply or proposed solution is visible under the issue and searchable.

#### 3.4.19 UC-18 — Edit or Delete Own Issue Content

| Field | Description |
|---|---|
| **Use case ID** | UC-18 |
| **Use case name** | Edit or delete own issue content |
| **Goal / Purpose** | An author corrects or withdraws their issue, issue reply or proposed solution. |
| **Actor(s)** | UT-02 — Member (author of the content) |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-08, FR-36, FR-37, FR-38, FR-39, FR-53 |

**Pre-condition(s):** The member is signed in and is the author; for edits the issue is *open*.
**Main success flow:** (1) The author opens their issue, reply or solution and edits it. (2) The system checks authorship and the open status, stores the change and marks it edited.
**Alternatives:** A1 delete an issue → it goes with all replies and solutions. A2 delete a reply → removed if childless, else `[deleted]` with replies kept. A3 delete a proposed solution → if it was accepted, the issue then has none.
**Exceptions:** E1 not the author → refused. E2 editing while the issue is closed → refused (deletion of own content is still allowed).
**Post-condition(s):** The content shows the edit, or no longer exists; the index is updated.

#### 3.4.20 UC-19 — Manage Issue Status

| Field | Description |
|---|---|
| **Use case ID** | UC-19 |
| **Use case name** | Manage issue status and accepted solution |
| **Goal / Purpose** | The issue author marks the answer that solved the problem and opens or closes the discussion. |
| **Actor(s)** | UT-02 — Member (issue author) |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-31, FR-34, FR-35 |

**Pre-condition(s):** The member is signed in and is the issue author.
**Main success flow:** (1) On an open issue the author accepts one proposed solution. (2) The system marks exactly one accepted and highlights it first. (3) The author closes the issue. (4) The system sets it *closed* (read-only). (5) The author later reopens it; the accepted solution stays accepted.
**Alternatives:** A1 accept another solution → replaces the previous one.
**Exceptions:** E1 a non-author tries to accept or close/reopen → refused.
**Post-condition(s):** The issue has at most one accepted solution and the status the author set.

#### 3.4.21 UC-20 — Request Community

| Field | Description |
|---|---|
| **Use case ID** | UC-20 |
| **Use case name** | Request a community |
| **Goal / Purpose** | A member asks for a new community for people with a shared interest, which they will run as its first community admin. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-41, FR-42, FR-43 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member submits a community name and description. (2) The system checks the name is unique among pending and approved communities and stores the request as *pending*. (3) The member sees it in their request list; after a platform administrator approves it (UC-21) the member becomes its first member and community admin.
**Alternatives:** A1 the member tracks status and, if rejected, reads the reason.
**Exceptions:** E1 name already used by a pending or approved community → rejected (a rejected community's name can be reused).
**Post-condition(s):** A *pending* request exists and is visible to its requester.

#### 3.4.22 UC-21 — Review Community Request

| Field | Description |
|---|---|
| **Use case ID** | UC-21 |
| **Use case name** | Review a community request |
| **Goal / Purpose** | An administrator decides whether a requested community becomes active. |
| **Actor(s)** | UT-04 — Administrator |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-09, FR-43, FR-44, FR-53 |

**Pre-condition(s):** A platform administrator is signed in.
**Main success flow:** (1) The administrator opens the pending requests, oldest first. (2) They approve one. (3) The system sets it *approved*, makes the community listed, searchable and joinable, and makes the requester its first member and community admin.
**Alternatives:** A1 reject with a required reason → set *rejected*; the requester can see the reason; never listed.
**Exceptions:** E1 the requester's account no longer exists → approval refused (409). E2 a non-administrator → access refused.
**Post-condition(s):** The request is *approved* (community active) or *rejected* with a recorded reason.

#### 3.4.23 UC-22 — Join / Leave Community

| Field | Description |
|---|---|
| **Use case ID** | UC-22 |
| **Use case name** | Join or leave a community |
| **Goal / Purpose** | A member becomes part of a community or leaves one. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-45, FR-46, FR-47, FR-86 |

**Pre-condition(s):** The member is signed in and the community is approved.
**Main success flow:** (1) The member opens the directory or a community page. (2) They join. (3) The system adds them with the *member* community role and increases the member count. (4) They may later leave, which removes the membership and keeps their earlier community posts.
**Alternatives:** A1 a non-member reads the community feed without posting.
**Exceptions:** E1 joining a pending, rejected or archived community → refused. E2 the last community admin tries to leave → refused until another admin is promoted (FR-86).
**Post-condition(s):** Membership and the member count reflect the choice; roles are unchanged except by promotion.

#### 3.4.24 UC-23 — Post in a Community and Read Its Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-23 |
| **Use case name** | Post in a community and read its feed |
| **Goal / Purpose** | A community member shares content with the community and follows its discussion. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-11, FR-46, FR-48, FR-53 |

**Pre-condition(s):** The member is signed in; to post they are a member of the approved community.
**Main success flow:** (1) The member opens the community page and reads its feed, newest first. (2) A member creates a post following the post rules (UC-06/FR-11). (3) The system stores it in the community feed and on the author's profile, and makes it searchable, but keeps it out of every home feed.
**Alternatives:** A1 a non-member reads the feed but cannot post.
**Exceptions:** E1 a non-member tries to post → refused. E2 the community is archived → no reads or writes.
**Post-condition(s):** The community post appears in the community feed, the profile and search, never in a home feed.

#### 3.4.25 UC-24 — Manage Community

| Field | Description |
|---|---|
| **Use case ID** | UC-24 |
| **Use case name** | Manage a community |
| **Goal / Purpose** | A community admin or an administrator keeps community details correct; an administrator archives communities that should close and deletes communities that should not exist. |
| **Actor(s)** | UT-04 — Administrator; UT-06 — Community Admin (own community only) |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-09, FR-49, FR-50, FR-53, FR-87 |

**Pre-condition(s):** A community admin of the community, or a platform administrator, is signed in.
**Main success flow:** (1) A community admin or administrator edits the community's name (unique among pending/approved) and description. (2) The system saves and shows the changes.
**Alternatives:** A1 an administrator archives the community → it and its posts leave the directory, search and feeds; joins and posts refused; data kept. A2 an administrator deletes the community and confirms → it, its memberships and its posts are removed with nothing kept.
**Exceptions:** E1 a member who is not a community admin of that community (including a platform administrator who is not one) tries to edit → refused. E2 a non-administrator tries to archive or delete → refused. E3 a duplicate name → rejected.
**Post-condition(s):** The community's details, or its archived/deleted state, reflect the action.

#### 3.4.26 UC-25 — Search Content

| Field | Description |
|---|---|
| **Use case ID** | UC-25 |
| **Use case name** | Search content |
| **Goal / Purpose** | A member finds posts, articles, issues, communities or users by keyword. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 (T-02 for the indexing infrastructure) |
| **Related functional requirement(s)** | FR-51, FR-52, FR-53 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member enters a keyword. (2) The system returns matching posts, articles, issues, approved communities and users, in relevance order then newest first, with terms highlighted. (3) The member filters by content type, and by tag for articles and issues.
**Alternatives:** A1 scroll to the end → the next page loads.
**Exceptions:** E1 no match → "no results". E2 deleted or archived content never appears.
**Post-condition(s):** The member has seen results consistent with current visibility rules; nothing is changed.

#### 3.4.27 UC-26 — View Recommendations

| Field | Description |
|---|---|
| **Use case ID** | UC-26 |
| **Use case name** | View recommendations |
| **Goal / Purpose** | A member discovers content and people that match their interests without searching. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 |
| **Related functional requirement(s)** | FR-54, FR-55, FR-56 |

**Pre-condition(s):** The member is signed in.
**Main success flow:** (1) The member opens the home page. (2) "Suggested for you" lists articles and issues (not their own) sharing a tag with their interest or interaction tags. (3) "Who to follow" lists users who share an interest tag or are followed by someone the member follows, excluding self and already-followed users.
**Alternatives:** A1 the member follows from the widget (UC-08); the user drops off the list.
**Exceptions:** E1 no item meets the rules → the lists fall back to the newest items and the most-followed users.
**Post-condition(s):** The member has seen recommendations; nothing is changed except any follow they made.

#### 3.4.28 UC-27 — Get AI Media Inference

| Field | Description |
|---|---|
| **Use case ID** | UC-27 |
| **Use case name** | Get AI inference for an image or video |
| **Goal / Purpose** | A member gets an AI description or caption idea for media they want to post. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-57, FR-60, FR-61, FR-62, FR-63, FR-67, FR-69 |

**Pre-condition(s):** The member is signed in and has attached an image or video in the composer.
**Main success flow:** (1) On the first AI request the member acknowledges the external-provider notice. (2) The member asks the AI to analyze the media. (3) The system accepts the request as *pending* and processes it in the background. (4) It sends the prompt and media to the external model API and stores the result as an AI-generated suggestion marked *completed*. (5) The member reviews it (UC-29).
**Alternatives:** A1 the member cancels a pending request → *cancelled*; a late result is discarded. A2 the completed suggestion waits in the list if the member navigated away.
**Exceptions:** E1 provider error, unavailability or timeout → *failed* with a message; the member can retry. E2 the notice is not acknowledged → nothing is sent.
**Post-condition(s):** A suggestion exists for review, or the request is *failed* or *cancelled*; no post is created.

#### 3.4.29 UC-28 — Get AI Draft or Edit

| Field | Description |
|---|---|
| **Use case ID** | UC-28 |
| **Use case name** | Get an AI-generated post draft or edit |
| **Goal / Purpose** | A member gets help writing a new post or improving existing text. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-58, FR-59, FR-60, FR-61, FR-62, FR-63, FR-67, FR-69 |

**Pre-condition(s):** The member is signed in and has acknowledged the AI notice.
**Main success flow:** (1) The member requests a draft from a prompt, or an edit of composer text or a post being edited, with an instruction. (2) The system accepts the request as *pending* and processes it in the background. (3) It stores the result as an AI-generated suggestion; an edit is shown as a diff against the original. (4) The member reviews it (UC-29). No post is created or changed by the request.
**Alternatives:** A1 cancel a pending request → *cancelled*. A2 the completed suggestion waits in the list after navigation.
**Exceptions:** E1 provider error or timeout → *failed* with retry.
**Post-condition(s):** A draft or edit suggestion exists for review; the original text and any post are unchanged.

#### 3.4.30 UC-29 — Review AI Suggestion

| Field | Description |
|---|---|
| **Use case ID** | UC-29 |
| **Use case name** | Review an AI suggestion |
| **Goal / Purpose** | A member decides what happens to an AI suggestion, so that AI output is never published without their approval. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-64, FR-65, FR-66, FR-67, FR-68 |

**Pre-condition(s):** The member has a completed, AI-generated suggestion.
**Main success flow:** (1) The member opens the suggestion. (2) The member accepts it. (3) The system loads the text into the composer (a draft fills it; an edit replaces the source text). (4) The member later publishes through the normal post flow (UC-06/UC-07), and the post shows the "AI-assisted" label. Nothing is published by the review itself.
**Alternatives:** A1 edit the suggestion inline, then confirm → the edited text is loaded. A2 reject → the suggestion is discarded and the composer is unchanged.
**Exceptions:** E1 none — opening or cancelling the inline editor sends no decision.
**Post-condition(s):** The suggestion is accepted, edited or rejected; any published post carries the AI-assisted label.

#### 3.4.31 UC-30 — Receive Notifications (optional)

| Field | Description |
|---|---|
| **Use case ID** | UC-30 |
| **Use case name** | Receive notifications |
| **Goal / Purpose** | A member learns about activity that concerns them, immediately or at the next visit. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-11 |
| **Related functional requirement(s)** | FR-70 – FR-82 |

**Pre-condition(s):** The member is signed in (for real-time delivery).
**Main success flow:** (1) Another user acts on the member's content or community (reply, solution proposed or accepted, community join or request decision). (2) The system creates one notification of the matching type and raises the unread counter. (3) It delivers the notification in real time to all of the member's open sessions. (4) The member opens the newest-first list, follows a link and marks items read.
**Alternatives:** A1 signed out → notifications wait and appear with the unread count at the next sign-in. A2 a lost connection reconnects and shows the notifications created meanwhile.
**Exceptions:** E1 an action on one's own content → no notification.
**Post-condition(s):** The member's notifications and unread counter reflect the activity and what they have read.

#### 3.4.32 UC-31 — Manage Community Members

| Field | Description |
|---|---|
| **Use case ID** | UC-31 |
| **Use case name** | Manage community members |
| **Goal / Purpose** | A community admin keeps the community's members and posts in order and shares the admin role, so that the community always has an admin. |
| **Actor(s)** | UT-06 — Community Admin |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-08, FR-83, FR-84, FR-85, FR-86, FR-53 |

**Pre-condition(s):** The member is a community admin of the community.
**Main success flow:** (1) The community admin opens the member list, which shows each member's community role. (2) They promote a member to community admin or demote a community admin to member. (3) They remove an ordinary member, who may rejoin later. (4) They delete any post in the community, together with its comments.
**Alternatives:** A1 a community admin demotes themselves while another admin remains.
**Exceptions:** E1 a member who is not a community admin of that community (including a platform administrator) → every action refused (403). E2 removing a community admin before demotion → refused (409). E3 leaving, demoting or removing the last community admin → refused (409); if the last admin's account is deleted, the earliest-joined member becomes admin, or the community is archived if none remain.
**Post-condition(s):** The community's roles, membership and posts reflect the admin's actions, and at least one community admin always remains.

---

## 4. User Interface Model

The nine WBS-3.1 wireframe boards cover the core journey. Eight are screens (01–08); board 09 is the journey flow, shown as Level 0 context in Section 5. Each screen maps to its use cases, functional requirements and Project Plan component; the full empty/loading/error behaviour is in the [wireframe pack](design/wireframes.md). Mock-ups are the checked-in boards under `design/wireframes/`.

| Screen | Name | Use case(s) | FR(s) | Plan component |
|---|---|---|---|---|
| UI-01 | Sign up | UC-01 | FR-01 | WBS-4.1 account UI |
| UI-02 | Log in | UC-02 | FR-02, FR-03 | WBS-4.1 account UI |
| UI-03 | Own profile | UC-03, UC-05, UC-07 | FR-05, FR-07, FR-10, FR-14 | WBS-4.4 profile UI |
| UI-04 | Other user's profile | UC-04, UC-08 | FR-05, FR-15, FR-16 | WBS-4.4 profile UI |
| UI-05 | Edit profile | UC-03 | FR-06, FR-07 | WBS-4.4 profile UI |
| UI-06 | Home feed | UC-10, UC-08, UC-09 | FR-17, FR-18, FR-21 | WBS-5.5 feed UI |
| UI-07 | Post composer | UC-06, UC-27, UC-28, UC-29 | FR-11, FR-57–FR-68 | WBS-5.5 / WBS-10.4 |
| UI-08 | Post detail with comments | UC-09, UC-07 | FR-12, FR-17, FR-18, FR-19, FR-20 | WBS-5.5 feed UI |

User stories for these screens are in Section 3.2; their detailed flows are the use cases in Section 3.4.

### 4.1 UI-01 — Sign up

![Sign up wireframe](design/wireframes/01-sign-up.png)

A guest submits display name, username, e-mail and a password; field and duplicate errors appear beside the offending field, and success starts the session and opens the home feed.

### 4.2 UI-02 — Log in

![Log in wireframe](design/wireframes/02-log-in.png)

A guest signs in with identifier and password; a generic error hides which field was wrong, a rate-limited attempt shows a retry message, and success opens the home feed.

### 4.3 UI-03 — Own profile

![Own profile wireframe](design/wireframes/03-own-profile.png)

Shows the member's identity, bio, interest tags, counts and own posts with Edit/Delete; from here they open Edit profile (UI-05), log out, and delete the account (UC-05, re-authenticating with the password).

### 4.4 UI-04 — Other user's profile

![Other profile wireframe](design/wireframes/04-other-profile.png)

The public view of another member with a Follow/Following toggle; a failed follow rolls back the label and count, and a missing user shows "profile unavailable".

### 4.5 UI-05 — Edit profile

![Edit profile wireframe](design/wireframes/05-edit-profile.png)

The member edits display name, bio and interest tags and uploads an avatar; an invalid avatar keeps the previous one, and leaving a dirty form prompts to discard or keep editing.

### 4.6 UI-06 — Home feed

![Home feed wireframe](design/wireframes/06-home-feed.png)

The signed-in landing screen: navigation, a composer entry and newest-first posts from the member and those they follow, with Like, Comments and View post; an empty feed invites a first post, and Load more pages without losing cards.

### 4.7 UI-07 — Post composer

![Post composer wireframe](design/wireframes/07-post-composer.png)

The member writes text and optionally attaches images or one video; an explicit AI suggestions entry runs the accept/edit/reject review here, which never publishes on its own, and Publish is disabled until the post is valid.

### 4.8 UI-08 — Post detail with comments

![Post detail wireframe](design/wireframes/08-post-detail.png)

Shows one post with its media, Like and a threaded comment list with a reply field; the author sees Edit/Delete, and a missing post offers Back to feed.

---

## 5. Flow Diagrams

### 5.1 General Data Model

The schema is owned per module in one PostgreSQL database. The diagram shows the entities and their relationships; the full column, key and constraint detail is in the [ERD](design/ERD.md), the reference for the SQLAlchemy models.

```mermaid
erDiagram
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
    users ||--o{ comments : writes
    comments |o--o{ comments : "replies to"
    topics |o--o{ articles : categorizes
    users ||--o{ articles : writes
    articles ||--o{ article_tags : has
    tags ||--o{ article_tags : labels
    users ||--o{ issues : opens
    issues ||--o{ issue_tags : has
    tags ||--o{ issue_tags : labels
    issues ||--o{ issue_replies : has
    users ||--o{ issue_replies : writes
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

**Key points.** `users` carries the `role` (`member` or `admin`); there is no owner role. A `community` row *is* the request, moving through `pending -> approved -> rejected/archived`. `media` is uploaded (owner set, `post_id` null) then attached to one post. `comments` and `issue_replies` self-reference for threads and become `[deleted]` placeholders. `ai_requests` is also the cost log; an `ai_suggestion` links to a `post` only once published. Keys are UUIDs; cross-module foreign keys keep data consistent without granting cross-module reads.

### 5.2 Important Data Considerations

| Interface / exchange | Format or mechanism | Reason | Validation / constraints |
|---|---|---|---|
| Client ↔ REST API | JSON over HTTPS, OpenAPI-typed | Standard, strongly typed contracts | Pydantic `extra="forbid"`; 422 on unknown fields |
| Media upload | `multipart/form-data` to `POST /media` | Streams binary without base64 bloat | Type from magic bytes; per-kind size cap |
| Media delivery | Short-lived presigned **GET** URLs (MinIO) | Keeps object keys and paths private | Time-limited; signed for the public host |
| Real-time notifications | WebSocket (`/notifications/ws`), JSON frames | Server push, low latency | Token in the first frame; origin check |
| List pagination | Opaque cursor pages (page numbers for search and admin) | Stable ordering, no offset drift | `limit` 1–50; cursor binds the order key |
| AI provider calls | JSON over HTTPS to the external model API | One provider-agnostic client | Timeout; bounded retries; cost logged |

### 5.3 Data Flow Diagrams

Mermaid has no DFD notation, so these flowcharts use a convention: **rectangles** are external entities, **stadium shapes** are numbered processes, **cylinders** are data stores, and arrow labels are the data that flows.

#### 5.3.1 Level 0 — Context

```mermaid
flowchart LR
    Guest[Guest]
    Member[Member]
    Admin[Administrator]
    API[External Model API]

    System([AI Connect])

    Guest -->|registration and sign-in credentials| System
    System -->|session tokens and pages| Guest
    Member -->|posts, media, articles, issues, communities, AI requests| System
    System -->|feeds, profiles, suggestions, notifications| Member
    Admin -->|community reviews and taxonomy changes| System
    System -->|review queue and results| Admin
    System -->|prompt and media| API
    API -->|generated suggestion and token usage| System
```

#### 5.3.2 Level 1 — Main processes and stores

```mermaid
flowchart TB
    User[Member or Guest]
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
    end

    D1[(D1 PostgreSQL)]
    D2[(D2 Redis sessions and rate limits)]
    D3[(D3 MinIO object store)]
    D4[(D4 Search index)]

    User -->|credentials| P1
    P1 -->|tokens| User
    P1 <-->|sessions and counters| D2
    P1 <-->|users| D1

    User -->|posts, media, likes, comments| P2
    P2 <-->|posts, comments, media rows| D1
    P2 <-->|media objects| D3

    User -->|articles and tags| P3
    Admin -->|taxonomy and reviews| P3
    User -->|issues| P4
    User -->|community actions| P5
    Admin -->|community reviews| P5
    P3 <--> D1
    P4 <--> D1
    P5 <--> D1

    User -->|query| P6
    P2 -->|content events| D4
    P3 -->|content events| D4
    P6 <-->|index| D4

    User -->|feed request| P7
    P7 <--> D1

    User -->|AI request| P8
    P8 <-->|requests, suggestions, cost log| D1
    P8 -->|prompt and media| API
    API -->|suggestion| P8

    P2 -->|events| P9
    P4 -->|events| P9
    P5 -->|events| P9
    P9 <-->|notifications| D1
    P9 -->|push| User
```

#### 5.3.3 Level 2 — AI Assistance (P8)

```mermaid
flowchart TB
    Member[Member]
    API[External Model API]
    D1[(D1 PostgreSQL)]

    subgraph P8[P8 AI Assistance]
        P81([8.1 Admit and store request])
        P82([8.2 Run provider client])
        P83([8.3 Record cost and usage])
        P84([8.4 Store and decide suggestion])
    end

    Member -->|kind, prompt, media ids| P81
    P81 -->|ai_requests status pending| D1
    P81 -->|201 pending| Member
    P81 -->|pending request| P82
    P82 -->|prompt and media| API
    API -->|result or error| P82
    P82 -->|provider, tokens, cost, latency| P83
    P83 -->|cost log on ai_requests| D1
    P82 -->|suggestion or failed status| P84
    P84 -->|ai_suggestions and request status| D1
    P84 -->|suggestion to review| Member
    Member -->|accept, edit or reject| P84
```

**Notes.** Admission (8.1) stores the request and returns `201 pending` without waiting. The worker (8.2) runs the provider client (mock or real) with timeout, bounded retries and a throttle; 8.3 logs the outcome onto `ai_requests`. Nothing is published automatically — 8.4 records the member's accept/edit/reject decision, and a post is created later through Posts and Feed (P2) with the suggestion id.
