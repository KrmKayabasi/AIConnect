import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { appRoutes } from '@/app/router';
import { ARTICLE_MAX_TAGS } from '@/config/articles';
import type { PublicProfileResponse, UserResponse } from '@/types/account';
import type { ArticleResponse, ArticleSummary, TagResponse, TopicResponse } from '@/types/article';
import type { MediaResponse } from '@/types/feed';
import * as uploadApi from '@shared/api/upload';

vi.mock('@shared/api/upload', async (importOriginal) => {
  const actual = await importOriginal<typeof uploadApi>();
  return { ...actual, uploadFile: vi.fn(actual.uploadFile) };
});

const AUTHOR_USER: UserResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'mira',
  email: 'mira@example.com',
  display_name: 'Mira Chen',
  role: 'member',
  avatar_url: null,
};

const OTHER_MEMBER: UserResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

const ADMIN_USER: UserResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  username: 'admin',
  email: 'admin@example.com',
  display_name: 'Platform Admin',
  role: 'admin',
  avatar_url: null,
};

const MIRA_PROFILE: PublicProfileResponse = {
  id: AUTHOR_USER.id,
  username: AUTHOR_USER.username,
  display_name: AUTHOR_USER.display_name,
  bio: 'Retrieval and evaluation for LLM apps.',
  avatar_url: null,
  interest_tags: [],
  follower_count: 12,
  following_count: 4,
  followed_by_me: false,
};

const TOPIC_SYSTEMS: TopicResponse = {
  id: 'aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  name: 'AI Systems',
  slug: 'ai-systems',
  description: null,
};

const TOPIC_EVAL: TopicResponse = {
  id: 'aaaa2222-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  name: 'Evaluation',
  slug: 'evaluation',
  description: null,
};

const TAG_LIST: TagResponse[] = [
  { id: 'bbbb1111-bbbb-4bbb-8bbb-bbbbbbbbbbb1', name: 'LLM', slug: 'llm' },
  { id: 'bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbb2', name: 'RAG', slug: 'rag' },
  { id: 'bbbb3333-bbbb-4bbb-8bbb-bbbbbbbbbbb3', name: 'Agents', slug: 'agents' },
  { id: 'bbbb4444-bbbb-4bbb-8bbb-bbbbbbbbbbb4', name: 'Benchmarks', slug: 'benchmarks' },
  { id: 'bbbb5555-bbbb-4bbb-8bbb-bbbbbbbbbbb5', name: 'Safety', slug: 'safety' },
  { id: 'bbbb6666-bbbb-4bbb-8bbb-bbbbbbbbbbb6', name: 'Training', slug: 'training' },
];

