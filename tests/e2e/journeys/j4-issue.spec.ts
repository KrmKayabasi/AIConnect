/**
 * J4 — issue lifecycle (WBS-12.2a).
 *
 * The issue author opens an issue, replies on it, a second member proposes a
 * solution, the author accepts that solution, then closes and reopens the issue.
 * Exercises issue authoring and taxonomy (FR-31), replies (FR-32), proposed
 * solutions and acceptance (FR-33), and the close/reopen lifecycle (FR-35),
 * plus an accessibility gate on the issue-detail screen (NFR-18).
 */
import { test, expect, registerMember, uniqueSuffix } from '../fixtures/api';
import { logInViaUi, logOutViaUi } from '../fixtures/ui';
import { expectNoSeriousA11yViolations } from '../fixtures/axe';

test.describe('J4 — issue journey', () => {
  test('author opens an issue, is answered, accepts the solution, closes and reopens it', async ({
    page,
    api,
  }) => {
    // Preconditions: two members — the issue author and a solver.
    const author = await registerMember(api, 'j4a');
    const solver = await registerMember(api, 'j4s');

    const title = `J4 Issue ${uniqueSuffix()}`;
    const replyMarker = `Reply marker ${uniqueSuffix()}`;
    const solutionMarker = `Solution marker ${uniqueSuffix()}`;

    // --- Author opens an issue ---
    await logInViaUi(page, author.username, author.password);
    await page.goto('/issues/new');
    await page.locator('#issue-title').fill(title);
    await page
      .getByPlaceholder('Describe the observed behavior, setup, and what you tried...')
      .fill('Observed during the J4 end-to-end journey; steps and setup below.');
    // Tags: open the tag box and choose the first tag.
    await page.locator('#issue-tag-select').click();
    await page.getByRole('listbox', { name: 'Tags options' }).getByRole('option').first().click();
    await page.getByRole('button', { name: 'Open issue' }).click();

    await expect(page).toHaveURL(/\/issues\/[0-9a-fA-F-]+$/);
    const issueUrl = page.url();
    await expect(page.locator('h1.aic-article-detail-title')).toHaveText(title);
    await expect(page.locator('.aic-issue-status')).toHaveText('Open');

    // --- Author replies ---
    const replies = page.locator('section[aria-labelledby="replies-heading"]');
    const replyForm = page.locator('form.aic-comment-form').filter({
      has: page.getByLabel('Add a reply · Markdown'),
    });
    await page.getByLabel('Add a reply · Markdown').fill(replyMarker);
    await replyForm.getByRole('button', { name: 'Reply' }).click();
    await expect(replies.getByText(replyMarker)).toBeVisible();

    // Accessibility gate on the populated, open issue-detail screen (J4 main screen).
    await expectNoSeriousA11yViolations(page, 'issue detail (J4)');

    await logOutViaUi(page);

    // --- Solver proposes a solution ---
    await logInViaUi(page, solver.username, solver.password);
    await page.goto(issueUrl);
    const solutions = page.locator('section[aria-labelledby="solutions-heading"]');
    const solutionForm = page.locator('form.aic-comment-form').filter({
      has: page.getByLabel('Propose a solution · Markdown'),
    });
    await page.getByLabel('Propose a solution · Markdown').fill(solutionMarker);
    await solutionForm.getByRole('button', { name: 'Submit solution' }).click();
    await expect(solutions.getByText(solutionMarker)).toBeVisible();

    await logOutViaUi(page);

    // --- Author accepts the solution ---
    await logInViaUi(page, author.username, author.password);
    await page.goto(issueUrl);
    await expect(solutions.getByText(solutionMarker)).toBeVisible();
    await page.getByRole('button', { name: /^Accept solution by / }).click();

    // The accepted solution is pinned, labelled, and still carries the body text.
    const acceptedCard = page.locator('.aic-issue-accepted-card');
    await expect(acceptedCard).toBeVisible();
    await expect(acceptedCard).toContainText('Accepted solution ·');
    await expect(acceptedCard.getByText(solutionMarker)).toBeVisible();

    // --- Author closes the issue ---
    const headerActions = page.locator('.aic-article-detail-actions');
    await headerActions.getByRole('button', { name: 'Close issue' }).click();
    await expect(page.locator('.aic-issue-status')).toHaveText('Closed');
    await expect(
      page.getByRole('status', { name: 'Closed issue notice' }),
    ).toBeVisible();
    // Closed issues hide the reply and solution composers.
    await expect(page.getByLabel('Add a reply · Markdown')).toHaveCount(0);
    await expect(page.getByLabel('Propose a solution · Markdown')).toHaveCount(0);

    // --- Author reopens the issue ---
    await headerActions.getByRole('button', { name: 'Reopen issue' }).click();
    await expect(page.locator('.aic-issue-status')).toHaveText('Open');
    await expect(page.getByLabel('Add a reply · Markdown')).toBeVisible();
  });
});
