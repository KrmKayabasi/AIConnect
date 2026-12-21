/**
 * J3 — publish an article with a topic and tags → read it → filter the article list
 * by the topic (WBS-12.2b).
 *
 * Exercises article authoring with taxonomy (FR-24), the article reader (FR-08) and
 * the topic filter on the article list (FR-26).
 */
import { test, expect, register, newCredentials, uniqueSuffix } from '../fixtures/api';
import { logInViaUi } from '../fixtures/ui';

test.describe('J3 — article journey', () => {
  test('member publishes an article, reads it, and filters the list by its topic', async ({
    page,
    api,
  }) => {
    const author = newCredentials('j3');
    await register(api, author);
    await logInViaUi(page, author.username, author.password);

    const title = `J3 Article ${uniqueSuffix()}`;
    const bodyMarker = `Body marker ${uniqueSuffix()}`;

    // --- Write and publish ---
    await page.goto('/articles/new');
    await page.locator('#article-title').fill(title);
    await page
      .getByPlaceholder('Write your article in Markdown...')
      .fill(`${bodyMarker}\n\nPublished during the J3 end-to-end journey.\n`);

    // Topic: pick the first real option; remember its name for the filter step.
    const topicSelect = page.locator('#article-topic');
    await topicSelect.selectOption({ index: 1 });
    const topicName = ((await topicSelect.locator('option:checked').textContent()) ?? '').trim();
    expect(topicName.length).toBeGreaterThan(0);

    // Tags: open the tag box and choose the first tag (at least one is required).
    await page.locator('#article-tag-select').click();
    await page.getByRole('listbox', { name: 'Tags options' }).getByRole('option').first().click();
    await expect(page.getByRole('list', { name: 'Selected tags' }).getByRole('listitem')).toHaveCount(1);

    await page.getByRole('button', { name: 'Publish article' }).click();
    await expect(page).toHaveURL(/\/articles\/[0-9a-fA-F-]+$/);

    // --- Read it (scope to the detail page's own title and body) ---
    await expect(page.locator('h1.aic-article-detail-title')).toHaveText(title);
    await expect(page.locator('.aic-article-detail-body').getByText(bodyMarker)).toBeVisible();

    // --- Filter the list by the topic ---
    await page.goto('/articles');
    await page
      .getByRole('group', { name: 'Topic' })
      .getByRole('button', { name: topicName, exact: true })
      .click();
    await expect(page).toHaveURL(/[?&]topic=/);
    await expect(page.getByText(title)).toBeVisible();
  });
});
