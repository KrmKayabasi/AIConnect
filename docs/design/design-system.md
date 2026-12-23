# AI Connect Design System

WBS-3.1a · Bootstrap 5.3 theme and shared React components (`#8`) · Direction: **Editorial / Notebook**

This guide documents the style language in [`frontend/src/styles/`](../../frontend/src/styles) and the reusable components in [`frontend/src/components/ui/`](../../frontend/src/components/ui). Feature modules (`account`, `feed`, `article`, `issue`, `community`, `search`, `recommendation`, `ai-assistant`, `notification`) import these components instead of re-creating markup or styles inside pages.

The design source is the Paper file **AIConnect → "Design System — Varyasyonlar"**: board **A4 — Editorial · Notebook** (light) and **A4 — Notebook · Dark**.

---

## 1. Principles

- **White paper, one accent.** Ink text on white, a single cobalt accent for links, focus and AI.
- **No hairlines.** Sections, posts and columns are separated by spacing and surface tints, not borders or dividers. Borders are used only on form controls.
- **Flat.** No shadows except on modals.
- **Familiar posts.** Feed posts follow the X/Twitter layout: avatar, name row, text, action bar. What makes them AI Connect is what they carry: result tables, model/data/paper/repo references and code.
- **One content type per feed.** The home feed shows posts only. Articles and issues have their own pages.
- **Both color modes.** Every component reads Bootstrap CSS variables, so it switches with `data-bs-theme="dark"`.

---

## 2. Previewing the style guide (dev only)

Run the frontend in development mode (`npm run dev` or `docker compose up -d frontend`) and open `http://localhost:3000/style-guide`. It's also linked from **Dev: Style guide** at the bottom of the left navigation.

Use the **Light / Dark** switch at the top of the page to preview the whole guide in either color mode. The route is guarded by `env.isDev` and lazy-loaded through `DevStyleGuideRoute`, so `npm run build` does not include it.

---

## 3. Style language (`src/styles/`)

### 3.0 How the styles are organized

Every value is defined once, in the palette. Everything else is derived from it:

```
styles/
  index.scss            entry point — import order only
  _palette.scss         single source of truth: $aic-light / $aic-dark roles, $aic-radius, $aic-type, fonts
  _bootstrap.scss       palette → Bootstrap 5.3 variables (incl. *-dark), imported before Bootstrap
  _tokens.scss          palette → --aic-* custom properties (:root + [data-bs-theme="dark"])
  _base.scss            document defaults + mixins: aic-focus-ring, aic-surface, aic-eyebrow
  layout/_shell.scss    navbar, auth and reading-width helpers
  components/_*.scss    one partial per component in components/ui
  dev/_style-guide.scss style-guide-only helpers
```

- **Stock Bootstrap** (forms, alerts, badges, utilities) reads the `--bs-*` variables, which `_bootstrap.scss` fills from the palette.
- **Our components** read only `--aic-*` roles, e.g. `var(--aic-panel)`, `var(--aic-muted)`, `var(--aic-accent-text)`, `var(--aic-radius-lg)`. They never use literal colors or `--bs-*`.
- **Both modes stay in sync.** `$aic-light` and `$aic-dark` must have the same keys; `_tokens.scss` stops the build with an error if a role is missing from either.

**To add a color:** add the role to both `$aic-light` and `$aic-dark` in `_palette.scss`, then use `var(--aic-<role>)`.

**To add a component style:** create `components/_<name>.scss`, import it in `index.scss`, and use only `--aic-*` roles plus the base mixins.

Semantic roles, by family:

| Family    | Roles                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Surfaces  | `bg`, `panel`, `wash`, `line`, `control-line`                                                                                                                            |
| Text      | `text`, `text-2`, `muted`, `faint`                                                                                                                                       |
| Accent    | `accent`, `accent-text`, `accent-soft`, `accent-soft-strong`, `accent-on-soft`                                                                                           |
| Signals   | `positive*`, `caution*`, `critical*` (each with `-soft`, `-on-soft` and `-line`), and `info*` (`-soft`, `-on-soft`)                                                      |
| Social    | `like`, `repost`                                                                                                                                                         |
| Inverse   | `ink-hover`                                                                                                                                                              |
| Elevation | `backdrop`, `shadow-modal`                                                                                                                                               |
| Scale     | `--aic-radius-{sm,md,lg,xl,xxl,pill}`, `--aic-text-{h1…h6,body,post,small,meta,micro}`, `--aic-font-sans`, `--aic-font-mono`, `--aic-control-height`, `--aic-focus-ring` |

The tables below list the resulting values.

### 3.1 Brand and semantic colors

All text/background pairs pass WCAG AA (≥ 4.5:1).

