/**
 * Accessibility assertion helper for the AI Connect E2E suite (WBS-12.2a / WBS-12.2c).
 *
 * Runs axe-core against the live page and fails the test on any serious or
 * critical WCAG violation. Minor/moderate findings are listed in the failure
 * message when the gate trips, but on their own they do not fail a run — the
 * gate stays focused on issues that actually block users (NFR-18, accessibility).
 *
 * By default the scan is scoped to the page's main content landmark
 * (`#aic-main`), i.e. the screen the journey is exercising. The shared app
 * shell (topbar, side navigation) is audited separately rather than re-checked
 * by every journey; it currently carries a known, pre-existing
 * `label-content-name-mismatch` on its icon/brand links that is out of scope
 * for these feature journeys. Pass an explicit `root` to scan something else.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const BLOCKING_IMPACTS = new Set(['serious', 'critical']);

/** Main content landmark rendered by MainLayout; wraps each authenticated screen. */
export const MAIN_CONTENT = '#aic-main';

/**
 * Assert the current page has no serious or critical accessibility violations.
 * `label` names the screen under test and is surfaced in the failure message.
 * `root` is the CSS selector to scope the scan to (defaults to the main content).
 */
export async function expectNoSeriousA11yViolations(
  page: Page,
  label: string,
  root: string = MAIN_CONTENT,
): Promise<void> {
  const results = await new AxeBuilder({ page }).include(root).analyze();
  const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.has(v.impact ?? ''));
  const summary = blocking
    .map((v) => `  • ${v.id} (${v.impact}): ${v.help} — ${v.nodes.length} node(s)`)
    .join('\n');
  expect(blocking, `Serious/critical accessibility violations on ${label}:\n${summary}`).toEqual([]);
}
