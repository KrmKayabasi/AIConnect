# Endpoint catalogue — WBS-3.3b

AI Connect · issue #32 · revised 21 November 2026 (community admins, #29; text safety, NFR-04), 23 December 2026 (article and community covers) and 24 December 2026 (saved items) · **Review draft**

This catalogue connects the [Requirements Specification](../requirement_spec_v1.0.md#21-functional-requirements)
to resource endpoints for the backend modules. Read it with the
[API conventions](README.md), [ERD](../design/ERD.md) and the implemented
[Account contract](account.md). It specifies contracts for future module work;
it does not claim that every endpoint is implemented.

The current [OpenAPI file](openapi.json) remains the source of truth for implemented
operations. WBS-4.1a implements registration, login, refresh and current user;
WBS-4.1b adds logout, session revocation, refresh rotation and login rate limiting.
WBS-8.1 implements the Community table, community posts, the community feed and
post deletion by a community admin (FR-85).
WBS-7.1 implements issues, threaded replies, proposed solutions, status and
acceptance.
WBS-9.2a implements keyword search (`GET /search`).
The AI model-selection helpers require bearer authentication as of WBS-4.2;
their remaining error-contract discrepancy is recorded in [Review items](#review-items).
All other operations below are planned. Proposed schema names describe payloads;
they are not additional Pydantic classes introduced by this documentation PR.

**Modules:** [Account](#account) · [Post & Feed](#post--feed) ·
[Article and Taxonomy](#article-and-taxonomy) · [Issue](#issue) ·
[Community](#community) · [Search](#search) · [Recommendation](#recommendation) ·
[AI Assistant](#ai-assistant) · [Notification](#notification-optional) ·
[Saved items](#saved-items).
See also [FRs without their own endpoint](#frs-without-an-endpoint-of-their-own),
[validation](#validation-snapshot) and [review items](#review-items).

## Reading the tables

- **Paths:** prepend `/api/v1` to every path below, including the WebSocket path.
  Root `/health` and `/ping` probes are infrastructure operations, outside the FR catalogue.
- **Roles:** there are two kinds of role. The **platform role** (`users.role_id`,
  `member` or `admin`) applies to the whole platform; the **community role**
  (`community_memberships.role`, `member` or `admin`) applies to one community.
  Neither grants the rights of the other, and there is no moderator role.
  - `member` means any signed-in member, including a platform `admin`.
  - “Administrator” or “platform administrator” means platform role `admin`.
    Platform administrators gain no right to edit/delete another author's content
    or account, and no community-admin right in a community they do not administer.
  - “Community member” means a member who joined that community (community role
    `member` or `admin`).
  - “Community admin” means a member whose community role is `admin` in **that**
    community. A community admin moderates only inside it: they manage its members
    and may delete its posts; they have no extra right anywhere else.
  - “Author” means the author of the resource being changed; “issue author” means
    the parent issue's author.
- **Authentication:** all REST operations require bearer access authentication
  except register/login and cookie-authenticated refresh. Request bodies never
  select the caller's user ID, role, owner or notification recipient.
- **Common errors:** bearer operations can return `401 token_invalid` or
  `401 token_expired`. All REST operations can return `503 service_unavailable`;
  malformed bodies, UUIDs, enum values, cursors and query bounds return
  `422 validation_error` when applicable. The **Error codes** column lists
  additional/domain errors; “Common only” refers to this paragraph. Status
  mappings and the shared `ErrorResponse` envelope are defined in WBS-3.3a:
  `forbidden` → 403, `not_found` → 404, `conflict` → 409,
  `rate_limited` → 429 with `Retry-After`, and `bad_request` → 400.
- **Pagination:** `C` means `cursor?`, `limit=20` (1–50), returning
  `CursorPage[T] {items, next_cursor}`. `P` means `page=1`, `size=20` (1–50),
  returning `Page[T] {items, total, page, size}`. Only search and administrator
  queues use `P`. All newest-first collections use `C`, with a stable timestamp/ID
  order (`created_at` by default; publication/relation time where stated).
  An empty collection returns 200 with `items: []`;
  missing parent resources return `not_found`, not an empty success.
- **Writes:** a successful creation returns 201, a read/update returns 200 and
  a deletion with no representation returns 204 with no body. PUT relation
  endpoints explicitly distinguish first creation from an idempotent repeat.
  A 204 deletion may remove a row or preserve a thread placeholder as specified.
  Unlike/unfollow return 200 with the resulting relation state and counts.
  Pure state replacement uses `PUT …/status`; suggestion decisions and community
  reviews use PATCH because they can also supply `content` or `rejection_reason`.
- **Payloads:** bodies are JSON unless explicitly `multipart/form-data`.
  `?` means optional; omitted PATCH fields stay unchanged. PATCH requires at least
  one documented field; fields without `?` are required for that operation.
  Null is accepted only where explicitly documented. Array IDs are UUIDs;
  timestamps use UTC `Z`. Reject unknown write fields and invalid references with
  field-specific errors. Response URLs for media are short-lived presigned
  URLs, never object keys or permanent storage paths. Upload limits and text
  limits left open by the Requirements Spec remain Design Spec decisions.
- **Shared user summary:** `UserSummary` is `{id, username, display_name,
  avatar_url, followed_by_me}`. `followed_by_me` is a non-null boolean computed
  for the authenticated caller, including in follower/following lists; it is
  false for the caller's own summary. It never includes email, password/hash or
  session data. The richer `UserResponse` is restricted to authentication and
  the caller's own user.

### Rendering user text (NFR-04)

- User text is stored as entered, after normalization only (line endings, control
  characters, trimming, length). The backend never returns HTML built from user text.
- Plain-text fields (post and comment bodies, display names, bios, titles, community
  names and descriptions, topic and tag names) are rendered as React text, never
  through `dangerouslySetInnerHTML`; the frontend ESLint rule `react/no-danger`
  enforces this.
- Markdown fields (article bodies, issue descriptions, replies and solutions) are
  rendered by one shared component, used for the editor preview and the published
  view (FR-23). Raw HTML in the Markdown is not rendered, and link and image targets
  other than `http`, `https` and `mailto` are dropped. An uploaded image of an article
  is written `![text](media:<id>)`; the component replaces that reference with the
  `https` address the API sent for it, and drops it when there is none.
- WBS-6.2 and WBS-7.2 should use `react-markdown` to build React elements with
  raw HTML skipped and URL targets restricted to the schemes above. This works
  with `react/no-danger`. If the shared renderer instead produces an HTML string,
  sanitize it with DOMPurify using the same scheme allow-list. Only that component
  may have a scoped lint exception.
- Search highlights never contain markup. The highlighter escapes the text
  (`encoder: "html"`) and marks matches with `<mark>` tags; the backend splits each
  fragment on those tags, unescapes the pieces and returns plain-text segments
  (`{text, match}`), the "highlight ranges" option. The page renders the segments as
  React text and marks the `match: true` runs itself. Because the encoder escapes
  user text, a `<mark>` typed by a user is returned as text, never taken for a tag.
- Test payloads: `tests/security/xss_payloads.txt`.

## Account

Owning module/tag: `account`. The first four rows below match WBS-4.1a and the
current OpenAPI operation methods, paths, request fields and success schemas.
Login's `rate_limited` response, logout, revocation checks and refresh rotation
are implemented by WBS-4.1b. Profile, avatar and account deletion are WBS-4.3 work.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| POST | `/auth/register` | Guest | `RegisterRequest {username, email, password}` | **201** `UserResponse`; no tokens/cookie | `conflict`; `validation_error`; `rate_limited` (IP locked out of sign-in) | FR-01 |
| POST | `/auth/login` | Guest with a registered account | `LoginRequest {identifier, password}`; identifier is username **or** email | **200** `AccessTokenResponse`; sets refresh cookie | `invalid_credentials`; `validation_error`; `rate_limited` | FR-02 |
| POST | `/auth/refresh` | Valid refresh-cookie holder; no bearer required | `refresh_token` cookie; no body | **200** `AccessTokenResponse` | `token_invalid`; `token_expired` | FR-03 |
| GET | `/users/me` | Member | None | **200** `UserResponse` | Common only | FR-05 |
| POST | `/auth/logout` | Member, current session only | Bearer token; refresh cookie if present; no body | **204**, no body; clears refresh cookie | Common only | FR-04 |
| GET | `/users/{user_id}` | Member | Path user UUID | **200** `UserProfileResponse` | `not_found` | FR-05 |
| GET | `/users/by-username/{username}` | Member | Path username; case-insensitive lookup | **200** `UserProfileResponse` | `not_found` | FR-05 |
| PATCH | `/users/me` | Member, own account | `ProfileUpdate {display_name?, bio?, interest_tag_ids?}` | **200** `UserProfileResponse` | `validation_error` | FR-06 |
| PUT | `/users/me/avatar` | Member, own account | Multipart `file`: image | **201** first upload / **200** replacement, `AvatarResponse` | `validation_error` | FR-07 |
| DELETE | `/users/me/avatar` | Member, own account | None | **204**, no body | Common only | FR-07 |
| POST | `/users/me/deletion` | Member, own account | `DeleteAccountRequest {password}`; re-authenticate with current password | **204**, no body; clears refresh cookie | `403 invalid_credentials`; `validation_error`; `rate_limited` | FR-10 |
| GET | `/users/me/ai-notice` | Member | None | **200** `AINoticeResponse` | Common only | FR-69 |
| PUT | `/users/me/ai-notice` | Member | `AINoticeAcknowledgement {acknowledged: true}` | **200** `AINoticeResponse` | `validation_error` | FR-69 |

**Account payloads and behavior**

- Implemented `UserResponse` is exactly `{id, username, email, display_name, role,
  avatar_url}`. Registration returns this object directly, not `{user: ...}`.
  It assigns `member` and `display_name = username`; username/email uniqueness
  ignores case, and stored email is lowercase. The provisional password policy
  is 8–128 characters and different from username/email. No password/hash is returned.
- Implemented `AccessTokenResponse` is `{access_token, token_type: "bearer",
  expires_in, user: UserResponse}`. Default `expires_in` is 900 seconds. Refresh
  tokens travel only in the HttpOnly, SameSite=Strict cookie at `/api/v1/auth`
  (7-day Max-Age; Secure in production). Registration ends at sign-in (UC-01).
- `UserProfileResponse` is a **different, public-to-members** profile DTO:
  `{id, username, display_name, bio, avatar_url, interest_tags, follower_count,
  following_count, followed_by_me}`. It omits email. `followed_by_me` has the same
  caller-relative meaning as in `UserSummary`. Load its three newest-first
  collections from `/users/{user_id}/posts`, `/users/{user_id}/articles` and
  `/users/{user_id}/issues`,
  defined in their owning modules below. Static `/users/me` and
  `/users/by-username/...` routes must be matched before `/users/{user_id}`.
- Profile PATCH never accepts username, email or role. Interest IDs must already
  exist in Article's shared tag taxonomy. `interest_tag_ids: []` clears interests;
  `bio: null` clears bio. Avatar replacement publishes the new URL only on success;
  a failed upload keeps the previous avatar. `AvatarResponse` contains `avatar_url`.
- Account deletion requires both a valid bearer token and verification of the
  current password in the same request. A wrong password returns 403
  `invalid_credentials` (without `WWW-Authenticate`) without changing any data.
  The password is write-only,
  never logged or echoed; the UI asks for it after showing the deletion warning.
  `POST /users/me/deletion` avoids relying on DELETE request bodies; there is no
  `DELETE /users/me` contract or `confirm` flag. Successful deletion revokes
  **all** the member's sessions, removes authored content and media, and applies
  thread placeholder rules before removing the user.
  Communities they requested remain with the nullable requester link; it does not
  grant another member authority over those communities. Successful sign-out
  revokes only the current `sid`, leaving other device sessions valid.
- `AINoticeResponse` contains the notice text and nullable
  `ai_notice_acknowledged_at`. It explains that the submitted prompt/media goes
  to an external provider. Acknowledgement records a server timestamp once;
  repeating it is idempotent. The AI service reads this state through Account's
  public API before admitting any model request.

## Post & Feed

Owning module/tag: `post`. Account profile collections and Community feeds below
belong to this module; they must not be reimplemented in Account or Community.
WBS-5.2 implements the follow/unfollow writes and follower/following lists;
the [follow contract](follows.md) specifies their counts, cursor behavior and
shared public APIs used by profiles and the upcoming feed.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| POST | `/media` | Member | Multipart `file`: image or video | **201** `MediaResponse` (unattached) | `validation_error` | FR-11, FR-22, FR-49, FR-57 |
| DELETE | `/media/{media_id}` | Member, media owner | Unattached media UUID | **204**, no body | `forbidden`; `not_found`; `conflict` if attached to a post, article, issue or community | FR-11, FR-22, FR-49, FR-57 |
| POST | `/posts` | Member; also joined community member when `community_id` is supplied | `PostCreate {body?, media_ids?, community_id?, ai_suggestion_id?}` | **201** `PostResponse` | `validation_error`; `forbidden`; `not_found`; `conflict` | FR-11, FR-48, FR-68 |
| GET | `/posts/{post_id}` | Member | Path post UUID | **200** `PostResponse` | `not_found` | FR-12 |
| PATCH | `/posts/{post_id}` | Author | `PostUpdate {body?, ai_suggestion_id?}`; text/provenance only; at least one field | **200** `PostResponse` | `forbidden`; `not_found`; `validation_error`; `conflict` | FR-08, FR-13, FR-68 |
| DELETE | `/posts/{post_id}` | Author, or a community admin of the post's community | None | **204**, no body; deletes the post with its comments | `forbidden`; `not_found` | FR-08, FR-14, FR-85 |
| GET | `/users/{user_id}/posts` | Member | `C`; path author UUID | **200** `CursorPage[PostResponse]` | `not_found` | FR-05, FR-12, FR-48, FR-50 |
| GET | `/feed` | Member | `C` | **200** `CursorPage[PostResponse]` | Common only | FR-21 |
| GET | `/feed/latest` | Guest or Member | `C`; bearer token optional | **200** `CursorPage[PostResponse]` | `token_invalid` or `token_expired` only when a bad token is sent | FR-88 |
| PUT | `/users/{user_id}/followers/me` | Member, following another user | None; caller becomes follower of target | **201** new / **200** existing `FollowResponse` | `not_found`; `validation_error` for self-follow | FR-15 |
| DELETE | `/users/{user_id}/followers/me` | Member, own follow relation | None | **200** `FollowResponse`; repeated unfollow returns the unchanged state | `not_found` for target user | FR-15 |
| GET | `/users/{user_id}/followers` | Member | `C` | **200** `CursorPage[UserSummary]` | `not_found` | FR-16 |
| GET | `/users/{user_id}/following` | Member | `C` | **200** `CursorPage[UserSummary]` | `not_found` | FR-16 |
| PUT | `/posts/{post_id}/likes/me` | Member | None | **201** new / **200** existing `LikeResponse` | `not_found` | FR-17 |
| DELETE | `/posts/{post_id}/likes/me` | Member, own like | None | **200** `LikeResponse`; repeated unlike returns the unchanged state | `not_found` for post | FR-17 |
| GET | `/posts/{post_id}/comments` | Member | `C`; root comments, newest first | **200** `CursorPage[CommentResponse]` | `not_found` | FR-12, FR-18, FR-20 |
| POST | `/posts/{post_id}/comments` | Member | `CommentCreate {body, parent_id?}` | **201** `CommentResponse` | `not_found`; `validation_error`; `conflict` for placeholder parent | FR-18 |
| GET | `/comments/{comment_id}/replies` | Member | `C`; children in chronological order | **200** `CursorPage[CommentResponse]` | `not_found` | FR-12, FR-18, FR-20 |
| PATCH | `/comments/{comment_id}` | Author | `CommentUpdate {body}` | **200** `CommentResponse` | `forbidden`; `not_found`; `conflict` for placeholder | FR-08, FR-19 |
| DELETE | `/comments/{comment_id}` | Author | None | **204**, no body | `forbidden`; `not_found`; `conflict` for existing placeholder | FR-08, FR-20 |
| GET | `/communities/{community_id}/posts` | Member, including non-joined readers | `C`; approved community only | **200** `CursorPage[PostResponse]` | `not_found` | FR-46, FR-48, FR-50 |

**Post payloads and behavior**

- `MediaResponse` contains `{id, kind, content_type, size_bytes, url, preview_url}`; the
  signed URLs expire. They stay the same for half of their lifetime, so a browser can cache
  the file. Every image is converted to WebP on upload, at most 2560 px on its longer side,
  and the original is not kept; an animated WebP keeps only its first frame. `preview_url`
  is a copy of at most 1280 px for cards and lists, and null for a smaller image or a
  video. Uploads initially have no `post_id`. A post may attach only the
  caller's valid media; a file has one use: a post, an article, an issue or a community cover. Attachment order follows
  `media_ids`. A cleanup job can remove abandoned uploads without a user endpoint.
- Creating a post requires nonblank text or an attachment. Attachments are images
  and **at most one video**, mixed in any order. The image count/type/size and post-length
  limits are validated server-side, including text/attachment validity after a
  text update. The ERD's “at most 4” note is provisional;
  the Design Spec owns the final value, not this catalogue. PATCH cannot replace
  attachments or move a post between community/home feeds.
  An omitted `body` keeps the current text; `body: null` is invalid. An empty or
  whitespace-only `body` clears text only if the post retains valid media;
  otherwise return 422 `validation_error` naming `body`. An empty PATCH object is
  also 422. Supplying provenance without `body` leaves the text unchanged.
- `PostResponse` includes `{id, author: UserSummary, body, media, created_at,
  edited_at, community_id, community, ai_assisted, like_count, comment_count,
  liked_by_me}`. `community` is `{id, name}` or null, so a card can name it.
  Load the thread from its comments/replies endpoints. Text edits set `edited_at`.
- `/feed` contains the caller's own and followed users' **non-community** posts and
  all posts of the approved communities the caller joined. A followed user's post in
  another community is left out. `/feed/latest` contains everyone's posts from
  profiles and approved communities; without a token `liked_by_me` and
  `followed_by_me` are false. Both are newest first. Author-profile posts include posts from approved communities; a
  community feed includes that community's posts only. Archived-community posts
  disappear from all of them, detail views, search and recommendations.
  All operations targeting such posts or their comments/replies, including
  likes, unlikes, comment creation/edits/deletion and post edits/deletion, return
  404 `not_found`, even to the author or an existing community member. Check
  visibility before authorization or mutation; hiding is not limited to reads.
- `FollowResponse` is `{follower_id, followee_id, followed_by_me,
  follower_following_count, followee_follower_count}`; IDs identify the caller
  and target, and both counts are the resulting totals. DELETE returns
  `followed_by_me: false`; repeated PUT/DELETE never creates duplicate relations
  or changes counts again.
  `LikeResponse` contains `{post_id, liked_by_me, like_count}`; repeated PUT never
  creates another like; DELETE returns `liked_by_me: false` and the current count,
  including on repeats. Follower/following lists are ordered by relation creation,
  with the user UUID as the stable tie-breaker.
- Thread rows include `{id, parent_id, author, body, created_at, edited_at,
  deleted_at, reply_count}`. Root pages are newest first; child replies are oldest
  first within their parent, satisfying FR-18. Both use opaque cursor pages;
  reply cursors advance **forward** through `(created_at, id)`, not offset pages.
  A parent must belong to the same post. No endpoint returns an unbounded recursive
  thread: clients load each level through the appropriate page.
- Deleting a leaf comment removes it. Deleting one with replies retains
  `author: null`, `body: null`, `deleted_at` and the tree; the UI renders `[deleted]`.
  A placeholder cannot be edited, deleted again or replied to. Post deletion
  removes its media objects, likes and complete comment tree.
- Supplying `ai_suggestion_id` on create/edit requires a caller-owned suggestion
  already `accepted` or `edited`. The normal Post write is the only publication
  step; it records provenance and sets `ai_assisted`, even if the member further
  adjusts the composer text. The service updates the suggestion's
  `resulting_post_id` through AI's public API, without foreign model imports.
  A suggestion is single-use: if `resulting_post_id` is already set, **any** second
  POST/PATCH using its ID returns 409 `conflict` with `ai_suggestion_id` named in
  `errors`, even for the same resulting post. Concurrent uses must
  atomically claim it with the Post write; only one succeeds and a failed write
  leaves it unconsumed. Deleting the resulting post does not make it reusable.
  A `post_edit` suggestion used by PATCH must have a `source_post_id` equal to
  the path `post_id`; a missing/mismatched source returns 422 `validation_error`
  on `ai_suggestion_id`. A suggestion bound to an existing source post cannot
  be used by POST (422 `validation_error` on `ai_suggestion_id`); edits of unsaved
  composer text with no source may be used by POST. The AI module must retain
  this validated source binding and consumption state even after a resulting
  post is deleted; a nullable foreign key alone
  is not a sufficient single-use guard.

## Article and Taxonomy

Owning module/tag: `article`. Shared topics/tags serve articles, issue tags and
profile interest pickers. Administrators manage the taxonomy; being an
administrator does not confer article edit/delete rights.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| POST | `/articles` | Member | `ArticleCreate {title, body_md, topic_id, tag_ids}` | **201** `ArticleResponse`, published | `validation_error` (including unknown topic/tag IDs) | FR-22 |
| GET | `/articles/{article_id}` | Member; author only for a draft | Path article UUID | **200** `ArticleResponse` | `not_found` | FR-26 |
| PATCH | `/articles/{article_id}` | Author | `ArticleUpdate {title?, body_md?, topic_id?, tag_ids?}` | **200** `ArticleResponse` | `forbidden`; `not_found`; `validation_error` | FR-08, FR-24 |
| DELETE | `/articles/{article_id}` | Author | None | **204**, no body | `forbidden`; `not_found` | FR-08, FR-25 |
| GET | `/articles` | Member | `C`, `topic_id?`, `tag_id?` | **200** `CursorPage[ArticleSummary]` | Common only | FR-27 |
| GET | `/users/{user_id}/articles` | Member | `C`; published articles by this author | **200** `CursorPage[ArticleSummary]` | `not_found` | FR-05, FR-26 |
| GET | `/topics` | Member | None; complete alphabetical set | **200** `TopicListResponse {items: [TopicResponse]}`; unpaged | Common only | FR-22, FR-28 |
| POST | `/topics` | Administrator | `TopicCreate {name, description?}` | **201** `TopicResponse` | `forbidden`; `conflict`; `validation_error` | FR-09, FR-28 |
| PATCH | `/topics/{topic_id}` | Administrator | `TopicUpdate {name}` | **200** `TopicResponse` | `forbidden`; `not_found`; `conflict` | FR-09, FR-28 |
| DELETE | `/topics/{topic_id}` | Administrator | None | **204**, no body | `forbidden`; `not_found`; `conflict` if referenced | FR-09, FR-28 |
| GET | `/tags` | Member | None; complete alphabetical set | **200** `TagListResponse {items: [TagResponse]}`; unpaged | Common only | FR-06, FR-22, FR-29, FR-30 |
| POST | `/tags` | Administrator | `TagCreate {name}` | **201** `TagResponse` | `forbidden`; `conflict`; `validation_error` | FR-09, FR-29 |
| PATCH | `/tags/{tag_id}` | Administrator | `TagUpdate {name}` | **200** `TagResponse` | `forbidden`; `not_found`; `conflict` | FR-09, FR-29 |
| DELETE | `/tags/{tag_id}` | Administrator | None | **204**, no body | `forbidden`; `not_found`; `conflict` if referenced by articles/issues/profiles (current FR-29) | FR-09, FR-29 |

**Article payloads and behavior**

- Publication requires a nonblank title/body, one existing topic and at least one
  existing tag, with up to five distinct tags by default. The default limits are
  200 characters for a title, 50,000 for the normalized Markdown source and 200
  for its plain-text excerpt. `ArticleResponse` includes `{id, author, title, body_md, media,
  topic, tags, status, published_at, created_at, edited_at}`; the UI renders the
  Markdown as described in [Rendering user text](#rendering-user-text-nfr-04).
  Lists contain summaries/excerpts rather than full bodies. `ArticleSummary` replaces
  `body_md` with `excerpt` and `cover_image_url`: the first image in the Markdown that
  can be shown (an `http` or `https` target or an uploaded image), or null. It is read
  from the body on each request and not stored. Applying
  both topic and tag filters means intersection. Lists are newest published first,
  using `(published_at, id)` as their publication-order cursor key; the same
  no-duplicate cursor principle applies as for creation-time lists.
- Uploaded images: the client sends the file to `POST /media` and writes
  `![text](media:<id>)` in `body_md`. Creating or editing the article attaches the images
  the body names. They must be unattached image uploads of the author, at most 20 by
  default (`ARTICLE_MAX_IMAGES`); anything else is a `validation_error` on `body_md`. An
  image the edited body no longer names is deleted, and deleting the article deletes all
  of them. `ArticleResponse.media` lists them as `MediaResponse`, whose `url` is signed
  and expires (NFR-05), so clients never store it in the text.
- Content responses consistently use nullable `edited_at` for the last explicit
  content edit, initially null; this applies to articles as well as posts/issues
  and thread nodes. An internal ORM `updated_at` audit column is not the public
  edit marker and must not mark a status-only transition as a text edit.
- ERD article statuses are `draft` and `published`. FR-22 creates a published
  article; this issue does not invent a draft-save/unpublish workflow. If draft
  rows exist internally, only their author can read them and they stay out of
  profile lists, search and recommendations. FR-23 preview is frontend-only.
- Taxonomy responses contain `{id, name, slug}`; topics also have `description`.
  The service assigns slugs; request bodies do not select them. Names must be
  unique under the service's normalized comparison, in addition to ERD indexes.
- Topic/tag lists return the complete small taxonomy for pickers, sorted by
  case-insensitive `name` ascending, then `id` as a tie-breaker; empty sets return
  `{items: []}`. They have no cursor, page or implicit truncation.
- Reject deleting a topic used by articles or a tag used by articles/issues/profiles
  before a database cascade can silently erase content assignments. A 409 names
  the affected field and reports those usage counts in `detail`/`errors`.
  Current FR-29 explicitly includes profile usage; blocked deletion leaves all
  assignments unchanged. The review's proposed automatic removal of profile
  links requires a Requirements Spec amendment; see the open alignment item.

## Issue

Owning module/tag: `issue`. “Author” on reply/solution rows means that reply's or
solution's author, not automatically the parent issue author.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| POST | `/issues` | Member | `IssueCreate {title, body_md, tag_ids}` | **201** `IssueResponse`, `status=open` | `validation_error`, also for unknown tag IDs | FR-30 |
| GET | `/issues/{issue_id}` | Member | Path issue UUID | **200** `IssueResponse` | `not_found` | FR-31 |
| GET | `/issues` | Member | `C`, `tag_id?`, `status?` (`open`, `closed`) | **200** `CursorPage[IssueSummary]` | Common only | FR-40 |
| GET | `/users/{user_id}/issues` | Member | `C` | **200** `CursorPage[IssueSummary]` | `not_found` | FR-05, FR-31 |
| PATCH | `/issues/{issue_id}` | Author; issue must be open | `IssueUpdate {title?, body_md?, tag_ids?}` | **200** `IssueResponse` | `forbidden`; `not_found`; `conflict` if closed; `validation_error` | FR-08, FR-36 |
| DELETE | `/issues/{issue_id}` | Author, open or closed | None | **204**, no body | `forbidden`; `not_found` | FR-08, FR-37 |
| PUT | `/issues/{issue_id}/status` | Issue author | `IssueStatusUpdate {status: open or closed}` | **200** `IssueResponse`; repeating the current status is a no-op | `forbidden`; `not_found`; `validation_error` | FR-35 |
| GET | `/issues/{issue_id}/replies` | Member | `C`; root replies, newest first | **200** `CursorPage[IssueReplyResponse]` | `not_found` | FR-31, FR-32, FR-38 |
| POST | `/issues/{issue_id}/replies` | Member; issue must be open | `IssueReplyCreate {body, parent_id?}`; body is Markdown | **201** `IssueReplyResponse` | `not_found`; `conflict` if closed/placeholder; `validation_error` | FR-32 |
| GET | `/issue-replies/{reply_id}/replies` | Member | `C`; children in chronological order | **200** `CursorPage[IssueReplyResponse]` | `not_found` | FR-31, FR-32, FR-38 |
| PATCH | `/issue-replies/{reply_id}` | Author; parent issue must be open | `IssueReplyUpdate {body}` | **200** `IssueReplyResponse` | `forbidden`; `not_found`; `conflict` if closed/placeholder | FR-08, FR-36 |
| DELETE | `/issue-replies/{reply_id}` | Author, open or closed | None | **204**, no body | `forbidden`; `not_found`; `conflict` for existing placeholder | FR-08, FR-38 |
| GET | `/issues/{issue_id}/solutions` | Member | `C`, newest first | **200** `CursorPage[SolutionResponse]` | `not_found` | FR-31, FR-33, FR-34 |
| POST | `/issues/{issue_id}/solutions` | Member; issue must be open | `SolutionCreate {body_md}` | **201** `SolutionResponse` | `not_found`; `conflict` if closed; `validation_error` | FR-33 |
| PATCH | `/issue-solutions/{solution_id}` | Author; parent issue must be open | `SolutionUpdate {body_md}` | **200** `SolutionResponse` | `forbidden`; `not_found`; `conflict` if closed; `validation_error` | FR-08, FR-36 |
| DELETE | `/issue-solutions/{solution_id}` | Author, open or closed | None | **204**, no body | `forbidden`; `not_found` | FR-08, FR-39 |
| PUT | `/issues/{issue_id}/accepted-solution` | Issue author; issue must be open | `AcceptedSolutionUpdate {solution_id}` | **201** first acceptance / **200** replacement or repeat, `AcceptedSolutionResponse` | `forbidden`; `not_found`; `conflict` if closed; `validation_error` for an unknown solution or one of another issue | FR-34 |
| DELETE | `/issues/{issue_id}/accepted-solution` | Issue author; issue must be open | None | **200** `AcceptedSolutionResponse` with `accepted_solution: null`; repeat is a no-op | `forbidden`; `not_found`; `conflict` if closed | FR-34 |

**Issue payloads and behavior**

- `IssueResponse` includes `{id, author, title, body_md, media, tags, status, created_at,
  edited_at, closed_at, reply_count, solution_count, accepted_solution}`.
  `accepted_solution` is a `SolutionResponse` or null and is fetched independently
  of the current solutions page, so it can always be highlighted at the top.
  The UI renders that ID only once if it also occurs in the normal paged list.
  `reply_count` counts live replies (not `[deleted]` placeholders); `solution_count`
  counts all proposed solutions.
- `IssueSummary` is `IssueResponse` without `body_md`, `media` and `accepted_solution`.
  Issue lists are newest first by `(created_at, id)`; `tag_id` and `status` filters
  intersect. Solution lists are newest first by `(created_at, id)`.
- Uploaded images in the description work as in articles: `![text](media:<id>)`, at most
  20 by default (`ISSUE_MAX_IMAGES`). Solutions and replies take no uploaded images.
- Text is normalized like article bodies. Defaults: title 1–200 characters
  (single line), description 1–50,000, solution 1–20,000, reply 1–10,000, and
  1–5 distinct existing tags (`ISSUE_TITLE_MAX_LENGTH`, `ISSUE_BODY_MAX_LENGTH`,
  `ISSUE_SOLUTION_MAX_LENGTH`, `ISSUE_REPLY_MAX_LENGTH`, `ISSUE_MAX_TAGS`). `IssueUpdate` needs at least
  one field; a text or tag change sets `edited_at`, resubmitting the same values
  does not.
- Checks run in the order: issue or solution missing (404) → not the author or
  issue author (403) → closed issue (409) → invalid reference (422).
- Reply nodes have the same structural fields/placeholder rules as post comments,
  but their body is Markdown. Parents must belong to the same issue; child pages
  advance oldest first with a cursor, not offsets. `SolutionResponse` contains
  `{id, issue_id, author, body_md, is_accepted, accepted_at, created_at, edited_at}`.
  `AcceptedSolutionResponse` is `{issue_id, accepted_solution: SolutionResponse or null}`.
- Closed means read-only for new replies/solutions and text edits. **Own-content
  deletion remains allowed while closed**, including deletion of the accepted
  solution, which leaves the issue with no accepted solution. Only the issue author
  closes/reopens; reopening clears `closed_at` and keeps the accepted solution.
- Acceptance is atomic: the selected solution must belong to this issue, and any
  previous acceptance is cleared in the same transaction. Repeating the same
  selection does not add a second acceptance. Setting status/acceptance or making
  a placeholder must not set the text `edited_at` marker.
  Clearing acceptance leaves the solution itself intact, sets its `is_accepted`
  to false and `accepted_at` to null, and does not close/reopen the issue. The
  issue author must reopen a closed issue before selecting or clearing acceptance.

## Community

Owning module/tag: `community`. Requests and approved communities are lifecycle
views of the **same `communities` row**, not a separate request table. A request ID
becomes the community ID when approved. The public resource name is `community`.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| POST | `/community-requests` | Member | `CommunityRequestCreate {name, description}` | **201** `CommunityRequestResponse`, `status=pending` | `conflict` for reserved name; `validation_error` | FR-41 |
| GET | `/users/me/community-requests` | Member, own requests | `C` | **200** `CursorPage[CommunityRequestResponse]` | Common only | FR-42 |
| GET | `/community-requests/{request_id}` | Requester or platform administrator | Path request/community UUID | **200** `CommunityRequestResponse` | `not_found` when missing or not visible | FR-42 |
| GET | `/admin/community-requests` | Platform administrator | `P`, `status?` (`pending`, `approved`, `rejected`, `archived`); omitted means all; oldest first | **200** `Page[CommunityRequestResponse]` | `forbidden` | FR-09, FR-43 |
| PATCH | `/admin/community-requests/{request_id}` | Platform administrator | `CommunityReview {status: approved or rejected, rejection_reason?}` | **200** `CommunityRequestResponse` | `forbidden`; `not_found`; `conflict` if no longer pending; `validation_error` | FR-09, FR-43, FR-44 |
| GET | `/communities` | Member | `C`; approved, non-archived only | **200** `CursorPage[CommunityResponse]` | Common only | FR-45, FR-50 |
| GET | `/communities/{community_id}` | Member, whether joined or not | Path approved community UUID | **200** `CommunityResponse` | `not_found` for pending/rejected/archived | FR-46, FR-50 |
| PUT | `/communities/{community_id}/members/me` | Member | None | **201** new / **200** existing `MembershipResponse` | `not_found` for unavailable community | FR-47 |
| DELETE | `/communities/{community_id}/members/me` | Member, own membership | None | **204**, no body; repeated leave has no effect; members of an archived community can still leave | `not_found` for a missing, pending or rejected community; `conflict` if the caller is the last community admin of an approved community | FR-47, FR-86 |
| GET | `/communities/{community_id}/members` | Member | `C`; newest joined first | **200** `CursorPage[MemberResponse]` | `not_found` for unavailable community | FR-84 |
| PUT | `/communities/{community_id}/members/{user_id}/role` | Community admin of this community | `CommunityRoleUpdate {role: member or admin}` | **200** `MembershipResponse`; repeating the current role has no effect | `forbidden`; `not_found` for unavailable community or non-member; `conflict` if it would demote the last community admin | FR-83, FR-86 |
| DELETE | `/communities/{community_id}/members/{user_id}` | Community admin of this community | None | **204**, no body | `forbidden`; `not_found` for unavailable community or non-member; `conflict` if the target is a community admin (including the last one) | FR-84, FR-86 |
| PATCH | `/communities/{community_id}` | Platform administrator or community admin of this community; approved community | `CommunityUpdate {name?, description?, cover_media_id?}` | **200** `CommunityResponse` | `forbidden`; `not_found`; `conflict`; `validation_error` | FR-09, FR-49 |
| PUT | `/communities/{community_id}/status` | Platform administrator | `CommunityArchive {status: archived}` | **200** `CommunityResponse` | `forbidden`; `not_found`; `conflict` unless approved/already archived | FR-09, FR-50 |
| DELETE | `/communities/{community_id}` | Platform administrator | None; the UI asks for confirmation (NFR-17) | **204**, no body; deletes the community with its memberships and community posts, with their media, likes and comments | `forbidden`; `not_found` | FR-09, FR-87 |

**Community payloads and behavior**

- `CommunityResponse` contains `{id, name, slug, description, cover_image_url, status,
  member_count, joined_by_me, my_role, created_at}`. `my_role` is the caller's community role:
  `null` when not joined, otherwise `member` or `admin`. `CommunityRequestResponse`
  contains `{id, name, slug, description, status, requester, reviewer, reviewed_at,
  rejection_reason, created_at}`, visible only to requester or platform
  administrator. `requester` and `reviewer` are `UserSummary`, or `null` once
  that account is deleted. Own-request history may show the final `archived`
  state too.
- Names, descriptions and rejection reasons are plain text, stored as entered after
  normalization only ([Rendering user text](#rendering-user-text-nfr-04)).
  `name` has 3–80 characters after trimming, on one line. `description` has up to 500 characters; it is
  required on a request but may be empty, and blank text is stored as `null`.
  In `CommunityUpdate`, an empty `description` clears it and `null` is rejected.
  `rejection_reason` has 1–500 characters and is accepted only with `rejected`.
  The server derives `slug` from the name and adds a short suffix when another
  pending or approved community already holds it, also when a parallel request
  takes the slug first; a rename keeps the slug when only case or punctuation
  changes.
- Cover: the client sends the image to `POST /media` and its `id` as `cover_media_id` in
  `PATCH /communities/{community_id}`. It must be an unattached image upload of the caller;
  anything else is a `validation_error` on `cover_media_id`. `null` removes the cover, and
  leaving the field out keeps it. A replaced or removed cover is deleted. `cover_image_url`
  is signed and expires (NFR-05), so clients never store it; it is `null` without a cover.
- `MembershipResponse` contains `{community_id, user_id, role, joined_at}`.
  `MemberResponse` is `UserSummary` plus `role` and `joined_at`.
- Statuses are exactly `pending`, `approved`, `rejected`, `archived`. Names are
  reserved by pending/approved communities under case-insensitive comparison;
  rejected/archived rows free their names. Only pending requests can be reviewed.
  Rejection requires a nonblank reason. Approval adds the requester as the first
  member **and community admin** (`role=admin`). If the requester was deleted,
  approval returns `conflict` rather than assigning membership to another person;
  rejection remains possible.
- Joining always gives `role=member`. A member becomes a community admin only on
  approval of their own request or by promotion from a community admin of that
  community. Anyone signed in can read an approved community/feed and its member
  list; only joined members can create its posts through `POST /posts` with
  `community_id`. The community feed is in the Post & Feed table.
- A community admin, in their own community only, edits its name, description and cover
  (the name stays reserved under the rules above), promotes a member, demotes
  another admin or themselves while another admin remains, removes a member, and
  deletes any of its posts with their comments (`DELETE /posts/{post_id}`). An
  admin must be demoted before removal; a removed member can join again. A
  platform administrator may edit the community but cannot promote, demote,
  remove members or delete posts unless they are a community admin of it.
- Every approved community keeps at least one community admin (FR-86). The last
  community admin cannot leave, be demoted or be removed; those requests return
  `conflict` until another member is promoted. If the last admin's account is
  deleted, the longest-standing member (earliest join time) becomes community
  admin; with no member left, the community is archived.
- Archive retains the row, memberships and posts but hides community content from
  directory, detail, search, profiles and feeds; new joins/posts are unavailable.
  Existing posts and their comment/reply trees also reject all reads and writes
  with `not_found`, as specified in Post & Feed.
  Repeating archive on an archived row is a no-op. Leaving keeps earlier posts.
  Archive keeps the data (FR-50); deletion does not. `DELETE /communities/{community_id}`
  (FR-87) removes the community through the cascade in the ERD's
  [Delete behavior](../design/ERD.md#delete-behavior); afterwards no operation
  returns the community or its posts.

## Search

Owning module/tag: `search`. Search uses the same visibility rules as resource
reads; no unapproved/archived communities, their hidden posts, drafts or deleted
content may leak through snippets or highlights.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| GET | `/search` | Member | `P`, nonblank `q` (at most `SEARCH_QUERY_MAX_LENGTH`, 200), `type?` (`post`, `article`, `issue`, `community`, `user`), `tag_id?` | **200** `Page[SearchHit]` | `validation_error` on `q` (blank or too long), `tag_id` (with `post`, `community` or `user`) or `page` (`page × size` above `SEARCH_MAX_RESULT_WINDOW`, 1000); `503 service_unavailable` while Elasticsearch is down | FR-51, FR-52 |

`SearchHit` is `{type, id, title_or_excerpt, author?, username?, status?, created_at,
highlights}`. `title_or_excerpt` is the title of an article or issue, the name of a
community, the display name of a user, or the first 200 characters of a post.
`author` is the public summary `{id, username, display_name, avatar_url}` of a
post's, article's or issue's author, and null for communities and users. `username`
is set for user hits only, so the page can open `/u/:username`; the other types open
by `id`. `status` is `open` or `closed` for issue hits and null for the others.
`highlights` is `[{field, segments: [{text, match}]}]`, one entry per
matched fragment, following [Rendering user text](#rendering-user-text-nfr-04).

Results sort by relevance, then creation time descending, with ID as a
deterministic tie-breaker. One `multi_match` runs over the text fields of the
searched indices; a title, name or username match weighs three times a body,
description or bio match, and a display name twice. Tag filtering applies to
articles/issues only: without `type`, `tag_id` restricts results to those two types;
combining a tag with another explicit type is a field-specific validation error. An
empty match set is a successful empty page. `total` is the exact number of matching
index documents. A hit whose entity was deleted or hidden after it was indexed is
left out of `items` (the index can lag by up to 5 s, NFR-12) but still counted in
`total` until the indexer removes it. While Elasticsearch is down or slower than
`SEARCH_REQUEST_TIMEOUT_SECONDS` (2 s), search returns `503 service_unavailable`
("Search is unavailable right now") and every other operation keeps working
(NFR-22); `/health` reports `elasticsearch: "down"` and stays 200. Index updates are
driven by writes/events (FR-53), not a publicly callable reindex endpoint; the
NFR-12 visibility target is 5 seconds.

## Recommendation

Owning module/tag: `recommendation`. All recommendation visibility/exclusion
rules also apply when a fallback is used; a fallback cannot resurrect deleted,
archived, private draft or caller-authored content.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| GET | `/recommendations/content` | Member | `C` | **200** `CursorPage[ContentRecommendation]` | Common only | FR-54, FR-56 |
| GET | `/recommendations/users` | Member | `limit=20` (1–50); bounded suggestions, no page numbers | **200** `UserRecommendationList` | Common only | FR-55, FR-56 |

`ContentRecommendation` is a discriminated article/issue summary. Match the
member's interest tags or interaction tags, exclude their own content, and order
newest first. Choose the normal or fallback candidate set on the first page and
bind that choice into the opaque cursor so later pages do not silently switch
strategies just because the current page is empty. Fall back to newest eligible
articles/issues only when there are no eligible matching candidates.

`UserRecommendationList {items: [UserSummary]}` excludes self and already-followed
users. Candidates share an interest tag or are followed by a followed user. If no
candidate qualifies, use eligible users with the most followers, breaking ties
deterministically by user ID. This is a bounded ranked suggestion list, not a
newest-first timeline or a page-number endpoint. With no eligible seeded content
or users at all, either endpoint may return an empty list.

## AI Assistant

Owning module/tag: `ai_assistant`. “Request owner”/“suggestion owner” means the
member who submitted the underlying request; other members cannot read their
private prompts, media references or suggestions.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| GET | `/ai/models` | Member (bearer required, WBS-4.2) | `modality?` (`text`, `image`, `video`), `provider?` | **200** `ModalityModelsResponse` (implemented helper) | Common only | FR-57, FR-58, FR-59 |
| POST | `/ai/models/validate` | Member (bearer required, WBS-4.2) | `ModelValidateRequest {model_id, expected_modality, provider?}` | **200** `ModelValidateResponse` (implemented helper) | 422 `validation_error` for an unknown/incompatible model, naming `model_id`, `provider` or `expected_modality` | FR-57, FR-58, FR-59 |
| POST | `/ai/requests` | Member who acknowledged the AI notice | `AIRequestCreate {kind, prompt, media_ids?, source_text?, source_post_id?, model_id?, provider?}` (`media_ids`: 1–`AI_MAX_MEDIA_PER_REQUEST` images OR 1 video `<= AI_VIDEO_MAX_BYTES`, never mixed) | **201** `AIRequestResponse`, `status=pending` | `forbidden` if notice not acknowledged; `validation_error`; `not_found`; `rate_limited` | FR-57, FR-58, FR-59, FR-60, FR-62, FR-69 |
| GET | `/ai/requests` | Member, own requests only | `C`, `status?`, `kind?` | **200** `CursorPage[AIRequestResponse]` | Common only | FR-61, FR-62, FR-67 |
| GET | `/ai/requests/{request_id}` | Request owner | Path request UUID | **200** `AIRequestResponse` | `not_found` when missing or not owned | FR-61, FR-62 |
| PUT | `/ai/requests/{request_id}/status` | Request owner | `AIRequestCancel {status: cancelled}` | **200** `AIRequestResponse` | `not_found`; `conflict` if completed/failed | FR-63 |
| GET | `/ai/suggestions` | Member, own suggestions only | `C`, `status?` (`pending`, `accepted`, `edited`, `rejected`), `request_id?`, `for_post_id?`, `for_new_post?` (`bool`); omitted status means all; `for_post_id` and `for_new_post=true` are mutually exclusive | **200** `CursorPage[AISuggestionResponse]` | `validation_error` if `for_post_id` and `for_new_post=true` are combined; Common errors | FR-59, FR-67, FR-68 |
| GET | `/ai/suggestions/{suggestion_id}` | Suggestion owner | Path suggestion UUID | **200** `AISuggestionResponse` | `not_found` when missing or not owned | FR-59, FR-67, FR-68 |
| PATCH | `/ai/suggestions/{suggestion_id}` | Suggestion owner | `AISuggestionDecision {status: accepted, edited or rejected; content?}` | **200** `AISuggestionResponse` | `not_found`; `conflict` if already decided; `validation_error` | FR-64, FR-65, FR-66, FR-68 |

**AI payloads, states and publication boundary**

- Request kinds are exactly `media_inference`, `post_draft`, `post_edit`.
  Inference requires at least one caller-owned image/video; a draft requires the
  prompt; an edit requires an instruction in `prompt` and the composer snapshot
  in `source_text`. If `source_post_id` is supplied, it must be the caller's post
  being edited. It is request context, not a new ERD column or permission to
  mutate that post; persist this binding as request context so publication can
  validate it later. Validate model/modality/media compatibility before admission.
  Unknown models/providers or an incompatible modality return 422
  `validation_error`, with the offending `model_id`, `provider` or
  `expected_modality`/`media_ids` named in `errors`. `media_ids` are accepted only
  for `media_inference`; supplying them on a `post_draft`/`post_edit` request is a
  422 `validation_error` on `media_ids`.
- Admission limits are configured server-side: at most `AI_USER_REQUEST_LIMIT`
  requests per member within `AI_USER_REQUEST_WINDOW_SECONDS` (429 `rate_limited`
  once exceeded, the budget untouched), at most `AI_MAX_MEDIA_PER_REQUEST` images
  **or** `AI_MAX_VIDEOS_PER_REQUEST` (1) video up to `AI_VIDEO_MAX_BYTES`
  (10 MiB, smaller than `MEDIA_VIDEO_MAX_BYTES` because media is sent inline)
  on an inference request — mixing images and videos or exceeding the video
  limit returns 422 `validation_error` on `media_ids` — and a prompt of at most
  `AI_PROMPT_MAX_LENGTH` characters. Model compatibility is validated against the
  inferred `image` or `video` modality (unknown or incompatible models return 422
  on `model_id`). Providers or models without video support fail asynchronously
  with the safe public `error_code` `unsupported_media`.
- Creation stores a request and returns **201 pending** without waiting for the
  provider. Request statuses are `pending`, `running`, `completed`, `failed`,
  `cancelled`. The worker transitions `pending → running → completed/failed`.
  Both `pending` and `running` may become `cancelled`. These **five** ERD/model
  statuses are the WBS-3.2 alignment; the UI displays `running` as in-progress.
  Terminal states are immutable. A late provider result for a cancelled request
  creates no suggestion. Repeated cancellation of a cancelled request is a no-op.
- `AIRequestResponse` contains `{id, kind, status, created_at, completed_at,
  error_code, error_detail, suggestion_ids}`. Failure details are safe explanatory
  text derived from a public error code, never a raw provider exception. Polling
  a failed request returns 200 with `status=failed`, not an HTTP success claim
  about the model execution. Retrying submits a **new** `POST /ai/requests` with
  a new ID; it does not reset the failed record or require an action endpoint.
- Suggestion statuses are exactly `pending`, `accepted`, `edited`, `rejected`.
  `AISuggestionResponse` contains `{id, request_id, kind, content, status, created_at,
  decided_at, resulting_post_id, source_post_id?, ai_generated: true, source_text?, diff?}`.
  `source_post_id` is non-null only for `post_edit` suggestions bound to an existing post
  (null for drafts, media inference, and new-post edits), letting composers filter
  edit suggestions per target post without client-only state. `source_text` and `diff`
  are present only for `post_edit` suggestions; they are null/absent for drafts and inference. The diff is derived against the stored source snapshot
  (`source_text`) and is a list of word-level segments `{op, text}`, in order,
  where `op` is `equal` (unchanged), `insert` (only in `content`) or `delete`
  (only in `source_text`). `text` preserves original whitespace; concatenating the
  `text` of `equal`+`insert` segments reproduces `content`, and `equal`+`delete`
  reproduces `source_text`. A word substitution appears as a `delete` immediately
  followed by an `insert`.
  Confirming `edited` requires nonblank `content`; accept uses the stored text.
  The decision records `decided_at` and returns the text for the composer.
  Reject leaves the composer unchanged. Opening/cancelling the inline editor
  alone is a client action and must not send a decision.
- Pending suggestions of completed requests persist and reappear after navigation
  or reload until a decision. Do not apply a cleanup TTL that silently drops these
  undecided suggestions; the Design Spec resolves the retention policy accordingly.
- **Accepting/editing a suggestion never creates or updates a post.** Its
  `resulting_post_id` stays null until the member explicitly invokes the normal
  Post create/update endpoint with `ai_suggestion_id`. The AI service never
  publishes, even when the provider completes successfully. Rejected or undecided
  suggestions cannot be used as publication provenance. The single-use claim,
  source-post match and 409/422 rules in Post & Feed apply to every use.
  Omitted `status` on suggestion/admin-review lists means all enum states; the
  pending-review UI explicitly sends `status=pending` rather than relying on a
  server default. An invalid state returns 422; there is no synthetic `all` enum.
- If the provider fails after admission, persist `failed` and permit retry without
  blocking manual posting. Admission/storage failure before request creation uses
  the shared HTTP error envelope. AI costs, model metadata and provider secrets
  remain server-side; no client endpoint sets token counts, cost or worker status.

## Notification (optional)

Owning module/tag: `notification`. The optional module is server-event driven:
members never create arbitrary notifications by POSTing a recipient or event type.
Its core record IDs and `event_id` support idempotent processing and UI deduplication.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| GET | `/notifications` | Member, own notifications | `C`, `unread_only=false` | **200** `CursorPage[NotificationResponse]` | Common only | FR-70, FR-71, FR-72, FR-73, FR-74, FR-75, FR-76, FR-77, FR-79, FR-80, FR-81 |
| GET | `/notifications/unread-count` | Member | None | **200** `UnreadCountResponse` | Common only | FR-79, FR-82 |
| PUT | `/notifications/{notification_id}/read-state` | Member, recipient only | `NotificationReadState {read: true}` | **200** `NotificationResponse` | `not_found` when missing or not owned | FR-82 |
| PUT | `/notifications/read-state` | Member, own notifications | `NotificationReadState {read: true}` | **200** `ReadAllNotificationsResponse` | Common only | FR-82 |
| WS | `/notifications/ws` | Member after connection authentication | `NotificationAuthenticate {type: authenticate, access_token}` within 5 seconds; repeat in-band before token expiry | **101** upgrade; `NotificationAuthenticated` acknowledgements and `NotificationEvent` messages | Before upgrade: origin rejection 403; after upgrade: auth error frame and close 1008 | FR-78, FR-80 |

**Notification payloads and delivery**

- `NotificationResponse` contains `{id, type, actor: UserSummary or null,
  entity_type, entity_id, created_at, read_at, rejection_reason?}`. The reason is
  included for `community_rejected`. The client opens the corresponding resource;
  if it has since been deleted/hidden, show “no longer available”. The notification
  need not disappear when its target disappears. `UnreadCountResponse` contains
  `unread_count`. `ReadAllNotificationsResponse` contains `updated_count`,
  `unread_count` and the server cutoff `as_of`.
- Mark-one/all-read is idempotent. Mark-all affects records existing at the server
  cutoff; notifications arriving afterward stay unread. The counter is reconciled
  with the returned/read-back count rather than assuming it must always be zero.
- Required events and recipients: `comment_reply` → parent comment author;
  `issue_reply` and `solution_proposed` → issue author; `solution_accepted` →
  solution author; `community_join` → every community admin of that community,
  one notification per admin (FR-74);
  `community_approved`/`community_rejected` → requester, including rejection reason.
  Compare actor and recipient and suppress self-notifications (FR-77).
  The ERD also permits `follow`, `post_like`, `comment`, `new_post`, `new_article`,
  `new_issue`; they have no FR and are out of scope for v1. Their enum presence
  alone does not add another required FR or allow a public event-generation endpoint.
- The WebSocket is a transport contract, not a REST JSON operation. Validate the
  Origin against allowed frontend origins. Browser clients keep access JWTs in
  memory and send them in the **first frame**, not in a URL, cookie, subprotocol
  or persistent browser storage. Send no user events until signature, purpose,
  expiry and current-user/session checks succeed. The first frame must be a valid
  `authenticate` within **5 seconds of upgrade**; no frame or any other first
  frame sends `token_invalid` and closes with 1008. Native clients use the same
  frame protocol. A failed auth frame uses the standard error fields with
  `token_invalid`/`token_expired`, then closes with 1008; it cannot send an HTTP
  401 after the upgrade. Do not echo or log credential frames.
- Successful authentication sends `NotificationAuthenticated {type: authenticated,
  access_expires_at}` (UTC `Z`) before any notification. The client refreshes via
  the normal cookie-authenticated HTTP `/auth/refresh` before that deadline
  (normally 60 seconds early) and sends another `authenticate` frame on the
  **same open socket** with the new access JWT. Validate it fully, require the
  same `sub` and `sid`, and acknowledge it with the new expiry. Serialize renewal
  with the expiry timer so an accepted renewal replaces the old deadline; queued
  events continue without reconnect/backfill. Refresh credentials never travel
  on the socket. Failed refresh causes the client to close and return to sign-in.
- Without successful renewal before the current access expiry, stop event
  delivery, send `token_expired` and close 1008. Logout, revocation, deleted user
  or expired session also stop delivery and close with `token_invalid`/1008;
  renewal cannot revive them. Check session validity before each delivery and
  renewal and at least every 30 seconds while idle. A different `sub`/`sid`
  is `token_invalid`/1008; switching accounts/sessions requires a new connection.
  Thus 15-minute token expiry does not disconnect a successfully renewed socket.
- Fan out newly created notifications to all authenticated sessions of the same
  recipient. Push events carry `type: notification.created`, `notification` and
  `unread_count`. Read-state events reconcile other open sessions' counters.
  Store events even with no open connection. On reconnect, authenticate again,
  buffer incoming events and page `/notifications` from newest toward the last
  seen notification (or exhaust `next_cursor`). Merge by notification ID so
  backfill and live delivery neither lose nor double-display items. Reconnection
  is a client responsibility; GET history supplies recovery data.

## Saved items

Owning module/tag: `saved`. An addition to the
[Requirements Specification](../requirement_spec_v1.0.md#21-functional-requirements): no FR
asks for it. `kind` is `post`, `article` or `issue`. The list is private to the caller.

| Method | Path | Who may call it | Request (body or query) | Response (schema and status) | Error codes | FR IDs |
|---|---|---|---|---|---|---|
| GET | `/users/me/saved-items` | Member, own list | `C` | **200** `CursorPage[SavedItemResponse]`, newest first | Common only | None |
| PUT | `/users/me/saved-items/{kind}/{item_id}` | Member | None | **201** new / **200** already saved, `SavedItemResponse` | `not_found` when missing or not visible | None |
| DELETE | `/users/me/saved-items/{kind}/{item_id}` | Member, own list | None | **204**, no body; also when it was not saved | Common only | None |

`SavedItemResponse {kind, id, saved_at}` is a reference; `id` is the id of the post, article
or issue, which the client loads from its own module. Content hidden after it was saved stays
on the list and can be removed. Deleting the content removes it from every list.

## FRs without an endpoint of their own

Every FR is referenced above or explicitly below. The following describe client
behavior, background work or shared rules, so they do not imply extra action APIs:

- **FR-23:** live Markdown preview runs in the article editor, using the same
  render component as the published view
  ([Rendering user text](#rendering-user-text-nfr-04)). No `/preview` endpoint.
- **FR-53:** indexing consumes create/update/delete/archive/approval events from
  the owning modules. No member-facing `/reindex` endpoint.
- **FR-08, FR-09:** shared authorization rules, traced again on author/admin
  operations. There is no public role-assignment or “check permission” endpoint.
- **FR-60, FR-62:** AI admission/worker processing and failure transitions are
  observed through request creation/status; retry is another resource creation.
- **FR-64, FR-65, FR-68:** loading/editing composer text, rendering diffs and
  displaying AI labels are frontend behavior backed by the suggestion decision
  and Post endpoints. No AI “publish automatically” or server inline-editor API.
- **FR-70, FR-71, FR-72, FR-73, FR-74, FR-75, FR-76, FR-77:** notification
  generation, recipient selection and self-notification exclusion run on internal
  events; the member reads their effects through the Notification endpoints.
- **FR-78, FR-80:** fan-out and automatic reconnection use the WebSocket plus
  paginated REST history; they do not require a separate `/reconnect` endpoint.

## Validation snapshot

Initial baseline: `origin/main` at `e60c2f2`. Revised on 14 November 2026 for
the backend review of PR #50, and on 21 November 2026 for community admins (#29):

- Nine module tables, 97 unique method/path contracts (96 REST and one WebSocket).
- **87/87 FRs covered:** 85 appear in endpoint rows; FR-23 and FR-53 appear only
  in the explicit no-endpoint list. No unknown/out-of-range FR IDs.
- All six implemented non-probe operations are represented. The four implemented
  Account methods/paths, required JSON fields, success statuses and response schema
  names match committed OpenAPI; login uses `identifier`, not an `email` field.
- Both implemented Account write DTOs, `RegisterRequest` and `LoginRequest`,
  explicitly configure Pydantic `extra="forbid"`; generated schemas declare
  `additionalProperties: false`. Unknown fields return 422 `validation_error`
  with the field named, rather than being silently ignored. Verified on both
  routes with `role` and an arbitrary unknown field through FastAPI TestClient;
  generated OpenAPI also matches the committed file without changes.
- Page-number responses are confined to Search and the administrator review queue.
- AI request/suggestion, issue, article and community enum values were compared
  with the current ERD/model definitions. Local documentation links were checked.

These checks establish documentation consistency; they do not constitute module
implementation tests or reviewer approval.

## Review items

- [ ] **Backend reviewer — Kerem Kayabaş:** approve resource boundaries, error
  behavior, lifecycle constraints and Account alignment with WBS-4.1a.
- [ ] **Frontend reviewer — Oğuzhan Gündoğdu:** approve request/response shapes,
  cursor usage, thread loading, AI decision flow and notification reconnect flow.
- [x] **AI helper authentication:** WBS-4.2 adds public Account `CurrentUser` to
  `/ai/models` and `/ai/models/validate`. Both reject missing tokens with 401 and
  advertise bearer authentication in OpenAPI; neither is a guest exception.
- [x] **AI error-contract drift:** the model helpers now return the shared
  ErrorResponse. Unknown/incompatible model selection returns 422
  `validation_error` with field errors instead of 400 `bad_request` (WBS-10.2a);
  WBS-4.2 changed authentication only.
- [ ] **Cross-document alignment:** the ERD still describes optional article
  publish/unpublish and physical community deletion behaviors. They do not create
  endpoints here: FR-22 publishes an article, and FR-50 archives a community.
  Preserve ERD `running` and suggestion status values in the AI implementation.
- [ ] **FR-29 decision:** the backend review proposes allowing tag deletion when
  only profile interests reference it. Current FR-29 and UC-14 block deletion of
  any used tag, including profile interests, so the table preserves that baseline.
  If the team adopts the proposal, amend FR-29 and UC-14 together with this row:
  retain 409 for article/issue usage, otherwise atomically remove profile-interest
  links and the tag. Do not silently change the requirement in a catalogue PR.
- [x] **Article persistence alignment:** Nullable `articles.edited_at` records changes
  to title, Markdown body, topic or tag set. Publication and no-op edits leave it alone.
- [x] **AI persistence alignment:** `ai_requests.source_post_id` (nullable, no FK) keeps
  the edit's source-post binding even after that post is deleted, and `ai_suggestions.used_at`
  is a single-use guard kept separate from `resulting_post_id` (nulled on post deletion) so a
  consumed suggestion stays consumed after its resulting post is deleted.

Before merge, record reviewer decisions in the PR and update this catalogue when
an agreed contract changes. Re-export OpenAPI only when implementation routes or
schemas change; do not hand-add planned endpoints to generated `openapi.json`.