| Role             | Variable   | Light              | Dark (text use)                           | When to use                                           |
| ---------------- | ---------- | ------------------ | ----------------------------------------- | ----------------------------------------------------- |
| Primary · Cobalt | `$primary` | `#2a3fe5` (7.14:1) | `#9aa6ff` via `$link-color-dark` (7.77:1) | Links, focus rings, active states, AI accents, "Join" |
| Success          | `$success` | `#127a47` (5.38:1) | `#5ad69a`                                 | Shared to community, solved issues, improving metrics |
| Danger           | `$danger`  | `#cf2a1f` (5.24:1) | `#ff8a80` / like `#ff5c7a`                | Liked heart, destructive actions, validation errors   |
| Warning          | `$warning` | `#a85a00` (5.09:1) | `#f2a65a`                                 | Regressing metrics, degraded services (AI busy)       |

Subtle tints (`$*-bg-subtle`, `$*-text-emphasis`) are set for each role in both modes. They power `.bg-*-subtle`, `.text-*-emphasis`, alerts and delta pills.

### 3.2 Surfaces and text

| Token | Bootstrap variable      | Light              | Dark               | Use                                                     |
| ----- | ----------------------- | ------------------ | ------------------ | ------------------------------------------------------- |
| Paper | `$body-bg`              | `#ffffff`          | `#18191d`          | Page background. Posts sit directly on it               |
| Panel | `$body-tertiary-bg`     | `#f7f7f8`          | `#202126`          | Composer, result panels, cards, empty states, side desk |
| Wash  | `$body-secondary-bg`    | `#f3f3f4`          | `#282a30`          | Chips, selected nav item, avatar fallback               |
| Rule  | `$border-color`         | `#e4e4e7`          | `#35363e`          | Form control borders only                               |
| Text  | `$body-color`           | `#0e0e10`          | `#f0f0f3`          | Body text and headings                                  |
| Muted | `$body-secondary-color` | `#6b6b72` (5.29:1) | `#a6a7b0` (7.33:1) | Handles, timestamps, counts, hints                      |

In dark mode, surfaces get brighter step by step (bg → panel → wash) instead of being outlined. The background is a dark slate rather than black, so text and tinted panels stay legible.

### 3.3 Typography

- **Sans:** `Geist Variable`, with a system-ui fallback.
- **Mono:** `JetBrains Mono Variable` for code, metrics and identifiers.
- Both fonts are self-hosted through `@fontsource-variable/*` and imported in `main.tsx`. The app makes no external font requests and works offline in the Docker demo.
- No serif or italic display type.

| Style             | Spec                                                             |
| ----------------- | ---------------------------------------------------------------- |
| h1 / h2           | 32px / 24px, weight 600, line-height 1.2, letter-spacing −0.02em |
| h3 / h4 / h5 / h6 | 20 / 18 / 16 / 14px, weight 600                                  |
| Post body         | 15px / 22px, weight 400                                          |
| Body              | 16px / 1.5. 16px inputs prevent mobile zoom at 375px             |
| Meta (`.small`)   | 14px, muted                                                      |
| Mono              | 13px for code and IDs, 12px inside chips                         |

### 3.4 Spacing, controls and shape

- **Spacing (`$spacers`):** `1` 4px · `2` 8px · `3` 16px · `4` 24px · `5` 40px · `6` 64px. The scale is the same as before, so existing utilities keep their meaning. Use `5` / `6` to separate sections instead of dividers.
- **Controls:** inputs, selects and buttons are **40px** tall (`.btn-sm` is 32px).
- **Radius:**

  | Size | Value | Used for                                  |
  | ---- | ----- | ----------------------------------------- |
  | `sm` | 4px   | Badges, delta pills                       |
  | base | 6px   | Inputs, artifact chips                    |
  | `lg` | 12px  | Result panels, media, code blocks, alerts |
  | `xl` | 16px  | Composer, cards, modals                   |
  | pill | —     | All buttons and avatars                   |

- **Cards:** no border, `$card-bg` is the panel surface, `$box-shadow-sm` is `none`.

### 3.5 Buttons

Bootstrap `.btn` with pill radius and 600 weight, plus three theme-aware variants defined in `styles/components/_buttons.scss`. In dark mode `.btn-primary` switches to the brighter accent `#4c5eff`:

| Class          | Use                                                                                |
| -------------- | ---------------------------------------------------------------------------------- |
| `.btn-ink`     | The main content action (Post, Follow). Ink on light, light on dark. One per view  |
| `.btn-primary` | Cobalt. Join community, non-destructive confirmations                              |
| `.btn-quiet`   | Neutral outline for secondary actions (Cancel, Following, password Show)           |
| `.btn-ai`      | Soft cobalt pill for the AI suggestions entry point. AI never publishes on its own |
| `.btn-danger`  | Destructive confirmation                                                           |

