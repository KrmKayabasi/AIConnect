/**
 * J5 — community lifecycle (WBS-12.2a).
 *
 * A member requests a community, an administrator approves it from the review
 * queue, a second member joins and posts, and the post appears in the community
 * feed but not in the global home feed. Exercises community requests (FR-30),
 * admin approval (FR-33, admin-only), membership (FR-31) and community-scoped
 * posting (FR-32), plus an accessibility gate on the community feed (NFR-18).
 */
import {
  test,
  expect,
  registerMember,
  uniqueSuffix,
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
} from '../fixtures/api';
import { logInViaUi, logOutViaUi } from '../fixtures/ui';
import { expectNoSeriousA11yViolations } from '../fixtures/axe';

test.describe('J5 — community journey', () => {
  test('a request is approved by an admin, then a member joins and posts to the community', async ({
    page,
    api,
  }) => {
    // Preconditions: the requester and a second member who will join and post.
    const requester = await registerMember(api, 'j5r');
    const poster = await registerMember(api, 'j5p');

    const communityName = `J5 Community ${uniqueSuffix()}`;
    const postMarker = `Community post ${uniqueSuffix()}`;

    // --- Requester submits a community request ---
    await logInViaUi(page, requester.username, requester.password);
    await page.goto('/communities');
    await page.getByRole('button', { name: 'Request a community' }).click();
    await page.getByLabel('Name').fill(communityName);
    await page.getByLabel('Description').fill('Created during the J5 end-to-end journey.');
    await page.getByRole('button', { name: 'Submit request' }).click();

    // The request shows in "Your requests" as in review (the action refetches the list).
    const myRequests = page.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: 'Your requests' }),
    });
    await expect(myRequests.getByText(communityName)).toBeVisible();
    await expect(myRequests.getByText('In review')).toBeVisible();

    await logOutViaUi(page);

    // --- Administrator approves the request ---
    await logInViaUi(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await page.goto('/admin/communities');
    const reviewPanel = page.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: communityName }),
    });
    await expect(reviewPanel).toBeVisible();
    await reviewPanel.getByRole('button', { name: 'Approve' }).click();
    // An approved request leaves the default "pending" queue.
    await expect(reviewPanel).toHaveCount(0);

    await logOutViaUi(page);

    // --- A second member joins the now-approved community ---
    await logInViaUi(page, poster.username, poster.password);
    await page.goto('/communities');
    await page.getByRole('link', { name: communityName }).click();
    await expect(page).toHaveURL(/\/communities\/[0-9a-fA-F-]+$/);
    await expect(page.getByRole('heading', { level: 1, name: communityName })).toBeVisible();

    await page.getByRole('button', { name: 'Join' }).click();
    const createPost = page.getByRole('link', { name: `Post to ${communityName}` });
    await expect(createPost).toBeVisible();

    // Accessibility gate on the community feed (J5 main screen): the community's
    // own chrome in its joined, empty state. Shared post cards carry a known
    // pre-existing finding and are audited separately (see SCENARIOS.md).
    await expectNoSeriousA11yViolations(page, 'community feed (J5)');

    // --- The member posts to the community feed ---
    await createPost.click();
    await expect(page).toHaveURL(/\/communities\/[0-9a-fA-F-]+\/new$/);
    await page.getByLabel('Post text').fill(postMarker);
    const postButton = page.getByRole('button', { name: 'Post', exact: true });
    await expect(postButton).toBeEnabled();
    await postButton.click();

    // Published: back on the community feed, the post is visible there.
    await expect(page).toHaveURL(/\/communities\/[0-9a-fA-F-]+$/);
    await expect(page.getByText(postMarker)).toBeVisible();

    // --- A community post must NOT leak into the global home feed ---
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
    await expect(page.getByText(postMarker)).toHaveCount(0);
  });
});
