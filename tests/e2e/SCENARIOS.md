# E2E journey scenarios (WBS-12.2)

This document is the behavioural specification for the Playwright journeys in
`tests/e2e/journeys/`. It is the companion to **Test Spec §3.4 — User Acceptance Testing**:
each journey below exercises one use case end to end through the browser against
the `full` Docker Compose stack with the **mock AI provider** (`make e2e`).

For every journey it records the **starting data**, the **steps**, and the
**expected state or message after each step** (including the confirmation
dialogs required by NFR-17), and lists the Test Spec **TS cases** and **FR/NFR**
requirements it covers. Journeys J1–J8 are implemented: J1–J5 and the
accessibility gate in WBS-12.2a, and J6 (search), J7 (AI review) and J8 (account
deletion) in the WBS-12.2c increment.

---

## Starting data (seeded by `make e2e`)

`make e2e` brings up the stack, runs migrations, then seeds:

- **Administrator** — `scripts/seed.py` seeds one admin plus the topic/tag
  taxonomy. Under `make e2e` the admin is `e2e_admin` / `e2e-admin-pass`,
  exposed to the suite as `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD`
  (see `fixtures/api.ts`).
- **Demo members and communities** — `scripts/seed_demo.py` seeds 20 members
  (`demo_prism`, `demo_orbit`, `demo_drift`, …), five approved communities and issues. Every
  demo member shares `DEMO_SEED_PASSWORD`, exposed as `E2E_DEMO_PASSWORD`.
- **Taxonomy** — topics and tags, so article/issue authoring has selectable
  options.

Each journey that needs its own accounts **registers fresh members over the API**
(`fixtures/api.ts`) with per-run unique names, so the suite is safe to re-run
against the same database without collisions. The sign-in rate limit (NFR-07) is
raised for the throwaway stack so repeated registrations/logins from one host IP
are never throttled.

---

## Conventions

### Selectors

Journeys locate elements by **accessible role and name**, **form label**, or a
**stable `id`** already present in the app — in that order of preference. No
`data-testid` attributes were added for J1–J5: every control the journeys touch
already has an accessible name or a stable id (e.g. `#issue-title`,
`#issue-tag-select`, the `Propose solution` / `Approve` / `Join` buttons, the
`Post text` label). J7 additionally uses `[data-testid^="ai-suggestion-"]`
(`journeys/j7-ai.spec.ts`) to locate the draft suggestion card. If a future
journey needs an element with no accessible name and no stable id, add a
`data-testid` and record it in this section.

Password fields are the one place label text is ambiguous (the field label wraps
a "Show" toggle), so sign-in/sign-up target the field `id`s
(`#login-identifier`, `#login-password`, `#register-*`) — see `fixtures/ui.ts`.

### Accessibility gate (NFR-18)

`fixtures/axe.ts` exports `expectNoSeriousA11yViolations(page, label)`, which runs
axe-core and **fails on any serious or critical** violation (minor/moderate are
listed but do not fail). It is called on the main screen of **J4** (issue detail),
**J5** (community feed), **J6** (search page) and **J7** (the post composer with the
AI panel). By default it scopes the scan to the page's main content landmark
(`#aic-main`) — the screen the journey owns.

Two **known, pre-existing** `label-content-name-mismatch` (WCAG 2.5.3) findings
live in shared components and are therefore **out of scope** for these feature
journeys:

1. The app **shell** — the topbar brand, search and profile links (outside
   `#aic-main`, excluded by scoping to the main landmark).
2. The shared **post card** — the "Comments" action pill (renders in every feed).
   J5's gate runs on the community feed in its **joined, empty state**, before a
   post card is present, so it audits the community feature's own chrome.

These belong to a shell-level / post-card accessibility review, not to every
journey. They are recorded here so the scoping is deliberate and visible.

---

## J1 — Sign-up and sign-in

