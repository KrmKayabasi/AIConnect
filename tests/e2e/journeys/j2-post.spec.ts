/**
 * J2 — compose a post with an image → it appears in the author's profile and in a
 * follower's home feed → like → comment (WBS-12.2b).
 *
 * Exercises post creation with a media upload (FR-11), the author profile and the
 * followed-users home feed (FR-12, FR-15), liking (FR-17) and commenting (FR-18).
 */
import { fileURLToPath } from 'node:url';
import { test, expect, register, newCredentials, uniqueSuffix } from '../fixtures/api';
import { logInViaUi, logOutViaUi } from '../fixtures/ui';

const SAMPLE_IMAGE = fileURLToPath(new URL('../fixtures/assets/sample.png', import.meta.url));

test.describe('J2 — post-with-image journey', { tag: '@core' }, () => {
  test('author posts an image; a follower sees, likes and comments on it', async ({ page, api }) => {
    // Preconditions over the API: an author and a follower (unique per run).
    const author = newCredentials('author');
    const follower = newCredentials('follower');
    await register(api, author);
    await register(api, follower);

    const body = `J2 post ${uniqueSuffix()}`;

    // --- Author: compose a post with an image ---
    await logInViaUi(page, author.username, author.password);
    await page.goto('/posts/new');
    // One media input takes images and a video; there are no media tabs.
    await page.getByLabel('Attach media').setInputFiles(SAMPLE_IMAGE);
    await page.getByLabel('Post text').fill(body);

    const postButton = page.getByRole('button', { name: 'Post', exact: true });
    // The upload must finish before the post can be published.
    await expect(postButton).toBeEnabled({ timeout: 30_000 });
    await postButton.click();

    // Published: land on the post detail with the body and the image.
    await expect(page).toHaveURL(/\/posts\/[0-9a-fA-F-]+$/);
    const postPath = new URL(page.url()).pathname;
    await expect(page.getByText(body)).toBeVisible();
    // By its text alternative: the first <img> is the blurred, decorative copy behind it.
    await expect(page.getByAltText(/^Image 1 of 1 in /)).toBeVisible();

    // It is in the author's own profile.
    await page.goto('/profile');
    await expect(page.getByText(body)).toBeVisible();

    // --- Follower: follow the author, then see the post in the home feed ---
    await logOutViaUi(page);
    await logInViaUi(page, follower.username, follower.password);

    await page.goto(`/u/${author.username}`);
    await page.getByRole('button', { name: new RegExp(`^Follow ${author.username}$`) }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(`^Following ${author.username}$`) }),
    ).toBeVisible();

    await page.goto('/');
    await expect(page.getByText(body)).toBeVisible({ timeout: 15_000 });

    // --- Follower: like and comment on the post ---
    await page.goto(postPath);
    const likeButton = page.getByRole('button', { name: /^Like,/ });
    await likeButton.click();
    await expect(likeButton).toHaveAttribute('aria-pressed', 'true');

    const comment = `J2 comment ${uniqueSuffix()}`;
    await page.getByLabel('Add a comment').fill(comment);
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(page.getByText(comment)).toBeVisible();
  });
});
