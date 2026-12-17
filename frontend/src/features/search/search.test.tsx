import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { appRoutes } from '@/app/router';
import { SEARCH_QUERY_MAX_LENGTH } from '@/config/search';
import type { UserResponse } from '@/types/account';
import type { TagResponse } from '@/types/article';
import type { Page, SearchHit } from '@/types/search';

const MEMBER: UserResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'mira',
  email: 'mira@example.com',
  display_name: 'Mira Chen',
  role: 'member',
  avatar_url: null,
};

const AUTHOR = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'alperen',
  display_name: 'Alperen KARA',
  avatar_url: null,
};

const TAGS: TagResponse[] = [
  { id: 'bbbb1111-bbbb-4bbb-8bbb-bbbbbbbbbbb1', name: 'Evaluation', slug: 'evaluation' },
  { id: 'bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbb2', name: 'RAG', slug: 'rag' },
];
const EVAL_TAG = TAGS[0];

function loadXssPayloads(): string[] {
  const candidate = [
    resolve(process.cwd(), '../tests/security/xss_payloads.txt'),
    resolve(process.cwd(), 'tests/security/xss_payloads.txt'),
  ].find((path) => existsSync(path));
  if (!candidate) {
    throw new Error('Could not locate tests/security/xss_payloads.txt');
  }
  return readFileSync(candidate, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
}

let hitCounter = 0;

function makeHit(overrides: Partial<SearchHit> = {}): SearchHit {
  hitCounter += 1;
  const id = `cccc${String(hitCounter).padStart(4, '0')}-cccc-4ccc-8ccc-cccccccccccc`;
  return {
    type: 'article',
    id,
    title_or_excerpt: `A guide to retrieval evaluation ${hitCounter}`,
    author: AUTHOR,
    username: null,
    created_at: '2026-12-01T10:00:00Z',
    highlights: [],
    ...overrides,
  };
}

function page(
  items: SearchHit[],
  total = items.length,
  pageNumber = 1,
  size = 20,
): Page<SearchHit> {
  return { items, total, page: pageNumber, size };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function unavailable(): Response {
  return jsonResponse(
    {
      detail: 'Search is unavailable right now',
      code: 'service_unavailable',
      errors: null,
      request_id: 'req-503',
    },
    503,
  );
}

type SearchHandler = (params: URLSearchParams) => Response | Promise<Response>;

/** Signed-in member; every `/search` call is recorded and answered by `onSearch`. */
function installApi(onSearch: SearchHandler) {
  const searches: URLSearchParams[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(rawUrl, 'http://localhost');
    const path = parsed.pathname;
    if (path.endsWith('/search')) {
      searches.push(parsed.searchParams);
      return Promise.resolve(onSearch(parsed.searchParams));
    }
    if (path.endsWith('/auth/refresh')) {
      return Promise.resolve(
        jsonResponse({
          access_token: 'test-jwt',
          token_type: 'bearer',
          expires_in: 900,
          user: MEMBER,
        }),
      );
    }
    if (path.endsWith('/users/me')) {
      return Promise.resolve(jsonResponse(MEMBER));
    }
    if (path.endsWith('/tags')) {
      return Promise.resolve(jsonResponse({ items: TAGS }));
    }
    return Promise.resolve(jsonResponse({ detail: `Unhandled ${path}` }, 500));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { searches, fetchMock };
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

function lastSearch(searches: URLSearchParams[]): Record<string, string> {
  return Object.fromEntries(searches[searches.length - 1].entries());
}

function tab(name: string) {
  return screen.getByRole('tab', { name });
}

async function chooseTag(name: string) {
  const input = await screen.findByRole('combobox', { name: 'Filter by tag' });
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(await screen.findByRole('option', { name }));
}

describe('Search page (/search, board 20)', () => {
  it('shows a hint before the first search and does not call the API', async () => {
    const { searches } = installApi(() => jsonResponse(page([])));
    renderApp(['/search']);

    expect(await screen.findByRole('heading', { name: 'Search AI Connect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    expect(searches).toHaveLength(0);
  });

  it('keeps Search disabled while blank, enforces the length limit and submits on Enter', async () => {
    const { searches } = installApi(() => jsonResponse(page([makeHit()])));
    const router = renderApp(['/search']);

    const input = await screen.findByLabelText('Keywords');
    const button = screen.getByRole('button', { name: 'Search' });

    fireEvent.change(input, { target: { value: '   ' } });
    expect(button).toBeDisabled();
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(router.state.location.search).toBe('');

    fireEvent.change(input, { target: { value: 'x'.repeat(SEARCH_QUERY_MAX_LENGTH + 1) } });
    expect(button).toBeDisabled();
    expect(screen.getByText(`Use at most ${SEARCH_QUERY_MAX_LENGTH} characters.`)).toBeVisible();
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(searches).toHaveLength(0);

    // Leading and trailing spaces do not count, as on the backend.
    fireEvent.change(input, {
      target: { value: `  ${'x'.repeat(SEARCH_QUERY_MAX_LENGTH)}  ` },
    });
    expect(button).toBeEnabled();

    fireEvent.change(input, { target: { value: '  retrieval  ' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    await waitFor(() => expect(router.state.location.search).toBe('?q=retrieval'));
    await screen.findByText('1 result');
    expect(lastSearch(searches)).toEqual({ q: 'retrieval', page: '1', size: '20' });
  });

  it('submits the top-bar search to /search?q=…', async () => {
    installApi(() => jsonResponse(page([makeHit()])));
    const router = renderApp(['/']);

    const topbar = await screen.findByRole('search', { name: 'Site search' });
    const input = within(topbar).getByRole('combobox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'retrieval' } });
    fireEvent.submit(topbar);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/search');
      expect(router.state.location.search).toBe('?q=retrieval');
    });
    expect(await screen.findByLabelText('Keywords')).toHaveValue('retrieval');
  });

  it('suggests people and communities while typing, and opens one with the keyboard', async () => {
    window.localStorage.clear();
    const { searches } = installApi((params) => {
      if (params.get('type') === 'user') {
        return jsonResponse(
          page([
            makeHit({
              type: 'user',
              title_or_excerpt: 'Mira Okafor',
              author: null,
              username: 'mira',
              highlights: [
                {
                  field: 'display_name',
                  segments: [
                    { text: 'Mir', match: true },
                    { text: 'a Okafor', match: false },
                  ],
                },
              ],
            }),
          ]),
        );
      }
      if (params.get('type') === 'community') {
        return jsonResponse(
          page([makeHit({ type: 'community', title_or_excerpt: 'Mirror Learning', author: null })]),
        );
      }
      return jsonResponse(page([]));
    });
    const router = renderApp(['/']);

    const input = within(await screen.findByRole('search', { name: 'Site search' })).getByRole(
      'combobox',
      { name: 'Search' },
    );
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'mir' } });

    const listbox = await screen.findByRole('listbox', { name: 'Search suggestions' });
    expect(await within(listbox).findByRole('option', { name: /Mira Okafor/ })).toBeInTheDocument();
    expect(
      await within(listbox).findByRole('option', { name: /Mirror Learning/ }),
    ).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Search for “mir”' })).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(searches.map((params) => params.get('type')).sort()).toEqual(['community', 'user']);
    expect(searches.every((params) => params.get('q') === 'mir')).toBe(true);

    // ArrowDown picks the first person; Enter opens the profile.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const first = within(listbox).getByRole('option', { name: /Mira Okafor/ });
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', first.id);
    fireEvent.submit(screen.getByRole('search', { name: 'Site search' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/u/mira'));
  });

  it('remembers top-bar searches and lists them on focus until cleared', async () => {
    window.localStorage.clear();
    installApi(() => jsonResponse(page([makeHit()])));
    renderApp(['/']);

    const form = await screen.findByRole('search', { name: 'Site search' });
    const input = within(form).getByRole('combobox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'lora rank' } });
    fireEvent.submit(form);
    await screen.findByText('1 result');

    const fresh = within(screen.getByRole('search', { name: 'Site search' })).getByRole(
      'combobox',
      { name: 'Search' },
    );
    fireEvent.change(fresh, { target: { value: '' } });
    const listbox = await screen.findByRole('listbox', { name: 'Search suggestions' });
    expect(within(listbox).getByRole('option', { name: 'lora rank' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByRole('listbox', { name: 'Search suggestions' })).not.toBeInTheDocument();
  });

  it('sets `type` from the tabs and searches that type only', async () => {
    const { searches } = installApi(() => jsonResponse(page([makeHit()])));
    const router = renderApp(['/search?q=retrieval']);

    await screen.findByText('1 result');
    expect(tab('All')).toHaveAttribute('aria-selected', 'true');
    expect(lastSearch(searches)).not.toHaveProperty('type');

    const expected: Array<[string, string]> = [
      ['Posts', 'post'],
      ['Articles', 'article'],
      ['Issues', 'issue'],
      ['Communities', 'community'],
      ['People', 'user'],
    ];
    for (const [label, type] of expected) {
      fireEvent.click(tab(label));
      await waitFor(() => {
        expect(router.state.location.search).toBe(`?q=retrieval&type=${type}`);
        expect(lastSearch(searches)).toMatchObject({ q: 'retrieval', type, page: '1' });
      });
      expect(tab(label)).toHaveAttribute('aria-selected', 'true');
    }

    // Arrow keys move between tabs and select them.
    fireEvent.keyDown(tab('People'), { key: 'ArrowRight' });
    await waitFor(() => expect(router.state.location.search).toBe('?q=retrieval'));
    expect(tab('All')).toHaveFocus();
  });

  it('hides and clears the tag filter for posts, so a tag is never sent with it', async () => {
    const { searches } = installApi(() => jsonResponse(page([makeHit()])));
    const router = renderApp(['/search?q=retrieval&type=article']);

    await screen.findByText('1 result');
    await chooseTag(EVAL_TAG.name);
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?q=retrieval&type=article&tag=${EVAL_TAG.id}`);
      expect(lastSearch(searches)).toMatchObject({ type: 'article', tag_id: EVAL_TAG.id });
    });

    fireEvent.click(tab('Posts'));
    await waitFor(() => expect(router.state.location.search).toBe('?q=retrieval&type=post'));
    expect(screen.queryByLabelText('Filter by tag')).not.toBeInTheDocument();
    await waitFor(() => expect(lastSearch(searches)).toMatchObject({ type: 'post' }));
    expect(lastSearch(searches)).not.toHaveProperty('tag_id');

    // Back on Issues the filter returns, empty.
    fireEvent.click(tab('Issues'));
    expect(await screen.findByLabelText('Filter by tag')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Selected tags' })).not.toBeInTheDocument();
    expect(screen.getByText('0 of 1')).toBeInTheDocument();

    // Communities and People hide it too, and no request ever carries a tag with them.
    for (const label of ['Communities', 'People']) {
      fireEvent.click(tab(label));
      await waitFor(() => expect(screen.queryByLabelText('Filter by tag')).not.toBeInTheDocument());
    }
    for (const params of searches) {
      if (params.get('tag_id')) {
        expect(['article', 'issue', null]).toContain(params.get('type'));
      }
    }
  });

  it('ignores a tag in the URL that does not apply to the type', async () => {
    const { searches } = installApi(() => jsonResponse(page([makeHit({ type: 'post' })])));
    renderApp([`/search?q=retrieval&type=post&tag=${EVAL_TAG.id}`]);

    await screen.findByText('1 result');
    expect(lastSearch(searches)).toEqual({ q: 'retrieval', type: 'post', page: '1', size: '20' });
    expect(screen.queryByLabelText('Filter by tag')).not.toBeInTheDocument();
  });

  it('appends the next page on Load more and starts again from page 1 on a new query', async () => {
    const first = [
      makeHit({ title_or_excerpt: 'First hit' }),
      makeHit({ title_or_excerpt: 'Second hit' }),
    ];
    const second = [makeHit({ title_or_excerpt: 'Third hit' })];
    const { searches } = installApi((params) => {
      if (params.get('q') === 'other') {
        return jsonResponse(page([makeHit({ title_or_excerpt: 'Other hit' })]));
      }
      return params.get('page') === '2'
        ? jsonResponse(page(second, 21, 2))
        : jsonResponse(page(first, 21, 1));
    });
    renderApp(['/search?q=retrieval']);

    expect(await screen.findByText('21 results')).toBeInTheDocument();
    expect(screen.getByText('First hit')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Third hit')).toBeInTheDocument();
    expect(lastSearch(searches)).toMatchObject({ q: 'retrieval', page: '2' });

    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual(['First hit', 'Second hit', 'Third hit']);
    // Last page: 2 × 20 ≥ 21.
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    const input = screen.getByLabelText('Keywords');
    fireEvent.change(input, { target: { value: 'other' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(await screen.findByText('Other hit')).toBeInTheDocument();
    expect(lastSearch(searches)).toMatchObject({ q: 'other', page: '1' });
    expect(screen.queryByText('Third hit')).not.toBeInTheDocument();
  });

  it('renders every xss_payloads.txt line in a highlight as text inside <mark>', async () => {
    const payloads = loadXssPayloads();
    expect(payloads.length).toBeGreaterThan(0);
    const hits = payloads.map((payload) =>
      makeHit({
        type: 'community',
        author: null,
        title_or_excerpt: payload,
        highlights: [
          { field: 'name', segments: [{ text: payload, match: true }] },
          {
            field: 'description',
            segments: [
              { text: 'before ', match: false },
              { text: payload, match: true },
              { text: ' after', match: false },
            ],
          },
        ],
      }),
    );
    installApi(() => jsonResponse(page(hits)));
    renderApp(['/search?q=x']);

    await screen.findByText(`${payloads.length} results`);
    const panel = screen.getByRole('tabpanel');

    const marks = Array.from(panel.querySelectorAll('mark'));
    expect(marks).toHaveLength(payloads.length * 2);
    expect(marks.map((mark) => mark.textContent)).toEqual(
      payloads.flatMap((payload) => [payload, payload]),
    );
    for (const mark of marks) {
      expect(mark.children).toHaveLength(0);
    }
    expect(
      panel.querySelectorAll('script, iframe, img, svg, object, embed, style, link, meta, form'),
    ).toHaveLength(0);
    for (const element of Array.from(panel.querySelectorAll('*'))) {
      for (const attribute of Array.from(element.attributes)) {
        expect(attribute.name).not.toMatch(/^on/i);
      }
    }
  });

  it('opens each hit at its own page', async () => {
    const hits = [
      makeHit({ type: 'post', id: 'p1', title_or_excerpt: 'A post' }),
      makeHit({ type: 'article', id: 'a1', title_or_excerpt: 'An article' }),
      makeHit({ type: 'issue', id: 'i1', title_or_excerpt: 'An issue' }),
      makeHit({ type: 'community', id: 'c1', title_or_excerpt: 'A community', author: null }),
      makeHit({
        type: 'user',
        id: 'u1',
        title_or_excerpt: 'Mira Chen',
        author: null,
        username: 'mira',
        highlights: [{ field: 'username', segments: [{ text: 'mira', match: true }] }],
      }),
    ];
    installApi(() => jsonResponse(page(hits)));
    renderApp(['/search?q=mira']);

    await screen.findByText('5 results');
    expect(screen.getByRole('link', { name: 'A post' })).toHaveAttribute('href', '/posts/p1');
    expect(screen.getByRole('link', { name: 'An article' })).toHaveAttribute(
      'href',
      '/articles/a1',
    );
    expect(screen.getByRole('link', { name: 'An issue' })).toHaveAttribute('href', '/issues/i1');
    expect(screen.getByRole('link', { name: 'A community' })).toHaveAttribute(
      'href',
      '/communities/c1',
    );
    expect(screen.getByRole('link', { name: 'Mira Chen' })).toHaveAttribute('href', '/u/mira');
    // Author and date of authored hits.
    expect(screen.getAllByText('Alperen KARA')).toHaveLength(3);
    expect(screen.getAllByText('01 Dec 2026')).toHaveLength(4);
  });

  it('shows the empty state and clears the tag from it', async () => {
    const { searches } = installApi((params) =>
      params.get('tag_id') ? jsonResponse(page([])) : jsonResponse(page([makeHit()])),
    );
    const router = renderApp([`/search?q=retrieval&type=article&tag=${EVAL_TAG.id}`]);

    expect(await screen.findByRole('heading', { name: 'No results' })).toBeInTheDocument();
    expect(screen.getByText('Change the query or clear the tag.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear tag' }));
    await waitFor(() => expect(router.state.location.search).toBe('?q=retrieval&type=article'));
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(lastSearch(searches)).not.toHaveProperty('tag_id');
  });

  it('shows "Search unavailable" on 503 without retrying on its own, and Retry recovers', async () => {
    let down = true;
    const { searches } = installApi(() =>
      down ? unavailable() : jsonResponse(page([makeHit({ title_or_excerpt: 'Back again' })])),
    );
    renderApp(['/search?q=retrieval']);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Search unavailable')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home feed' })).toHaveAttribute('href', '/');
    expect(searches).toHaveLength(1);

    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Back again')).toBeInTheDocument();
    expect(searches).toHaveLength(2);
    expect(screen.queryByText('Search unavailable')).not.toBeInTheDocument();
  });

  it('restores the query, type and tag from the URL on reload and on back/forward', async () => {
    const { searches } = installApi(() => jsonResponse(page([makeHit()])));
    const router = renderApp([`/search?q=retrieval&type=article&tag=${EVAL_TAG.id}`]);

    await screen.findByText('1 result');
    expect(screen.getByLabelText('Keywords')).toHaveValue('retrieval');
    expect(tab('Articles')).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByRole('button', { name: `Remove tag ${EVAL_TAG.name}` }),
    ).toBeVisible();
    expect(lastSearch(searches)).toEqual({
      q: 'retrieval',
      type: 'article',
      tag_id: EVAL_TAG.id,
      page: '1',
      size: '20',
    });

    const input = screen.getByLabelText('Keywords');
    fireEvent.change(input, { target: { value: 'ranking' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(router.state.location.search).toBe(`?q=ranking&type=article&tag=${EVAL_TAG.id}`),
    );
    fireEvent.click(tab('People'));
    await waitFor(() => expect(router.state.location.search).toBe('?q=ranking&type=user'));

    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => expect(tab('Articles')).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByLabelText('Keywords')).toHaveValue('ranking');
    expect(screen.getByRole('button', { name: `Remove tag ${EVAL_TAG.name}` })).toBeVisible();

    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => expect(screen.getByLabelText('Keywords')).toHaveValue('retrieval'));
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveValue('retrieval');

    await act(async () => {
      await router.navigate(2);
    });
    await waitFor(() => expect(tab('People')).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByLabelText('Keywords')).toHaveValue('ranking');
    expect(screen.queryByLabelText('Filter by tag')).not.toBeInTheDocument();
    await waitFor(() => expect(lastSearch(searches)).toMatchObject({ q: 'ranking', type: 'user' }));
  });
});