---

### 3.6 App shell (v4)

`MainLayout` follows the Reddit-style direction chosen in Paper (**AIConnect → "Feed Pages · WBS-5.5"**). Styles live in `styles/layout/_app.scss`; feed screens add `styles/components/_feed.scss`.

- **Top bar** (60px, full width, white): logo, a search pill (an icon below 768px), **+ Create**, notifications and the account avatar. Guests see Log in / Sign up.
- **Left navigation** (244px, white): main sections, then Settings and Log out. Below 992px it becomes a drawer opened from the menu button.
- **Canvas** (`--aic-panel`): pages place white cards (`.aic-card`, radius `xl`) in `.aic-page-grid`, a main column plus a 316px right rail from 1200px. Below 1200px the rail moves under the main column.
- **New post** (`.aic-compose`, `styles/components/_composer.scss`): white canvas like the home feed, one framed composer and the "Ask AI" tasks in the rail. An open suggestion splits the frame: your text left (removals struck through), the AI's right (additions in green). Below 48rem of frame width the AI's part goes under the text.
- **Post detail** (`.aic-detail` on top of `.aic-home`, `styles/components/_post-detail.scss`): the same white canvas. One image keeps its own shape, with no bars beside it. Replies are not indented: a line joins the avatars of a conversation, and a reply that is not right under its parent says "Replying to @name". The rail holds the author's bio, their other posts and Suggested for you.
- **Explore** (`.aic-explore` on top of `.aic-home`, `styles/components/_explore.scss`): one list of suggestions laid out by use: the two newest articles side by side, up to three open issues, then the rest. Interests are chips (`.aic-chip`) that narrow the page to one topic and can be edited in place. An article's cover (`ArticleCover`) is the first image in its text; without one, or when the link is dead, the row is text only.
- **List row** (`.aic-row`, `styles/components/_row.scss`): the one row for lists of mixed content (Explore, Search, Issues): an avatar or a type tile, a title, one line of excerpt or author, hairlines between rows and no cards. `RowSkeleton` stands in while a list loads. A chosen tag is a `TagChip` with a × to remove it.
- **Search** (`features/search`, `styles/components/_search.scss`): the only search box is in the top bar; on phones it takes the whole bar next to a Back button. The searched words are the page heading, types are chips, matches are bold with a cobalt underline. The rail narrows by tag and lists recent searches. Without a query the page shows recent searches.
- **Issues** (`features/issue`, `styles/components/_issue.scss`): the list opens on Open; Closed, All and one tag narrow it, and the filters live in the URL. A solution count above zero is green. The detail page builds on `.aic-detail`: question, solutions, then replies in one column. The accepted solution comes first on a soft green ground; on an open issue its author sees Accept on every other one. Replies are joined by the same line as post comments.
- **Communities** (`features/community`, `styles/components/_community.scss`): covers side by side, two to a row. `CommunityCover` shows the picture, or the initials on soft cobalt when there is none or it does not load. Join / Joined follows Follow / Following: the label only says what is true, and Joined opens the dialog that offers to leave. On a community's own page the cover spans the page; editing replaces the head in place and saves the cover together with the text.
- **Editor** (`.aic-editor`, `shared/editor/DocumentEditor.tsx`, `styles/components/_editor.scss`): one page for writing articles and issues. Title, topic, tags and Markdown sit on the left without boxes, the published look on the right. Write, Side by side and Preview switch between them; below 1200 px only Write and Preview. The formatting buttons stick under the bar, and on phones they are fixed to the bottom above the keyboard. The length limit shows only from 90%. Images are uploaded, pasted, dropped or linked in one popover that asks what the image shows; uploads are for articles only.
- **Buttons on cards:** primary actions (Post, Follow) are cobalt `.btn-primary`; neutral ones (Cancel, Following, Load more) use the filled `.aic-btn-surface`.

## 4. Components (`src/components/ui/`)

Always import from `@/components/ui`:

```tsx
import {
  ActionBar,
  ArtifactChip,
  ArtifactList,
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  PostCard,
  ResultDelta,
} from "@/components/ui";
```

### 4.1 Feed components

