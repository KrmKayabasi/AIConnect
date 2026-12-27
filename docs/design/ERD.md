# Database schema (ERD)

AI Connect · WBS-3.2 database schema · Review draft v1 · 2 November 2026

This document defines the PostgreSQL schema for every backend module (D-05 – D-13): tables, keys, constraints, delete behavior, the indexes the feed needs and the module that owns each table. It is the reference for the SQLAlchemy 2.x models in `backend/app/modules/<module>/models.py`; the constraints in the models must match this document.

**Status:** draft for review. The relationships and constraints are approved by the reviewer (Ali Mert Kaya, WBS-3.2) in the PR.

## Conventions

- **Ownership.** Every table is owned by exactly one module (see [Table ownership](#table-ownership)). Only the owning module reads or writes its tables; other modules go through its service interface or Kafka events.
- **Cross-module foreign keys are allowed.** All modules share one PostgreSQL database, so foreign keys across modules (for example `posts.author_id → users.id`) keep the data consistent. A foreign key does not give the referencing module permission to query the referenced table.
- **Primary keys** are `uuid` with `server_default gen_random_uuid()`, so sequential IDs are not exposed in URLs. Exception: `roles` is a seeded lookup table with a `smallint` key. Join tables use a composite primary key.
- **Timestamps** are `timestamptz` with `server_default now()`. Mutable tables have `created_at` and `updated_at` (`updated_at` is set by SQLAlchemy `onupdate`); immutable rows (likes, follows, tag links, notifications) have only `created_at`.
- **Enumerations** are `varchar` columns with a `CHECK` constraint (SQLAlchemy `Enum(..., native_enum=False, create_constraint=True)` over a `StrEnum`, storing the lowercase values), so adding a value is a plain constraint change in a migration. Status and kind columns are `varchar(20)`; `notifications.type` is `varchar(30)`.
- **Text limits.** Identifier columns have fixed `varchar` lengths below. Body fields are `text`; their length limits belong to the API contract (WBS-3.3) and are validated by the schemas.
- **Constraint names** follow one SQLAlchemy naming convention set on the shared `MetaData`, so Alembic autogenerate produces stable names:
  `ix_%(column_0_label)s`, `uq_%(table_name)s_%(column_0_name)s`, `ck_%(table_name)s_%(constraint_name)s`, `fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s`, `pk_%(table_name)s`.
- **Deletes are hard deletes**, except for comments and issue replies. Dependent rows go with `ON DELETE CASCADE` unless stated otherwise. A deleted comment or issue reply that still has replies stays in its thread as a "[deleted]" placeholder: its text and author are removed, the row is kept. Deleting a database row never deletes a MinIO object; the owning service removes the objects (see [Delete behavior](#delete-behavior)).

## ERD

```mermaid
erDiagram
    roles ||--o{ users : "assigned to"
    users ||--o{ user_interests : has
    tags ||--o{ user_interests : "chosen as"

    users ||--o{ posts : writes
    communities |o--o{ posts : contains
    users |o--o{ media : uploads
    posts |o--o{ media : attaches
    articles |o--o{ media : shows
    issues |o--o{ media : "shows in its text"
    communities |o--o| media : "has as cover"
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

    users ||--o{ saved_items : saves
    posts |o--o{ saved_items : "saved as"
    articles |o--o{ saved_items : "saved as"
    issues |o--o{ saved_items : "saved as"

    roles {
        smallint id PK
        varchar name UK "member | admin"
        timestamptz created_at
    }
    users {
        uuid id PK
        smallint role_id FK
        varchar username UK "unique on lower()"
        varchar email UK "unique on lower()"
        varchar password_hash
        varchar display_name
        text bio "nullable"
        varchar avatar_key "nullable, MinIO object key"
        timestamptz ai_notice_acknowledged_at "nullable, FR-69"
        timestamptz created_at
        timestamptz updated_at
    }
    user_interests {
        uuid user_id PK, FK
        uuid tag_id PK, FK
        timestamptz created_at
    }

    posts {
        uuid id PK
        uuid author_id FK
        uuid community_id FK "nullable, set for community posts"
        text body "nullable when media is attached"
        boolean ai_assisted "default false"
        timestamptz edited_at "nullable, set when the author edits the text"
        timestamptz created_at
        timestamptz updated_at
    }
    media {
        uuid id PK
        uuid owner_id FK "nullable; a cover whose uploader is gone"
        uuid post_id FK "nullable until attached"
        uuid article_id FK "nullable; an image of an article"
        uuid issue_id FK "nullable; an image of an issue"
        uuid community_id FK, UK "nullable; the cover of a community"
        smallint position "nullable until attached to a post"
        varchar kind "image | video"
        varchar object_key UK
        varchar preview_key UK "nullable; smaller copy of a large image"
        varchar content_type
        bigint size_bytes
        timestamptz created_at
        timestamptz updated_at
    }
    follows {
        uuid follower_id PK, FK
        uuid followee_id PK, FK
        timestamptz created_at
    }
    post_likes {
        uuid post_id PK, FK
        uuid user_id PK, FK
        timestamptz created_at
    }
    comments {
        uuid id PK
        uuid post_id FK
        uuid author_id FK "nullable once deleted"
        uuid parent_id FK "nullable, same post"
        text body "nullable once deleted"
        timestamptz edited_at "nullable, set when the author edits the text"
        timestamptz deleted_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    topics {
        uuid id PK
        varchar name UK
        varchar slug UK
        text description "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    tags {
        uuid id PK
        varchar name
        varchar slug UK "lowercase, normalized"
        timestamptz created_at
    }
    articles {
        uuid id PK
        uuid author_id FK
        uuid topic_id FK "nullable while draft"
        varchar title
        text body_md "Markdown source"
        varchar status "draft | published"
        timestamptz published_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    article_tags {
        uuid article_id PK, FK
        uuid tag_id PK, FK
        timestamptz created_at
    }

    issues {
        uuid id PK
        uuid author_id FK
        varchar title
        text body_md "Markdown source"
        varchar status "open | closed"
        timestamptz closed_at "nullable"
        timestamptz edited_at "nullable, set when the author edits the text"
        timestamptz created_at
        timestamptz updated_at
    }
    issue_tags {
        uuid issue_id PK, FK
        uuid tag_id PK, FK
        timestamptz created_at
    }
    issue_replies {
        uuid id PK
        uuid issue_id FK
        uuid author_id FK "nullable once deleted"
        uuid parent_id FK "nullable, same issue"
        text body "nullable once deleted"
        timestamptz edited_at "nullable, set when the author edits the text"
        timestamptz deleted_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    issue_solutions {
        uuid id PK
        uuid issue_id FK
        uuid author_id FK
        text body_md "Markdown source"
        boolean is_accepted
        timestamptz accepted_at "nullable"
        timestamptz edited_at "nullable, set when the author edits the text"
        timestamptz created_at
        timestamptz updated_at
    }

    communities {
        uuid id PK
        varchar name "unique on lower() among pending and approved"
        varchar slug "unique among pending and approved"
        text description "nullable"
        varchar status "pending | approved | rejected | archived"
        uuid requested_by FK "nullable after account deletion"
        uuid reviewed_by FK "nullable, platform admin"
        timestamptz reviewed_at "nullable"
        text rejection_reason "nullable"
        timestamptz archived_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    community_memberships {
        uuid community_id PK, FK
        uuid user_id PK, FK
        varchar role "member | admin, default member"
        timestamptz created_at
    }

    notifications {
        uuid id PK
        uuid event_id UK "Kafka event id, idempotency"
        uuid recipient_id FK
        uuid actor_id FK "nullable"
        varchar type
        varchar entity_type
        uuid entity_id "no FK, entity may be deleted"
        timestamptz read_at "nullable"
        timestamptz created_at
    }

    ai_requests {
        uuid id PK
        uuid user_id FK
        varchar kind "media_inference | post_draft | post_edit"
        varchar status "pending | running | completed | failed | cancelled"
        text prompt
        text source_text "nullable, draft to edit"
        uuid source_post_id "nullable, no FK; binding survives post deletion"
        varchar provider
        varchar model "nullable until run"
        integer input_tokens "nullable"
        integer output_tokens "nullable"
        numeric cost_usd "nullable"
        integer latency_ms "nullable"
        varchar error_code "nullable"
        timestamptz started_at "nullable"
        timestamptz completed_at "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    ai_request_media {
        uuid request_id PK, FK
        uuid media_id PK, FK
        timestamptz created_at
    }
    ai_suggestions {
        uuid id PK
        uuid request_id FK
        text content
        varchar status "pending | accepted | edited | rejected"
        uuid resulting_post_id FK "nullable"
        timestamptz decided_at "nullable"
        timestamptz used_at "nullable; single-use guard, survives post deletion"
        timestamptz created_at
        timestamptz updated_at
    }
    saved_items {
        uuid id PK
        uuid user_id FK
        uuid post_id FK "nullable; exactly one of the three is set"
        uuid article_id FK "nullable"
        uuid issue_id FK "nullable"
        timestamptz created_at
    }
```

## Table ownership

Package names are the ones fixed by the backend skeleton (WBS-2.3). The Search (D-10) and Recommendation (D-11) modules own no tables: Search keeps its data in Elasticsearch, and Recommendation computes its results through the services of the modules below.

| Module | Package | Tables |
|---|---|---|
| Account (D-05) | `account` | `roles`, `users`, `user_interests` |
| Post & Feed (D-06) | `post` | `posts`, `media`, `follows`, `post_likes`, `comments` |
| Article (D-07) | `article` | `topics`, `tags`, `articles`, `article_tags` |
| Issue (D-08) | `issue` | `issues`, `issue_tags`, `issue_replies`, `issue_solutions` |
| Community (D-09) | `community` | `communities`, `community_memberships` |
| Notification (D-13, optional) | `notification` | `notifications` |
| AI Assistant (D-12) | `ai_assistant` | `ai_requests`, `ai_request_media`, `ai_suggestions` |
| Saved items (addition, not in the requirements specification) | `saved` | `saved_items` |

23 tables, each listed once.

## Constraints and indexes

Foreign keys are `ON DELETE CASCADE` unless the table says otherwise. Composite primary keys also serve as the index for their leading column.

### Account

| Table | Constraint / index | Purpose |
|---|---|---|
| `roles` | `UNIQUE (name)`; `name varchar(20)`; `id` is assigned by the seed, not generated; seeded with `member`, `admin` by the baseline migration | Platform roles. The platform role (`member`, `admin`) applies to the whole platform; the community role in `community_memberships.role` applies to one community, and neither grants the rights of the other. |
| `users` | `role_id → roles.id ON DELETE RESTRICT`, `NOT NULL` | A role in use cannot be deleted. |
| `users` | `UNIQUE INDEX (lower(username))`, `UNIQUE INDEX (lower(email))` | Case-insensitive uniqueness for sign-up. |
| `users` | `username varchar(30)`, `email varchar(254)`, `display_name varchar(50)`, `password_hash varchar(255)`, `avatar_key varchar(255)` | Column lengths. |
| `users` | `CHECK (username ~ '^[A-Za-z0-9_]{3,30}$')` | Handles are safe in profile URLs (`/u/<username>`). |
| `users` | `ai_notice_acknowledged_at timestamptz`, nullable | When the member acknowledged that AI requests send their prompt and media to an external provider (FR-69). `NULL` until then. |
| `user_interests` | `PRIMARY KEY (user_id, tag_id)`; `INDEX (tag_id)` | One row per interest; the index finds users with shared interests for recommendations. |

Refresh-token revocation lives in Redis (WBS-4.1), so there is no sessions table.

### Post & Feed

| Table | Constraint / index | Purpose |
|---|---|---|
| `posts` | `community_id → communities.id`, nullable | `NULL` is a post on the author's profile; a value is a community post. |
| `posts` | `INDEX (author_id, created_at DESC, id DESC)` | Home feed and profile post list (see [Feed query](#feed-query)). |
| `posts` | `INDEX (community_id, created_at DESC, id DESC) WHERE community_id IS NOT NULL` | Community feed, and the joined communities in the home feed. |
| `posts` | `INDEX (created_at DESC, id DESC)` | Latest feed (FR-88). |
| `posts` | `ai_assisted boolean NOT NULL DEFAULT false` | Drives the "AI-assisted" label (FR-68) without a query into the AI module for every post in the feed (NFR-26). |
| `posts` | `edited_at timestamptz`, nullable | Set when the author edits the text; it drives the "edited" marker (FR-13). `updated_at` also changes on other updates, so it cannot be used for the marker. |
| `media` | `owner_id → users.id`, nullable; `post_id → posts.id`, nullable; `article_id → articles.id`, nullable; `issue_id → issues.id`, nullable; `community_id → communities.id`, nullable | Media is uploaded first, then attached to a post, an article, an issue or, as its cover, a community. `owner_id` is `NULL` only on a cover whose uploader deleted their account. |
| `media` | `UNIQUE (object_key)`; `UNIQUE (preview_key)`; `UNIQUE (post_id, position)`; `UNIQUE (community_id)` | One row per upload; ordered attachments per post; one cover per community. |
| `media` | `preview_key varchar(255)`, nullable | Images are stored as WebP. One larger than 1280 px also has a smaller copy for cards and lists; it is deleted with the row. |
| `media` | `CHECK ((post_id IS NULL) = (position IS NULL))`; `CHECK (position >= 0)`; `CHECK (kind IN ('image', 'video'))`; `CHECK (size_bytes > 0)` | An item attached to a post always has a position. |
| `media` | `CHECK (num_nonnulls(post_id, article_id, issue_id, community_id) <= 1)` | A file belongs to one post, article, issue or community. The Markdown of an article or issue decides where its images appear, so they have no position. |
| `media` | `INDEX (owner_id)`; `INDEX (article_id)`; `INDEX (issue_id)`; `INDEX (created_at) WHERE post_id IS NULL AND article_id IS NULL AND issue_id IS NULL AND community_id IS NULL` | Owner lookups; images of an article or issue; cleanup job for media never attached to anything. |
| `media` | `kind varchar(20)`, `object_key varchar(255)`, `content_type varchar(100)` | Column lengths. |
| `follows` | `PRIMARY KEY (follower_id, followee_id)` | One follow per user pair; lists the users someone follows. |
| `follows` | `CHECK (follower_id <> followee_id)` | A user cannot follow themselves. |
| `follows` | `INDEX (followee_id, created_at DESC)` | Follower list and follower count. |
| `post_likes` | `PRIMARY KEY (post_id, user_id)` | One like per user and post; like count and "liked by me" per post. |
| `post_likes` | `INDEX (user_id, created_at DESC)` | Interaction history for recommendations. |
| `comments` | `UNIQUE (id, post_id)`; `FOREIGN KEY (parent_id, post_id) → comments (id, post_id)` | A reply always belongs to the same post as its parent. Depth is unlimited. |
| `comments` | `CHECK (parent_id <> id)` | A comment cannot reply to itself. |
| `comments` | `author_id → users.id ON DELETE SET NULL`, nullable | A placeholder outlives its author's account. |
| `comments` | `CHECK ((deleted_at IS NULL) = (body IS NOT NULL))`; `CHECK (deleted_at IS NOT NULL OR author_id IS NOT NULL)` | A deleted comment keeps no text; a live comment always has an author. |
| `comments` | `INDEX (post_id, created_at, id)`; `INDEX (parent_id, created_at, id)`; `INDEX (author_id)` | Top-level comments and comment count per post; replies of one comment; account deletion. |
| `comments` | `edited_at timestamptz`, nullable | Set when the author edits the text; it drives the "edited" marker (FR-19). `updated_at` also changes on other updates, so it cannot be used for the marker. |

Like and comment counts are computed with `COUNT ... GROUP BY post_id` over the posts of one feed page; the comment count skips placeholders (`deleted_at IS NULL`). There are no counter columns; counters are added only if the load tests (WBS-12.3) show they are needed.

### Article

| Table | Constraint / index | Purpose |
|---|---|---|
| `topics` | `UNIQUE (name)`, `UNIQUE (slug)`; `name varchar(50)`, `slug varchar(60)` | Coarse categories, managed by administrators and seeded for the demo. |
| `tags` | `UNIQUE (slug)`; `name varchar(40)`, `slug varchar(50)` | Shared tag taxonomy for articles, issues and user interests. Other modules get or create tags through the Article service. |
| `articles` | `topic_id → topics.id ON DELETE RESTRICT`, nullable | A topic in use cannot be deleted. |
| `articles` | `CHECK (status IN ('draft', 'published'))`; `CHECK (status = 'draft' OR (topic_id IS NOT NULL AND published_at IS NOT NULL))`; `title varchar(200)`, `status varchar(20)` | A published article always has a topic and a publication time. |
| `articles` | `INDEX (published_at DESC, id DESC) WHERE status = 'published'`; `INDEX (topic_id, published_at DESC) WHERE status = 'published'`; `INDEX (author_id, created_at DESC)` | Public listing, listing by topic, the author's own drafts and articles. |
| `article_tags` | `PRIMARY KEY (article_id, tag_id)`; `INDEX (tag_id)` | Listing by tag. |

### Issue

| Table | Constraint / index | Purpose |
|---|---|---|
| `issues` | `CHECK (status IN ('open', 'closed'))`; `CHECK ((status = 'closed') = (closed_at IS NOT NULL))`; `title varchar(200)`, `status varchar(20)` | Reopening clears `closed_at`. |
| `issues` | `INDEX (status, created_at DESC, id DESC)`; `INDEX (author_id)` | Issue list filtered by status; author deletes. |
| `issues` | `edited_at timestamptz`, nullable | Set when the author edits the text; it drives the "edited" marker (FR-36). `updated_at` also changes on other updates, so it cannot be used for the marker. |
| `issue_tags` | `PRIMARY KEY (issue_id, tag_id)`; `INDEX (tag_id)` | Filter issues by tag. |
| `issue_replies` | `UNIQUE (id, issue_id)`; `FOREIGN KEY (parent_id, issue_id) → issue_replies (id, issue_id)`; `CHECK (parent_id <> id)` | Same nested structure as `comments`. |
| `issue_replies` | `author_id → users.id ON DELETE SET NULL`, nullable; `CHECK ((deleted_at IS NULL) = (body IS NOT NULL))`; `CHECK (deleted_at IS NOT NULL OR author_id IS NOT NULL)` | Same "[deleted]" placeholder as `comments`. |
| `issue_replies` | `INDEX (issue_id, created_at, id)`; `INDEX (parent_id, created_at, id)`; `INDEX (author_id)` | Top-level replies, child replies, author deletes. |
| `issue_replies` | `edited_at timestamptz`, nullable | Set when the author edits the text; it drives the "edited" marker (FR-36). `updated_at` also changes on other updates, so it cannot be used for the marker. |
| `issue_solutions` | `UNIQUE INDEX (issue_id) WHERE is_accepted` | At most one accepted solution per issue. |
| `issue_solutions` | `CHECK (is_accepted = (accepted_at IS NOT NULL))`; `is_accepted` defaults to `false` | |
| `issue_solutions` | `INDEX (issue_id, created_at)`; `INDEX (author_id)` | Solutions of an issue; author deletes. |
| `issue_solutions` | `edited_at timestamptz`, nullable | Set when the author edits the text; it drives the "edited" marker (FR-36). `updated_at` also changes on other updates, so it cannot be used for the marker. |

### Community

| Table | Constraint / index | Purpose |
|---|---|---|
| `communities` | `CHECK (status IN ('pending', 'approved', 'rejected', 'archived'))`; `status varchar(20)` | A row starts as a member's creation request (`pending`); a platform administrator approves or rejects it, and can later archive an approved community. Only `approved` communities are listed, joinable and open for posts. |
| `communities` | `UNIQUE INDEX (lower(name)) WHERE status IN ('pending', 'approved')`; `UNIQUE INDEX (slug) WHERE status IN ('pending', 'approved')`; `name varchar(80)`, `slug varchar(90)` | No two pending or approved communities share a name; a rejected request or an archived community frees its name. |
| `communities` | `requested_by → users.id ON DELETE SET NULL`; `reviewed_by → users.id ON DELETE SET NULL` | The community survives the deletion of the requester's or the reviewing platform administrator's account. |
| `communities` | `CHECK ((status = 'pending') = (reviewed_at IS NULL))`; `CHECK (status = 'rejected' OR rejection_reason IS NULL)` | Every decision has a time; only rejections carry a reason. |
| `communities` | `CHECK ((status = 'archived') = (archived_at IS NOT NULL))` | A platform administrator can archive an approved community (FR-50); `archived_at` records when. |
| `communities` | `INDEX (status, created_at)`; `INDEX (requested_by)` | Platform administrators' review queue and the community directory; a member's own requests. |
| `community_memberships` | `PRIMARY KEY (community_id, user_id)`; `INDEX (user_id)` | One membership per user and community; a user's communities. Communities are public: any member joins or leaves without approval. |
| `community_memberships` | `CHECK (role IN ('member', 'admin'))`; `role varchar(20)`, `NOT NULL`, default `'member'` | The community role. Joining gives `member`; a member becomes `admin` only on approval of their own request or by promotion from a community admin. |

The Project Plan describes groups; the Community module with community admins replaces them (decided in #29).

### Notification (optional)

| Table | Constraint / index | Purpose |
|---|---|---|
| `notifications` | `UNIQUE (event_id)` | The Kafka consumer is idempotent: a redelivered event does not create a second notification. |
| `notifications` | `actor_id → users.id`, nullable | `NULL` for system notifications. |
| `notifications` | `CHECK (type IN ('follow', 'post_like', 'comment', 'comment_reply', 'community_join', 'community_approved', 'community_rejected', 'new_post', 'new_article', 'new_issue', 'issue_reply', 'solution_proposed', 'solution_accepted'))`; `type varchar(30)` | Event types from WBS-11.1, plus the decision on a community request. Only the seven types with an FR are generated (FR-70–FR-76); `follow`, `post_like`, `comment`, `new_post`, `new_article` and `new_issue` have no FR and are out of scope for v1, kept in the constraint so a later version can add them without a migration. |
| `notifications` | `entity_type varchar(30)`, `entity_id uuid` without a foreign key | Points at a post, article, issue, comment or community. A deleted entity leaves the notification in place and the UI shows "no longer available". |
| `notifications` | `INDEX (recipient_id, created_at DESC, id DESC)`; `INDEX (recipient_id) WHERE read_at IS NULL` | Notification list; unread counter. |

### AI Assistant

| Table | Constraint / index | Purpose |
|---|---|---|
| `ai_requests` | `CHECK (kind IN ('media_inference', 'post_draft', 'post_edit'))`; `CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled'))` | One row per asynchronous model call; also the cost log (tokens, cost, latency). |
| `ai_requests` | `CHECK ((status IN ('completed', 'failed', 'cancelled')) = (completed_at IS NOT NULL))`; `cost_usd numeric(10, 6)`; `provider varchar(50)`, `model varchar(100)`, `error_code varchar(50)`, `kind varchar(20)`, `status varchar(20)` | |
| `ai_requests` | `INDEX (user_id, created_at DESC)`; `INDEX (created_at) WHERE status IN ('pending', 'running')` | A user's requests; picking up and timing out unfinished jobs. |
| `ai_request_media` | `PRIMARY KEY (request_id, media_id)`; `INDEX (media_id)` | Input images/videos of an inference request. Deleting the media removes the link; the request and its cost record stay. |
| `ai_suggestions` | `CHECK (status IN ('pending', 'accepted', 'edited', 'rejected'))`; `CHECK ((status = 'pending') = (decided_at IS NULL))`; `status varchar(20)` | Suggestions are only stored; nothing is published without a user decision. |
| `ai_suggestions` | `resulting_post_id → posts.id ON DELETE SET NULL`; `CHECK (resulting_post_id IS NULL OR status IN ('accepted', 'edited'))` | Links an accepted or edited suggestion to the post the user published. Deleting the post keeps the suggestion. |
| `ai_suggestions` | `used_at timestamptz` nullable | Single-use guard: set when the suggestion is published through a Post write. Kept separate from `resulting_post_id` (which is nulled on post deletion) so reuse stays blocked even after the resulting post is deleted. |
| `ai_suggestions` | `INDEX (request_id)` | Suggestions of a request. |
| `saved_items` | `CHECK (num_nonnulls(post_id, article_id, issue_id) = 1)` | A row points at exactly one post, article or issue. |
| `saved_items` | `UNIQUE (user_id, post_id)`, `UNIQUE (user_id, article_id)`, `UNIQUE (user_id, issue_id)` | A user saves an item once. `NULL`s do not collide, so each constraint guards its own kind. |
| `saved_items` | `INDEX (user_id, created_at DESC, id DESC)`; `INDEX (post_id)`, `INDEX (article_id)`, `INDEX (issue_id)` | A user's list, newest first; deleting the content. |

## Feed query

The home feed (*Following*) shows the user's own posts, the posts of followed users outside communities and all posts of the approved communities the user joined, newest first. Pagination uses a `(created_at, id)` cursor, so pages stay stable when new posts arrive. Each source gives at most one page, and the newest of those are kept:

```sql
SELECT newest.id, newest.created_at
FROM (SELECT :me AS id
      UNION ALL
      SELECT f.followee_id FROM follows AS f WHERE f.follower_id = :me) AS author
CROSS JOIN LATERAL (
    SELECT p.id, p.created_at FROM posts AS p
    WHERE p.author_id = author.id AND p.community_id IS NULL
      AND (p.created_at, p.id) < (:cursor_created_at, :cursor_id)
    ORDER BY p.created_at DESC, p.id DESC LIMIT :page_size) AS newest
UNION ALL
SELECT newest.id, newest.created_at
FROM community_memberships AS m
JOIN communities AS c ON c.id = m.community_id AND c.status = 'approved'
CROSS JOIN LATERAL (
    SELECT p.id, p.created_at FROM posts AS p
    WHERE p.community_id = m.community_id
      AND (p.created_at, p.id) < (:cursor_created_at, :cursor_id)
    ORDER BY p.created_at DESC, p.id DESC LIMIT :page_size) AS newest
WHERE m.user_id = :me
ORDER BY created_at DESC, id DESC
LIMIT :page_size;
```

- `follows` primary key `(follower_id, followee_id)` returns the followed users with an index-only scan.
- `posts (author_id, created_at DESC, id DESC)` reads each author's newest posts in order, starting from the cursor; `posts (community_id, created_at DESC, id DESC)` does the same for each community, also in the community feed.
- The page's like and comment counts use `post_likes (post_id, user_id)` and `comments (post_id, created_at, id)`.
- The Latest feed (FR-88) reads every post outside archived communities with the same cursor and `posts (created_at DESC, id DESC)`.

Redis caching of feed pages (WBS-5.4) sits on top of this query and does not change the schema.

## Delete behavior

| Deleted row | Effect |
|---|---|
| User (account deletion) | Cascades to their posts, follows in both directions, likes, articles, issues, solutions, memberships, interests, saved items, notifications (as recipient or actor) and AI requests with their suggestions. Before deleting the row, the Account service asks the Post and Issue modules to delete the user's comments and issue replies (the comment rule below), and the Post and AI modules to remove the user's media rows and MinIO objects (avatar, media). A community cover the user uploaded stays with the community (`media.owner_id` becomes `NULL`). Communities the user requested stay (`requested_by` becomes `NULL`). If the user was the last community admin of an approved community, the Community service first makes the longest-standing remaining member (earliest `community_memberships.created_at`) a community admin, or archives the community when no other member is left. The database blocks the user delete if a live comment or reply would lose its author. |
| Post | Cascades to its media rows, likes, members' saved items for it and all its comments; `ai_suggestions.resulting_post_id` becomes `NULL`. The Post service deletes the media objects from MinIO. |
| Comment / issue reply | With no replies below it: the row is deleted. With replies: `body` and `author_id` are set to `NULL` and `deleted_at` is set, and the thread shows "[deleted]" in its place; the replies stay. |
| Article / issue | Cascades to its tag links and members' saved items for it; both take their media rows, and an issue also its replies and solutions. The Article or Issue service deletes the media objects from MinIO. |
| Community (deleted by a platform administrator) | Cascades to its memberships, its community posts and its cover. The Community service deletes the media objects from MinIO. |
| Tag | Cascades to its article, issue and interest links. |
| Topic / role | Blocked (`RESTRICT`) while still referenced. |
| Media | Cascades to its AI request links; a post's remaining media keep their positions. |

## Rules enforced in services

These rules depend on application state or on several tables, so the services enforce them and their tests cover them. The schema does not.

- Only an edit of the text by its author sets `edited_at` on a post, comment, issue, issue reply or solution (FR-13, FR-19, FR-36). Status changes, accepting a solution or turning a row into a placeholder leave it unchanged.
- Deleting a comment or issue reply removes the row when it has no replies and turns it into a "[deleted]" placeholder otherwise. A placeholder cannot be edited, deleted again or replied to.
- Any member can request a new community; it starts as `pending`. Only platform administrators approve or reject a request (with a reason), archive or delete a community. On approval the requester becomes the community's first member and first community admin; if the requester's account no longer exists, the approval fails with `conflict`.
- A community admin, in their own community only, edits its name, description and cover (the name stays unique among pending and approved communities), promotes a member to community admin, demotes another community admin (or themselves while another admin remains), removes a member and deletes any post in it together with its comments. An admin is demoted before they can be removed; a removed member can join again. Platform administrators also edit a community, but the platform role gives no other community-admin right.
- A cover is an unattached image upload of the admin who sets it. Replacing or removing the cover deletes the old image. The cover stays when its uploader deletes their account. A community without a cover shows its initials instead.
- Joining never makes anyone a community admin. There is no moderator role, and neither kind of admin edits or deletes content outside a community.
- Every approved community has at least one community admin. This is a service rule (WBS-8.1), not a database constraint: the last community admin cannot leave, be demoted or be removed until they promote someone (`conflict`), and the account-deletion rule in [Delete behavior](#delete-behavior) covers a deleted last admin.
- Only an approved community can be archived. An archived community and its posts are hidden from the directory, search and feeds and accept no new members or posts; the rows are kept (FR-50).
- Only members of an approved community can post in it; leaving a community keeps the user's earlier community posts.
- A post has at most 4 media items (limit to be confirmed in WBS-3.3); media can be attached only by its owner, and only to their own posts.
- An article shows at most `ARTICLE_MAX_IMAGES` (20) and an issue at most `ISSUE_MAX_IMAGES` (20) uploaded images, each an unattached image upload of its author. Saving the article or issue attaches the images its Markdown names (`media:<id>`) and deletes those it no longer names.
- Only the issue author accepts a solution or closes and reopens the issue. Accepting a new solution unaccepts the previous one in the same transaction.
- Only the article author edits, publishes or unpublishes an article; drafts are visible only to their author.
- An AI suggestion becomes a post only through an explicit user action that sets its status to `accepted` or `edited`.
- The post service sets `posts.ai_assisted` when a post is created or edited from an accepted or edited suggestion (FR-68).
- The AI service accepts a request only from a user whose `ai_notice_acknowledged_at` is set (FR-69).
- Only a `pending` or `running` AI request can be cancelled. A cancelled request is not changed again: a provider answer that arrives later is discarded and creates no suggestion (FR-63).
- `articles.body_md`, `issues.body_md` and `issue_solutions.body_md` store the Markdown source as entered; it is rendered as described in [Rendering user text](../api/endpoints.md#rendering-user-text-nfr-04).

## Review checklist

- [ ] **Reviewer — Ali Mert Kaya:** relationships, cardinalities and delete behavior approved in the PR.
- [x] Every table has exactly one owning module ([Table ownership](#table-ownership)).
- [x] Models in `backend/app/modules/<module>/models.py` match the columns, constraints and indexes above (after WBS-2.3 is merged).
- [x] `alembic revision --autogenerate` run locally detects all 23 tables; the generated file is not committed.