- **Status:** implemented — `journeys/j1-signup.spec.ts`
- **Use case / FRs:** UC-01, UC-02; FR-01, FR-02, FR-04
- **TS cases:** TS-01 (register), TS-02 (sign in), TS-04 (sign out)
- **Starting data:** none beyond the seed; the member is registered in-journey.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Open `/register`, fill username, e-mail, password, confirm password; submit **Create account**. | Redirect to `/login`; banner **"Account created successfully."** (FR-01). |
| 2 | On `/login`, fill identifier + password; submit **Log in**. On the welcome screen choose **Start Connect**, then **Skip tour**. | A new member's first sign-in opens `/welcome?tour=1`; the app then lands on the home feed with the account menu visible (FR-02). |
| 3 | Open **Account menu** → click **Log out**. | Returns to `/login`; **Log in** is visible and **Account menu** count is `0` (FR-04). |

---

## J2 — Post and feed

- **Status:** implemented — `journeys/j2-post.spec.ts`
- **Use case / FRs:** UC-06; FR-11, FR-12, FR-15, FR-17, FR-18, FR-21
- **TS cases:** TS-11 (create post), TS-12 (view post), TS-15 (follow),
  TS-16 (like), TS-17 (comment), TS-20 (home feed)
- **Starting data:** two members registered over the API — an author and a
  follower; an image fixture (`fixtures/assets/sample.png`).

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Author logs in; at `/posts/new` attaches the image via **Attach media** and fills **Post text**; waits for **Post** to enable, then posts. | Navigates to `/posts/{id}`; body text and the image are shown (FR-11, FR-12). |
| 2 | Author opens `/profile`. | The new post's body appears on the author's profile. |
| 3 | Author logs out; follower logs in and opens `/u/{author}`; clicks **Follow {author}**. | Button becomes **Following {author}** (FR-15). |
| 4 | Follower opens the home feed `/`. | The author's post body appears in the follower's home feed (FR-21). |
| 5 | Follower opens the post and clicks the **Like** pill. | Pill becomes pressed (`aria-pressed=true`); like count increases (FR-17). |
| 6 | Follower adds a comment and submits **Comment**. | The comment text appears in the thread (FR-18). |

---

## J3 — Article

- **Status:** implemented — `journeys/j3-article.spec.ts`
- **FRs:** FR-22, FR-26, FR-27
- **TS cases:** TS-21 (publish article), TS-24 (view article), TS-25 (list + filter)
- **Starting data:** one member registered over the API; seeded topics and tags.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Author logs in; at `/articles/new` fills title + Markdown body, selects a **topic** (remembered for step 4) and adds **one tag** (≥1 required); submits **Publish article**. | Navigates to `/articles/{id}` (FR-22). |
| 2 | Read the article. | The detail title matches and the body marker is visible in the article body (FR-26). |
| 3 | Open `/articles`. | The article list is shown (FR-27). |
| 4 | Select the article's topic in the topic filter. | URL carries `topic=…`; the article appears in the filtered list (FR-27). |

---

## J4 — Issue

- **Status:** implemented — `journeys/j4-issue.spec.ts`
- **FRs:** FR-30, FR-31, FR-32, FR-33, FR-34, FR-35; **NFR-18** (a11y)
- **TS cases:** TS-27 (open issue), TS-28 (view issue), TS-29 (reply),
  TS-30 (propose solution), TS-31 (accept solution), TS-32 (close/reopen),
  TS-89 (NFR-18 a11y)
- **Starting data:** two members registered over the API — the issue **author**
  and a **solver**; seeded tags.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Author logs in; at `/issues/new` fills title + Markdown description, adds **one tag**; submits **Open issue**. | Navigates to `/issues/{id}`; the detail title matches and the status pill reads **Open** (FR-30, status *open*). |
| 2 | Author posts a reply (**Add a reply** → **Reply**). | The reply text appears in the **Replies** thread (FR-32). |
| 3 | **A11y gate** on the populated, open issue-detail screen. | No serious/critical violations in `#aic-main` (NFR-18). |
| 4 | Author logs out; solver logs in, opens the issue, proposes a solution (**Propose a solution** → **Propose solution**). | The solution appears in the **Solutions** section (FR-33). |
| 5 | Solver logs out; author logs in, opens the issue, clicks **Accept solution by {solver}**. | The accepted solution is pinned first under **"Accepted by you"** and still shows the body (FR-34). |
| 6 | Author clicks **Close issue** (header actions). | Status pill reads **Closed** with the date; the **"Closed issue notice"** read-only banner appears; the reply and solution composers are gone (FR-35). |
| 7 | Author clicks **Reopen issue** (header actions). | Status pill reads **Open**; the reply composer is available again (FR-35). |

