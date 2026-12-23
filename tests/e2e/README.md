# End-to-end tests (Playwright)

Browser-level journeys for AI Connect, driven with [Playwright](https://playwright.dev/).
This package is **separate from the frontend build** — it has its own `package.json`
and dependencies, so installing or running the E2E suite never touches the frontend
image or its lockfile (WBS-12.2b).

The suite runs against an already-running **full demo stack** with the **mock AI
provider**. It does not build or start the app itself; `make e2e` does that.

The behavioural spec for every journey — starting data, steps, expected state and
the TS/FR coverage — is in [`SCENARIOS.md`](./SCENARIOS.md).

For the isolated demo outage and restart checks, see [Fault injection](fault/README.md).

## Prerequisites

- Docker + Docker Compose v2 (the `full` profile needs ~6 GB of RAM free).
- Node.js (the version in [`frontend/.nvmrc`](../../frontend/.nvmrc)) and npm, on the host.

## Run it: `make e2e`

From the repository root:

```sh
make e2e
```

`make e2e` runs the whole flow from a clean clone:

1. Installs the E2E dependencies and the Chromium browser (`make e2e-install`).
2. Starts the `app` + `full` Compose profiles with `AI_PROVIDER=mock` and waits for
   every service to report healthy (`docker compose up --wait`).
3. Applies migrations, then seeds the required data (`scripts/seed.py`) and the demo
   dataset (`scripts/seed_demo.py`), and rebuilds the Elasticsearch indices
   (`search-reindex`).
4. Runs the Playwright journeys in `journeys/`.

The seed scripts need non-placeholder credentials; `make e2e` supplies disposable
test values (`E2E_ADMIN_USERNAME`, `E2E_ADMIN_PASSWORD`, `E2E_DEMO_PASSWORD`) that are
used only against the throwaway demo database, and passes the admin name/password and
demo password through to the suite (J5 signs in as the admin to approve a community).
Override them on the command line if you like:

```sh
make e2e E2E_ADMIN_PASSWORD=my-admin-pass E2E_DEMO_PASSWORD=my-demo-pass
```

When the stack is already up and seeded, you can iterate on the tests alone:

```sh
cd tests/e2e
npm test              # all journeys, headless
npm run test:headed   # watch them run
npm run report        # open the last HTML report
```

## Configuration

| Variable            | Default                  | Purpose                                            |
| ------------------- | ------------------------ | -------------------------------------------------- |
| `E2E_BASE_URL`      | `http://localhost:3000`  | Frontend origin the browser drives.                |
| `E2E_API_URL`       | `http://localhost:8000`  | Backend origin used to prepare preconditions.      |
| `E2E_DEMO_PASSWORD` | `e2e-demo-pass`          | Password shared by the seeded demo accounts.       |
| `E2E_ADMIN_USERNAME`| `e2e_admin`              | Seeded administrator username (J5 approval step).  |
| `E2E_ADMIN_PASSWORD`| `e2e-admin-pass`         | Seeded administrator password (J5 approval step).  |
| `CI`                | unset                    | When set, retries once and captures traces.        |

## Layout

```
tests/e2e/
├── SCENARIOS.md           # behavioural spec for J1–J7 (data, steps, expected state, TS/FR map)
├── playwright.config.ts   # Chromium only; traces + screenshots on failure; 1 retry in CI
├── fixtures/
│   ├── api.ts             # register / sign-in helpers + unique-name generator + demo & admin accounts
│   ├── ui.ts              # shared sign-up / sign-in / sign-out UI steps
│   ├── axe.ts             # accessibility gate — fails on serious/critical violations (NFR-18)
│   └── assets/sample.png  # image used by J2
└── journeys/
    ├── j1-signup.spec.ts    # register → sign in → home feed → sign out
    ├── j2-post.spec.ts      # compose a post with an image → profile + follower feed → like → comment
    ├── j3-article.spec.ts   # publish an article with a topic and tags → read it → filter by topic
    ├── j4-issue.spec.ts     # open an issue → reply → propose → accept → close → reopen (+ a11y gate)
    └── j5-community.spec.ts # request → admin approves → join → post → in community feed, not home (+ a11y gate)
```

Preconditions (extra accounts, follow edges) are prepared over the REST API for
speed; the behaviour under test always goes through the real UI. Every generated
account uses a unique name per run, so the suite is safe to re-run against the same
database.

### Accessibility gate

`fixtures/axe.ts` runs axe-core on a screen and fails on **serious or critical**
violations (NFR-18). J4 and J5 call it on their main screen, scoped to the main
content landmark (`#aic-main`). Two pre-existing findings in the shared app shell
(topbar) and post card are intentionally out of scope for these feature journeys;
see the "Accessibility gate" section of [`SCENARIOS.md`](./SCENARIOS.md).

## CI

The `e2e` job in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs on
pushes to `main` and on manual dispatch (not on pull requests). It runs `make e2e` and
uploads the HTML report and the traces/screenshots as artifacts. It becomes a required
check in Sprint 8, once J1–J7 pass.

## Not here yet

- Journeys **J6** (search) and **J7** (AI suggestion review) — specified in
  [`SCENARIOS.md`](./SCENARIOS.md), implemented in a later WBS-12.2 increment.
- Other browsers and fault injection (Sprint 8).
