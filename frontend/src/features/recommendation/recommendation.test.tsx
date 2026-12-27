import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from '@/app/router';
import { AuthProvider } from '@features/account';
import { HomePage } from '@features/feed';
import type { UserResponse } from '@/types/account';
import type { PostResponse, UserSummary } from '@/types/feed';
import type { ContentRecommendation } from '@/types/recommendation';
import { SuggestedForYouWidget } from './components/SuggestedForYouWidget';
import { RecommendationsPage } from './pages/RecommendationsPage';

const ME: UserResponse = {
  id: 'u-me',
  username: 'oguzhan',
  email: 'oguzhan@example.com',
  display_name: 'Oguzhan Gundogdu',
  role: 'member',
  avatar_url: null,
};

const AUTHOR_MIRA: UserSummary = {
  id: 'u-mira',
  username: 'mira',
  display_name: 'Mira Chen',
  avatar_url: null,
  followed_by_me: false,
};

const AUTHOR_DENIZ: UserSummary = {
  id: 'u-deniz',
  username: 'deniz',
  display_name: 'Deniz Aksoy',
  avatar_url: null,
  followed_by_me: false,
};

const AUTHOR_ECE: UserSummary = {
  id: 'u-ece',
  username: 'ece',
  display_name: 'Ece Kaya',
  avatar_url: null,
  followed_by_me: false,
};

const FEED_POST: PostResponse = {
  id: 'post-1',
  author: AUTHOR_MIRA,
  body: 'Evaluating retrieval quality on production corpora.',
  media: [],
  created_at: '2026-12-16T10:00:00Z',
  edited_at: null,
  community_id: null,
  community: null,
  ai_assisted: false,
  like_count: 4,
  comment_count: 1,
  liked_by_me: false,
};