| Component                               | When to use                                               | Key props and behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`PostCard`**                          | Every post in home and community feeds and on profiles.   | `author` (`name`, `handle`, `initials`, `avatarSrc`, `avatarTone`), `timestamp`, `dateTime`, `community`, `children` (text), `attachments`, `actions`, `onMore`. X layout: 40px avatar, one "Name @handle · time" row, text directly underneath, attachments, then actions. Renders an `<article>` labeled "Post by …" and a `<time>` element. No borders; posts are separated by spacing. `layout="card"` is the v4 feed card (compact "u/handle · time · edited" row above full-width text) and adds `authorHref`, `href`, `edited`, `aiAssisted`, `headerActions` and `leading`. |
| **`ActionBar`**                         | The footer of a post, and the post detail page.           | `replies`, `reposts`, `likes`, `views`, `liked`, `reposted`, `bookmarked`, `onReply`, `onRepost`, `onLike`, `onBookmark`, `repostLabel` (default "Share to community"). Order: reply · share · like · views · save, evenly spread. Toggles use `aria-pressed`. Counts are compacted (4210 → 4.2k). Active like is red, active share is green, others are cobalt.                                                                                                                                                                                                                    |
| **`ResultDelta`**                       | Attach to a post that reports an experiment result.       | `metrics` (`label`, `before`, `after`, `delta?`, `trend`), `source`, `compact`. `trend` (`better` / `worse` / `neutral`) is explicit because direction depends on the metric: higher recall is better, higher latency is worse. The delta is computed from numeric values when omitted. Rows wrap instead of overflowing at 375px.                                                                                                                                                                                                                                                  |
| **`ArtifactChip`** / **`ArtifactList`** | Reference a model, dataset, paper or repo used in a post. | `kind` (`model` / `data` / `paper` / `repo`), `label`, `href`. With `href` it renders an external link (`target="_blank"`, `rel="noopener noreferrer"`) with an accessible name like "Paper: arXiv 2402.03216 (opens in a new tab)".                                                                                                                                                                                                                                                                                                                                                |

### 4.2 Base components

| Component            | When to use                                            | Key props and behavior                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`FormField`**      | Every input, `<textarea>` and `<select>`.              | Persistent `<label>`, `hint` and `error` linked through `aria-describedby`, `aria-invalid`, `enablePasswordToggle` (56×40px Show/Hide, `.btn-quiet`), `hideLabel`, `controlSize`.                                                                      |
| **`Avatar`**         | Member identity in posts, nav and profiles.            | `size`: `sm` 32px (nav), `md` 40px (posts, default), `lg` 64px (profile header). `tone`: `neutral` / `accent` / `ink` sets the fallback fill. Falls back to two-letter initials when there's no photo or it fails to load.                             |
| **`LoadingSpinner`** | Route chunks, first loads, pagination, submit buttons. | `size`, `variant` (now also `inherit` to use the surrounding text color), `inline`, `label`, `showLabel`. Uses `role="status"`.                                                                                                                        |
| **`EmptyState`**     | Screens or sections with no items.                     | `title`, `description`, `icon`, `action`, `compact`. The full variant sits on the page with no card. The compact variant uses the panel surface.                                                                                                       |
| **`ErrorAlert`**     | Recoverable API errors and degraded optional services. | `title`, `message`, `variant` (`danger` / `warning`), `onRetry` + `isRetrying` (underlined text action), `onDismiss`. Borderless tinted alert. Actions stay on the right at every width.                                                               |
| **`ConfirmModal`**   | Destructive actions and discard-changes navigation.    | `isOpen`, `title`, `description`, `confirmLabel`, `cancelLabel`, `variant`, `isConfirming`, `inlinePreview`. Traps focus, closes on `Esc` or backdrop click, prevents duplicate submits, returns focus to its trigger. The only surface with a shadow. |

### 4.3 Helpers

- `formatCompactCount(4210)` returns `"4.2k"`. `formatRelativeChange(0.61, 0.78)` returns `"+27.9%"`.
- `SparkleIcon` is the AI marker icon used in `.btn-ai`.
- Token lists for documentation and the style guide: `SEMANTIC_COLOR_TOKENS`, `NEUTRAL_COLOR_TOKENS`, `DARK_SURFACE_TOKENS`, `TYPE_SCALE_TOKENS`, `SPACING_TOKENS`, `RADIUS_TOKENS`.

---

## 5. Dark mode

Set `data-bs-theme="dark"` on `<html>` (whole app) or on any element (one area, as the style guide preview does). Bootstrap switches its CSS variables, and every `aic-*` component reads those variables, so nothing else is needed.

Two rules for new code:

- **Don't hard-code colors.** Use `bg-body`, `bg-body-tertiary`, `bg-body-secondary`, `text-body`, `text-body-secondary` and the `--bs-*` variables.
- **Don't use `.text-secondary` for muted text.** It's a fixed gray that doesn't adapt to dark mode; use `.text-body-secondary`.

The **Dark mode** button, a moon or a sun, sits in the side navigation above the collapse button (`layouts/ThemeToggle.tsx`, `useTheme`). The choice is kept in the browser (`aic.theme`) and applied by `public/theme.js` before the first paint. The app starts in light mode.
