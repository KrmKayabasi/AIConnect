# AI Connect — Web Frontend

React 19 + TypeScript + Vite + Bootstrap SCSS single-page application skeleton (**WBS-2.4**).

Every screen of AI Connect builds on this feature-based layout so team members can implement the nine backend modules (**D-05 – D-13**) in parallel without file collisions.

---

## Quick Start

### Option A — Run with Docker Compose (recommended)

From the **repository root**:

```bash
cp .env.example .env
docker compose up -d frontend
```

Open `http://localhost:3000` in your browser.
`frontend/src/`, `frontend/public/`, and `frontend/index.html` are bind-mounted into the container, so saving any file under `src/` triggers Vite Hot Module Replacement (HMR) without rebuilding the image.

To view logs or stop the service:

```bash
docker compose logs -f frontend
docker compose stop frontend
```

### Option B — Run locally without Docker

Prerequisites: **Node.js 20 LTS+** (Node 22 recommended) and **npm**.

```bash
cd frontend
cp .env.example .env
npm ci          # or `npm install` on first setup before package-lock.json exists
npm run dev
```

Open `http://localhost:3000`.

---

## Available Scripts

Run inside `frontend/`:

| Command             | Description                                                              |
| ------------------- | ------------------------------------------------------------------------ |
| `npm run dev`       | Start Vite dev server on `http://localhost:3000`                         |
| `npm run build`     | Type-check and build production bundle into `dist/`                      |
| `npm run preview`   | Preview the production bundle on port `3000`                             |
| `npm run typecheck` | Run TypeScript strict check (`tsconfig.app.json` & `tsconfig.node.json`) |
| `npm run lint`      | Run ESLint (flat config, React hooks/refresh & boundary rules)           |
| `npm run format`    | Format source files with Prettier                                        |

---

## Environment Variables

Configured via `frontend/.env` (see `frontend/.env.example`) or passed by `docker-compose.yml`:

| Variable       | Default                 | Purpose                                                                                 |
| -------------- | ----------------------- | --------------------------------------------------------------------------------------- |
| `VITE_API_URL` | `http://localhost:8000` | Backend origin read via `src/config/env.ts`. REST calls automatically append `/api/v1`. |

---

## Folder Structure

```text
frontend/
├── public/                      # Static assets served at /
├── src/
│   ├── main.tsx                 # Entry point: mounts App + global SCSS
│   ├── app/
│   │   ├── App.tsx              # Root component combining providers and router
│   │   ├── providers.tsx        # QueryClientProvider + AuthProvider
│   │   └── router.tsx           # createBrowserRouter — all URL routes in one place
│   ├── config/
│   │   └── env.ts               # Typed access to import.meta.env (VITE_API_URL)
│   ├── layouts/
│   │   ├── MainLayout.tsx       # Responsive top navbar + <Outlet /> + footer
│   │   └── AuthLayout.tsx       # Centered split-card layout for /login and /register
│   ├── components/
│   │   └── ui/                  # Shared Design System base components (WBS-3.1a)
│   ├── routes/
│   │   ├── DevStyleGuideRoute.tsx # Lazy dev-only route wrapper for /style-guide
│   │   └── ProtectedRoute.tsx   # Redirects guests to /login (stub until WBS-4.4)
│   ├── features/                # One folder per backend module (D-05 – D-13)
│   │   ├── account/             # D-05: AuthContext, useAuth, Login, Register, Profile
│   │   ├── feed/                # D-06: HomePage (feed), PostComposer, PostDetail
│   │   ├── article/             # D-07: Technical Markdown articles
│   │   ├── issue/               # D-08: Technical Q&A issues and solutions
│   │   ├── group/               # D-09: Community groups and group feed
│   │   ├── search/              # D-10: Unified keyword search
│   │   ├── recommendation/      # D-11: Content & user recommendations
│   │   ├── ai-assistant/        # D-12: Inference & draft suggestion review
│   │   └── notification/        # D-13: Real-time notifications (optional scope)
│   ├── shared/
│   │   ├── api/
│   │   │   └── client.ts        # apiFetch<T>, ApiError, Bearer token & 401 retry stub
│   │   ├── components/
│   │   │   └── index.ts         # Shared component barrel exports
│   │   ├── hooks/
│   │   │   └── useHealth.ts     # Example TanStack Query hook calling GET /health
│   │   └── utils/               # date.ts, validators.ts
│   ├── pages/
│   │   ├── NotFoundPage.tsx     # 404 fallback screen
│   │   └── StyleGuidePage.tsx   # Dev-only design system preview (/style-guide)
│   ├── types/                   # Shared TypeScript interfaces matching OpenAPI schemas
│   ├── styles/                  # Design system styles (WBS-3.1a)
│   │   ├── index.scss           # Entry point: import order only
│   │   ├── _palette.scss        # Single source of truth: light/dark roles, radius, type
│   │   ├── _bootstrap.scss      # Palette → Bootstrap 5.3 variables (incl. *-dark)
│   │   ├── _tokens.scss         # Palette → --aic-* CSS custom properties
│   │   ├── _base.scss           # Document defaults + shared mixins
│   │   ├── layout/_shell.scss   # Navbar, auth and reading-width helpers
│   │   ├── components/          # One partial per component in components/ui
│   │   └── dev/_style-guide.scss
│   ├── assets/
│   └── vite-env.d.ts
├── Dockerfile
├── .env.example
├── eslint.config.js
├── tsconfig.json  tsconfig.app.json  tsconfig.node.json
├── vite.config.ts
└── package.json
```

### Path Aliases

Configured in both `vite.config.ts` and `tsconfig.app.json`:

- `@/` → `src/`
- `@features/` → `src/features/`
- `@shared/` → `src/shared/`

---

## Architecture Rules

Every contributor must follow these four rules (cross-feature imports are enforced by ESLint):

1. **Feature isolation:** A feature imports from `@shared/` (or `@/types`, `@/config`), **never** from another feature's internal files (`@features/<other>/...`). Any cross-feature reuse goes strictly through that feature's public `index.ts` (`import { useAuth } from '@features/account'`).
2. **Centralized routing:** Page components live inside `src/features/<feature>/pages/` and are connected to URL paths **only** in `src/app/router.tsx`.
3. **Server state via TanStack Query:** Server data is fetched and mutated through custom hooks in `src/features/<feature>/hooks/` calling `apiFetch` from `@shared/api/client`. Components never call `window.fetch` directly.
4. **OpenAPI-aligned types:** Shared API response and request types live in `src/types/` (one file per domain resource) and follow the OpenAPI schema names defined in **WBS-3.3**.

---

## How to Add or Implement a Feature Screen

1. **Define types:** Add or update the OpenAPI resource interfaces in `src/types/<resource>.ts`.
2. **Add API functions:** Create typed endpoint helpers in `src/features/<feature>/api/` using `apiFetch<T>('/your-endpoint')` from `@shared/api/client`.
3. **Create Query/Mutation hooks:** Wrap API functions with `useQuery` / `useMutation` inside `src/features/<feature>/hooks/`.
4. **Build UI & pages:** Build feature-private components in `src/features/<feature>/components/` (composing base primitives from `@/components/ui` — see [`docs/design/design-system.md`](../docs/design/design-system.md)) and page views in `src/features/<feature>/pages/`.
5. **Export publicly:** Export any page or hook needed outside the folder from `src/features/<feature>/index.ts`.
6. **Wire the route:** Register or update the route in `src/app/router.tsx` (wrap under `<ProtectedRoute />` if authentication is required).
7. **Verify before opening a PR:**
   ```bash
   npm run typecheck
   npm run lint
   npm run build
   ```