const CONTENT_ITEMS: ContentRecommendation[] = [
  {
    type: 'article',
    id: 'art-1',
    author: AUTHOR_MIRA,
    title: 'Evaluating retrieval quality',
    topic: null,
    tags: [{ id: 'tag-rag', name: 'rag', slug: 'rag' }],
    status: 'published',
    published_at: '2026-12-16T09:00:00Z',
    created_at: '2026-12-16T08:00:00Z',
    edited_at: null,
    excerpt: 'Practical evaluation metrics for RAG pipelines.',
    cover_image_url: 'https://img.example/chart.png',
  },
  {
    type: 'issue',
    id: 'iss-1',
    author: AUTHOR_DENIZ,
    title: 'Why does recall drop?',
    tags: [{ id: 'tag-llm', name: 'llm', slug: 'llm' }],
    status: 'open',
    created_at: '2026-12-15T12:00:00Z',
    edited_at: null,
    closed_at: null,
    reply_count: 3,
    solution_count: 1,
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;

function stubApi(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const handled = handler(url, init);
    if (handled) {
      return Promise.resolve(handled);
    }
    if (url.endsWith('/auth/refresh')) {
      return Promise.resolve(
        jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
      );
    }
    if (url.endsWith('/users/me')) {
      return Promise.resolve(jsonResponse(ME));
    }
    return Promise.resolve(jsonResponse({ detail: `Unhandled URL: ${url}` }, 500));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderWithApp(ui: React.ReactElement, initialPath = '/') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  const router = createMemoryRouter(
    [
      { path: '/', element: ui },
      { path: '/explore', element: <RecommendationsPage /> },
      { path: '/articles/:articleId', element: <div>Article Detail</div> },
      { path: '/issues/:issueId', element: <div>Issue Detail</div> },
      { path: '/u/:username', element: <div>Profile Detail</div> },
    ],
    { initialEntries: [initialPath] },
  );

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('WBS-9.4 Recommendation widgets and T-11 removal', () => {
  it('renders Suggested for you and Who to follow independently even when the home feed fails', async () => {
    stubApi((url) => {
      if (url.includes('/feed')) {
        return jsonResponse({ detail: 'Feed unavailable' }, 500);
      }
      if (url.includes('/recommendations/content')) {
        return jsonResponse({ items: CONTENT_ITEMS, next_cursor: null });
      }
      if (url.includes('/recommendations/users')) {
        return jsonResponse({ items: [AUTHOR_DENIZ, AUTHOR_ECE] });
      }
      return undefined;
    });

    renderWithApp(<HomePage />);

    expect(await screen.findByText('Could not load your home feed')).toBeInTheDocument();

    const suggestedSection = await screen.findByRole('region', { name: 'Suggested for you' });
    expect(within(suggestedSection).getByText('Article')).toBeInTheDocument();
    expect(within(suggestedSection).getByText('Issue')).toBeInTheDocument();
    expect(
      within(suggestedSection).getByRole('link', { name: 'Evaluating retrieval quality' }),
    ).toHaveAttribute('href', '/articles/art-1');
    expect(
      within(suggestedSection).getByRole('link', { name: 'Why does recall drop?' }),
    ).toHaveAttribute('href', '/issues/iss-1');
    expect(within(suggestedSection).getByText('#rag')).toBeInTheDocument();
    expect(within(suggestedSection).getByText('#llm')).toBeInTheDocument();
    expect(within(suggestedSection).getByRole('link', { name: 'See all' })).toHaveAttribute(
      'href',
      '/explore',
    );

    const whoSection = await screen.findByRole('region', { name: 'Who to follow' });
    expect(within(whoSection).getByText('Deniz Aksoy')).toBeInTheDocument();
    expect(within(whoSection).getByText('Ece Kaya')).toBeInTheDocument();
  });

  it('hides empty recommendation widgets while keeping the home feed visible', async () => {
    stubApi((url) => {
      if (url.includes('/feed')) {
        return jsonResponse({ items: [FEED_POST], next_cursor: null });
      }
      if (url.includes('/recommendations/content')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/recommendations/users')) {
        return jsonResponse({ items: [] });
      }
      return undefined;
    });

    renderWithApp(<HomePage />);

    expect(await screen.findByText(FEED_POST.body ?? '')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('suggested-for-you-loading')).not.toBeInTheDocument();
      expect(screen.queryByTestId('who-to-follow-loading')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Suggested for you' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Who to follow' })).not.toBeInTheDocument();
  });

  it('keeps the tour target and Explore link visible before a member has suggestions', async () => {
    stubApi((url) =>
      url.includes('/recommendations/content')
        ? jsonResponse({ items: [], next_cursor: null })
        : undefined,
    );
    renderWithApp(<SuggestedForYouWidget showEmpty />);
    expect(await screen.findByText(/No picks yet/)).toBeVisible();
    const widget = screen.getByRole('region', { name: 'Suggested for you' });
    expect(within(widget).getByRole('link', { name: 'See all' })).toHaveAttribute(
      'href',
      '/explore',
    );
  });

  it('keeps a followed member in Who to follow as Following, and shows an error on failure', async () => {
    let failFollow = true;
    stubApi((url, init) => {
      if (url.includes('/feed')) {
        return jsonResponse({ items: [FEED_POST], next_cursor: null });
      }
      if (url.includes('/recommendations/content')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/recommendations/users')) {
        return jsonResponse({ items: [AUTHOR_DENIZ, AUTHOR_ECE] });
      }
      if (url.endsWith(`/users/${AUTHOR_DENIZ.id}/followers/me`) && init?.method === 'PUT') {
        if (failFollow) {
          return jsonResponse({ detail: 'Server error' }, 500);
        }
        return jsonResponse({
          follower_id: ME.id,
          followee_id: AUTHOR_DENIZ.id,
          followed_by_me: true,
          followee_follower_count: 10,
        });
      }
      return undefined;
    });

    renderWithApp(<HomePage />);

    const followDeniz = await screen.findByRole('button', { name: 'Follow Deniz Aksoy' });
    const whoSection = followDeniz.closest('section')!;
    fireEvent.click(followDeniz);

    expect(await within(whoSection).findByRole('alert')).toHaveTextContent(/Deniz Aksoy/i);
    expect(within(whoSection).getByText('Deniz Aksoy')).toBeInTheDocument();

    failFollow = false;
    fireEvent.click(within(whoSection).getByRole('button', { name: 'Follow Deniz Aksoy' }));

    // As on X, the row stays and turns into Following so a mis-click is easy to undo.
    expect(
      await within(whoSection).findByRole('button', { name: 'Following Deniz Aksoy' }),
    ).toBeInTheDocument();
    expect(within(whoSection).getByText('Deniz Aksoy')).toBeInTheDocument();
    expect(within(whoSection).getByText('Ece Kaya')).toBeInTheDocument();
    expect(within(whoSection).getByRole('link', { name: 'Show more' })).toHaveAttribute(
      'href',
      '/explore',
    );
  });

  it('retries only the failed recommendation widget without refetching feed or the other widget', async () => {
    let contentCalls = 0;
    let usersCalls = 0;
    let feedCalls = 0;

    stubApi((url) => {
      if (url.includes('/feed')) {
        feedCalls += 1;
        return jsonResponse({ items: [FEED_POST], next_cursor: null });
      }
      if (url.includes('/recommendations/content')) {
        contentCalls += 1;
        if (contentCalls === 1) {
          return jsonResponse({ detail: 'Server error' }, 500);
        }
        return jsonResponse({ items: CONTENT_ITEMS, next_cursor: null });
      }
      if (url.includes('/recommendations/users')) {
        usersCalls += 1;
        return jsonResponse({ items: [AUTHOR_DENIZ] });
      }
      return undefined;
    });

    renderWithApp(<HomePage />);

    const errorTitle = await screen.findByText('Could not load suggestions');
    const suggestedSection = errorTitle.closest('section')!;
    expect(await screen.findByText('Deniz Aksoy')).toBeInTheDocument();

    const feedBefore = feedCalls;
    const usersBefore = usersCalls;

    fireEvent.click(within(suggestedSection).getByRole('button', { name: 'Retry' }));

    expect(
      await within(suggestedSection).findByText('Evaluating retrieval quality'),
    ).toBeInTheDocument();
    expect(contentCalls).toBe(2);
    expect(usersCalls).toBe(usersBefore);
    expect(feedCalls).toBe(feedBefore);
  });

  it('loads cursor pages and Who to follow (limit=20) on /explore', async () => {
    const requestedUrls: string[] = [];
    stubApi((url) => {
      requestedUrls.push(url);
      if (url.includes('/recommendations/content')) {
        if (url.includes('cursor=page-2')) {
          return jsonResponse({ items: [CONTENT_ITEMS[1]], next_cursor: null });
        }
        return jsonResponse({ items: [CONTENT_ITEMS[0]], next_cursor: 'page-2' });
      }
      if (url.includes('/recommendations/users')) {
        return jsonResponse({ items: [AUTHOR_DENIZ] });
      }
      return undefined;
    });

    renderWithApp(<RecommendationsPage />, '/explore');

    expect(await screen.findByText('Evaluating retrieval quality')).toBeInTheDocument();
    expect(screen.getByText('Deniz Aksoy')).toBeInTheDocument();
    expect(requestedUrls.some((u) => u.includes('/recommendations/users?limit=20'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Why does recall drop?')).toBeInTheDocument();
  });

  describe('Explore', () => {
    const RAG = { id: 'tag-rag', name: 'rag', slug: 'rag' };
    const LLM = { id: 'tag-llm', name: 'llm', slug: 'llm' };
    const profileWith = (interest_tags: (typeof RAG)[]) => ({
      ...ME,
      bio: null,
      interest_tags,
      follower_count: 0,
      following_count: 0,
      followed_by_me: false,
    });

    function stubExplore(interests: (typeof RAG)[], extra?: FetchHandler) {
      return stubApi((url, init) => {
        const handled = extra?.(url, init);
        if (handled) {
          return handled;
        }
        if (url.includes('/users/by-username/') || url.includes(`/profiles/${ME.username}`)) {
          return jsonResponse(profileWith(interests));
        }
        if (url.includes('/recommendations/content')) {
          return jsonResponse({ items: CONTENT_ITEMS, next_cursor: null });
        }
        if (url.includes('/recommendations/users')) {
          return jsonResponse({ items: [AUTHOR_DENIZ] });
        }
        if (url.endsWith('/tags')) {
          return jsonResponse({ items: [LLM, RAG] });
        }
        if (url.includes('/communities')) {
          const community = {
            description: null,
            status: 'approved',
            member_count: 3,
            my_role: null,
          };
          return jsonResponse({
            items: [
              { ...community, id: 'c1', name: 'Atlas Shelf', joined_by_me: false },
              { ...community, id: 'c2', name: 'Already Mine', joined_by_me: true },
            ],
            next_cursor: null,
          });
        }
        return undefined;
      });
    }

    it('leads with the newest article, its cover and the open issues', async () => {
      stubExplore([RAG]);
      const { container } = renderWithApp(<RecommendationsPage />, '/explore');

      const lead = (
        await screen.findByRole('link', { name: 'Evaluating retrieval quality' })
      ).closest('article')!;
      const cover = lead.querySelector('img[src="https://img.example/chart.png"]')!;
      expect(cover).toHaveAttribute('alt', '');
      const issues = await screen.findByRole('region', { name: 'Open issues you could answer' });
      expect(within(issues).getByRole('link', { name: 'Why does recall drop?' })).toHaveAttribute(
        'href',
        '/issues/iss-1',
      );
      // Placed once: nothing is left for the mixed list.
      expect(screen.queryByRole('region', { name: 'More for you' })).not.toBeInTheDocument();
      expect(await screen.findByText('Atlas Shelf')).toBeInTheDocument();
      expect(screen.queryByText('Already Mine')).not.toBeInTheDocument();

      // A dead image link leaves a text-only article.
      fireEvent.error(cover);
      expect(lead.querySelector('.aic-cover')).toBeNull();
      expect(
        container.querySelector('.aic-new-communities .aic-community-cover'),
      ).toBeInTheDocument();
    });

    it('puts the two newest articles side by side and lists the third below', async () => {
      const article = (id: string, title: string) => ({ ...CONTENT_ITEMS[0], id, title });
      stubExplore([RAG], (url) =>
        url.includes('/recommendations/content')
          ? jsonResponse({
              items: [article('a1', 'First'), article('a2', 'Second'), article('a3', 'Third')],
              next_cursor: null,
            })
          : undefined,
      );
      const { container } = renderWithApp(<RecommendationsPage />, '/explore');

      const more = await screen.findByRole('region', { name: 'More for you' });
      expect(within(more).getAllByRole('link', { name: /First|Second|Third/ })).toHaveLength(1);
      expect(within(more).getByRole('link', { name: 'Third' })).toBeInTheDocument();
      const leads = container.querySelector<HTMLElement>('.aic-explore-leads')!;
      expect(within(leads).getAllByRole('article')).toHaveLength(2);
    });

    it('narrows to one interest and keeps it in the URL', async () => {
      const fetchMock = stubExplore([RAG, LLM], (url) => {
        if (url.includes('/articles?')) {
          return jsonResponse({ items: [CONTENT_ITEMS[0]], next_cursor: null });
        }
        if (url.includes('/issues?')) {
          return jsonResponse({ items: [], next_cursor: null });
        }
        return undefined;
      });
      renderWithApp(<RecommendationsPage />, '/explore?tag=tag-rag');

      const articles = await screen.findByRole('region', { name: 'Articles' });
      expect(await within(articles).findByText('Evaluating retrieval quality')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'All rag articles' })).toHaveAttribute(
        'href',
        '/articles?tag=tag-rag',
      );
      expect(await screen.findByText('No issues on rag yet.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'rag' })).toHaveAttribute('aria-pressed', 'true');
      expect(
        fetchMock.mock.calls.some(([url]) => /\/issues\?.*tag_id=tag-rag/.test(String(url))),
      ).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'For you' }));
      expect((await screen.findAllByText(/New article/))[0]).toBeInTheDocument();
    });

    it('lets a new member pick interests in place, and keeps the picks when saving fails', async () => {
      let fail = true;
      const bodies: unknown[] = [];
      stubExplore([], (url, init) => {
        if (url.endsWith('/users/me') && init?.method === 'PATCH') {
          bodies.push(JSON.parse(String(init.body)));
          return fail
            ? jsonResponse({ detail: 'Server error' }, 500)
            : jsonResponse(profileWith([RAG]));
        }
        return undefined;
      });
      renderWithApp(<RecommendationsPage />, '/explore');

      const picker = await screen.findByRole('region', { name: 'What are you working on?' });
      expect(await screen.findByRole('region', { name: 'New open issues' })).toBeInTheDocument();
      const save = within(picker).getByRole('button', { name: 'Save interests' });
      expect(save).toBeDisabled();
      expect(within(picker).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

      fireEvent.click(await within(picker).findByRole('button', { name: 'rag' }));
      fireEvent.click(save);
      expect(await within(picker).findByRole('alert')).toBeInTheDocument();
      expect(within(picker).getByRole('button', { name: 'rag' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      fail = false;
      fireEvent.click(within(picker).getByRole('button', { name: 'Save interests' }));
      expect(await screen.findByRole('group', { name: 'Interests' })).toBeInTheDocument();
      expect(picker).not.toBeInTheDocument();
      expect(bodies).toEqual([
        { interest_tag_ids: ['tag-rag'] },
        { interest_tag_ids: ['tag-rag'] },
      ]);
    });
  });

  it('renders MainLayout without any notification bell link', async () => {
    stubApi((url) => {
      if (url.includes('/feed')) {
        return jsonResponse({ items: [FEED_POST], next_cursor: null });
      }
      if (url.includes('/recommendations/content')) {
        return jsonResponse({ items: CONTENT_ITEMS, next_cursor: null });
      }
      if (url.includes('/recommendations/users')) {
        return jsonResponse({ items: [AUTHOR_DENIZ] });
      }
      return undefined;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/'] });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(FEED_POST.body ?? '')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /notifications/i })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/notifications"]')).toBeNull();
  });
});
