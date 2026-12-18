/**
 * Accessibility assertion helper for the AI Connect E2E suite (WBS-12.2a / WBS-12.2c).
 *
 * Runs axe-core against the live page and fails on any serious or critical WCAG violation.
 * Scoped to `#aic-main` by default so pre-existing shell findings are audited separately.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const BLOCKING_IMPACTS = new Set(['serious', 'critical']);

export const MAIN_CONTENT = '#aic-main';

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
