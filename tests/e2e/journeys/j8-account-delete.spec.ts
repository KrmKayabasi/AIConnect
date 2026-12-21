/**
 * J8 — delete post + comment, then delete account and confirm profile is gone (WBS-12.2c, NFR-29).
 */
import {
  test,
  expect,
  createAccount,
  createComment,
  createPost,
  getPublicProfileStatus,
  uniqueSuffix,
} from '../fixtures/api';
import { logInViaUi } from '../fixtures/ui';

test.describe('J8 — account deletion journey', () => {
  test('deletes own comment and post, then deletes account and verifies profile returns 404', async ({
    page,
    api,
  }) => {
    const member = await createAccount(api, 'j8');
    const viewer = await createAccount(api, 'j8v');
    const postBody = `J8 post to delete ${uniqueSuffix()}`;
    const commentBody = `J8 comment to delete ${uniqueSuffix()}`;

    const post = await createPost(api, member.token, postBody);
    await createComment(api, member.token, post.id, commentBody);

    await logInViaUi(page, member.username, member.password);
    await page.goto(`/posts/${post.id}`);

    // Delete comment
    const commentItem = page.locator('li, article').filter({ hasText: commentBody }).first();
    await expect(commentItem).toBeVisible();
    await commentItem.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Delete/i }).click();
    await expect(page.getByText(commentBody)).toHaveCount(0);

    // Delete post
    await page.getByRole('button', { name: 'More actions for this post' }).click();
    await page.getByRole('menuitem', { name: 'Delete post' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete post' }).click();
    await expect(page).toHaveURL('/');

    // Delete account
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Delete account' }).click();
    await page.locator('#delete-account-password').fill(member.password);
    await page.getByRole('dialog').getByRole('button', { name: 'Delete account' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Your account was deleted.')).toBeVisible();

    await expect.poll(() => getPublicProfileStatus(api, member.username, viewer.token)).toBe(404);
  });
});
