/**
 * J7 — AI-assisted post draft & edit review with AI_PROVIDER=mock (WBS-12.2c).
 *
 * Exercises non-blocking AI requests while liking in the feed (NFR-15),
 * no auto-publishing before explicit Publish (NFR-28), Accept -> Publish with
 * "AI-assisted" badge, and Edit diff -> Reject preserving composer text.
 */
import {
  test,
  expect,
  createAccount,
  createPost,
  followUser,
  getMe,
  listUserPosts,
  uniqueSuffix,
} from '../fixtures/api';
import { expectNoSeriousA11yViolations } from '../fixtures/axe';
import { logInViaUi } from '../fixtures/ui';

test.describe('J7 — AI review journey', () => {
  test('drafts, likes feed while pending, checks no pre-publish post, accepts, publishes, and rejects edit diff', async ({
    page,
    context,
    api,
  }) => {
    const author = await createAccount(api, 'j7a');
    const peer = await createAccount(api, 'j7p');
    const authorMe = await getMe(api, author.token);
    const peerMe = await getMe(api, peer.token);

    const peerPostBody = `J7 peer feed post ${uniqueSuffix()}`;
    await createPost(api, peer.token, peerPostBody);
    await followUser(api, author.token, peerMe.id);

    await logInViaUi(page, author.username, author.password);
    await page.goto('/posts/new');

    // Acknowledge first-use AI disclosure notice (FR-69)
    await page.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(page.getByLabel('Prompt')).toBeVisible();

    await expectNoSeriousA11yViolations(page, 'post composer with AI panel (J7)');

    // Request a draft
    await page.getByLabel('Prompt').fill('Draft a short note about retrieval evaluation.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    // NFR-15: while request is pending, like a post in the home feed without blocking
    const feedPage = await context.newPage();
    await feedPage.goto('/');
    await expect(feedPage.getByText(peerPostBody)).toBeVisible({ timeout: 15_000 });
    const likeButton = feedPage.getByRole('button', { name: /^Like,/ }).first();
    await likeButton.click();
    await expect(likeButton).toHaveAttribute('aria-pressed', 'true');
    await feedPage.close();

    // NFR-28: no post exists for the author before explicit Publish
    const prePublishPosts = await listUserPosts(api, author.token, authorMe.id);
    expect(prePublishPosts.items).toHaveLength(0);

    // Use the draft suggestion and publish
    const draftCard = page.locator('[data-testid^="ai-suggestion-"]').first();
    await expect(draftCard).toBeVisible({ timeout: 20_000 });
    await draftCard.getByRole('button', { name: 'Use this', exact: true }).click();

    await expect(page.getByLabel('Post text')).not.toHaveValue('');
    await page.getByRole('button', { name: 'Post', exact: true }).click();

    await expect(page).toHaveURL(/\/posts\/[0-9a-fA-F-]+$/);
    await expect(page.getByText('AI-assisted')).toBeVisible();

    // Request an edit, verify diff, Discard, and confirm composer text stays unchanged
    await page.goto('/posts/new');
    const originalDraft = `Original manual draft ${uniqueSuffix()}`;
    await page.getByLabel('Post text').fill(originalDraft);
    await page.getByRole('button', { name: 'Improve my text' }).click();
    await page.getByLabel('Prompt').fill('Tighten wording.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();

    const editCard = page.getByRole('article', { name: 'Edit suggestion' }).first();
    await expect(editCard).toBeVisible({ timeout: 20_000 });
    await editCard.getByRole('button', { name: 'Discard', exact: true }).click();

    await expect(page.getByLabel('Post text')).toHaveValue(originalDraft);
  });
});