**Confirmations (NFR-17):** Close / reopen / accept are **direct** (no dialog).
Deleting an issue or a solution shows a confirm dialog (**"Delete issue"** /
**"Delete solution"**); J4 does not delete, so those dialogs are exercised by the
unit layer (TS-34, TS-36) and are listed here for completeness.

---

## J5 — Community

- **Status:** implemented — `journeys/j5-community.spec.ts`
- **FRs:** FR-21, FR-41, FR-42, FR-43, FR-45, FR-46, FR-47, FR-48; **NFR-18** (a11y)
- **TS cases:** TS-38 (submit request), TS-39 (view own requests),
  TS-40 (admin approve), TS-42 (directory), TS-43 (community page + feed),
  TS-44 (join), TS-45 (post in community; shown in the member's home feed),
  TS-89 (NFR-18 a11y)
- **Starting data:** two members registered over the API — the **requester** and
  a **poster**; the seeded **administrator** (`E2E_ADMIN_*`).

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Requester logs in; at `/communities` clicks **Request a community**, fills **Name** + **Description**, and submits **Submit request**. | The request shows in **Your requests** with status **In review** (FR-41, FR-42). |
| 2 | Requester logs out; **administrator** logs in and opens `/admin/communities`. | The pending request appears in the review queue as its own panel (FR-09, FR-43, admin-only). |
| 3 | Admin clicks **Approve** on that request's panel. | The request leaves the default **pending** queue (approved; requester becomes first member + community admin) (FR-43). |
| 4 | Admin logs out; poster logs in, opens `/communities`, clicks the community link in the directory. | Opens `/communities/{id}`; the community title is shown (FR-45, FR-46). |
| 5 | Poster clicks **Join to post here**. | The post composer (**Post text**) becomes visible (membership granted, *member* role) (FR-47). |
| 6 | **A11y gate** on the joined, empty community feed. | No serious/critical violations in `#aic-main` (NFR-18). |
| 7 | Poster writes in the community's composer and submits **Post**. | The composer empties; the post appears in the **community feed** (FR-46, FR-48). |
| 8 | Poster opens the Following feed `/?tab=following`. | The community post is there, since the poster joined the community (FR-21, FR-48). |

**Confirmations (NFR-17):** Join / approve are **direct**. **Leave** shows
*"Leave {name}? …"*, archiving shows *"Archive {name} …"*, and deleting a
community or a community post shows a permanent-delete confirm — none are
triggered by J5's happy path; they are covered at the unit/security layer
(TS-44, TS-49, TS-50).

---

## J6 — Search

- **Status:** implemented — `journeys/j6-search.spec.ts`
- **FRs/NFRs:** FR-51, FR-52; **NFR-18** (a11y). Index freshness (NFR-12) is
  awaited over the API before the UI steps, so the search is deterministic.
- **TS cases:** TS-51 (keyword search across types), TS-52 (filter by type/tag),
  TS-89 (NFR-18 a11y)
- **Starting data:** a member registered over the API; one article created
  in-journey whose title and body carry a unique keyword, with a seeded topic and
  one tag. The suite waits over the API (`waitForSearchHit`) until the article is
  indexed before driving the UI.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Create the keyword-bearing article over the API and wait until it is indexed. | The search API returns the article for the keyword (type `article`, its tag) within the indexing window (NFR-12). |
| 2 | Author logs in and opens `/search`. **A11y gate** on the search screen. | No serious/critical violations in `#aic-main` (NFR-18). |
| 3 | Fill the keyword in the topbar **Search** combobox and press **Enter**. | Results are returned for the keyword (FR-51). |
| 4 | Switch to the **Articles** tab, type the article's tag into `#search-tag-filter`, and select it from the **Narrow by tag options** listbox. | Results are filtered to articles carrying that tag (FR-52); the article hit is listed. |
| 5 | Click the article hit. | Navigates to `/articles/{id}`; the detail title matches the article. |
| 6 | Open `/search`, fill a non-matching keyword in the topbar **Search** combobox, and press **Enter**. | The **"Nothing matches this search"** empty-state heading is shown. |

---

## J7 — AI suggestion review

- **Status:** implemented — `journeys/j7-ai.spec.ts`. Runs against the **mock AI
  provider** (deterministic, fast).
- **FRs/NFRs:** FR-58–60, FR-64, FR-66, FR-68, FR-69 (draft, edit diff, async
  pending, accept, reject, AI-assisted label, first-use notice); **NFR-15** (UI
  stays usable while a request is pending); **NFR-28** (nothing published without
  an explicit member action); **NFR-18** (a11y).
- **TS cases:** TS-57/58 (request draft/edit), TS-59 (async pending), TS-63/65
  (accept/reject), TS-67 (AI-assisted label), TS-68 (first-use notice), TS-81
  (NFR-28 proof), TS-86 (NFR-15 non-blocking), TS-89 (NFR-18 a11y).
- **Starting data:** two members registered over the API — the **author** and a
  **peer**; the peer has one post and the author follows the peer, so the home
  feed has a post to act on while the AI request is pending.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Author logs in, opens `/posts/new`, and clicks **Acknowledge** on the first-use AI notice. | The notice is dismissed and the **Your notes** field appears (FR-69). |
| 2 | **A11y gate** on the composer with the AI panel. | No serious/critical violations in `#aic-main` (NFR-18). |
| 3 | Fill **Your notes** and submit **Send** to request a draft. | The request is accepted and runs in the background (FR-58, FR-60). |
| 4 | **While the request is pending** (NFR-15), open the home feed in a second tab and **Like** the peer's post. | The like succeeds (`aria-pressed=true`); no screen is blocked on the AI result. |
| 5 | **Before accepting** (NFR-28), assert **via the API** that the author has no posts. | `listUserPosts` returns zero items — nothing has been published. |
| 6 | Click **Use this** on the draft suggestion card (`[data-testid^="ai-suggestion-"]`), confirm **Post text** is populated, then submit **Post**. | Navigates to `/posts/{id}`; the post shows the **"AI-assisted"** label (FR-64, FR-68). |
| 7 | At `/posts/new`, type a manual draft, click **Tighten my text**, then click **Discard** on the **Edit suggestion** card. | The **Post text** is unchanged — it still holds the manual draft (FR-59, FR-66). |

The NFR-28 check (step 5) is made **through the backend API**, not just the UI, so
the journey proves the server published nothing before the explicit accept —
matching the Test Spec's evidence for NFR-28 (TS-81).

---

## J8 — Account deletion

- **Status:** implemented — `journeys/j8-account-delete.spec.ts`
- **FRs/NFRs:** FR-20 (delete a comment), FR-14 (delete a post), FR-10 (delete the
  account); **NFR-17** (confirmation dialogs); **NFR-29** (account deletion removes
  the member and their content).
- **TS cases:** TS-19 (delete a leaf comment), TS-14 (delete a post), TS-10
  (account deletion), TS-88 (NFR-17 confirm dialogs), TS-95 (NFR-29 deletion
  removes profile).
- **Starting data:** two members registered over the API — the **member** (who is
  deleted) and a **viewer**; the member has one post carrying one comment.

| # | Step | Expected state / message |
| - | ---- | ------------------------ |
| 1 | Member logs in, opens the post, and deletes the comment (**Delete** → confirm **Delete** in the dialog). | The comment is removed from the thread (FR-20, NFR-17). |
| 2 | Open **More actions for this post** → **Delete post**, and confirm **Delete post** in the dialog. | Navigates to the home feed `/`; the post is gone (FR-14, NFR-17). |
| 3 | Open `/settings`, click **Delete account**, enter the password, and confirm **Delete account** in the dialog. | Redirect to `/login` with the banner **"Your account was deleted."** (FR-10, NFR-17, NFR-29). |
| 4 | As the **viewer**, request the deleted member's public profile over the API. | The profile returns **404** — the account is gone (NFR-29). |

**Confirmations (NFR-17):** every destructive step here goes through its own
confirm dialog — comment delete, post delete, and the password-gated account
delete — so J8 is the journey that exercises those dialogs end to end.
