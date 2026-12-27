/**
 * Shared UI steps for the AI Connect E2E journeys (WBS-12.2b).
 *
 * These drive the real sign-up / sign-in / sign-out flows so every journey that
 * needs an authenticated session goes through the same screens a member would.
 */
import { expect, type Page } from '@playwright/test';
import type { Credentials } from './api';

// Fields are targeted by their stable input ids: the password fields embed a
// "Show" toggle inside the <label>, so label-text matching is ambiguous.
/** Register a new member through the /register form (FR-01). Lands on /login. */
export async function signUpViaUi(page: Page, creds: Credentials): Promise<void> {
  await page.goto('/register');
  await page.locator('#register-username').fill(creds.username);
  await page.locator('#register-email').fill(creds.email);
  await page.locator('#register-password').fill(creds.password);
  await page.locator('#register-confirm-password').fill(creds.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Account created successfully.')).toBeVisible();
}

async function submitLoginForm(page: Page, identifier: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-identifier').fill(identifier);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/**
 * The first sign-in after `signUpViaUi`: the welcome screen, then the home tour, which is
 * skipped. Accounts registered over the API never see either. Lands on the home feed.
 */
export async function firstLogInViaUi(page: Page, creds: Credentials): Promise<void> {
  await submitLoginForm(page, creds.username, creds.password);
  await expect(page).toHaveURL(/\/welcome\?tour=1$/);
  await page.getByRole('link', { name: 'Start Connect' }).click();
  const tour = page.getByRole('dialog', { name: 'Home tour' });
  await tour.getByRole('button', { name: 'Skip tour' }).click();
  await expect(tour).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

/** Sign in through the /login form (FR-02). Lands on the authenticated home feed. */
export async function logInViaUi(page: Page, identifier: string, password: string): Promise<void> {
  await submitLoginForm(page, identifier, password);
  // The authenticated app shell shows the account menu (Log out lives inside it).
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
}

/** Sign out from the account menu in the topbar (the same on desktop and at 375px). */
export async function logOutViaUi(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}
