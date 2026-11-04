# AI Connect Design System

WBS-3.1a · Shared Bootstrap SCSS theme and base React UI primitives (`#8`)

This guide documents the design tokens in [`frontend/src/styles/theme.scss`](../../frontend/src/styles/theme.scss) and the reusable base components in [`frontend/src/components/ui/`](../../frontend/src/components/ui). Every feature module (`account`, `feed`, `article`, `issue`, `group`, `search`, `recommendation`, `ai-assistant`, `notification`) imports these primitives instead of duplicating markup or custom styles inside pages.

---

## 1. Previewing the Style Guide (Dev Only)

Run the frontend in development mode (`npm run dev` or `docker compose up -d frontend`) and open:

- `http://localhost:3000/style-guide` *(also reachable from the **Dev: Style guide** badge in the page footer during development)*

The route is guarded by `env.isDev` (`import.meta.env.DEV`) and lazy-loaded via `DevStyleGuideRoute`, so production builds (`npm run build`) exclude the style guide automatically.

---

## 2. Design Tokens (`frontend/src/styles/theme.scss`)

Variables in `theme.scss` are imported **before** `bootstrap/scss/bootstrap` in `frontend/src/styles/index.scss`, overriding Bootstrap 5.3's `!default` tokens globally.

### 2.1 Color Palette

All four semantic colors maintain **&ge; 5.45:1 WCAG AA contrast** against white (`#ffffff`) for accessible buttons and badges:

| Role | SCSS Variable | Hex | When to use |
|---|---|---|---|
| **Primary** | `$primary` | `#1f4fd8` | Primary call-to-action buttons (`Publish`, `Save changes`, `+ Follow`), active nav indicator, links, and focus rings. |
| **Secondary** | `$secondary` | `#525d6a` | Secondary actions, timestamps, `@username` handles, and supporting metadata. |
| **Success** | `$success` | `#157347` | Positive feedback, saved states, accepted issue solutions, and healthy service checks. |
| **Danger** | `$danger` | `#c92a2a` | Destructive actions (`Delete post`), inline validation errors, and service failure alerts. |

**Neutral Scale:**

| Token | Hex | Role |
|---|---|---|
| `$white` | `#ffffff` | Card surfaces, inputs, navbar, and modals |
| `$gray-100` | `#f8f9fa` | Default page background (`$body-bg`) and subtle tag chips |
| `$gray-200` | `#eef1f4` | Muted panels, auth side rail, and avatar initials fallback fill |
| `$gray-300` | `#dde2e7` | Default `1px` hairline borders (`$border-color`) |
| `$gray-500` | `#8b95a1` | Form placeholder text |
| `$gray-600` | `#525d6a` | Secondary copy (`$body-secondary-color`, WCAG AA &ge; 6.3:1 on white) |
| `$gray-700` | `#3e4650` | Avatar initials text and strong neutral accents |
| `$gray-900` | `#1e2329` | Primary body ink (`$body-color`), headings, and brand mark |

### 2.2 Typography

- **Sans-serif (`$font-family-sans-serif`):** `'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif` (offline-safe system fallback; no external font requests).
- **Monospace (`$font-family-monospace`):** `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`.
- **Scale:** Base `1rem` (`16px`, line-height `1.5`, prevents mobile zoom on `375px` viewports), `small` `0.875rem` (`14px`), headings weight `600` (`h1` `30px`, `h2` `24px`, `h3` `20px`, `h4` `18px`, `h5` `16px`, `h6` `14px`).

### 2.3 Spacing & Control Sizing

- **Spacing (`$spacer = 1rem`):** `0` (`0`), `1` (`4px`), `2` (`8px`), `3` (`16px`), `4` (`24px`), `5` (`40px`), `6` (`64px`).
- **Controls:** Standard inputs, selects, and buttons resolve to **`40px` (`2.5rem`)** height (`$input-btn-padding-y: 0.4375rem`), matching the [core-screen wireframes](wireframes.md).

### 2.4 Border Radius

- `$border-radius-sm`: `0.375rem` (`6px`) — compact buttons, inline code, brand mark.
- `$border-radius`: `0.5rem` (`8px`) — standard inputs, buttons, selects, alerts.
- `$border-radius-lg`: `0.75rem` (`12px`) — cards and confirmation modals.
- `$border-radius-pill`: `50rem` — topic chips and circular avatars (`50%`).

---

## 3. Base Components (`frontend/src/components/ui/`)

Always import components from `@/components/ui` — never copy raw HTML patterns into feature pages:

```tsx
import {
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
} from '@/components/ui';
```

| Component | When to use | Key props & behavior |
|---|---|---|
| **`FormField`** | Every text/email/password input, `<textarea>`, or `<select>` across Auth, Profile, Post Composer, Articles, Issues, and Groups. | Renders a persistent `<label>`, links `hint` and `error` via `aria-describedby`, sets `aria-invalid`, and supports `enablePasswordToggle` (`56×40px` `Show`/`Hide` control) plus `hideLabel` for accessible compact inputs. |
| **`Avatar`** | Member identity in navbars, feed cards, profile headers, comments, and group member lists. | `size` (`sm` `28px`, `md` `36px`, `lg` `64px`), `src`, `name`, `initials`. Automatically derives two-letter initials (`AK`, `MC`) when `src` is absent or fails to load. |
| **`LoadingSpinner`** | Pending route chunks, initial list fetches, pagination (`Load more`), and in-flight submit buttons. | `size` (`sm`, `md`, `lg`), `variant`, `inline`, `label`, `showLabel`. Announces state politely (`role="status"`) with visible text in block mode. |
| **`EmptyState`** | Screens or subsections with zero items (empty feed, no comments yet, empty group list, missing profile, 404). | `title`, `description`, `icon`, `action` CTA slot, and `compact` for inline section empty states. |
| **`ErrorAlert`** | Recoverable API/network errors, rate-limit notices, or degraded optional services (e.g., AI assistant timeout) while keeping user input intact. | `title`, `message`, `variant` (`danger` \| `warning`), `onRetry` + `isRetrying` (`Retry` action), and optional `onDismiss`. |
| **`ConfirmModal`** | Destructive actions (`Delete post`, `Leave group`) and dirty-form navigation (`Discard unsaved changes?`). | `isOpen`, `title`, `description`, `confirmLabel`, `cancelLabel`, `variant` (`danger` \| `primary`), `isConfirming`. Traps `Tab` focus, closes on `Escape` or backdrop click, locks duplicate submits, and restores focus to its trigger. |
