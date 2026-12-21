import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the AI Connect E2E suite (WBS-12.2b / WBS-12.2c).
 *
 * The suite runs against an already-running `full` demo stack (see `make e2e`
 * and ./README.md); it does not build or start the app itself.
 *
 * `E2E_BROWSERS` selects desktop browsers (comma-separated: `chromium`,
 * `firefox`, `webkit`, or `all`; defaults to `chromium`). The `mobile` project
 * runs J1 and J2 at 375px width (NFR-16).
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const isCI = Boolean(process.env.CI);

const rawBrowsers = (process.env.E2E_BROWSERS ?? 'chromium').trim().toLowerCase();
const selectedBrowsers = new Set(
  (rawBrowsers === 'all' ? 'chromium,firefox,webkit' : rawBrowsers)
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean),
);

const desktopProjects = [
  selectedBrowsers.has('chromium')
    ? { name: 'chromium', use: { ...devices['Desktop Chrome'] } }
    : null,
  selectedBrowsers.has('firefox')
    ? { name: 'firefox', use: { ...devices['Desktop Firefox'] } }
    : null,
  selectedBrowsers.has('webkit')
    ? { name: 'webkit', use: { ...devices['Desktop Safari'] } }
    : null,
].filter((p): p is NonNullable<typeof p> => p !== null);

export default defineConfig({
  testDir: './journeys',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: isCI ? 1 : undefined,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: isCI
    ? [['html', { open: 'never' }], ['list'], ['github']]
    : [['html', { open: 'never' }], ['list']],
  use: {
    baseURL,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    ...desktopProjects,
    {
      name: 'mobile',
      testMatch: /j[12]-.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 } },
    },
  ],
});