function makeSummary(overrides: Partial<ArticleSummary> = {}): ArticleSummary {
  return {
    id: 'cccc1111-cccc-4ccc-8ccc-ccccccccccc1',
    author: {
      id: AUTHOR_USER.id,
      username: AUTHOR_USER.username,
      display_name: AUTHOR_USER.display_name,
      avatar_url: null,
      followed_by_me: false,
    },
    title: 'Evaluating small language models',
    excerpt: 'Practical checklists for deterministic benchmark harnesses.',
    cover_image_url: null,
    topic: TOPIC_EVAL,
    tags: [TAG_LIST[0], TAG_LIST[1]],
    status: 'published',
    created_at: '2026-11-20T10:00:00Z',
    published_at: '2026-11-20T10:00:00Z',
    edited_at: null,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<ArticleResponse> = {}): ArticleResponse {
  const summary = makeSummary(overrides);
  return {
    ...summary,
    body_md: '## Benchmark setup\n\nRun deterministic prompts with `seed=42`.',
    media: [],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function mockDesktopViewport(isDesktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: isDesktop,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

type ApiHandler = (
  url: string,
  init: RequestInit | undefined,
  parsed: URL,
) => Response | Promise<Response> | undefined;

function installApi(user: UserResponse, handler: ApiHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(rawUrl, 'http://localhost');
    const custom = handler(parsed.pathname, init, parsed);
    if (custom) {
      return Promise.resolve(custom);
    }
    if (parsed.pathname.endsWith('/auth/refresh')) {
      return Promise.resolve(
        jsonResponse({ access_token: 'test-jwt', token_type: 'bearer', expires_in: 900, user }),
      );
    }
    if (parsed.pathname.endsWith('/users/me') && (!init?.method || init.method === 'GET')) {
      return Promise.resolve(jsonResponse(user));
    }
    if (parsed.pathname.endsWith('/topics') && (!init?.method || init.method === 'GET')) {
      return Promise.resolve(jsonResponse({ items: [TOPIC_SYSTEMS, TOPIC_EVAL] }));
    }
    if (parsed.pathname.endsWith('/tags') && (!init?.method || init.method === 'GET')) {
      return Promise.resolve(jsonResponse({ items: TAG_LIST }));
    }
    return Promise.resolve(jsonResponse({ detail: `Unhandled ${parsed.pathname}` }, 500));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderApp(initialEntries: string[]) {
  const router = createMemoryRouter(appRoutes, { initialEntries });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

/** Types `name` into the tag picker labelled `label` and picks it from the list. */
async function pickTag(label: RegExp | string, name: string) {
  const input = screen.getByRole('combobox', { name: label });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(await screen.findByRole('option', { name }));
}

describe('Articles & Taxonomy UI (WBS-6.2)', () => {
  beforeEach(() => {
    mockDesktopViewport(false);
  });

  describe('Article list (/articles, board 10)', () => {
    it('shows skeletons, renders newest-first cards, filters by topic & tag intersection persisted in URL, and restores on Back', async () => {
      const pageDeferred = deferred<Response>();
      const newest = makeSummary({
        id: 'art-newest',
        title: 'Deterministic eval harnesses',
        excerpt: 'First summary excerpt.',
        created_at: '2026-11-22T12:00:00Z',
        published_at: '2026-11-22T12:00:00Z',
      });
      const older = makeSummary({
        id: 'art-older',
        title: 'Routing requests across small models',
        excerpt: 'Second summary excerpt.',
        topic: TOPIC_SYSTEMS,
        tags: [TAG_LIST[2]],
        created_at: '2026-11-20T08:00:00Z',
        published_at: '2026-11-20T08:00:00Z',
      });

      const recordedQueries: Array<{ topicId: string | null; tagId: string | null }> = [];

      installApi(OTHER_MEMBER, (path, _init, parsed) => {
        if (path.endsWith('/articles')) {
          const topic = parsed.searchParams.get('topic_id');
          const tag = parsed.searchParams.get('tag_id');
          recordedQueries.push({ topicId: topic, tagId: tag });
          if (!topic && !tag && recordedQueries.length === 1) {
            return pageDeferred.promise;
          }
          if (topic === TOPIC_SYSTEMS.id && tag === TAG_LIST[2].id) {
            return jsonResponse({ items: [older], next_cursor: null });
          }
          if (topic === TOPIC_SYSTEMS.id && !tag) {
            return jsonResponse({ items: [older], next_cursor: null });
          }
          if (topic === TOPIC_EVAL.id && tag === TAG_LIST[2].id) {
            return jsonResponse({ items: [], next_cursor: null });
          }
          return jsonResponse({ items: [newest, older], next_cursor: null });
        }
        return undefined;
      });

      const router = renderApp(['/articles']);
      expect(await screen.findByLabelText('Loading articles')).toHaveAttribute('aria-busy', 'true');

      await act(async () => {
        pageDeferred.resolve(jsonResponse({ items: [newest, older], next_cursor: null }));
      });

      const rows = await screen.findAllByRole('article');
      expect(rows.map((row) => within(row).getByRole('heading', { level: 2 }).textContent)).toEqual(
        ['Deterministic eval harnesses', 'Routing requests across small models'],
      );
      expect(screen.getByText('First summary excerpt.')).toBeInTheDocument();

      // Wait for filter taxonomy options to load before selecting
      const topicTabs = screen.getByRole('group', { name: 'Topic' });
      await within(topicTabs).findByRole('button', { name: TOPIC_SYSTEMS.name });
      await screen.findByRole('option', { name: TAG_LIST[2].name });

      // Topic tab updates URL and API request
      fireEvent.click(within(topicTabs).getByRole('button', { name: TOPIC_SYSTEMS.name }));
      await waitFor(() => {
        expect(router.state.location.search).toBe(`?topic=${TOPIC_SYSTEMS.id}`);
        expect(recordedQueries).toContainEqual({ topicId: TOPIC_SYSTEMS.id, tagId: null });
      });

      // Tag filter combines into intersection
      const tagSelect = screen.getByLabelText('Tag');
      fireEvent.change(tagSelect, { target: { value: TAG_LIST[2].id } });
      expect(
        await screen.findByText('Showing articles matching both selected filters.'),
      ).toBeInTheDocument();
      expect(router.state.location.search).toBe(`?topic=${TOPIC_SYSTEMS.id}&tag=${TAG_LIST[2].id}`);
      await waitFor(() => {
        expect(recordedQueries).toContainEqual({
          topicId: TOPIC_SYSTEMS.id,
          tagId: TAG_LIST[2].id,
        });
      });

      // History Back restores previous single-topic filter in URL & select
      await act(async () => {
        await router.navigate(-1);
      });
      await waitFor(() => {
        expect(router.state.location.search).toBe(`?topic=${TOPIC_SYSTEMS.id}`);
        expect((screen.getByLabelText('Tag') as HTMLSelectElement).value).toBe('');
      });

      // Empty combination shows filter-empty state with Clear filters
      fireEvent.click(
        within(screen.getByRole('group', { name: 'Topic' })).getByRole('button', {
          name: TOPIC_EVAL.name,
        }),
      );
      fireEvent.change(screen.getByLabelText('Tag'), { target: { value: TAG_LIST[2].id } });
      expect(
        await screen.findByRole('heading', { name: 'No matching articles' }),
      ).toBeInTheDocument();

      // Clear filters button resets URL & reloads unfiltered list
      const filterRegion = screen.getByRole('region', { name: 'Article filters' });
      fireEvent.click(within(filterRegion).getByRole('button', { name: 'Clear filters' }));
      expect(
        within(screen.getByRole('group', { name: 'Topic' })).getByRole('button', { name: 'All' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await waitFor(() => {
        expect(router.state.location.search).toBe('');
      });
      expect(await screen.findByText('Deterministic eval harnesses')).toBeInTheDocument();
    });

    it('restores active filters directly from initial URL params (reload simulation)', async () => {
      const seenParams: Array<{ topicId: string | null; tagId: string | null }> = [];
      installApi(OTHER_MEMBER, (path, _init, parsed) => {
        if (path.endsWith('/articles')) {
          seenParams.push({
            topicId: parsed.searchParams.get('topic_id'),
            tagId: parsed.searchParams.get('tag_id'),
          });
          return jsonResponse({ items: [], next_cursor: null });
        }
        return undefined;
      });

      renderApp([`/articles?topic=${TOPIC_EVAL.id}&tag=${TAG_LIST[0].id}`]);

      expect(
        await screen.findByRole('heading', { name: 'No matching articles' }),
      ).toBeInTheDocument();
      expect(
        await within(screen.getByRole('group', { name: 'Topic' })).findByRole('button', {
          name: TOPIC_EVAL.name,
        }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect((screen.getByLabelText('Tag') as HTMLSelectElement).value).toBe(TAG_LIST[0].id);
      expect(seenParams).toContainEqual({ topicId: TOPIC_EVAL.id, tagId: TAG_LIST[0].id });
    });

    it('shows global empty state when zero articles exist without filters', async () => {
      installApi(OTHER_MEMBER, (path) => {
        if (path.endsWith('/articles')) {
          return jsonResponse({ items: [], next_cursor: null });
        }
        return undefined;
      });

      renderApp(['/articles']);
      expect(await screen.findByRole('heading', { name: 'No articles yet' })).toBeInTheDocument();
    });

    it('deduplicates Load more results and recovers cleanly on initial & next-page failures', async () => {
      let failInitial = true;
      let failPage2 = true;
      const a1 = makeSummary({ id: 'art-1', title: 'First article' });
      const a2 = makeSummary({ id: 'art-2', title: 'Second article' });
      const a3 = makeSummary({ id: 'art-3', title: 'Third article' });

      installApi(OTHER_MEMBER, (path, _init, parsed) => {
        if (path.endsWith('/articles')) {
          const cursor = parsed.searchParams.get('cursor');
          if (!cursor) {
            if (failInitial) {
              return jsonResponse(
                { detail: 'Temporary outage.', code: 'service_unavailable' },
                503,
              );
            }
            return jsonResponse({ items: [a1, a2], next_cursor: 'cursor-2' });
          }
          if (cursor === 'cursor-2') {
            if (failPage2) {
              return jsonResponse({ detail: 'Next page timeout.' }, 503);
            }
            // Intentional duplicate `a2` across cursor boundary must render only once
            return jsonResponse({ items: [a2, a3], next_cursor: null });
          }
        }
        return undefined;
      });

      renderApp(['/articles']);
      expect(
        await screen.findByText('Could not load articles', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();

      failInitial = false;
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(await screen.findByText('First article')).toBeInTheDocument();
      expect(screen.getByText('Second article')).toBeInTheDocument();

      // Page 2 fails -> keeps page 1 articles visible + shows Retry alert (hiding Load more)
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      expect(
        await screen.findByText('More articles did not load.', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();
      expect(screen.getByText('First article')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

      // Retry page 2 succeeds and deduplicates `Second article`
      failPage2 = false;
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(await screen.findByText('Third article')).toBeInTheDocument();
      expect(screen.getAllByText('Second article')).toHaveLength(1);
    });
  });

  describe('Article detail (/articles/:articleId, board 11)', () => {
    const SHARED_MD = [
      '# Shared rendering check',
      '',
      'Read [trusted docs](https://example.com/docs) or [unsafe](javascript:alert(1)).',
      '',
      '<script>window.pwned = true;</script>',
      '',
      '| Metric | Score |',
      '| --- | --- |',
      '| Accuracy | 0.94 |',
    ].join('\n');

    it('matches the Editor live preview markup identically for the same Markdown (FR-23) and wires topic/tag filter links', async () => {
      const article = makeDetail({
        id: 'art-shared',
        title: 'Shared rendering check article',
        body_md: SHARED_MD,
        topic: TOPIC_EVAL,
        tags: [TAG_LIST[0], TAG_LIST[1]],
        edited_at: '2026-11-21T14:30:00Z',
      });

      installApi(OTHER_MEMBER, (path) => {
        if (path.endsWith(`/articles/${article.id}`)) {
          return jsonResponse(article);
        }
        if (path.endsWith('/articles')) {
          return jsonResponse({ items: [article], next_cursor: null });
        }
        return undefined;
      });

      // 1) Capture Editor preview HTML
      renderApp(['/articles/new']);
      const textarea = await screen.findByLabelText(/markdown/i);
      fireEvent.change(textarea, { target: { value: SHARED_MD } });
      fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
      const previewEl = document.querySelector('.aic-editor-preview .aic-markdown');
      expect(previewEl).not.toBeNull();
      const previewHtml = previewEl?.innerHTML ?? '';
      expect(previewHtml).toContain('href="https://example.com/docs"');
      expect(previewHtml).not.toContain('javascript:');
      expect(previewEl?.querySelector('script')).toBeNull();

      cleanup();

      // 2) Render detail page and assert identical sanitized Markdown DOM
      const detailRouter = renderApp([`/articles/${article.id}`]);

      expect(
        await screen.findByRole('heading', { name: 'Shared rendering check article' }),
      ).toBeInTheDocument();
      const detailEl = document.querySelector('.aic-article-detail-body.aic-markdown');
      expect(detailEl?.innerHTML).toBe(previewHtml);

      // Metadata: author link, published time, and · edited marker
      expect(screen.getAllByRole('link', { name: 'Mira Chen' })[0]).toHaveAttribute(
        'href',
        '/u/mira',
      );
      expect(screen.getByText(/· edited/i)).toBeInTheDocument();
      expect(screen.getByText(/min read/)).toBeInTheDocument();

      // Clicking tag chip filters /articles?tag=...
      fireEvent.click(screen.getByRole('link', { name: 'RAG' }));
      await waitFor(() => {
        expect(detailRouter.state.location.pathname).toBe('/articles');
        expect(detailRouter.state.location.search).toBe(`?tag=${TAG_LIST[1].id}`);
      });
    });

    it('lets the author edit or delete via ConfirmModal, handles delete errors, and hides actions from non-authors including admins', async () => {
      const article = makeDetail({
        id: 'art-owned',
        author: { ...AUTHOR_USER, followed_by_me: false },
      });
      let failDelete = true;
      let deleteCalls = 0;

      installApi(AUTHOR_USER, (path, init) => {
        if (path.endsWith(`/articles/${article.id}`) && (!init?.method || init.method === 'GET')) {
          return jsonResponse(article);
        }
        if (path.endsWith(`/articles/${article.id}`) && init?.method === 'DELETE') {
          deleteCalls += 1;
          if (failDelete) {
            return jsonResponse({ detail: 'Database error.' }, 500);
          }
          return jsonResponse(null, 204);
        }
        if (path.endsWith('/articles')) {
          return jsonResponse({ items: [], next_cursor: null });
        }
        return undefined;
      });

      const router = renderApp([`/articles/${article.id}`]);
      const openMenu = async () =>
        fireEvent.click(
          await screen.findByRole('button', { name: 'More actions for this article' }),
        );
      await openMenu();
      expect(screen.getByRole('menuitem', { name: 'Edit article' })).toHaveAttribute(
        'href',
        `/articles/${article.id}/edit`,
      );
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete article' }));

      // Cancel keeps article intact
      const dialog1 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog1).getByRole('button', { name: 'Cancel' }));
      expect(deleteCalls).toBe(0);
      expect(screen.getByRole('heading', { name: article.title })).toBeInTheDocument();

      // Confirm with error keeps article and shows alert
      await openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete article' }));
      const dialog2 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog2).getByRole('button', { name: 'Delete article' }));
      expect(
        await screen.findByText('The article was not deleted. Your content is intact; try again.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: article.title })).toBeInTheDocument();

      // Retry confirm succeeds and navigates to /articles
      failDelete = false;
      await openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete article' }));
      const dialog3 = await screen.findByRole('dialog');
      fireEvent.click(within(dialog3).getByRole('button', { name: 'Delete article' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/articles');
      });

      // Platform admin (not author) sees NO Edit or Delete buttons (FR-08)
      installApi(ADMIN_USER, (path) => {
        if (path.endsWith(`/articles/${article.id}`)) {
          return jsonResponse(article);
        }
        return undefined;
      });
      renderApp([`/articles/${article.id}`]);
      expect((await screen.findAllByText('Mira Chen')).length).toBeGreaterThanOrEqual(1);
      expect(
        screen.queryByRole('button', { name: 'More actions for this article' }),
      ).not.toBeInTheDocument();

      // Another member sees NO Edit or Delete buttons
      installApi(OTHER_MEMBER, (path) => {
        if (path.endsWith(`/articles/${article.id}`)) {
          return jsonResponse(article);
        }
        return undefined;
      });
      renderApp([`/articles/${article.id}`]);
      await waitFor(() => {
        expect(screen.getAllByText('Mira Chen').length).toBeGreaterThanOrEqual(1);
      });
      expect(
        screen.queryByRole('button', { name: 'More actions for this article' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
    });

    it('renders unavailable empty state on 404 article lookup', async () => {
      installApi(OTHER_MEMBER, (path) => {
        if (path.endsWith('/articles/missing-id')) {
          return jsonResponse({ detail: 'Not found.', code: 'not_found' }, 404);
        }
        return undefined;
      });

      renderApp(['/articles/missing-id']);
      expect(
        await screen.findByRole('heading', { name: "This article isn't available" }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to articles' })).toHaveAttribute(
        'href',
        '/articles',
      );
    });
  });

  describe('Article editor (/articles/new and /articles/:id/edit, board 12)', () => {
    it('supports ARIA Write/Preview keyboard tabs on phone width, side-by-side desktop view, and ARTICLE_MAX_TAGS enforcement', async () => {
      installApi(AUTHOR_USER, () => undefined);
      renderApp(['/articles/new']);

      const writeTab = await screen.findByRole('tab', { name: 'Write' });
      const previewTab = screen.getByRole('tab', { name: 'Preview' });
      expect(writeTab).not.toHaveAttribute('aria-controls');
      expect(writeTab).toHaveAttribute('aria-selected', 'true');
      await waitFor(() => expect(screen.getByRole('combobox', { name: /^tags/i })).toBeEnabled());

      const textarea = screen.getByLabelText(/markdown/i) as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: '## Live heading' } });

      // ArrowRight moves selection & focus to Preview
      writeTab.focus();
      fireEvent.keyDown(writeTab, { key: 'ArrowRight' });
      expect(previewTab).toHaveAttribute('aria-selected', 'true');
      expect(previewTab).toHaveFocus();
      expect(screen.getByRole('heading', { level: 2, name: 'Live heading' })).toBeInTheDocument();

      // Home returns to Write with text preserved
      fireEvent.keyDown(previewTab, { key: 'Home' });
      expect(writeTab).toHaveAttribute('aria-selected', 'true');
      expect(textarea.value).toBe('## Live heading');

      // Tag picker caps at ARTICLE_MAX_TAGS (5) and removes cleanly
      const tagInput = screen.getByRole('combobox', { name: /^tags/i });
      for (let i = 0; i < ARTICLE_MAX_TAGS; i += 1) {
        await pickTag(/^tags/i, TAG_LIST[i].name);
      }
      expect(tagInput).toHaveAttribute('readonly');
      expect(screen.getByText('5 of 5')).toBeInTheDocument();
      expect(screen.getByText('Remove a tag to add another.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: `Remove tag ${TAG_LIST[0].name}` }));
      expect(tagInput).not.toHaveAttribute('readonly');
      expect(screen.getByText('4 of 5')).toBeInTheDocument();

      // Backspace on the empty box removes the last chip
      fireEvent.keyDown(tagInput, { key: 'Backspace' });
      expect(screen.getByText('3 of 5')).toBeInTheDocument();

      cleanup();

      // Wide screens start side by side and can switch to either part
      mockDesktopViewport(true);
      renderApp(['/articles/new']);
      expect(await screen.findByRole('tab', { name: 'Side by side' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByLabelText(/title/i)).toBeVisible();
      expect(screen.getByRole('region', { name: 'Preview' })).toBeVisible();
      fireEvent.click(screen.getByRole('tab', { name: 'Write' }));
      expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'How it looks in lists' })).toBeInTheDocument();
    });

    it('maps 422 field errors with aria-describedby, switches Preview->Write to focus body_md, locks double-submit, and guards unsaved changes', async () => {
      const createDeferred = deferred<Response>();
      let createCalls = 0;
      let return422Once = true;

      const createdArticle = makeDetail({
        id: 'art-created',
        title: 'Published article',
        body_md: 'Valid markdown body',
        topic: TOPIC_EVAL,
        tags: [TAG_LIST[0]],
      });

      installApi(AUTHOR_USER, (path, init) => {
        if (path.endsWith('/articles') && init?.method === 'POST') {
          createCalls += 1;
          if (return422Once) {
            return422Once = false;
            return jsonResponse(
              {
                detail: 'Validation error.',
                code: 'validation_error',
                errors: [
                  { field: 'title', message: 'Title blocked by server rule.', type: 'value_error' },
                  { field: 'body_md', message: 'Body rejected by server.', type: 'value_error' },
                  { field: 'topic_id', message: 'Invalid topic selected.', type: 'value_error' },
                  { field: 'tag_ids', message: 'Choose valid tags.', type: 'value_error' },
                ],
              },
              422,
            );
          }
          return createDeferred.promise;
        }
        if (path.endsWith(`/articles/${createdArticle.id}`)) {
          return jsonResponse(createdArticle);
        }
        return undefined;
      });

      const router = renderApp(['/articles/new']);
      const titleInput = (await screen.findByLabelText(/title/i)) as HTMLInputElement;
      const bodyInput = screen.getByLabelText(/markdown/i) as HTMLTextAreaElement;
      const topicSelect = screen.getByLabelText(/^topic/i) as HTMLSelectElement;
      const tagSelect = screen.getByRole('combobox', { name: /^tags/i });
      await screen.findByRole('option', { name: TOPIC_EVAL.name });

      // Client validation while on Preview tab auto-switches to Write and focuses body_md
      fireEvent.change(titleInput, { target: { value: 'Draft Title' } });
      fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
      fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));
      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
        expect(bodyInput).toHaveFocus();
      });

      // Dirty leave guard via Cancel and via Sidenav link
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const keepDialog = await screen.findByRole('dialog');
      expect(within(keepDialog).getByText('Discard unsaved changes?')).toBeInTheDocument();
      fireEvent.click(within(keepDialog).getByRole('button', { name: 'Keep editing' }));
      expect(titleInput.value).toBe('Draft Title');

      fireEvent.click(screen.getByRole('link', { name: 'Articles' }));
      const navDialog = await screen.findByRole('dialog');
      fireEvent.click(within(navDialog).getByRole('button', { name: 'Keep editing' }));

      // Fill remaining fields and submit -> server 422 maps all 4 fields via aria-describedby & focuses title
      fireEvent.change(bodyInput, { target: { value: 'Valid markdown body' } });
      fireEvent.change(topicSelect, { target: { value: TOPIC_EVAL.id } });
      await pickTag(/^tags/i, TAG_LIST[0].name);
      fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));

      expect(await screen.findByText('Title blocked by server rule.')).toBeInTheDocument();
      expect(titleInput).toHaveAccessibleDescription(/Title blocked by server rule/i);
      expect(bodyInput).toHaveAccessibleDescription(/Body rejected by server/i);
      expect(topicSelect).toHaveAccessibleDescription(/Invalid topic selected/i);
      expect(tagSelect).toHaveAccessibleDescription(/Choose valid tags/i);
      // Focus moves in an effect, which can run just after the messages are on screen.
      await waitFor(() => expect(titleInput).toHaveFocus());

      // Fix title and resubmit -> double-submit protection keeps 1 request in flight, then navigates without discard modal
      fireEvent.change(titleInput, { target: { value: 'Published article' } });
      const submitBtn = screen.getByRole('button', { name: 'Publish article' });
      fireEvent.click(submitBtn);
      await waitFor(() => {
        expect(submitBtn).toBeDisabled();
      });
      fireEvent.submit(titleInput.closest('form') as HTMLFormElement);
      expect(createCalls).toBe(2);

      await act(async () => {
        createDeferred.resolve(jsonResponse(createdArticle, 201));
      });

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/articles/${createdArticle.id}`);
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('uploads an image, publishes its reference, retries a failure and deletes what is not used', async () => {
      const media = (id: string): MediaResponse => ({
        id,
        kind: 'image',
        content_type: 'image/png',
        size_bytes: 3,
        url: `https://storage.test/${id}.png?sig=1`,
      });
      const file = (name: string, type = 'image/png') => new File(['abc'], name, { type });
      const uploads: ReturnType<typeof deferred<MediaResponse>>[] = [];
      const upload = vi.mocked(uploadApi.uploadFile).mockImplementation(() => {
        const next = deferred<MediaResponse>();
        uploads.push(next);
        return next.promise as Promise<never>;
      });
      const removed: string[] = [];
      let payload: { body_md: string } | null = null;
      const first = '11111111-1111-4111-8111-111111111111';
      const second = '22222222-2222-4222-8222-222222222222';

      installApi(AUTHOR_USER, (path, init) => {
        if (path.endsWith('/articles') && init?.method === 'POST') {
          payload = JSON.parse(String(init.body)) as { body_md: string };
          return jsonResponse(
            makeDetail({ id: 'art-img', body_md: payload.body_md, media: [media(first)] }),
            201,
          );
        }
        if (init?.method === 'DELETE') {
          removed.push(path);
          return jsonResponse(null, 204);
        }
        return undefined;
      });
      mockDesktopViewport(true);
      renderApp(['/articles/new']);
      const body = (await screen.findByLabelText(/markdown/i)) as HTMLTextAreaElement;
      const publish = screen.getByRole('button', { name: 'Publish article' });
      const pick = (picked: File) => {
        fireEvent.click(screen.getByRole('button', { name: 'Image' }));
        fireEvent.change(screen.getByTestId('editor-image-file'), { target: { files: [picked] } });
      };

      // A file the server would refuse never leaves the page
      pick(file('notes.gif', 'image/gif'));
      expect(screen.getByRole('alert')).toHaveTextContent(/JPEG, PNG or WebP/);
      expect(screen.getByRole('button', { name: 'Add image' })).toBeDisabled();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(upload).not.toHaveBeenCalled();

      // Publishing waits for the upload; a failed one can be tried again
      pick(file('chart.png'));
      fireEvent.change(screen.getByLabelText('What it shows'), { target: { value: 'A chart' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add image' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(publish).toBeDisabled();
      await act(async () => uploads[0].reject(new Error('Network down.')));
      expect(screen.getByRole('alert')).toHaveTextContent('chart.png was not uploaded.');
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await act(async () => uploads[1].resolve(media(first)));
      expect(body.value).toContain(`![A chart](media:${first})`);
      const preview = screen.getByRole('region', { name: 'Preview' });
      expect(within(preview).getByRole('img', { name: 'A chart' })).toBeInTheDocument();

      // Taken out of the text again: the upload is deleted once the article is saved
      pick(file('other.png'));
      fireEvent.click(screen.getByRole('button', { name: 'Add image' }));
      await act(async () => uploads[2].resolve(media(second)));
      fireEvent.change(body, { target: { value: `![A chart](media:${first})` } });
      expect(publish).toBeEnabled();

      fireEvent.change(screen.getByLabelText(/title/i), { target: { value: 'With a chart' } });
      fireEvent.change(screen.getByLabelText(/^topic/i), { target: { value: TOPIC_EVAL.id } });
      await pickTag(/^tags/i, TAG_LIST[0].name);
      fireEvent.click(publish);

      // The published page loads the image from the link the API sent
      await waitFor(() =>
        expect(screen.getByRole('img', { name: 'A chart' })).toHaveAttribute(
          'src',
          media(first).url,
        ),
      );
      expect(payload).toMatchObject({ body_md: `![A chart](media:${first})` });
      expect(removed).toEqual([expect.stringMatching(new RegExp(`/media/${second}$`))]);
    });

    it('prefills and patches in edit mode and blocks non-authors on /articles/:id/edit', async () => {
      const existing = makeDetail({ id: 'art-edit', title: 'Initial Title', edited_at: null });
      let patchBody: Record<string, unknown> | null = null;

      installApi(AUTHOR_USER, (path, init) => {
        if (path.endsWith(`/articles/${existing.id}`) && (!init?.method || init.method === 'GET')) {
          return jsonResponse(existing);
        }
        if (path.endsWith(`/articles/${existing.id}`) && init?.method === 'PATCH') {
          patchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return jsonResponse({
            ...existing,
            title: 'Updated Title',
            edited_at: '2026-11-23T09:00:00Z',
          });
        }
        return undefined;
      });

      const router = renderApp([`/articles/${existing.id}/edit`]);
      const titleInput = (await screen.findByLabelText(/title/i)) as HTMLInputElement;
      expect(titleInput.value).toBe('Initial Title');

      fireEvent.change(titleInput, { target: { value: 'Updated Title' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

      await waitFor(() => {
        expect(patchBody).toMatchObject({ title: 'Updated Title', topic_id: existing.topic?.id });
        expect(router.state.location.pathname).toBe(`/articles/${existing.id}`);
      });

      // Discard confirmation when clicking Discard changes on dirty edit
      await act(async () => {
        await router.navigate(`/articles/${existing.id}/edit`);
      });
      const editInput = await screen.findByLabelText(/title/i);
      fireEvent.change(editInput, { target: { value: 'Abandoned edit' } });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      const modal = await screen.findByRole('dialog');
      fireEvent.click(within(modal).getByRole('button', { name: 'Discard changes' }));
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/articles/${existing.id}`);
      });

      // Non-author sees author restriction view
      installApi(OTHER_MEMBER, (path) => {
        if (path.endsWith(`/articles/${existing.id}`)) {
          return jsonResponse(existing);
        }
        return undefined;
      });
      renderApp([`/articles/${existing.id}/edit`]);
      expect(
        await screen.findByRole('heading', { name: 'Editing is limited to the author' }),
      ).toBeInTheDocument();
    });
  });

  describe('Profile Articles tab (/profile/articles & /u/:username/articles)', () => {
    it('loads user articles with Load more deduplication and handles empty & error states', async () => {
      const p1 = makeSummary({ id: 'u-art-1', title: 'Member guide one' });
      const p2 = makeSummary({ id: 'u-art-2', title: 'Member guide two' });
      let failOwn = true;

      installApi(AUTHOR_USER, (path, _init, parsed) => {
        if (path.endsWith(`/users/by-username/${AUTHOR_USER.username}`)) {
          return jsonResponse(MIRA_PROFILE);
        }
        if (path.endsWith(`/users/${AUTHOR_USER.id}/articles`)) {
          if (failOwn) {
            return jsonResponse({ detail: 'Backend error.' }, 503);
          }
          const cursor = parsed.searchParams.get('cursor');
          if (!cursor) {
            return jsonResponse({ items: [p1], next_cursor: 'u-next' });
          }
          return jsonResponse({ items: [p1, p2], next_cursor: null });
        }
        return undefined;
      });

      renderApp(['/profile/articles']);
      expect(await screen.findByRole('heading', { name: 'Mira Chen' })).toBeInTheDocument();
      expect(
        await screen.findByText('Could not load articles', undefined, { timeout: 3000 }),
      ).toBeInTheDocument();

      failOwn = false;
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(await screen.findByText('Member guide one')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      expect(await screen.findByText('Member guide two')).toBeInTheDocument();
      expect(screen.getAllByText('Member guide one')).toHaveLength(1);
    });
  });

  describe('Taxonomy admin (/admin/taxonomy, board 13)', () => {
    it('hides Taxonomy nav link from members and shows Access denied on /admin/taxonomy', async () => {
      installApi(OTHER_MEMBER, () => undefined);
      renderApp(['/admin/taxonomy']);

      expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
      const sidenav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(sidenav).queryByRole('link', { name: 'Taxonomy' })).not.toBeInTheDocument();
    });

    it('lets admins create, rename, see duplicate 409 focus, delete unused, and inspect 409 in-use usage counts', async () => {
      let topics = [TOPIC_SYSTEMS];
      let tags = [TAG_LIST[0], TAG_LIST[1]];
      let tagCounter = 10;
      let duplicateTrigger = true;

      installApi(ADMIN_USER, (path, init) => {
        if (path.endsWith('/topics') && (!init?.method || init.method === 'GET')) {
          return jsonResponse({ items: topics });
        }
        if (path.endsWith('/tags') && (!init?.method || init.method === 'GET')) {
          return jsonResponse({ items: tags });
        }
        if (path.endsWith('/topics') && init?.method === 'POST') {
          const { name } = JSON.parse(String(init.body)) as { name: string };
          const created: TopicResponse = {
            id: 'topic-new',
            name,
            slug: 'new-topic',
            description: null,
          };
          topics = [...topics, created];
          return jsonResponse(created, 201);
        }
        if (path.endsWith('/tags') && init?.method === 'POST') {
          const { name } = JSON.parse(String(init.body)) as { name: string };
          if (duplicateTrigger) {
            duplicateTrigger = false;
            return jsonResponse(
              {
                detail: 'A tag with this name already exists.',
                code: 'conflict',
                errors: [
                  {
                    field: 'name',
                    message: 'A tag with this name already exists.',
                    type: 'conflict',
                  },
                ],
              },
              409,
            );
          }
          tagCounter += 1;
          const created = { id: `tag-${tagCounter}`, name, slug: name.toLowerCase() };
          tags = [...tags, created];
          return jsonResponse(created, 201);
        }
        if (path.endsWith(`/tags/${TAG_LIST[1].id}`) && init?.method === 'PATCH') {
          const { name } = JSON.parse(String(init.body)) as { name: string };
          tags = tags.map((tag) => (tag.id === TAG_LIST[1].id ? { ...tag, name } : tag));
          return jsonResponse({ ...TAG_LIST[1], name });
        }
        if (path.endsWith(`/topics/${TOPIC_SYSTEMS.id}`) && init?.method === 'DELETE') {
          return jsonResponse(
            {
              detail: 'Topic is in use (articles: 4).',
              code: 'conflict',
              errors: [
                { field: 'topic_id', message: 'Topic is in use (articles: 4).', type: 'conflict' },
              ],
            },
            409,
          );
        }
        if (path.endsWith(`/tags/${TAG_LIST[0].id}`) && init?.method === 'DELETE') {
          return jsonResponse(
            {
              detail: 'Tag is in use (articles: 2, issues: 1, profiles: 3).',
              code: 'conflict',
              errors: [
                {
                  field: 'tag_id',
                  message: 'Tag is in use (articles: 2, issues: 1, profiles: 3).',
                  type: 'conflict',
                },
              ],
            },
            409,
          );
        }
        if (path.endsWith(`/tags/${TAG_LIST[1].id}`) && init?.method === 'DELETE') {
          tags = tags.filter((tag) => tag.id !== TAG_LIST[1].id);
          return jsonResponse(null, 204);
        }
        return undefined;
      });

      mockDesktopViewport(true);
      renderApp(['/admin/taxonomy']);

      const sidenav = await screen.findByRole('navigation', { name: 'Main' });
      expect(within(sidenav).getByRole('link', { name: 'Taxonomy' })).toHaveAttribute(
        'href',
        '/admin/taxonomy',
      );

      // Topics panel: create & attempt delete on in-use topic (409)
      const topicsPanel = await screen.findByRole('region', { name: 'Topics' });
      fireEvent.click(within(topicsPanel).getByRole('button', { name: 'New topic' }));
      fireEvent.change(within(topicsPanel).getByRole('textbox', { name: /name/i }), {
        target: { value: 'Safety & Alignment' },
      });
      fireEvent.click(within(topicsPanel).getByRole('button', { name: 'Create topic' }));
      expect(await within(topicsPanel).findByText('Safety & Alignment')).toBeInTheDocument();

      fireEvent.click(within(topicsPanel).getByRole('button', { name: 'Delete topic AI Systems' }));
      const topicModal = await screen.findByRole('dialog');
      fireEvent.click(within(topicModal).getByRole('button', { name: 'Delete topic' }));
      expect(
        await within(topicsPanel).findByText('Topic is in use (articles: 4).'),
      ).toBeInTheDocument();
      expect(within(topicsPanel).getByText('AI Systems')).toBeInTheDocument();

      // Tags panel: duplicate 409 focuses name input, then retry creates, rename, delete in-use vs unused
      const tagsPanel = screen.getByRole('region', { name: 'Tags' });
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'New tag' }));
      const tagNameInput = within(tagsPanel).getByRole('textbox', { name: /name/i });
      fireEvent.change(tagNameInput, { target: { value: 'LLM' } });
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Create tag' }));

      expect(
        await within(tagsPanel).findByText('A tag with this name already exists.'),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(tagNameInput).toHaveFocus();
      });

      fireEvent.change(tagNameInput, { target: { value: 'Reasoning' } });
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Create tag' }));
      expect(await within(tagsPanel).findByText('Reasoning')).toBeInTheDocument();

      // Rename RAG -> Retrieval
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Rename tag RAG' }));
      fireEvent.change(within(tagsPanel).getByRole('textbox', { name: /name/i }), {
        target: { value: 'Retrieval' },
      });
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Save' }));
      expect(await within(tagsPanel).findByText('Retrieval')).toBeInTheDocument();

      // In-use tag 409 shows exact usage counts and keeps LLM
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Delete tag LLM' }));
      const tagInUseModal = await screen.findByRole('dialog');
      fireEvent.click(within(tagInUseModal).getByRole('button', { name: 'Delete tag' }));
      expect(
        await within(tagsPanel).findByText('Tag is in use (articles: 2, issues: 1, profiles: 3).'),
      ).toBeInTheDocument();
      expect(within(tagsPanel).getByText('LLM')).toBeInTheDocument();

      // Unused tag deletes cleanly
      fireEvent.click(within(tagsPanel).getByRole('button', { name: 'Delete tag Retrieval' }));
      const unusedModal = await screen.findByRole('dialog');
      fireEvent.click(within(unusedModal).getByRole('button', { name: 'Delete tag' }));
      await waitFor(() => {
        expect(within(tagsPanel).queryByText('Retrieval')).not.toBeInTheDocument();
      });
    });
  });
});
