import { defineConfig } from '@playwright/test';
import config from '../playwright.config';

// Keep destructive cases outside the regular journey suite.
export default defineConfig(config, {
  testDir: '.',
  testMatch: 'outages.spec.ts',
  workers: 1,
  retries: 0,
  reporter: 'list',
});
