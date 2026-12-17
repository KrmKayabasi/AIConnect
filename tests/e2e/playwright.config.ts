import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the AI Connect E2E suite (WBS-12.2b).
 *
 * The suite runs against an already-running `full` demo stack (see `make e2e`
 * and ./README.md); it does not build or start the app itself. The base URL is
 * the frontend origin, overridable with E2E_BASE_URL.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './journeys',
  fullyParallel: true,
  forbidOnly: isCI,
  // One retry in CI (issue WBS-12.2b); none locally so failures surface immediately.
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
    // Traces and screenshots on failure (issue WBS-12.2b); traces are captured on
    // the retry so a green run stays cheap.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    // Chromium only this week; other browsers are Sprint 8 (issue WBS-12.2b).
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
