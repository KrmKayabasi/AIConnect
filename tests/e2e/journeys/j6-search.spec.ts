/**
 * J6 — search an article by keyword + Articles tab + tag filter + empty state (WBS-12.2c).
 *
 * Exercises keyword search (FR-51), type/tag filtering (FR-52), empty state, and
 * accessibility on the search screen (NFR-18).
 */
import {
  test,
  expect,
  createAccount,
  createArticle,
  listTags,
  listTopics,
  uniqueSuffix,
  waitForSearchHit,
} from "../fixtures/api";
import { expectNoSeriousA11yViolations } from "../fixtures/axe";
import { logInViaUi } from "../fixtures/ui";

test.describe("J6 — search journey", () => {
  test("searches an indexed article, filters by Articles tab and tag, opens hit, and checks empty state", async ({
    page,
    api,
  }) => {
    const author = await createAccount(api, "j6");
    const [tags, topics] = await Promise.all([
      listTags(api, author.token),
      listTopics(api, author.token),
    ]);
    expect(tags.length).toBeGreaterThan(0);
    expect(topics.length).toBeGreaterThan(0);
    const chosenTag = tags[0];

    const keyword = `j6kw${uniqueSuffix()}`;
    const title = `J6 Searchable Article ${keyword}`;
    const article = await createArticle(api, author.token, {
      title,
      body_md: `Indexed content containing ${keyword} for end-to-end search verification.`,
      topic_id: topics[0].id,
      tag_ids: [chosenTag.id],
    });

    await waitForSearchHit(api, {
      token: author.token,
      q: keyword,
      type: "article",
      tagId: chosenTag.id,
      targetId: article.id,
      timeoutMs: 10_000,
    });

    await logInViaUi(page, author.username, author.password);
    await page.goto("/search");
    await expectNoSeriousA11yViolations(page, "search page (J6)");

    // The only search box is the one in the top bar; Enter opens the results.
    const searchBox = page.getByRole("combobox", {
      name: "Search",
      exact: true,
    });
    await searchBox.fill(keyword);
    await searchBox.press("Enter");

    await page.getByRole("tab", { name: "Articles" }).click();
    // The tag filter is a combobox: type the tag's name and pick it from the list.
    await page.locator("#search-tag-filter").fill(chosenTag.name);
    await page
      .getByRole("listbox", { name: "Narrow by tag options" })
      .getByRole("option", { name: chosenTag.name, exact: true })
      .click();

    const hitLink = page.locator(`a[href="/articles/${article.id}"]`).first();
    await expect(hitLink).toBeVisible();
    await hitLink.click();

    await expect(page).toHaveURL(new RegExp(`/articles/${article.id}$`));
    await expect(page.locator("h1.aic-article-detail-title")).toHaveText(title);

    // Empty state check with a non-matching keyword
    await page.goto("/search");
    await searchBox.fill(`nomatch_${uniqueSuffix()}`);
    await searchBox.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Nothing matches this search" }),
    ).toBeVisible();
  });
});
