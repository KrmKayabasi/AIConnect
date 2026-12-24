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
| **Document version** | 1.1 |
| **Revision note** | Version 1.1 (2026-11-16, issue #29) reverses the "equal rights, no owner" decision of PR #26: communities now have their own community admins. It adds UT-06, FR-83 – FR-86, US-36 and UC-31, adds community deletion by platform administrators (FR-87), and changes FR-08, FR-09, FR-43, FR-47 and FR-49. It also changes NFR-04 and the use case flows of UC-11, UC-12, UC-15, UC-17 and UC-18: user text is stored as entered and rendered safely instead of being sanitized before storage. |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [System Requirements](#2-system-requirements)
   - [2.1 Functional Requirements](#21-functional-requirements)
   - [2.2 Non-functional Requirements](#22-non-functional-requirements)
   - [2.3 Technical Constraints](#23-technical-constraints)
3. [Use Cases](#3-use-cases)
   - [3.1 User Types](#31-user-types)
   - [3.2 User Scenarios](#32-user-scenarios)
   - [3.3 Use Case Diagrams](#33-use-case-diagrams)
   - [3.4 Use Cases](#34-use-cases)

---

## 1. Introduction

### 1.1 Project Overview

AI Connect is a browser-based social media platform for people interested in artificial intelligence: students, researchers, developers and hobbyists. On the platform, members can:

- share short posts with images or a video,
- publish longer technical articles organized by topics and tags,
- open *issues* to discuss concrete AI problems and collect proposed solutions,
- request and join *communities* built around shared interests.

Platform administrators review community requests and maintain the shared list of topics and tags. Each approved community is run by its own community admins. Keyword search and rule-based recommendations help members find content and people. An AI assistant uses external model APIs to analyze uploaded images and videos and to suggest post drafts or edits. A suggestion is published only after the member reviews and accepts it. Real-time notifications are an optional feature.

**Out of scope** (from the Project Charter):

- Direct messaging
- Stories and live broadcasting
- Native mobile or desktop applications
- Monetization and payments
- Model development and training (only external model APIs are used)
- Advanced media editing
- Autonomous AI publishing (AI never publishes without the member's approval)
- Moderation of user content by platform administrators (community admins moderate only inside their own community)

### 1.2 Purpose of This Document

This document specifies what the AI Connect system must do (functional requirements), the quality conditions it must meet (non-functional requirements) and the technical constraints it is built under. The requirements are derived from the Project Charter (v1.1), the Project Plan (v1.1) and the agreed ERD. This document is activity WBS-1.2 of task T-01 and belongs to deliverable D-01.

The document has three goals:

- to give the customer and the team a shared, verifiable description of the system before analysis and design begin,
- to make every planned task traceable to requirements, user stories and use cases,
- to provide the acceptance conditions from which the Test Specification (WBS-1.5) will derive its test cases.

### 1.3 Document Structure

- **Section 2.1** lists the functional requirements (`FR-##`), grouped by module and linked to Project Plan tasks (`T-##`) and deliverables (`D-##`).
- **Section 2.2** lists the non-functional requirements (`NFR-##`).
- **Section 2.3** lists the technical constraints (`TC-##`): the technologies and process rules the system is built under.
- **Section 3.1** defines the user types (`UT-##`) and their access rights.
- **Section 3.2** introduces personas (`P-##`), narrative scenarios (`SC-##`) and user stories (`US-##`) for each WBS activity (`WBS-#.#`).
- **Section 3.3** contains the whole-system use case diagram and one diagram per module.
- **Section 3.4** contains the coverage matrix and a detailed specification of every use case (`UC-##`).

### 1.4 Definitions and Abbreviations

| Term | Meaning |
|---|---|
| Post | A short piece of member content: text and up to four attachments (images and at most one video). It appears either on the platform or inside a community. |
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
| Home feed (*Following*) | A newest-first list of the member's own posts, the posts of the users they follow and the posts of the communities they joined. A community post shows only to that community's members. |
| Latest feed | A newest-first list of every member's posts, including community posts. Visitors who are not signed in can read it too. |
| Access token / refresh token | Credentials issued at sign-in. A short-lived access token authorizes requests. A longer-lived refresh token obtains new access tokens. |
| Presigned URL | A time-limited link through which stored media is served (see TC-06). |
| Cursor pagination | Loading a list page by page using a pointer to the last item seen, so that new items do not cause duplicates or gaps (see TC-05). |
| Mock provider | A stand-in for the external model API that returns fixed answers, used in tests and as a demo fallback. |
| Demo setup | The full system running on a single team laptop with 16 GB RAM, with demo seed data (see the notes in Section 2.2). |
| Moderation | Removing or editing other users' content because it breaks platform rules. Platform administrators do not moderate. Community admins moderate only inside their own community, by deleting posts and removing members (FR-84, FR-85). Nobody edits another user's content. |
| Safe rendering | Showing user text so that it can never run as code: plain text is rendered as text, and Markdown is rendered without raw HTML and with only http, https and mailto links (NFR-04). |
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
| FR-11 | T-05 | D-06, D-14 | The system shall create a post when a member submits text up to the maximum post length, or attachments, or both. Attachments are up to the allowed number of files, of which at most one is a video, in any order and within the allowed types and sizes. At least text or one attachment is required. | Must | Posts with text only, images only, a video only, images and a video together, or text plus attachments are created. A post with neither, with more than one video, with invalid or too many files, or with text over the limit, is rejected with a message. |
| FR-12 | T-05 | D-06, D-14 | The system shall display a single post with its author, creation time, attachments, like count, AI-assisted label (if any) and comment thread. | Must | The post page shows every listed field for a seeded post. |
| FR-13 | T-05 | D-06, D-14 | The system shall let the author edit the text of their own post and mark the post as edited. | Must | The new text is shown with an "edited" marker. |
| FR-14 | T-05 | D-06, D-14 | The system shall delete a post together with its attachments, likes and comments when its author deletes it. | Must | The deleted post is no longer returned by the post, feed, profile or search operations. |
| FR-15 | T-05 | D-06, D-14 | The system shall let a member follow and unfollow another user. A member cannot follow themselves or follow the same user twice. | Must | Follow relations and counts are correct. Self-follow and duplicate follow are rejected. |
| FR-16 | T-05 | D-06, D-14 | The system shall show a user's follower and following lists, paginated. | Should | The lists match the follow relations in the seeded data. |
| FR-17 | T-05 | D-06, D-14 | The system shall let a member like and unlike a post, with at most one like per member per post. | Must | Each like or unlike changes the count by exactly one. A repeated like has no effect. |
| FR-18 | T-05 | D-06, D-14 | The system shall let a member add a comment to a post or reply to an existing comment, forming a threaded (nested) comment list. | Must | Comments and replies appear under their parent in chronological order. |
| FR-19 | T-05 | D-06, D-14 | The system shall let the author edit the text of their own comment. | Must | The new text is shown with an "edited" marker. |
| FR-20 | T-05 | D-06, D-14 | The system shall remove a comment when its author deletes it and it has no replies. If it has replies, the system shall replace it with a permanent `[deleted]` placeholder and keep the replies. | Must | Deleting a comment without replies removes it. Deleting a comment with replies leaves `[deleted]` with all replies still shown. |
| FR-21 | T-05 | D-06, D-14 | The system shall show each member a home feed (*Following*) of their own posts, the posts of the users they follow and the posts of the communities they joined, newest first and paginated without duplicates or gaps. A followed user's post in a community the member has not joined is left out. | Must | The feed contains exactly the member's own and followed users' non-community posts and all posts of the member's approved communities, strictly newest first, with no duplicates or gaps across pages. |
| FR-88 | T-05 | D-06, D-14 | The system shall show an Latest feed of all members' posts, including the posts of approved communities, newest first and paginated without duplicates or gaps, to members and to visitors who are not signed in. | Should | A visitor and a member both see the newest posts of everyone, including community posts. Posts of archived communities never appear. Liking or commenting still needs a signed-in member. |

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
| FR-30 | T-07 | D-08, D-14 | The system shall open a new issue with status *open* when a member submits a title, a Markdown description, which can contain uploaded images, and one or more tags from the taxonomy. | Must | The issue is created as *open* with the given tags, and its images are shown in the description. Missing fields are rejected. |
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
| FR-48 | T-08 | D-09, D-14 | The system shall let only community members create posts inside a community, following the post rules of FR-11. Community posts appear in the community feed, on the author's profile, in search, in the Latest feed (FR-88) and in the home feed of the community's members (FR-21). | Must | A member's community post is created and shown in the community feed and in the members' home feeds. A non-member is refused. The post never appears in the home feed of someone who has not joined the community. |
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

- **Non-functional tasks.** T-01 (Documentation), T-02 (Infrastructure), T-03 (UI & Data Design), T-12 (Testing) and T-13 (Release) add no user-visible behavior. They are covered by Sections 2.2 and 2.3 and by deliverables D-01 – D-04, D-15 and D-16. T-02 also supports FR-53 through the event and indexing infrastructure in D-02.
- **Authentication.** Every requirement except FR-01, FR-02 and FR-03 requires a signed-in user. Guests can only register and sign in.
- **Platform administrator accounts** are created by seeding, not through registration. Platform administrators have all member rights plus FR-09. They have no community-admin rights in a community unless they are a community admin of it, and they cannot edit or delete other users' content or accounts (moderation by platform administrators is out of scope).
- **Community admins** act only inside their own community (FR-49, FR-83 – FR-86). A member becomes a community admin only on approval of their own request (FR-43) or by promotion (FR-83).
- **Shared taxonomy.** Articles (FR-22), issues (FR-30) and interest tags (FR-06) use the taxonomy maintained under FR-28 and FR-29, owned by the Article module (D-07).
- **Markdown** is allowed in article bodies, issue descriptions, issue replies and proposed solutions. All other user text (posts, comments, bios, community descriptions) is plain text. All user text is stored as entered and rendered safely (NFR-04).
- **Closed issues** are read-only: no new replies or solutions (FR-32, FR-33) and no edits (FR-36). Deleting one's own content is still allowed (FR-37 – FR-39).
- **Deletion cascades.** Deleting content (FR-10, FR-14, FR-85, FR-87, FR-20, FR-25, FR-37 – FR-39) or archiving a community (FR-50) also removes it from feeds, profiles, recommendations and the search index (FR-53).
- **Values left to the Design Specification (WBS-1.4).** This document requires these limits to exist and be enforced; their values are set there:
  - password policy;
  - access and refresh token lifetimes;
  - rate-limit values for sign-in and AI requests;
  - allowed upload types and sizes;
  - maximum number of images per post;
  - maximum post length;
  - AI suggestion retention period.
- **AI suggestions** become content only through the normal post flow (FR-11, FR-13) after the member accepts or edits them (FR-64, FR-65).

### 2.2 Non-functional Requirements

| Requirement ID | Quality attribute | Non-functional requirement (natural language) | Applies to | Verification / measurement |
|---|---|---|---|---|
| NFR-01 | Security | The system shall store passwords only as salted hashes produced by an adaptive one-way hashing algorithm (TC-04). | FR-01, FR-02 | Code review and a database inspection test: no plaintext or reversible passwords. |
| NFR-02 | Security | The system shall give access tokens a fixed lifetime shorter than that of refresh tokens, and shall reject revoked or expired tokens. | FR-02 – FR-04, FR-10 | Tests with expired and revoked tokens are rejected. The lifetimes match the values set in the Design Specification. |
| NFR-03 | Security | The system shall check authorization on the server for every create, edit, delete and administrator operation. | FR-08, FR-09, FR-83 – FR-87, every write operation | Authorization tests for every write operation (WBS-4.2, WBS-12.3). |
| NFR-04 | Security | The system shall store user-supplied text as entered, after normalization (line endings, control characters, length), and shall render it safely: plain text is always rendered as text, never as HTML, and Markdown is rendered with raw HTML disabled, keeping only http, https and mailto link and image targets. | FR-06, FR-11, FR-18, FR-19, FR-22, FR-24, FR-30, FR-32, FR-33, FR-36, FR-41, FR-49, FR-83 – FR-86 | Every payload of `tests/security/xss_payloads.txt` is shown as literal text or dropped, and none executes or adds an element, attribute or link outside the allow-list (WBS-12.3). |
| NFR-05 | Security | The system shall accept uploads only within the allowed types and sizes and serve stored media only through time-limited links. | FR-07, FR-11, FR-57 | Upload-abuse tests (wrong type, oversized, renamed files) are rejected. An expired media link no longer works. |
| NFR-06 | Security | The system shall keep secrets (API keys, database credentials, signing keys) out of the source repository and read them from environment configuration. | Whole system | A secret scan of the repository finds no secrets. |
| NFR-07 | Security | The system shall limit the rate of sign-in attempts and AI requests per user, and refuse requests over the limit with a "try again later" message. | FR-02, FR-57 – FR-59 | A test exceeding the limit is refused (429) and succeeds again after the limit window. |
| NFR-08 | Security | The system shall have no open high-severity findings in the baseline security scan or the dependency audit at release. | Whole system | Baseline scan (WBS-12.3) and dependency audit in CI. |
| NFR-09 | Performance | With 100 concurrent simulated users on the demo setup, the system shall answer feed, read and non-media write operations with p95 ≤ 300 ms. | FR-01 – FR-50, FR-54 – FR-56 and FR-83 – FR-88, except media uploads and search | Load test (WBS-12.3). |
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

**SC-01 — Joining AI Connect**  
**Persona:** P-05 — Deniz Arslan  
**Related requirements:** FR-01 – FR-07, FR-10, FR-56

Deniz opens AI Connect for the first time and wants an account to follow AI discussions. Deniz fills in the sign-up form, but the chosen username is already taken. The system highlights the field and asks for another one. After changing it, Deniz is registered with the username as display name, and signs in.

On the profile page, Deniz changes the display name, adds a short bio, picks the interest tags "object detection" and "robotics" from the tag list, and uploads a photo as the avatar. Because Deniz has no interactions yet, the home page suggests the newest articles and issues and the most-followed users. In the account settings Deniz also sees that the account and all of its content can be deleted at any time after a confirmation step. At the end of the session Deniz signs out on the shared library computer; Deniz's phone stays signed in.

**SC-02 — Sharing a result with followers**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-08, FR-11 – FR-21

Elif has just trained a model and wants to share a chart of the results. Elif writes a short description, attaches the chart image and publishes the post. It appears at the top of Elif's own home feed and in followers' feeds. In the "Who to follow" widget Elif notices a researcher who shares the "object detection" tag. Elif opens the researcher's profile, sees their posts and follows them. From now on, the researcher's posts appear in Elif's home feed.

Elif likes one of the researcher's posts and comments on it. The researcher replies under Elif's comment. Later Elif deletes the comment; because it has a reply, a `[deleted]` placeholder stays and the reply is still visible. Elif then fixes a typo in the original post, which is now marked as edited. Scrolling further, older posts load page by page.

**SC-03 — Writing a tutorial article**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-22 – FR-27

Elif wants to write a longer tutorial on fine-tuning small vision models. Elif opens the article editor, writes the text in Markdown with code blocks and checks the live preview next to it. Elif selects the topic "Computer Vision" and the tags "fine-tuning" and "pytorch", and publishes. Other members filtering the article list by the "fine-tuning" tag see the article and open it in its formatted form. A week later Elif adds a new section to the article.

**SC-04 — Getting help with a deployment problem**  
**Persona:** P-02 — Burak Demir  
**Related requirements:** FR-30 – FR-40

Burak's language model crashes with an out-of-memory error on a small GPU. Burak first filters the issue list by the "deployment" tag and the *open* status, but finds nothing similar. Burak opens an issue describing the error and tags it "llm" and "deployment". A member asks which GPU it is, so Burak edits the description to add the model. Two members propose solutions, and another member replies to one of the replies. Burak tries both solutions; the second one (quantizing the model) works. Burak accepts it, and the issue shows it highlighted at the top, then closes the issue.

A month later the problem returns with a newer model. Burak reopens the issue; the accepted solution is still marked while new solutions are collected.

**SC-05 — Starting a paper-reading community**  
**Persona:** P-03 — Selin Aydın  
**Related requirements:** FR-41 – FR-49, FR-83 – FR-86

Selin wants one place for the reading club's discussions. Selin requests a community called "Weekly Paper Club" with a short description. The request appears in Selin's request list as *pending*. The next day it is *approved*, and Selin is its first member and its first community admin. Students find the community in the directory, read its feed and join it as ordinary members.

Every week Selin posts the paper to read inside the community. Members discuss it there. The posts appear in the community feed, on Selin's profile, in the members' home feeds and in Latest. Selin adds the meeting time to the community description.

Before the exam period Selin tries to step down as admin, but the system refuses: Selin is the community's only community admin. Selin opens the member list and promotes Can, a student who helps run the sessions, to community admin. Now the club does not depend on one person. Later a member keeps posting advertisements that have nothing to do with AI. Can deletes one of the posts, and its comments disappear with it. Selin removes that member from the community; the member could join again later.

**SC-06 — Finding content and people**  
**Persona:** P-02 — Burak Demir  
**Related requirements:** FR-51 – FR-56

Burak wants to learn more about model quantization. Burak types "quantization" into the search bar. The results include posts, articles, issues and a user, ordered by relevance with the keyword highlighted, and Burak's own issue from SC-04 is among them. Burak filters the results to articles with the tag "llm" and opens one.

On the home page, "Suggested for you" shows articles and issues sharing the "llm" and "deployment" tags. These come from Burak's interest tags and from the issues Burak opened and replied to in the last 30 days. "Who to follow" suggests a user who shares the "llm" interest tag and a user followed by someone Burak already follows.

**SC-07 — Writing a post with AI help**  
**Persona:** P-01 — Elif Yılmaz  
**Related requirements:** FR-57 – FR-69

Elif uploads a photo of a robot demo in the composer and asks the AI assistant to describe it. Because it is Elif's first AI request, the system explains that the prompt and photo are sent to an external AI provider. Elif acknowledges this. The composer shows the request as *pending*, and Elif keeps writing other notes in the composer while it runs.

A few seconds later a suggestion appears, labeled as AI-generated. Elif opens it in the inline editor, changes one sentence and confirms, and the text is placed in the composer. Elif then asks the assistant to make the text shorter and sees the changes as a diff. Elif rejects that suggestion because it lost an important detail, so the composer text stays as it was. Elif publishes the post, which shows an "AI-assisted" label.

Later Elif starts another request, closes the page and comes back an hour later. The completed suggestion is waiting in the composer's suggestion list. One further request fails because the provider is unavailable; the composer shows a message and Elif simply retries later.

**SC-08 — Curating the platform**  
**Persona:** P-04 — Emre Koç  
**Related requirements:** FR-08, FR-09, FR-28, FR-29, FR-43, FR-44, FR-49, FR-50, FR-83 – FR-85, FR-87

Emre opens the list of pending community requests. Emre approves "Weekly Paper Club", and its requester Selin becomes its first community admin. Emre rejects a second request, "Paper Club Weekly", with the reason "duplicate of Weekly Paper Club", and the requester can see the reason. Emre then corrects a typo in the name of another community, and archives a community that its members asked to close. A test community approved by mistake has no real content, so Emre deletes it; its posts and memberships are removed with it.

In the taxonomy page, Emre creates the tag "diffusion-models" and renames the topic "NLP" to "Natural Language Processing". When Emre tries to delete the tag "pytorch", the system refuses because 42 articles and issues use it. Emre cannot edit or delete any member's post: content belongs to its authors. Emre is not a community admin of "Weekly Paper Club", so Emre cannot promote or remove its members or delete its posts either; only its community admins can. When an ordinary member tries to open the taxonomy page, access is refused.

**SC-09 — Staying up to date (optional feature)**  
**Persona:** P-03 — Selin Aydın  
**Related requirements:** FR-70 – FR-82

While Selin is reading an article, the notification counter shows two new items: a reply to Selin's comment, and a new member who joined "Weekly Paper Club". The notifications appear on both Selin's laptop and phone. Selin opens the newest-first notification list, follows the links and marks the notifications as read. Replying to one of Selin's own comments creates no notification.

Over the weekend Selin does not sign in. On Monday the solutions Selin proposed on two issues have been accepted, and both notifications are waiting with the correct unread count. During the day Selin's Wi-Fi drops briefly; after the connection returns, the notification created in between appears. Selin marks all notifications as read and the counter resets.

#### 3.2.3 User Stories Linked to the Project Plan

Acceptance criteria use the Gherkin format `Given [context] / When [action] / Then [observable outcome]`, with at least two criteria per story.

| User story ID | Task ID | WBS activity ID | Scenario ID | Priority | User story | Acceptance criteria | Related requirement ID(s) |
|---|---|---|---|---|---|---|---|
| US-01 | T-04 | WBS-4.1 | SC-01 | Must | As a guest, I want to register with a username, e-mail and password so that I can take part in the community. | 1. **Given** I am on the sign-up page, **when** I submit a unique username and e-mail and a valid password, **then** my account is created and my display name equals my username.<br>2. **Given** the username or e-mail is already used, **when** I submit the form, **then** that field is marked with an error and no account is created. | FR-01 |
| US-02 | T-04 | WBS-4.1 | SC-01 | Must | As a registered user, I want to sign in and sign out so that only I can use my account. | 1. **Given** I have an account, **when** I sign in with the correct credentials, **then** my home feed opens.<br>2. **Given** I enter a wrong password, **when** I submit, **then** I see a generic error that does not say which field was wrong.<br>3. **Given** I am signed in on two devices, **when** I sign out on one, **then** that session no longer works and the other one does. | FR-02 – FR-04 |
| US-03 | T-04 | WBS-4.2 | SC-02 | Must | As a member, I want only myself to be able to change or delete my content so that nobody can alter what I wrote. | 1. **Given** another member's post, **when** I try to edit or delete it, **then** the request is refused and the post is unchanged.<br>2. **Given** I am an administrator, **when** I try to delete a member's article, **then** the request is refused.<br>3. **Given** I am a community admin, **when** I delete another member's post in my community, **then** it is deleted, and **when** I try to edit it, **then** the request is refused. | FR-08, FR-85 |
| US-04 | T-04 | WBS-4.2 | SC-08 | Must | As an administrator, I want community review, archiving and taxonomy management to be available only to platform administrators so that members cannot change the platform's structure. | 1. **Given** I am a member, **when** I try to approve a community request or rename a tag, **then** the request is refused.<br>2. **Given** I am an administrator, **when** I perform the same actions, **then** they succeed.<br>3. **Given** I am an administrator but not a community admin of a community, **when** I try to remove one of its members, **then** the request is refused. | FR-09 |
| US-05 | T-04 | WBS-4.3 | SC-01 | Must | As a member, I want to edit my profile and upload an avatar so that others know who I am and what I am interested in. | 1. **Given** I am on my profile, **when** I change my display name, bio and interest tags and save, **then** the profile shows the new values.<br>2. **Given** I upload a file of a disallowed type or size as avatar, **when** I save, **then** it is rejected with the limits stated and my old avatar stays.<br>3. **Given** I try to change my username or e-mail, **when** I save, **then** the change is refused. | FR-06, FR-07 |
| US-06 | T-04 | WBS-4.3 | SC-02 | Must | As a member, I want to view a user's profile with their posts, articles and issues so that I can decide whether to follow them. | 1. **Given** a user with posts, articles and issues, **when** I open their profile, **then** I see their details and each list newest first.<br>2. **Given** the user has more items than fit on one page, **when** I scroll to the end, **then** the next page loads without duplicates.<br>3. **Given** a user has more followers than fit on one page, **when** I open their follower or following list, **then** it loads page by page and matches the user's follow relations. | FR-05, FR-16 |
| US-07 | T-04 | WBS-4.3 | SC-01 | Must | As a member, I want to delete my account and my content so that my data does not stay on the platform. | 1. **Given** I confirm account deletion, **when** I try to sign in again, **then** sign-in fails and none of my content is shown anywhere.<br>2. **Given** my comment has a reply from another user, **when** my account is deleted, **then** a `[deleted]` placeholder stays and the reply is still visible.<br>3. **Given** I cancel the confirmation, **when** I return to the settings, **then** my account is unchanged. | FR-10 |
| US-08 | T-04 | WBS-4.4 | SC-01 | Must | As a guest or member, I want clear sign-up, sign-in, profile and settings pages so that I can manage my account in the browser. | 1. **Given** I leave a required field empty, **when** I submit any account form, **then** the field is marked with a clear message.<br>2. **Given** I am signed in, **when** I use the profile and settings pages, **then** I can edit my profile, sign out and delete my account without using anything but the browser. | FR-01 – FR-07, FR-10 |
| US-09 | T-05 | WBS-5.1 | SC-02 | Must | As a member, I want to create, edit and delete posts with text, images or a video so that I can share my work. | 1. **Given** I attach images, a video or both, with or without text, **when** I publish, **then** the post appears in my home feed and on my profile.<br>2. **Given** I attach two videos or submit an empty post, **when** I publish, **then** it is rejected with a message.<br>3. **Given** my post, **when** I edit its text, **then** it shows the new text with an "edited" marker. | FR-11 – FR-14 |
| US-10 | T-05 | WBS-5.2 | SC-02 | Must | As a member, I want to follow and unfollow users so that I see posts from people I care about. | 1. **Given** I follow a user, **when** I open my home feed, **then** their posts appear and their follower count increased by one.<br>2. **Given** I try to follow myself or a user I already follow, **when** I send the request, **then** nothing changes. | FR-15, FR-16 |
| US-11 | T-05 | WBS-5.3 | SC-02 | Must | As a member, I want to like posts and discuss them in comment threads so that I can react to and talk about them. | 1. **Given** a post I have not liked, **when** I like it twice, **then** the count increases by exactly one.<br>2. **Given** a comment, **when** I reply to it, **then** my reply appears nested under it.<br>3. **Given** my comment has replies, **when** I delete it, **then** a `[deleted]` placeholder stays with the replies; without replies it disappears. | FR-17 – FR-20 |
| US-12 | T-05 | WBS-5.4 | SC-02 | Must | As a member, I want a newest-first home feed of my own posts, the people I follow and the communities I joined so that I can catch up quickly. | 1. **Given** I, the users I follow and my communities have posts, **when** I open the home feed, **then** I see exactly those posts, newest first.<br>2. **Given** a followed user posts inside a community, **when** I open the home feed, **then** that post appears only if I joined the community.<br>3. **Given** I scroll to the end of a page, **when** the next page loads, **then** there are no duplicates or gaps.<br>4. **Given** I am not signed in, **when** I open the home page, **then** I see the Latest feed. | FR-21, FR-88 |
| US-13 | T-05 | WBS-5.5 | SC-02 | Must | As a member, I want feed, composer, post and user pages so that all social actions are easy in the browser. | 1. **Given** I am on the home page, **when** I compose a post with an image, **then** it is published and shown at the top of my feed.<br>2. **Given** I open a post, **when** I like, comment and reply, **then** the counts and threads update on the page.<br>3. **Given** I open a user page, **when** I press Follow, **then** the button changes to Unfollow. | FR-11 – FR-21 |
| US-14 | T-06 | WBS-6.1 | SC-03 | Must | As a member, I want to publish, edit and delete Markdown articles with a topic and tags so that my tutorials are organized and easy to find. | 1. **Given** a title, body, topic and at least one tag, **when** I publish, **then** the article is listed under its topic and tags.<br>2. **Given** my article, **when** I edit or delete it, **then** the change is saved or the article disappears from lists and search.<br>3. **Given** the body contains a `<script>` tag, **when** I publish, **then** the script is removed. | FR-22, FR-24, FR-25 |
| US-15 | T-06 | WBS-6.1 | SC-08 | Must | As an administrator, I want to manage topics and tags so that articles, issues and profiles use one consistent taxonomy. | 1. **Given** I create a tag, **when** a member opens a tag picker, **then** the new tag is available.<br>2. **Given** a tag is used by articles or issues, **when** I try to delete it, **then** the deletion is refused with the number of items using it.<br>3. **Given** a topic name already exists, **when** I create or rename a topic to it, **then** it is rejected. | FR-28, FR-29 |
| US-16 | T-06 | WBS-6.2 | SC-03 | Must | As a member, I want an editor with live preview and pages to browse and read articles so that writing and reading articles is comfortable. | 1. **Given** I type Markdown in the editor, **when** the text changes, **then** the preview updates and matches the published article.<br>2. **Given** the article list, **when** I filter by a tag, **then** only articles with that tag are shown.<br>3. **Given** I open an article, **when** it loads, **then** it is formatted and shows author, date, topic and tags. | FR-22 – FR-27 |
| US-17 | T-07 | WBS-7.1 | SC-04 | Must | As a member, I want to open a tagged issue and receive threaded replies and proposed solutions so that the community can help me solve a technical problem. | 1. **Given** a title, description and tags, **when** I open the issue, **then** it is created with status *open*.<br>2. **Given** an open issue, **when** members reply, reply to replies and propose solutions, **then** replies are threaded and solutions are listed separately.<br>3. **Given** a closed issue, **when** a member tries to reply, **then** the reply is refused. | FR-30 – FR-33 |
| US-18 | T-07 | WBS-7.1 | SC-04 | Must | As an issue author, I want to accept a solution and close or reopen my issue so that others can see which answer worked. | 1. **Given** my open issue has solutions, **when** I accept one and then another, **then** only the second is accepted and it is highlighted first.<br>2. **Given** I am not the issue author, **when** I try to accept or close, **then** the request is refused.<br>3. **Given** my closed issue has an accepted solution, **when** I reopen it, **then** the solution stays accepted. | FR-31, FR-34, FR-35 |
| US-19 | T-07 | WBS-7.1 | SC-04 | Must | As an author, I want to edit and delete my own issues, replies and solutions so that I can correct or withdraw what I wrote. | 1. **Given** my issue is open, **when** I edit its description, **then** the change is saved and marked as edited.<br>2. **Given** my reply has replies, **when** I delete it, **then** a `[deleted]` placeholder stays with the replies.<br>3. **Given** my solution is the accepted one, **when** I delete it, **then** the issue has no accepted solution. | FR-36 – FR-39 |
| US-20 | T-07 | WBS-7.2 | SC-04 | Must | As a member, I want to browse and filter issues and handle the whole issue life-cycle in the browser so that I can find, ask and solve problems easily. | 1. **Given** the issue list, **when** I filter by tag and *closed* status, **then** only matching issues are shown, newest first.<br>2. **Given** I am the author of an open issue, **when** I use the issue page, **then** I can edit, accept a solution, close and reopen it without leaving the browser. | FR-30 – FR-40 |
| US-21 | T-08 | WBS-8.1 | SC-05 | Must | As a member, I want to request a new community and follow the status of my request so that people who share my interest get their own community. | 1. **Given** a unique name and a description, **when** I submit the request, **then** it is shown in my requests as *pending*.<br>2. **Given** the name is used by a pending or approved community, **when** I submit, **then** the request is rejected with a message.<br>3. **Given** my request was rejected, **when** I open my requests, **then** I see the administrator's reason.<br>4. **Given** my request was approved, **when** I open the community, **then** I am its first member and a community admin. | FR-41 – FR-43 |
| US-22 | T-08 | WBS-8.1 | SC-08 | Must | As an administrator, I want to approve or reject community requests so that only suitable communities become active. | 1. **Given** a pending request, **when** I approve it, **then** the community appears in the directory and search and the requester is its first member and community admin.<br>2. **Given** a pending request, **when** I reject it without a reason, **then** the rejection is refused.<br>3. **Given** I reject it with a reason, **when** the requester opens their requests, **then** they see the reason.<br>4. **Given** the requester's account was deleted, **when** I approve the request, **then** the approval is refused and the request stays *pending*. | FR-43, FR-44 |
| US-23 | T-08 | WBS-8.1 | SC-05 | Must | As a member, I want to join communities, post in them and read their feeds so that I can take part in communities about my interests. | 1. **Given** an approved community, **when** I join it, **then** I can post, my community role is *member*, and the member count increases by one.<br>2. **Given** I am not a member, **when** I open the community, **then** I can read its feed but cannot post.<br>3. **Given** I post in a community, **when** my followers open their home feeds, **then** the post does not appear there. | FR-45 – FR-48 |
| US-24 | T-08 | WBS-8.1 | SC-08 | Must | As an administrator, I want to edit, archive and delete communities, with each community's admins also able to edit their own community, so that community details stay correct and closed communities disappear. | 1. **Given** an approved community, **when** I or one of its community admins rename it to a unique name, **then** the new name is shown everywhere.<br>2. **Given** I archive a community, **when** a member searches or opens the directory, **then** neither the community nor its posts appear, and joining is refused.<br>3. **Given** a member who is not a community admin of that community, **when** they try to rename it, **then** the request is refused.<br>4. **Given** I delete a community and confirm, **when** anyone opens the directory, search or a member's profile, **then** neither the community nor its posts appear, and nothing of it is kept; a community admin who tries the same is refused. | FR-09, FR-49, FR-50, FR-87 |
| US-25 | T-08 | WBS-8.2 | SC-05 | Must | As a member, I want a community directory, request form and community pages so that I can find, request, join and use communities in the browser. | 1. **Given** the directory, **when** I open it, **then** I see approved communities with name, description and member count, page by page.<br>2. **Given** a community page, **when** I join, post and leave, **then** the page updates after each action.<br>3. **Given** the request form, **when** I submit a request, **then** I can see it under "My requests".<br>4. **Given** I am a community admin, **when** I open the member list of my community, **then** I can promote, demote and remove members from the page, and each member's role is shown. | FR-41, FR-42, FR-45 – FR-48, FR-83, FR-84 |
| US-26 | T-09 | WBS-9.1 | SC-06 | Must | As a member, I want new or changed content to become searchable right away so that others can find it. | 1. **Given** I publish an issue, **when** 5 seconds have passed, **then** it is found by search.<br>2. **Given** I delete a post or an administrator archives a community, **when** 5 seconds have passed, **then** it no longer appears in search results. | FR-53 |
| US-27 | T-09 | WBS-9.2 | SC-06 | Must | As a member, I want to search all content types by keyword with filters so that I can quickly find what I need. | 1. **Given** a keyword that matches several content types, **when** I search, **then** results of each type are shown in relevance order with the keyword highlighted.<br>2. **Given** results, **when** I filter to articles with a tag, **then** only articles with that tag remain.<br>3. **Given** a keyword with no matches, **when** I search, **then** I see "no results". | FR-51, FR-52 |
| US-28 | T-09 | WBS-9.3 | SC-06 | Must | As a member, I want recommendations of content and people that match my interests so that I discover material without searching. | 1. **Given** I have interest tags, **when** I open the home page, **then** every suggested article or issue shares at least one tag with my interest or interaction tags and none is mine.<br>2. **Given** "Who to follow", **when** it is shown, **then** every user shares an interest tag with me or is followed by someone I follow, and none is already followed.<br>3. **Given** I am a new member with no tags, **when** I open the home page, **then** both lists are filled with the newest items and the most-followed users. | FR-54 – FR-56 |
| US-29 | T-09 | WBS-9.4 | SC-06 | Must | As a member, I want "Suggested for you" and "Who to follow" widgets on my home page so that recommendations are always in view. | 1. **Given** I open the home page, **when** it loads, **then** both widgets show live recommendations.<br>2. **Given** I follow a user from the "Who to follow" widget, **when** the widget refreshes, **then** that user is no longer listed. | FR-54, FR-55 |
| US-30 | T-10 | WBS-10.1 | SC-07 | Must | As a member, I want AI requests to run in the background and fail gracefully so that a provider problem never blocks my normal use of the platform. | 1. **Given** I submit an AI request, **when** it is accepted, **then** it shows *pending* and I can keep using the site.<br>2. **Given** the provider is unavailable or too slow, **when** the timeout passes, **then** the request shows *failed* with a message and I can retry.<br>3. **Given** a pending request, **when** I cancel it, **then** it shows *cancelled* and no suggestion appears later. | FR-60 – FR-63 |
| US-31 | T-10 | WBS-10.2 | SC-07 | Must | As a member, I want the AI to analyze my image or video with my prompt so that I get a description or caption idea for my post. | 1. **Given** I have acknowledged the AI notice and attached an image, **when** I ask the AI, **then** a suggestion labeled AI-generated arrives within 10 s.<br>2. **Given** I have not acknowledged the AI notice, **when** I ask the AI, **then** the notice is shown and nothing is sent. | FR-57, FR-68, FR-69 |
| US-32 | T-10 | WBS-10.3 | SC-07 | Must | As a member, I want the AI to draft a post or edit my text so that I can write better posts faster. | 1. **Given** a prompt, **when** I request a draft, **then** a suggestion is created and no post is created.<br>2. **Given** text in the composer or a post I am editing, **when** I request an edit, **then** I see the suggestion as a diff and the original is unchanged. | FR-58, FR-59 |
| US-33 | T-10 | WBS-10.4 | SC-07 | Must | As a member, I want to accept, edit or reject each AI suggestion so that I stay in control of what I publish. | 1. **Given** a suggestion, **when** I accept it, **then** its text is in the composer and nothing is published.<br>2. **Given** a suggestion, **when** I reject it, **then** it disappears and the composer is unchanged.<br>3. **Given** a suggestion completed while I was away, **when** I return to the composer, **then** it is waiting in the suggestion list.<br>4. **Given** I publish a post from an accepted suggestion, **when** others view it, **then** it shows "AI-assisted". | FR-64 – FR-68 |
| US-34 | T-11 | WBS-11.1 | SC-09 | Could | As a member, I want to be notified about replies to my comments and issues, solution activity and my communities so that I do not miss what concerns me. | 1. **Given** another user replies to my comment or issue, proposes or accepts a solution, joins my requested community, or an administrator decides on my request, **when** the event happens, **then** one notification of the matching type is created.<br>2. **Given** I reply to my own comment, **when** the reply is saved, **then** no notification is created. | FR-70 – FR-77 |
| US-35 | T-11 | WBS-11.2 | SC-09 | Could | As a member, I want notifications to appear immediately, wait for me while I am away, and show an unread counter so that I notice them. | 1. **Given** I am signed in on two devices, **when** a notification is created, **then** it appears on both within 2 s.<br>2. **Given** I was signed out, **when** I sign in, **then** the notifications created meanwhile are listed with the correct unread count.<br>3. **Given** unread notifications, **when** I mark all as read, **then** the counter resets to zero. | FR-78 – FR-82 |
| US-36 | T-08 | WBS-8.1 | SC-05 | Must | As a community admin, I want to manage my community's members, admins and posts so that the community stays on topic and never loses its last admin. | 1. **Given** I am a community admin, **when** I promote a member, **then** they become a community admin and can do the same actions.<br>2. **Given** another community admin remains, **when** I demote myself, **then** I become an ordinary member; **given** I am the last community admin, **when** I try to leave, demote myself or be removed, **then** the request is refused with a message.<br>3. **Given** a member who is not a community admin, **when** I remove them, **then** they disappear from the member list and can join again later; removing a community admin is refused until they are demoted.<br>4. **Given** a post in my community, **when** I delete it, **then** it disappears together with its comments; **given** a post outside my community, **when** I try to delete it, **then** the request is refused.<br>5. **Given** I am the last community admin, **when** my account is deleted, **then** the longest-standing member becomes community admin, or the community is archived if no member is left. | FR-08, FR-83 – FR-86 |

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

### 3.3 Use Case Diagrams

The diagrams are written in Mermaid flowchart syntax, which GitHub renders directly. Mermaid has no UML use case notation, so the diagrams follow these conventions:

- Actors are rectangles instead of stick figures.
- Use cases are rounded nodes inside the system-boundary box.
- «include» and «extend» are labels on dashed arrows. An «include» arrow points from the base use case to the included one; an «extend» arrow points from the extending use case to the base.
- Dashed arrows labeled "is a" show actor generalization.
- Only numbered use cases are drawn. Steps that are always part of a use case are written in its flow, not drawn as separate nodes. Examples are the Markdown preview in UC-11 and indexing.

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

**Whole-system diagram notes:**

- **Actors.** Guests can only register and sign in. Administrators inherit every member use case and add UC-14, UC-21 and UC-24. Community admins inherit every member use case and add UC-24 and UC-31, for their own community only. The External Model API takes part in UC-27 and UC-28.
- **«include».** Both AI use cases include UC-29, because every suggestion must be reviewed before it can be used.
- **Where the other relationships are shown.** To keep this diagram readable, the «extend» relationships are drawn in the module diagrams:
  - AI help while creating or editing a post: Section 3.3.8.
  - Recommendations shown in an empty feed, and following from a recommendation: Section 3.3.7.
- **UC-01 and UC-02.** Registration is followed by signing in (UC-01 ends on the sign-in page). This is an ordering, not a UML relationship, so it is described in the flows only.
- **Coverage.** Every functional task T-04 – T-11 is represented:

| Task | Use cases |
|---|---|
| T-04 | UC-01 – UC-05 |
| T-05 | UC-06 – UC-10 |
| T-06 | UC-11 – UC-14 |
| T-07 | UC-15 – UC-19 |
| T-08 | UC-20 – UC-24, UC-31 |
| T-09 | UC-25 – UC-26 |
| T-10 | UC-27 – UC-29 |
| T-11 | UC-30 |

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
**Diagram notes:** Uploading an avatar is a step of UC-03. FR-08 and FR-09 (authorization) are rules checked inside the use cases of every module, not use cases of their own.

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
**Diagram notes:** Attaching media is an optional step of UC-06. AI help for UC-06 and UC-07 is shown in Section 3.3.8.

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
**Diagram notes:** The live Markdown preview is always performed in UC-11 and UC-12, so it is a step of those flows rather than a separate node.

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
**Diagram notes:** UC-18 is available only to the author of the content, and UC-19 only to the issue author. These are authorship checks (FR-08), not separate actors.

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
**Diagram notes:**

- A community becomes joinable only after UC-21 approves the request made in UC-20. Approval makes the requester the first community admin (UT-06).
- UC-24 is shared: community admins edit their own community, and administrators edit, archive and delete any community.
- UC-31 is available only to the community admins of that community. Being an administrator is not enough.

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
**Diagram notes:**

- UC-10 and UC-08 belong to the Post & Feed module and are drawn here only to show the «extend» relationships. Recommendations extend the home feed when it is empty (UC-10 A1). Following a user extends UC-26 when the member follows from the "Who to follow" widget.
- Filtering search results is optional, so it is an alternative flow of UC-25.
- Automatic indexing (FR-53) is a background system behavior, so it is not a use case. It is a post-condition of every use case that creates, changes or removes content.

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
**Diagram notes:**

- Every suggestion passes through UC-29 before it can be used. The model API never publishes content.
- AI help is optional while creating a post (UC-27 and UC-28 extend UC-06) and while editing one (UC-28 extends UC-07).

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
**Diagram notes:** Notifications are created by the system from events in other use cases (UC-09, UC-17, UC-19, UC-21, UC-22). Marking notifications as read is a step of UC-30.

### 3.4 Use Cases

#### 3.4.1 Use Case Coverage Matrix

| Project Plan task ID | Functional requirement ID(s) | Use case ID(s) | Scenario ID(s) |
|---|---|---|---|
| T-01 | — (non-functional task, D-01) | — | — |
| T-02 | FR-53 (with T-09); NFR-21, NFR-30; TC-12 | UC-25 (supporting) | SC-06 |
| T-03 | — (design task; NFR-16, NFR-25, NFR-26) | — | — |
| T-04 | FR-01 – FR-10 | UC-01, UC-02, UC-03, UC-04, UC-05 | SC-01, SC-02, SC-08 |
| T-05 | FR-11 – FR-21, FR-88 | UC-06, UC-07, UC-08, UC-09, UC-10 | SC-02 |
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

**Pre-condition(s):**  
The guest is not signed in and has opened the sign-up page.

**Main success flow:**

1. **Actor:** Enters a username, an e-mail address and a password, and submits the form.
2. **System:** Checks that all fields are filled, the username and e-mail are unique, and the password meets the policy.
3. **System:** Stores the account with the *member* role and sets the display name to the username.
4. **System:** Confirms the registration and opens the sign-in page (continues in UC-02).

**Alternative flows:**

- **A1 — Username or e-mail already used (branches from step 2):**
  1. The system marks the field and asks for another value.
  2. The flow returns to step 1.
- **A2 — Password does not meet the policy (branches from step 2):**
  1. The system shows the password rules next to the field.
  2. The flow returns to step 1.

**Exception / error flows (if applicable):**

- **E1 — Service unavailable (occurs at step 3):** The system shows "please try again later". No account is created. The entered data, except the password, stays in the form.

**Post-condition(s):**  
A member account exists, and the user can sign in with it.

#### 3.4.3 UC-02 — Sign In / Sign Out

| Field | Description |
|---|---|
| **Use case ID** | UC-02 |
| **Use case name** | Sign in and sign out |
| **Goal / Purpose** | A user starts an authenticated session to use the platform and later ends it securely. |
| **Actor(s)** | UT-01 — Guest (sign in), UT-02 — Member (sign out) |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-02, FR-03, FR-04 |

**Pre-condition(s):**  
The user has a registered account. For sign-in the user is not signed in on this device; for sign-out the user is signed in.

**Main success flow:**

1. **Actor:** Enters a username or e-mail and a password on the sign-in page.
2. **System:** Verifies the credentials.
3. **System:** Issues an access token and a refresh token and opens the home feed.
4. **System:** While the user works, renews the access token with the refresh token when it expires.
5. **Actor:** Selects "Sign out".
6. **System:** Revokes the tokens of this session and opens the sign-in page. Sessions on other devices stay signed in.

**Alternative flows:**

- **A1 — Wrong credentials (branches from step 2):**
  1. The system shows "incorrect username or password" without saying which part was wrong.
  2. The flow returns to step 1.
- **A2 — Refresh token expired or revoked (branches from step 4):**
  1. The system cannot renew the session.
  2. The user is sent to the sign-in page with a "session expired" message, and the flow restarts at step 1.

**Exception / error flows (if applicable):**

- **E1 — Too many sign-in attempts (occurs at step 2):** The system refuses further attempts for the rate-limit window and says when to try again.
- **E2 — Session store unavailable (occurs at step 3 or 4):** The system refuses to sign in or renew and asks the user to try again later.

**Post-condition(s):**  
After sign-in the user holds valid tokens and can use member features. After sign-out this session's tokens are rejected.

#### 3.4.4 UC-03 — Manage Own Profile

| Field | Description |
|---|---|
| **Use case ID** | UC-03 |
| **Use case name** | Manage own profile |
| **Goal / Purpose** | A member updates their public profile so that others can see who they are and what interests them. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-06, FR-07, FR-08 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens their own profile and selects "Edit profile".
2. **System:** Shows the display name, bio, interest tags and avatar in an edit form. The username and e-mail are shown read-only.
3. **Actor:** Changes the display name and bio, picks interest tags from the tag list, and optionally selects a new avatar image.
4. **System:** Checks the input and the image type and size, saves the changes and stores the avatar.
5. **System:** Shows the updated profile.

**Alternative flows:**

- **A1 — Invalid avatar file (branches from step 4):**
  1. The image has a disallowed type or exceeds the size limit.
  2. The system rejects the image with a message stating the limits and keeps the other changes in the form.
  3. The flow returns to step 3.

**Exception / error flows (if applicable):**

- **E1 — Media storage unavailable (occurs at step 4):** The avatar upload fails with a message. The text changes are saved and the old avatar is kept.

**Post-condition(s):**  
The profile shows the new display name, bio, interest tags and avatar.

#### 3.4.5 UC-04 — View User Profile

| Field | Description |
|---|---|
| **Use case ID** | UC-04 |
| **Use case name** | View a user profile |
| **Goal / Purpose** | A member learns about a user and their contributions, for example to decide whether to follow them. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-05, FR-16 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens a user's profile from a post, a search result, a recommendation or a list.
2. **System:** Shows the display name, avatar, bio, interest tags, follower and following counts, and a Follow or Unfollow button.
3. **System:** Shows the user's posts (including posts in approved communities), articles and issues as newest-first lists.
4. **Actor:** Scrolls a list to its end.
5. **System:** Loads the next page without duplicates.

**Alternative flows:**

- **A1 — Follower lists (branches from step 2):**
  1. The member opens the follower or following list.
  2. The system shows it page by page.
- **A2 — Own profile (branches from step 2):**
  1. The member opens their own profile.
  2. The system shows an "Edit profile" option (UC-03) instead of the Follow button.
- **A3 — Follow (branches from step 2):**
  1. The member selects Follow or Unfollow (UC-08).

**Exception / error flows (if applicable):**

- **E1 — User deleted (occurs at step 2):** The system shows "this user is no longer available".

**Post-condition(s):**  
The member has seen the user's details and content. No data is changed.

#### 3.4.6 UC-05 — Delete Account

| Field | Description |
|---|---|
| **Use case ID** | UC-05 |
| **Use case name** | Delete account |
| **Goal / Purpose** | A member removes their account and the content they authored from the platform. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-04 |
| **Related functional requirement(s)** | FR-10, FR-53, FR-86 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the account settings and selects "Delete account".
2. **System:** Warns that the account and all authored content will be deleted and asks for confirmation.
3. **Actor:** Confirms.
4. **System:** Deletes the account and the member's posts, articles, issues, proposed solutions, and the comments and issue replies without replies. Comments and issue replies with replies become `[deleted]` placeholders.
5. **System:** Revokes all of the member's sessions, removes the content from search, and shows the sign-up page.

**Alternative flows:**

- **A1 — Member cancels (branches from step 3):**
  1. The member cancels the confirmation.
  2. Nothing is deleted. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Service unavailable (occurs at step 4):** The system shows an error. The account is not deleted, and the member can try again.

**Post-condition(s):**  
Sign-in with the account fails, none of the member's content is shown anywhere, and communities the member requested still exist. If the member was the last community admin of a community, the longest-standing member is now its community admin, or the community is archived when no member was left (FR-86).

#### 3.4.7 UC-06 — Create Post

| Field | Description |
|---|---|
| **Use case ID** | UC-06 |
| **Use case name** | Create post |
| **Goal / Purpose** | A member shares a short post with text, images or a video. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-11, FR-12, FR-21, FR-53, FR-68 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the post composer and writes text, attaches images and at most one video, or both.
2. **System:** Checks the attachments' types, sizes and number, and uploads them.
3. **Actor:** Selects "Publish".
4. **System:** Stores the post and shows it at the top of the member's home feed, in followers' home feeds and on the member's profile.
5. **System:** Makes the post searchable.

**Alternative flows:**

- **A1 — AI help (branches from step 1):**
  1. The member requests an AI inference, draft or edit (UC-27 or UC-28) and reviews the result (UC-29).
  2. Accepted text is placed in the composer. The flow continues at step 1.
  3. If the published post was created from a suggestion, it carries the "AI-assisted" label.
- **A2 — Post inside a community (branches from step 1):**
  1. The member writes the post from a community page; see UC-23.

**Exception / error flows (if applicable):**

- **E1 — Invalid attachments (occurs at step 2):** Images and a video together, a disallowed type, an oversized file or too many images are rejected with a message stating the rules. The text is kept.
- **E2 — Empty post or text too long (occurs at step 3):** The system does not publish and states the rule.
- **E3 — Media storage unavailable (occurs at step 2):** The upload fails with a message. The member can still publish the text alone.

**Post-condition(s):**  
The post exists, appears newest-first in the member's and followers' home feeds and on the member's profile, and becomes searchable within 5 s.

#### 3.4.8 UC-07 — Edit or Delete Own Post

| Field | Description |
|---|---|
| **Use case ID** | UC-07 |
| **Use case name** | Edit or delete own post |
| **Goal / Purpose** | A member corrects or removes a post they published. |
| **Actor(s)** | UT-02 — Member (post author) |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-08, FR-13, FR-14, FR-53 |

**Pre-condition(s):**  
The member is signed in and is the author of the post.

**Main success flow:**

1. **Actor:** Opens the post and selects "Edit".
2. **System:** Shows the post text in an editable field.
3. **Actor:** Changes the text and saves.
4. **System:** Checks authorship, stores the new text, marks the post as edited and updates the search index.

**Alternative flows:**

- **A1 — AI edit (branches from step 3):**
  1. The member asks the AI to edit the text (UC-28) and reviews the suggestion (UC-29).
  2. Accepted text replaces the text in the field. The flow continues at step 3.
- **A2 — Delete the post (branches from step 1):**
  1. The member selects "Delete" and confirms.
  2. The system deletes the post with its attachments, likes and comments, and removes it from feeds, the profile and search. The use case ends.
- **A3 — Cancel (branches from step 3):**
  1. The member cancels. The post is unchanged and the use case ends.

**Exception / error flows (if applicable):**

- **E1 — Not the author (occurs at step 4 or A2.2):** The system refuses the request and nothing changes.

**Post-condition(s):**  
The post shows the new text with an "edited" marker, or it no longer exists anywhere.

#### 3.4.9 UC-08 — Follow / Unfollow User

| Field | Description |
|---|---|
| **Use case ID** | UC-08 |
| **Use case name** | Follow or unfollow a user |
| **Goal / Purpose** | A member controls whose posts appear in their home feed. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-15 |

**Pre-condition(s):**  
The member is signed in and sees another user on a profile, a post or the "Who to follow" widget.

**Main success flow:**

1. **Actor:** Selects "Follow".
2. **System:** Creates the follow relation, updates the follower and following counts and changes the button to "Unfollow".
3. **System:** Includes the user's non-community posts in the member's home feed from now on.

**Alternative flows:**

- **A1 — Unfollow (branches from step 1):**
  1. The member already follows the user and selects "Unfollow".
  2. The system removes the relation, updates the counts and stops including the user's posts in the home feed.

**Exception / error flows (if applicable):**

- **E1 — Self-follow or duplicate follow (occurs at step 2):** The system rejects the request and nothing changes.

**Post-condition(s):**  
The follow relation, the counts and the home feed reflect the member's choice.

#### 3.4.10 UC-09 — Like and Comment on a Post

| Field | Description |
|---|---|
| **Use case ID** | UC-09 |
| **Use case name** | Like and comment on a post |
| **Goal / Purpose** | A member reacts to and discusses a post. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-08, FR-17, FR-18, FR-19, FR-20 |

**Pre-condition(s):**  
The member is signed in and can see the post.

**Main success flow:**

1. **Actor:** Selects "Like" on the post.
2. **System:** Records the like and increases the like count by one.
3. **Actor:** Writes a comment and submits it.
4. **System:** Stores the comment and shows it in the thread.

**Alternative flows:**

- **A1 — Unlike (branches from step 1):**
  1. The member has already liked the post and selects the button again.
  2. The system removes the like and decreases the count by one.
- **A2 — Reply to a comment (branches from step 3):**
  1. The member selects "Reply" under a comment and writes a reply.
  2. The system shows the reply nested under that comment.
- **A3 — Edit own comment (branches from step 4):**
  1. The member edits their comment and saves.
  2. The system shows the new text with an "edited" marker.
- **A4 — Delete own comment (branches from step 4):**
  1. The member deletes their comment and confirms.
  2. If the comment has no replies, the system removes it. If it has replies, the system replaces it with `[deleted]` and keeps the replies.

**Exception / error flows (if applicable):**

- **E1 — Empty comment (occurs at step 4 or A2.2):** The system saves nothing and asks for text.
- **E2 — Another user's comment (occurs at A3 or A4):** The system refuses the request and nothing changes.

**Post-condition(s):**  
The like count and the comment thread reflect the member's actions.

#### 3.4.11 UC-10 — Read Home Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-10 |
| **Use case name** | Read the home feed |
| **Goal / Purpose** | A member catches up with their own latest posts, those of the users they follow and those of their communities. Anyone can read the latest posts of everyone in Latest. |
| **Actor(s)** | UT-02 — Member; a visitor for Latest (A3) |
| **Related Project Plan task(s)** | T-05 |
| **Related functional requirement(s)** | FR-12, FR-21, FR-88 |

**Pre-condition(s):**  
The member is signed in, except in A3.

**Main success flow:**

1. **Actor:** Opens the home page.
2. **System:** Shows the first page of the *Following* feed: the member's own posts, followed users' posts and the posts of the member's communities, newest first.
3. **Actor:** Scrolls to the end of the page.
4. **System:** Loads the next page without duplicates or gaps.
5. **Actor:** Opens a post.
6. **System:** Shows the post with its attachments, like count, label and comment thread.

**Alternative flows:**

- **A1 — Empty feed (branches from step 2):**
  1. The member has no posts, follows nobody and has joined no community with posts.
  2. The system opens the Latest feed instead, says why, and shows the recommendations (UC-26).
- **A2 — End of feed (branches from step 4):**
  1. There are no older posts. The system shows an "end of feed" indicator.
- **A3 — Latest (branches from step 1):**
  1. The member selects "Latest", or a visitor who is not signed in opens the home page.
  2. The system shows everyone's posts, including community posts, newest first.
  3. A visitor who selects "Like" or opens a post is asked to sign in.

**Exception / error flows (if applicable):**

- **E1 — Loading fails (occurs at step 2 or 4):** The system shows an error with a "retry" option. Posts already loaded stay visible.

**Post-condition(s):**  
The member has seen the latest relevant posts in chronological order. No data is changed.

#### 3.4.12 UC-11 — Publish Article

| Field | Description |
|---|---|
| **Use case ID** | UC-11 |
| **Use case name** | Publish article |
| **Goal / Purpose** | A member publishes a long technical article so that others can learn from it. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-22, FR-23, FR-53 |

**Pre-condition(s):**  
The member is signed in, and at least one topic and one tag exist.

**Main success flow:**

1. **Actor:** Opens the article editor and enters a title and a Markdown body.
2. **System:** Shows a live preview of the rendered Markdown that updates as the text changes.
3. **Actor:** Selects one topic and one or more tags from the taxonomy and selects "Publish".
4. **System:** Checks the fields and stores the text as entered.
5. **System:** Stores the article, lists it under its topic and tags, and makes it searchable.

**Alternative flows:**

- **A1 — Leave without publishing (branches from step 3):**
  1. The member leaves the editor and confirms that the text will be lost.
  2. Nothing is stored. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Missing title, body, topic or tag (occurs at step 4):** The system marks the missing fields and does not publish.
- **E2 — Unsafe content (occurs at step 4):** Unsafe HTML, scripts and links are removed, and the article is published without them.

**Post-condition(s):**  
The article is published, listed by topic and tag, and searchable within 5 s.

#### 3.4.13 UC-12 — Edit or Delete Own Article

| Field | Description |
|---|---|
| **Use case ID** | UC-12 |
| **Use case name** | Edit or delete own article |
| **Goal / Purpose** | An author keeps their article correct or withdraws it. |
| **Actor(s)** | UT-02 — Member (article author) |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-08, FR-23, FR-24, FR-25, FR-53 |

**Pre-condition(s):**  
The member is signed in and is the author of the article.

**Main success flow:**

1. **Actor:** Opens the article and selects "Edit".
2. **System:** Opens the editor with the current title, body, topic and tags, and the live preview.
3. **Actor:** Changes the content and saves.
4. **System:** Checks authorship, stores the changes and updates the search index.

**Alternative flows:**

- **A1 — Delete the article (branches from step 1):**
  1. The author selects "Delete" and confirms.
  2. The system deletes the article and removes it from lists, the profile and search. The use case ends.
- **A2 — Cancel (branches from step 3):**
  1. The author cancels. The article is unchanged.

**Exception / error flows (if applicable):**

- **E1 — Not the author (occurs at step 4 or A1.2):** The system refuses the request and nothing changes.
- **E2 — Missing fields (occurs at step 4):** The system marks them and does not save.

**Post-condition(s):**  
The article shows the new content, or it no longer exists anywhere.

#### 3.4.14 UC-13 — Browse and Read Articles

| Field | Description |
|---|---|
| **Use case ID** | UC-13 |
| **Use case name** | Browse and read articles |
| **Goal / Purpose** | A member finds and reads articles on a subject of interest. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-26, FR-27 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the article list.
2. **System:** Lists articles newest first, page by page, with title, author, topic and tags.
3. **Actor:** Opens an article.
4. **System:** Shows the formatted article with its author, publication time, topic and tags.

**Alternative flows:**

- **A1 — Filter (branches from step 2):**
  1. The member selects a topic or a tag.
  2. The system shows only the matching articles. The flow continues at step 3.
- **A2 — No matching articles (branches from A1.2):**
  1. The system shows "no articles found" and offers to clear the filter.
- **A3 — Tag selected inside an article (branches from step 4):**
  1. The member selects a tag on the article. The flow continues at A1.2 with that tag.

**Exception / error flows (if applicable):**

- **E1 — Article deleted meanwhile (occurs at step 4):** The system shows "this article is no longer available".

**Post-condition(s):**  
The member has found and read articles. No data is changed.

#### 3.4.15 UC-14 — Manage Topics and Tags

| Field | Description |
|---|---|
| **Use case ID** | UC-14 |
| **Use case name** | Manage topics and tags |
| **Goal / Purpose** | An administrator keeps the shared taxonomy consistent so that content and interests can be organized and matched. |
| **Actor(s)** | UT-04 — Administrator |
| **Related Project Plan task(s)** | T-06 |
| **Related functional requirement(s)** | FR-09, FR-28, FR-29 |

**Pre-condition(s):**  
The user is signed in as an administrator.

**Main success flow:**

1. **Actor:** Opens the taxonomy page.
2. **System:** Lists the topics and tags with the number of items using each.
3. **Actor:** Creates a new tag, or renames an existing one, and saves.
4. **System:** Checks that the name is unique, saves it and makes it available in every tag picker.

**Alternative flows:**

- **A1 — Manage topics (branches from step 3):**
  1. The administrator creates or renames a topic in the same way.
  2. The system checks uniqueness and makes the topic available in the article editor.
- **A2 — Delete an unused topic or tag (branches from step 3):**
  1. The administrator deletes a topic or tag that no item uses and confirms.
  2. The system removes it.

**Exception / error flows (if applicable):**

- **E1 — Item in use (occurs at A2.2):** The system refuses the deletion and shows how many items use it.
- **E2 — Duplicate name (occurs at step 4 or A1.2):** The system rejects the name.
- **E3 — Not an administrator (occurs at any step):** The page and the operations are refused.

**Post-condition(s):**  
The taxonomy contains the new or renamed entries, and deleted entries are gone. Existing content keeps its valid topics and tags.

#### 3.4.16 UC-15 — Open Issue

| Field | Description |
|---|---|
| **Use case ID** | UC-15 |
| **Use case name** | Open issue |
| **Goal / Purpose** | A member asks the community for help with a technical AI problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-30, FR-53 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Selects "New issue" on the issue list.
2. **Actor:** Enters a title and a Markdown description and selects one or more tags.
3. **System:** Checks the input and creates the issue with status *open*, with the member as issue author.
4. **System:** Shows the new issue, lists it first on the issue list and makes it searchable.

**Alternative flows:**

- **A1 — Check existing issues first (branches from step 1):**
  1. The member browses and filters the issue list (UC-16).
  2. If a solved issue answers the question, the use case ends. Otherwise the flow continues at step 1.

**Exception / error flows (if applicable):**

- **E1 — Missing title, description or tag (occurs at step 3):** The system marks the missing fields and does not create the issue.

**Post-condition(s):**  
An open issue exists with the member as its author. It is listed and searchable within 5 s.

#### 3.4.17 UC-16 — Browse and Filter Issues

| Field | Description |
|---|---|
| **Use case ID** | UC-16 |
| **Use case name** | Browse and filter issues |
| **Goal / Purpose** | A member finds issues they can help with, or that already have a solution. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-31, FR-40 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the issue list.
2. **System:** Lists issues newest first, page by page, with title, tags and status.
3. **Actor:** Opens an issue.
4. **System:** Shows the description, status, tags, threaded replies and the proposed solutions, with the accepted solution (if any) highlighted first.

**Alternative flows:**

- **A1 — Filter (branches from step 2):**
  1. The member selects a tag and/or a status (*open*, *closed*).
  2. The system shows only the matching issues. The flow continues at step 3.
- **A2 — No matching issues (branches from A1.2):**
  1. The system shows "no issues found" and offers to clear the filters.

**Exception / error flows (if applicable):**

- **E1 — Issue deleted meanwhile (occurs at step 4):** The system shows "this issue is no longer available".

**Post-condition(s):**  
The member has found and read issues. No data is changed.

#### 3.4.18 UC-17 — Reply to an Issue / Propose a Solution

| Field | Description |
|---|---|
| **Use case ID** | UC-17 |
| **Use case name** | Reply to an issue or propose a solution |
| **Goal / Purpose** | A member helps another member solve a technical problem. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-32, FR-33, FR-53 |

**Pre-condition(s):**  
The member is signed in, and the issue is *open*.

**Main success flow:**

1. **Actor:** Opens the issue and writes a reply.
2. **System:** Stores the reply and shows it in chronological order.

**Alternative flows:**

- **A1 — Reply to a reply (branches from step 1):**
  1. The member selects "Reply" under an existing reply and writes the text.
  2. The system shows it nested under that reply.
- **A2 — Propose a solution (branches from step 1):**
  1. The member writes an answer and submits it as a proposed solution.
  2. The system stores it and shows it in the solutions section.

**Exception / error flows (if applicable):**

- **E1 — Issue closed (occurs at step 2, A1.2 or A2.2):** The system refuses the reply or solution and explains that the issue is closed.
- **E2 — Empty text (occurs at step 2, A1.2 or A2.2):** The system saves nothing and asks for text.

**Post-condition(s):**  
The reply or proposed solution is attached to the issue, visible to all members and searchable within 5 s.

#### 3.4.19 UC-18 — Edit or Delete Own Issue Content

| Field | Description |
|---|---|
| **Use case ID** | UC-18 |
| **Use case name** | Edit or delete own issue content |
| **Goal / Purpose** | An author corrects or withdraws their issue, issue reply or proposed solution. |
| **Actor(s)** | UT-02 — Member (author of the content) |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-08, FR-36, FR-37, FR-38, FR-39, FR-53 |

**Pre-condition(s):**  
The member is signed in and is the author of the issue, reply or solution.

**Main success flow:**

1. **Actor:** Opens their open issue and selects "Edit".
2. **System:** Shows the title, description and tags in an edit form.
3. **Actor:** Changes them and saves.
4. **System:** Checks authorship and the issue status, stores the changes, marks the issue as edited, and updates the search index.

**Alternative flows:**

- **A1 — Edit own reply or solution (branches from step 1):**
  1. The member selects "Edit" on their reply or solution in an open issue.
  2. The system saves the new text and marks it as edited.
- **A2 — Delete own issue (branches from step 1):**
  1. The issue author selects "Delete" and confirms.
  2. The system deletes the issue with all replies and solutions and removes it from lists, the profile and search. The use case ends.
- **A3 — Delete own reply (branches from step 1):**
  1. The member deletes their reply and confirms.
  2. If the reply has no replies, the system removes it. If it has replies, the system replaces it with `[deleted]` and keeps the replies.
- **A4 — Delete own solution (branches from step 1):**
  1. The member deletes their proposed solution and confirms.
  2. The system removes it. If it was the accepted solution, the issue no longer has an accepted solution.

**Exception / error flows (if applicable):**

- **E1 — Issue closed (occurs at step 4 or A1.2):** Edits are refused with "this issue is closed". Deletion (A2 – A4) is still allowed.
- **E2 — Not the author (occurs at any step):** The system refuses the request and nothing changes.

**Post-condition(s):**  
The issue, reply or solution shows the new content, or it has been removed according to the deletion rules.

#### 3.4.20 UC-19 — Manage Issue Status

| Field | Description |
|---|---|
| **Use case ID** | UC-19 |
| **Use case name** | Manage issue status and accepted solution |
| **Goal / Purpose** | The issue author marks the answer that solved the problem and opens or closes the discussion. |
| **Actor(s)** | UT-02 — Member (issue author) |
| **Related Project Plan task(s)** | T-07 |
| **Related functional requirement(s)** | FR-31, FR-34, FR-35 |

**Pre-condition(s):**  
The member is signed in and is the author of the issue.

**Main success flow:**

1. **Actor:** In their open issue, selects "Accept" on a proposed solution.
2. **System:** Marks the solution as accepted and shows it highlighted at the top of the solutions.
3. **Actor:** Selects "Close issue".
4. **System:** Sets the status to *closed*. Replies, solutions and edits are no longer accepted.

**Alternative flows:**

- **A1 — Change the accepted solution (branches from step 1):**
  1. Another solution is already accepted.
  2. The system replaces it, so exactly one solution stays accepted.
- **A2 — Close without accepting (branches from step 1):**
  1. The issue has no suitable solution. The author closes it directly. The flow continues at step 4.
- **A3 — Reopen (branches from step 4):**
  1. Later, the author selects "Reopen" on the closed issue.
  2. The system sets the status to *open*. An accepted solution stays accepted, and replies, solutions and edits are allowed again.

**Exception / error flows (if applicable):**

- **E1 — Not the issue author (occurs at any step):** The accept, close and reopen actions are not shown. A direct request is refused.
- **E2 — Accept on a closed issue (occurs at step 1):** The system refuses and asks the author to reopen the issue first.

**Post-condition(s):**  
The issue shows its accepted solution (if any) and the status chosen by its author.

#### 3.4.21 UC-20 — Request Community

| Field | Description |
|---|---|
| **Use case ID** | UC-20 |
| **Use case name** | Request a community |
| **Goal / Purpose** | A member asks for a new community for people with a shared interest, which they will run as its first community admin. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-41, FR-42, FR-43 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Selects "Request community" in the directory.
2. **Actor:** Enters a name and a description and submits.
3. **System:** Checks that the name is unique among pending and approved communities and stores the request as *pending*.
4. **System:** Shows the request under "My requests" with status *pending*.

**Alternative flows:**

- **A1 — Name taken (branches from step 3):**
  1. The system asks for another name.
  2. The flow returns to step 2.
- **A2 — Check the result later (branches from step 4):**
  1. The member opens "My requests" after an administrator has decided (UC-21).
  2. The system shows *approved*, with the member as the community's first community admin, or *rejected* with the administrator's reason.

**Exception / error flows (if applicable):**

- **E1 — Missing name or description (occurs at step 3):** The system marks the missing fields and stores nothing.

**Post-condition(s):**  
A pending community request exists and is visible to its requester and to administrators only.

#### 3.4.22 UC-21 — Review Community Request

| Field | Description |
|---|---|
| **Use case ID** | UC-21 |
| **Use case name** | Review a community request |
| **Goal / Purpose** | An administrator decides whether a requested community becomes active. |
| **Actor(s)** | UT-04 — Administrator |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-09, FR-43, FR-44, FR-53 |

**Pre-condition(s):**  
The user is signed in as an administrator, and at least one request is *pending*.

**Main success flow:**

1. **Actor:** Opens the list of pending community requests.
2. **System:** Shows the requests, oldest first, with name, description, requester and date.
3. **Actor:** Opens a request and selects "Approve".
4. **System:** Sets the request to *approved*, makes the requester the first member and first community admin, and lists the community in the directory and search.

**Alternative flows:**

- **A1 — Reject (branches from step 3):**
  1. The administrator selects "Reject" and enters a reason.
  2. The system sets the request to *rejected*, records the reason, shows it to the requester, and frees the name.

**Exception / error flows (if applicable):**

- **E1 — No reason given (occurs at A1.2):** The system refuses the rejection until a reason is entered.
- **E2 — Already decided (occurs at step 4 or A1.2):** Another administrator decided first. The system shows the existing decision and changes nothing.
- **E3 — Not an administrator (occurs at any step):** The page and the operations are refused.
- **E4 — Requester deleted (occurs at step 4):** The requester's account no longer exists. The system refuses the approval and the request stays *pending*. The administrator can still reject it (A1).

**Post-condition(s):**  
The request is *approved*, with an active, searchable and joinable community whose requester is its community admin, or *rejected*, with a recorded reason.

#### 3.4.23 UC-22 — Join / Leave Community

| Field | Description |
|---|---|
| **Use case ID** | UC-22 |
| **Use case name** | Join or leave a community |
| **Goal / Purpose** | A member becomes part of a community or leaves one. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-45, FR-46, FR-47, FR-86 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the community directory.
2. **System:** Lists approved communities page by page, with name, description and member count.
3. **Actor:** Opens a community.
4. **System:** Shows its details and community feed, and a "Join" button.
5. **Actor:** Selects "Join".
6. **System:** Adds the member with the *member* community role, increases the member count and shows the community post composer.

**Alternative flows:**

- **A1 — Leave (branches from step 4):**
  1. The member already belongs to the community and selects "Leave".
  2. The system removes the membership and hides the composer.

**Exception / error flows (if applicable):**

- **E1 — Community not available (occurs at step 4 or 6):** A pending, rejected or archived community, for example reached through an old link, shows "not available", and joining is refused.
- **E2 — Last community admin (occurs at A1.2):** The member is the community's last community admin. The system refuses to remove the membership and asks the member to promote another member first (UC-31).

**Post-condition(s):**  
The membership and the member count reflect the member's choice, and the community still has at least one community admin.

#### 3.4.24 UC-23 — Post in a Community and Read Its Feed

| Field | Description |
|---|---|
| **Use case ID** | UC-23 |
| **Use case name** | Post in a community and read its feed |
| **Goal / Purpose** | A community member shares content with the community and follows its discussion. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-11, FR-46, FR-48, FR-53 |

**Pre-condition(s):**  
The member is signed in. To post, the member belongs to the approved community.

**Main success flow:**

1. **Actor:** Opens the community page.
2. **System:** Shows the community feed, newest first, page by page.
3. **Actor:** Writes a post in the community composer, following the post rules, and publishes it.
4. **System:** Stores the post as a community post and shows it at the top of the community feed and on the member's profile. It also appears in the community members' home feeds and in Latest.
5. **System:** Makes the post searchable.

**Alternative flows:**

- **A1 — Only reading (branches from step 3):**
  1. The member scrolls the community feed without posting. Older posts load page by page.

**Exception / error flows (if applicable):**

- **E1 — Not a member (occurs at step 3):** The composer is not shown, and a direct request is refused with "join the community to post".
- **E2 — Invalid post (occurs at step 4):** The same rules and messages as UC-06 E1 – E3 apply.

**Post-condition(s):**  
The community post is visible in the community feed, on the author's profile, in search, in the members' home feeds and in Latest, until its author (UC-07) or a community admin of the community (UC-31) deletes it.

#### 3.4.25 UC-24 — Manage Community

| Field | Description |
|---|---|
| **Use case ID** | UC-24 |
| **Use case name** | Manage a community |
| **Goal / Purpose** | A community admin or an administrator keeps community details correct; an administrator archives communities that should close and deletes communities that should not exist. |
| **Actor(s)** | UT-04 — Administrator; UT-06 — Community Admin (own community only) |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-09, FR-49, FR-50, FR-53, FR-87 |

**Pre-condition(s):**  
The user is signed in as an administrator or as a community admin of the community, and the community is approved.

**Main success flow:**

1. **Actor:** Opens the community and selects "Edit".
2. **System:** Shows the name and description in an edit form.
3. **Actor:** Changes them and saves.
4. **System:** Checks that the name is unique among pending and approved communities, saves the changes and updates the search index.

**Alternative flows:**

- **A1 — Archive (branches from step 1, administrator only):**
  1. The administrator selects "Archive" and confirms.
  2. The system sets the community to *archived* and removes it and its posts from the directory, search, profiles and feeds. Joins and posts are refused, and the data is kept.
- **A2 — Delete (branches from step 1, administrator only):**
  1. The administrator selects "Delete" and confirms.
  2. The system deletes the community with its memberships and community posts, and removes them from the directory, search, profiles and feeds. Nothing is kept.

**Exception / error flows (if applicable):**

- **E1 — Name taken (occurs at step 4):** The system rejects the name and keeps the old one.
- **E2 — Not allowed (occurs at any step):** A member who is neither an administrator nor a community admin of the community does not see the actions, and a direct request is refused. A community admin who is not an administrator cannot archive (A1) or delete (A2).

**Post-condition(s):**  
The community shows the new details, or it is archived and hidden, or it no longer exists.

#### 3.4.26 UC-25 — Search Content

| Field | Description |
|---|---|
| **Use case ID** | UC-25 |
| **Use case name** | Search content |
| **Goal / Purpose** | A member finds posts, articles, issues, communities or users by keyword. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 (T-02 for the indexing infrastructure) |
| **Related functional requirement(s)** | FR-51, FR-52, FR-53 |

**Pre-condition(s):**  
The member is signed in. The search index is kept up to date automatically (FR-53).

**Main success flow:**

1. **Actor:** Enters a keyword in the search bar.
2. **System:** Returns the first page of matching posts, articles, issues, approved communities and users, ordered by relevance and then newest first, with the keyword highlighted.
3. **Actor:** Opens a result.

**Alternative flows:**

- **A1 — Filter (branches from step 2):**
  1. The member selects a content type, and a tag for articles or issues.
  2. The system shows only the matching results. The flow continues at step 3.
- **A2 — More results (branches from step 2):**
  1. The member moves to the next page, and the system shows it.
- **A3 — No results (branches from step 2):**
  1. The system shows "no results" and suggests checking the spelling or removing filters.

**Exception / error flows (if applicable):**

- **E1 — Search unavailable (occurs at step 2):** The system shows "search is temporarily unavailable". Other features keep working (NFR-22).

**Post-condition(s):**  
The member has found and opened content. No data is changed.

#### 3.4.27 UC-26 — View Recommendations

| Field | Description |
|---|---|
| **Use case ID** | UC-26 |
| **Use case name** | View recommendations |
| **Goal / Purpose** | A member discovers content and people that match their interests without searching. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-09 |
| **Related functional requirement(s)** | FR-54, FR-55, FR-56 |

**Pre-condition(s):**  
The member is signed in.

**Main success flow:**

1. **Actor:** Opens the home page.
2. **System:** Shows "Suggested for you": articles and issues not authored by the member that share at least one tag with the member's interest or interaction tags, newest first.
3. **System:** Shows "Who to follow": users who share an interest tag with the member or are followed by someone the member follows, excluding the member and users already followed.
4. **Actor:** Opens a suggested item, or follows a suggested user (UC-08).

**Alternative flows:**

- **A1 — No matching items (branches from step 2 or 3):**
  1. No item meets the rules, for example for a new member.
  2. The system fills the list with the newest articles and issues, or the users with the most followers.

**Exception / error flows (if applicable):**

- **E1 — Recommendations unavailable (occurs at step 2 or 3):** The widgets show a short message, and the rest of the page loads normally.

**Post-condition(s):**  
The member has seen recommendations and may have opened content or followed users.

#### 3.4.28 UC-27 — Get AI Media Inference

| Field | Description |
|---|---|
| **Use case ID** | UC-27 |
| **Use case name** | Get AI inference for an image or video |
| **Goal / Purpose** | A member gets an AI description or caption idea for media they want to post. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-57, FR-60, FR-61, FR-62, FR-63, FR-67, FR-69 |

**Pre-condition(s):**  
The member is signed in and has the post composer open.

**Main success flow:**

1. **Actor:** Attaches one or more images or a video, writes a prompt (e.g. "describe this demo") and selects "Ask AI".
2. **System:** Checks the media, accepts the request with status *pending* and shows it in the composer's status indicator. The member can keep working.
3. **System:** Sends the prompt and only the attached media to the External Model API.
4. **External Model API:** Returns its output.
5. **System:** Stores the output as an AI suggestion, sets the request to *completed* and shows it in the composer's status indicator.
6. **System:** Starts the review of the suggestion (includes UC-29).

**Alternative flows:**

- **A1 — First AI request (branches from step 1):**
  1. The member has not yet acknowledged the AI notice. The system explains that the prompt and media are sent to an external provider.
  2. If the member acknowledges, the flow continues at step 2. If not, nothing is sent and the use case ends.
- **A2 — Cancel (branches from step 2):**
  1. The member cancels the pending request.
  2. The system sets it to *cancelled* and discards any later result. The use case ends.
- **A3 — Member leaves the page (branches from step 2):**
  1. The request continues in the background.
  2. When the member opens the composer again, the completed suggestion waits in the suggestion list. The flow continues at step 6.

**Exception / error flows (if applicable):**

- **E1 — Provider error, unavailability or timeout (occurs at step 4):** The request is set to *failed* with an explanatory message. The member can retry or continue writing manually.
- **E2 — Rate limit reached (occurs at step 2):** The request is refused with "try again later".
- **E3 — Invalid media (occurs at step 2):** The file is rejected with a message stating the allowed types and sizes.

**Post-condition(s):**  
An AI suggestion labeled as AI-generated is waiting for review, or the request is *failed* or *cancelled*. Nothing has been published.

#### 3.4.29 UC-28 — Get AI Draft or Edit

| Field | Description |
|---|---|
| **Use case ID** | UC-28 |
| **Use case name** | Get an AI-generated post draft or edit |
| **Goal / Purpose** | A member gets help writing a new post or improving existing text. |
| **Actor(s)** | UT-02 — Member (primary), UT-05 — External Model API (secondary) |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-58, FR-59, FR-60, FR-61, FR-62, FR-63, FR-67, FR-69 |

**Pre-condition(s):**  
The member is signed in and has the post composer open, either for a new post or for editing one of their posts.

**Main success flow:**

1. **Actor:** Writes a prompt (e.g. "write a short post about my new tutorial") and selects "Generate draft".
2. **System:** Accepts the request with status *pending* and shows it in the composer's status indicator.
3. **System:** Sends the prompt to the External Model API.
4. **External Model API:** Returns a draft.
5. **System:** Stores it as an AI suggestion, sets the request to *completed* and starts the review (includes UC-29).

**Alternative flows:**

- **A1 — Edit existing text (branches from step 1):**
  1. The composer contains text, either a new draft or a post being edited (UC-07). The member writes an instruction (e.g. "make it shorter") and selects "Suggest edit".
  2. The system sends the text and the instruction. The result is stored as a suggestion and shown as a diff against the original. The flow continues at step 5.
- **A2 — First AI request (branches from step 1):** Same as UC-27 A1.
- **A3 — Cancel (branches from step 2):** Same as UC-27 A2.
- **A4 — Member leaves the page (branches from step 2):** Same as UC-27 A3.

**Exception / error flows (if applicable):**

- **E1 — Provider error, unavailability or timeout (occurs at step 4):** The request is set to *failed* with a message. The member's text is unchanged, and the member can retry.
- **E2 — Rate limit reached (occurs at step 2):** The request is refused with "try again later".

**Post-condition(s):**  
A draft or edit suggestion labeled as AI-generated is waiting for review, or the request is *failed* or *cancelled*. The original text is unchanged, and nothing has been published.

#### 3.4.30 UC-29 — Review AI Suggestion

| Field | Description |
|---|---|
| **Use case ID** | UC-29 |
| **Use case name** | Review an AI suggestion |
| **Goal / Purpose** | A member decides what happens to an AI suggestion, so that AI output is never published without their approval. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-10 |
| **Related functional requirement(s)** | FR-64, FR-65, FR-66, FR-67, FR-68 |

**Pre-condition(s):**  
A completed AI suggestion from UC-27 or UC-28 is waiting for review.

**Main success flow:**

1. **System:** Shows the suggestion labeled as AI-generated, as a preview or (for edits) as a diff, with "Accept", "Edit" and "Reject" options.
2. **Actor:** Selects "Accept".
3. **System:** Loads the suggestion into the composer: a draft fills it, and an edit replaces the text it was made from. Nothing is published.
4. **Actor:** Publishes the post (UC-06 step 3) or saves the edited post (UC-07 step 3).
5. **System:** Shows the "AI-assisted" label on the published post.

**Alternative flows:**

- **A1 — Edit before accepting (branches from step 2):**
  1. The member selects "Edit". The system opens the suggestion in an inline editor.
  2. The member changes the text and confirms. The system loads it into the composer, and the flow continues at step 4.
- **A2 — Reject (branches from step 2):**
  1. The member selects "Reject".
  2. The system discards the suggestion and leaves the composer unchanged. The use case ends.
- **A3 — Decide later (branches from step 2):**
  1. The member leaves without deciding.
  2. The suggestion stays in the composer's suggestion list until the member accepts or rejects it (FR-67). Nothing is published.

**Exception / error flows (if applicable):**

- **E1 — Publishing fails (occurs at step 4):** The text stays in the composer, and the error from UC-06 or UC-07 is shown.

**Post-condition(s):**  
Content is published only if the member accepted or edited the suggestion and then published it, and such a post carries the "AI-assisted" label. Rejected suggestions are discarded, and undecided ones are kept.

#### 3.4.31 UC-30 — Receive Notifications (optional)

| Field | Description |
|---|---|
| **Use case ID** | UC-30 |
| **Use case name** | Receive notifications |
| **Goal / Purpose** | A member learns about activity that concerns them, immediately or at the next visit. |
| **Actor(s)** | UT-02 — Member |
| **Related Project Plan task(s)** | T-11 |
| **Related functional requirement(s)** | FR-70 – FR-82 |

**Pre-condition(s):**  
The member has an account, and the optional notification module is enabled. The member may or may not have an open session.

**Main success flow:**

1. **System:** Detects an event caused by another user that concerns the member. The events are:
   - a reply to the member's comment or issue,
   - a solution proposed on the member's issue, or the member's solution accepted,
   - someone joining a community the member requested,
   - a decision on the member's community request.
2. **System:** Creates a notification of the matching type and delivers it within 2 s to all of the member's open sessions.
3. **System:** Increases the unread counter.
4. **Actor:** Opens the notification list.
5. **System:** Shows notifications newest first, page by page.
6. **Actor:** Selects a notification.
7. **System:** Opens the related content, marks the notification as read and decreases the counter.

**Alternative flows:**

- **A1 — No open session (branches from step 2):**
  1. The notification is stored.
  2. At the member's next sign-in it is listed, and the unread counter shows it.
- **A2 — Mark all as read (branches from step 5):**
  1. The member selects "Mark all as read".
  2. The system marks every notification as read and resets the counter.
- **A3 — Own action (branches from step 1):**
  1. The event was caused by the member on their own content.
  2. No notification is created. The use case ends.

**Exception / error flows (if applicable):**

- **E1 — Real-time connection lost (occurs at step 2):** The system reconnects automatically and then shows the notifications created while disconnected.

**Post-condition(s):**  
Every notification concerning the member has been delivered or stored, and the read state and the unread counter are correct.

#### 3.4.32 UC-31 — Manage Community Members

| Field | Description |
|---|---|
| **Use case ID** | UC-31 |
| **Use case name** | Manage community members |
| **Goal / Purpose** | A community admin keeps the community's members and posts in order and shares the admin role, so that the community always has an admin. |
| **Actor(s)** | UT-06 — Community Admin |
| **Related Project Plan task(s)** | T-08 |
| **Related functional requirement(s)** | FR-08, FR-83, FR-84, FR-85, FR-86, FR-53 |

**Pre-condition(s):**  
The user is signed in and is a community admin of the approved community.

**Main success flow:**

1. **Actor:** Opens the community's member list.
2. **System:** Shows the members page by page, each with their community role.
3. **Actor:** Selects a member and chooses "Make admin".
4. **System:** Gives the member the *admin* community role and shows it in the list.

**Alternative flows:**

- **A1 — Demote (branches from step 3):**
  1. The community admin selects a community admin (another one or themselves) and chooses "Make member".
  2. The system gives that person the *member* community role.
- **A2 — Remove a member (branches from step 3):**
  1. The community admin selects a member who is not a community admin, chooses "Remove" and confirms.
  2. The system removes the membership and decreases the member count. The removed member can join again (UC-22).
- **A3 — Delete a post (branches from step 1):**
  1. In the community feed, the community admin selects "Delete" on any post and confirms.
  2. The system deletes the post with its attachments, likes and comments, and removes it from the community feed, the author's profile and search.

**Exception / error flows (if applicable):**

- **E1 — Last community admin (occurs at A1.2):** The demotion would leave the community without a community admin. The system refuses and asks the community admin to promote another member first. Leaving (UC-22 E2) and removal are refused in the same way.
- **E2 — Target is a community admin (occurs at A2.2):** The system refuses the removal until that person is demoted (A1).
- **E3 — Not a community admin of this community (occurs at any step):** The actions are not shown, and a direct request is refused. This also applies to an administrator who is not a community admin of the community, and to posts outside the community.
- **E4 — Last community admin's account deleted (occurs in UC-05):** The system makes the longest-standing member (the earliest to join) a community admin. If no member is left, the system archives the community.

**Post-condition(s):**  
The community's members, roles and posts reflect the community admin's actions, and the approved community still has at least one community admin.
