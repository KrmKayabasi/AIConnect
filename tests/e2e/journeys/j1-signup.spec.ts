/**
 * J1 — register → sign in → home feed → sign out (WBS-12.2b).
 *
 * The happy-path identity loop: a brand-new member creates an account, signs in,
 * reaches the authenticated home feed, and signs back out. Exercises FR-01, FR-02
 * and the session lifecycle.
 */
import { test, expect, newCredentials } from '../fixtures/api';
import { signUpViaUi, logInViaUi, logOutViaUi } from '../fixtures/ui';

test.describe('J1 — sign-up journey', { tag: '@core' }, () => {
  test('a new member registers, signs in, reaches the feed, and signs out', async ({ page }) => {
    const creds = newCredentials('j1');

    await signUpViaUi(page, creds);
    await logInViaUi(page, creds.username, creds.password);

    // On the home feed, the authenticated shell offers the Post action: the side nav's
    // "Create a post" on desktop, the floating "Create" button at 375px.
    await expect(page.locator('a[href="/posts/new"]:visible').first()).toBeVisible();

    await logOutViaUi(page);

    // Signed out: the app shell no longer shows the account menu, and the sign-in form is back.
    await expect(page.getByRole('button', { name: 'Account menu' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  });
});
