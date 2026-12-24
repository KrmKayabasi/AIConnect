import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
  type RouteObject,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMENT_MAX_LENGTH } from '@/config/posts';
import { AuthProvider } from '@features/account';
import type { UserResponse } from '@/types/account';
import type { CommentResponse, PostResponse, UserSummary } from '@/types/feed';
import { HomeRoute } from '@/routes/HomeRoute';
import { HomePage } from './pages/HomePage';
import { PostComposerPage } from './pages/PostComposerPage';
import { PostDetailPage } from './pages/PostDetailPage';
import { PostActionPills } from './components/PostActionPills';

const ME: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

const ME_SUMMARY: UserSummary = {
  id: ME.id,
  username: ME.username,
  display_name: ME.display_name,
  avatar_url: ME.avatar_url,
  followed_by_me: false,
};

const MIRA_SUMMARY: UserSummary = {
  id: 'e12d08af-a4c4-438c-a27b-1d034bc8e3fe',
  username: 'mira',
  display_name: 'Mira Chen',
  avatar_url: null,
  followed_by_me: true,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makePost(overrides: Partial<PostResponse> = {}): PostResponse {
  return {
    id: 'p1',
    author: MIRA_SUMMARY,
    body: 'Feed post body',
    media: [],
    created_at: '2026-11-26T12:00:00Z',
    edited_at: null,
    community_id: null,
    community: null,
    ai_assisted: false,
    like_count: 2,
    comment_count: 0,
    liked_by_me: false,
    ...overrides,
  };
}

function makeComment(overrides: Partial<CommentResponse> = {}): CommentResponse {
  return {
    id: 'cm1',
    parent_id: null,
    author: ME_SUMMARY,
    body: 'A thoughtful comment',
    created_at: '2026-11-26T12:10:00Z',
    edited_at: null,
    deleted_at: null,
    reply_count: 0,
    ...overrides,
  };
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;

function stubApi(handler: FetchHandler, { signedIn = true }: { signedIn?: boolean } = {}) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const handled = handler(url, init);
    if (handled) {
      return Promise.resolve(handled);
    }
    if (url.endsWith('/auth/refresh')) {
      return Promise.resolve(
        signedIn
          ? jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME })
          : jsonResponse({ detail: 'No session', code: 'token_invalid' }, 401),
      );
    }
    if (url.endsWith('/users/me')) {
      return Promise.resolve(
        signedIn ? jsonResponse(ME) : jsonResponse({ detail: 'Unauthorized' }, 401),
      );
    }
    if (url.endsWith('/health')) {
      return Promise.resolve(jsonResponse({ status: 'ok' }));
    }
    if (url.includes('/recommendations/content')) {
      return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
    }
    if (url.includes('/recommendations/users')) {
      return Promise.resolve(jsonResponse({ items: [] }));
    }
    if (url.includes('/users/by-username/') || /\/users\/[^/]+\/posts/.test(url)) {
      return Promise.resolve(jsonResponse({ detail: 'Not found' }, 404));
    }
    return Promise.resolve(jsonResponse({ detail: `Unexpected call: ${url}` }, 500));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderRoutes(routes: RouteObject[], initialEntries: string[]) {
  const router = createMemoryRouter(routes, { initialEntries });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

describe('Home feed (wireframe 06, FR-21)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows skeleton cards while loading, then renders the welcome empty state', async () => {
    const feedRequest = deferred<Response>();
    stubApi((url) => (url.includes('/api/v1/feed') ? feedRequest.promise : undefined));

    const { router } = renderRoutes(
      [
        { path: '/', element: <HomePage /> },
        { path: '/posts/new', element: <div>Composer stub</div> },
        { path: '/u/:username', element: <div>Member profile stub</div> },
      ],
      ['/'],
    );

    expect(screen.getByLabelText('Loading home feed')).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      feedRequest.resolve(jsonResponse({ items: [], next_cursor: null }));
    });

    // A new member lands on Latest; their own feed is one click away and says how to fill it.
    expect(await screen.findByText(/your following feed is still empty/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Following' }));

    expect(await screen.findByText('Welcome to AI Connect')).toBeInTheDocument();
    expect(screen.getByText(/follow members/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create your first post' })).toHaveAttribute(
      'href',
      '/posts/new',
    );
    // No debug card or profile-link box on the home feed any more.
    expect(screen.queryByText(/connectivity check/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open profile' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('retries initial load and Load more independently and deduplicates items across pages', async () => {
    let firstPageAttempts = 0;
    let secondPageAttempts = 0;
    const p3 = makePost({ id: 'p3', body: 'Newest post' });
    const p2 = makePost({ id: 'p2', body: 'Middle post' });
    const p1 = makePost({ id: 'p1', body: 'Oldest post' });

    const fetchMock = stubApi((url) => {
      if (!url.includes('/api/v1/feed')) {
        return undefined;
      }
      if (url.includes('cursor=c2')) {
        secondPageAttempts += 1;
        if (secondPageAttempts === 1) {
          return jsonResponse({ detail: 'Temporary error' }, 503);
        }
        // Deliberately repeat p2 to verify client-side deduplication across pages.
        return jsonResponse({ items: [p2, p1], next_cursor: null });
      }
      firstPageAttempts += 1;
      if (firstPageAttempts === 1) {
        return jsonResponse({ detail: 'Unavailable' }, 503);
      }
      return jsonResponse({ items: [p3, p2], next_cursor: 'c2' });
    });

    renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);

    const initialAlert = await screen.findByRole('alert');
    expect(initialAlert).toHaveTextContent('Could not load your home feed');

    fireEvent.click(within(initialAlert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Newest post')).toBeInTheDocument();
    expect(screen.getByText('Middle post')).toBeInTheDocument();

    // Load more fails first — existing posts must remain visible while next-page error offers Retry.
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    const nextAlert = await screen.findByRole('alert');
    expect(nextAlert).toHaveTextContent('More posts did not load.');
    expect(screen.getByText('Newest post')).toBeInTheDocument();
    expect(screen.getByText('Middle post')).toBeInTheDocument();

    const firstPageCallsBeforeNextRetry = firstPageAttempts;
    fireEvent.click(within(nextAlert).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Oldest post')).toBeInTheDocument();
    // Initial page was NOT re-fetched when retrying Load more.
    expect(firstPageAttempts).toBe(firstPageCallsBeforeNextRetry);
    expect(secondPageAttempts).toBe(2);
    // p2 appeared in both responses but renders only once.
    expect(screen.getAllByText('Middle post')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('cursor=c2'))).toBe(true);
  });

  it('places a newly published post at the top of the home feed without a reload', async () => {
    const olderPost = makePost({ id: 'p-old', body: 'Earlier followed post' });
    const feedItems: PostResponse[] = [olderPost];

    stubApi((url, init) => {
      if (url.includes('/api/v1/feed') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [...feedItems], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts') && init?.method === 'POST') {
        const created = makePost({
          id: 'p-new',
          author: ME_SUMMARY,
          body: 'Fresh benchmark result',
          created_at: '2026-11-26T15:00:00Z',
        });
        feedItems.unshift(created);
        return jsonResponse(created, 201);
      }
      if (url.endsWith('/api/v1/posts/p-new')) {
        return jsonResponse(feedItems[0]);
      }
      if (url.includes('/api/v1/posts/p-new/comments')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    const { router } = renderRoutes(
      [
        { path: '/', element: <HomePage /> },
        { path: '/posts/new', element: <PostComposerPage /> },
        { path: '/posts/:postId', element: <PostDetailPage /> },
      ],
      ['/'],
    );

    expect(await screen.findByText('Earlier followed post')).toBeInTheDocument();

    // The inline composer at the top of the feed posts without leaving the page.
    const textarea = screen.getByLabelText('Post text');
    fireEvent.change(textarea, { target: { value: 'Fresh benchmark result' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(await screen.findByText('Posted.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(textarea).toHaveValue('');

    const articles = await screen.findAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveTextContent('Fresh benchmark result');
    expect(articles[1]).toHaveTextContent('Earlier followed post');
  });

  it('lets guests read Latest with community posts, and asks them to log in to like', async () => {
    const post = makePost({
      body: 'Open to everyone',
      community_id: 'c1',
      community: { id: 'c1', name: 'Vision' },
    });
    const fetchMock = stubApi(
      (url) =>
        url.includes('/api/v1/feed/latest')
          ? jsonResponse({ items: [post], next_cursor: null })
          : undefined,
      { signedIn: false },
    );
    const { router } = renderRoutes(
      [
        { path: '/', element: <HomeRoute /> },
        { path: '/login', element: <div>Login stub</div> },
      ],
      ['/'],
    );

    expect(await screen.findByText('Open to everyone')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vision' })).toHaveAttribute('href', '/communities/c1');
    expect(screen.getByRole('link', { name: 'Create account' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Feed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Write a post' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Like, 2 likes' }));
    expect(await screen.findByText('Login stub')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    const calls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(calls.some((url) => /\/api\/v1\/feed(\?|$)/.test(url))).toBe(false);
    expect(calls.some((url) => url.includes('/likes/me'))).toBe(false);
  });

  it('opens Following when it has posts and switches to Latest from the tab', async () => {
    const fetchMock = stubApi((url) => {
      if (url.includes('/api/v1/feed/latest')) {
        return jsonResponse({
          items: [makePost({ id: 'p9', body: 'From a stranger' })],
          next_cursor: null,
        });
      }
      return url.includes('/api/v1/feed')
        ? jsonResponse({ items: [makePost({ body: 'From a friend' })], next_cursor: null })
        : undefined;
    });
    const { router } = renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);

    expect(await screen.findByText('From a friend')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Following' })).toHaveAttribute('aria-current', 'page');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/feed/latest'))).toBe(false);

    fireEvent.click(screen.getByRole('link', { name: 'Latest' }));
    expect(await screen.findByText('From a stranger')).toBeInTheDocument();
    expect(screen.queryByText('From a friend')).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('?tab=latest');
  });

  it('carries a picture pasted on the inline composer to the full one', async () => {
    const fetchMock = stubApi((url) =>
      url.includes('/api/v1/feed')
        ? jsonResponse({ items: [makePost()], next_cursor: null })
        : undefined,
    );
    const { router } = renderRoutes(
      [
        { path: '/', element: <HomePage /> },
        { path: '/posts/new', element: <PostComposerPage /> },
      ],
      ['/'],
    );
    const text = await screen.findByLabelText('Post text');
    fireEvent.change(text, { target: { value: 'Look at this' } });
    fireEvent.paste(text, {
      clipboardData: {
        files: [new File(['x'], 'chart.gif', { type: 'image/gif' })],
        types: ['Files'],
        getData: () => '',
      },
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/posts/new'));
    expect(await screen.findByDisplayValue('Look at this')).toBeInTheDocument();
    // An unsupported type, so the full composer shows that it got the file without an upload.
    expect(await screen.findByText(/chart\.gif/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/media'))).toBe(false);
  });
});

describe('Likes on feed cards and post detail (FR-17)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('updates optimistically, disables repeated clicks while pending, adopts LikeResponse count, and supports unlike', async () => {
    const likeReq = deferred<Response>();
    const post = makePost({ id: 'p1', like_count: 2, liked_by_me: false });

    const fetchMock = stubApi((url, init) => {
      if (url.includes('/api/v1/feed')) {
        return jsonResponse({ items: [post], next_cursor: null });
      }
      if (url.endsWith('/posts/p1/likes/me') && init?.method === 'PUT') {
        return likeReq.promise;
      }
      if (url.endsWith('/posts/p1/likes/me') && init?.method === 'DELETE') {
        return jsonResponse({ post_id: 'p1', liked_by_me: false, like_count: 4 }, 200);
      }
      return undefined;
    });

    renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);

    const likeBtn = await screen.findByRole('button', { name: 'Like, 2 likes' });
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');

    // Double click while pending: the second click is ignored and only one PUT leaves the browser.
    fireEvent.click(likeBtn);
    fireEvent.click(likeBtn);

    expect(likeBtn).toHaveAttribute('aria-busy', 'true');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(likeBtn).toHaveAccessibleName('Like, 3 likes');
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) => String(url).endsWith('/posts/p1/likes/me') && init?.method === 'PUT',
      ),
    ).toHaveLength(1);

    // Server returns authoritative count (5) different from optimistic (3).
    await act(async () => {
      likeReq.resolve(jsonResponse({ post_id: 'p1', liked_by_me: true, like_count: 5 }, 201));
    });

    await waitFor(() => expect(likeBtn).not.toHaveAttribute('aria-busy'));
    expect(likeBtn).toHaveAccessibleName('Like, 5 likes');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');

    // Unlike removes one and adopts LikeResponse.
    fireEvent.click(likeBtn);
    await waitFor(() => expect(likeBtn).toHaveAccessibleName('Like, 4 likes'));
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('rolls back count and state with an alert message when like fails', async () => {
    const failedLike = deferred<Response>();
    const post = makePost({ id: 'p1', like_count: 7, liked_by_me: false });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(post);
      }
      if (url.includes('/api/v1/posts/p1/comments')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/posts/p1/likes/me') && init?.method === 'PUT') {
        return failedLike.promise;
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const likeBtn = await screen.findByRole('button', { name: 'Like, 7 likes' });
    fireEvent.click(likeBtn);

    // Optimistic flip to 8.
    expect(likeBtn).toHaveAccessibleName('Like, 8 likes');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(likeBtn).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      failedLike.reject(new TypeError('Failed to fetch'));
    });

    await waitFor(() => expect(likeBtn).not.toHaveAttribute('aria-busy'));
    expect(likeBtn).toHaveAccessibleName('Like, 7 likes');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't like this post");
  });

  it('rolls back unlike with an alert message when DELETE fails', async () => {
    const failedUnlike = deferred<Response>();
    const post = makePost({ id: 'p1', like_count: 3, liked_by_me: true });

    stubApi((url, init) => {
      if (url.includes('/api/v1/feed')) {
        return jsonResponse({ items: [post], next_cursor: null });
      }
      if (url.endsWith('/posts/p1/likes/me') && init?.method === 'DELETE') {
        return failedUnlike.promise;
      }
      return undefined;
    });

    renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);

    const likeBtn = await screen.findByRole('button', { name: 'Like, 3 likes' });
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(likeBtn);

    expect(likeBtn).toHaveAccessibleName('Like, 2 likes');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(likeBtn).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      failedUnlike.resolve(jsonResponse({ detail: 'Unavailable' }, 503));
    });

    await waitFor(() => expect(likeBtn).not.toHaveAttribute('aria-busy'));
    expect(likeBtn).toHaveAccessibleName('Like, 3 likes');
    expect(likeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't remove your like");
  });
});

describe('Comments on post detail (wireframe 08, FR-18..FR-20)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates, edits (with edited marker), replies, and deletes leaf vs non-leaf comments while updating comment_count', async () => {
    const post = makePost({ id: 'p1', comment_count: 1 });
    const otherComment = makeComment({
      id: 'cm-other',
      author: MIRA_SUMMARY,
      body: 'Mira root comment',
      created_at: '2026-11-26T12:00:00Z',
    });
    const rootComments: CommentResponse[] = [otherComment];
    const mineReplies: CommentResponse[] = [];

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ ...post });
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: rootComments.map((item) =>
            item.id === 'cm-mine' ? { ...item, reply_count: mineReplies.length } : item,
          ),
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { body: string; parent_id?: string };
        post.comment_count += 1;
        if (body.parent_id) {
          const reply = makeComment({
            id: 'cm-reply-1',
            parent_id: body.parent_id,
            author: ME_SUMMARY,
            body: body.body,
            created_at: '2026-11-26T12:25:00Z',
          });
          mineReplies.push(reply);
          return jsonResponse(reply, 201);
        }
        const created = makeComment({
          id: 'cm-mine',
          author: ME_SUMMARY,
          body: body.body,
          created_at: '2026-11-26T12:20:00Z',
        });
        rootComments.unshift(created);
        return jsonResponse(created, 201);
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { body: string };
        const updated = makeComment({
          id: 'cm-mine',
          author: ME_SUMMARY,
          body: body.body,
          edited_at: '2026-11-26T12:22:00Z',
          reply_count: mineReplies.length,
        });
        const idx = rootComments.findIndex((item) => item.id === 'cm-mine');
        if (idx >= 0) {
          rootComments[idx] = updated;
        }
        return jsonResponse(updated);
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        post.comment_count = Math.max(0, post.comment_count - 1);
        const idx = rootComments.findIndex((item) => item.id === 'cm-mine');
        if (idx >= 0) {
          if (mineReplies.length > 0) {
            rootComments[idx] = {
              ...rootComments[idx]!,
              author: null,
              body: null,
              deleted_at: '2026-11-26T12:30:00Z',
              reply_count: mineReplies.length,
            };
          } else {
            rootComments.splice(idx, 1);
          }
        }
        return jsonResponse(null, 204);
      }
      if (url.endsWith('/api/v1/comments/cm-reply-1') && init?.method === 'DELETE') {
        post.comment_count = Math.max(0, post.comment_count - 1);
        mineReplies.length = 0;
        return jsonResponse(null, 204);
      }
      if (url.includes('/api/v1/comments/cm-mine/replies')) {
        return jsonResponse({ items: [...mineReplies], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    // Existing comment by another author has Reply, but NOT Edit or Delete.
    expect(await screen.findByText('Mira root comment')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 1 comment' })).toBeInTheDocument();
    const otherItem = screen.getByText('Mira root comment').closest('li') as HTMLElement;
    expect(
      within(otherItem).getByRole('button', { name: "Reply to Mira Chen's comment" }),
    ).toBeInTheDocument();
    expect(
      within(otherItem).queryByRole('button', { name: 'Edit comment' }),
    ).not.toBeInTheDocument();
    expect(
      within(otherItem).queryByRole('button', { name: 'Delete comment' }),
    ).not.toBeInTheDocument();

    // Blank root comment keeps Comment button disabled.
    const rootInput = screen.getByLabelText('Add a comment');
    const submitBtn = screen.getByRole('button', { name: 'Comment' });
    expect(submitBtn).toBeDisabled();

    // Create a root comment -> appears first (newest first) and increments comment_count to 2.
    fireEvent.change(rootInput, { target: { value: 'My new root comment' } });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    const commentsList = screen.getByRole('list', { name: 'Comments' });
    expect(await within(commentsList).findByText('My new root comment')).toBeInTheDocument();
    expect(rootInput).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Comments, 2 comments' })).toBeInTheDocument();

    const listItems = within(commentsList).getAllByRole('listitem');
    expect(listItems[0]).toHaveTextContent('My new root comment');
    expect(listItems[1]).toHaveTextContent('Mira root comment');

    // Edit own comment -> shows "· edited" marker.
    const mineItem = within(commentsList)
      .getByText('My new root comment')
      .closest('li') as HTMLElement;
    fireEvent.click(within(mineItem).getByRole('button', { name: 'Edit comment' }));
    const editBox = within(mineItem).getByLabelText('Edit comment');
    expect(editBox).toHaveValue('My new root comment');
    const saveBtn = within(mineItem).getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(editBox, { target: { value: 'My edited root comment' } });
    fireEvent.click(saveBtn);

    expect(await within(mineItem).findByText('· edited')).toBeInTheDocument();
    expect(within(mineItem).getByText('My edited root comment')).toBeInTheDocument();

    // Add a reply to my own comment -> expands replies and increments comment_count to 3.
    fireEvent.click(
      within(mineItem).getByRole('button', { name: "Reply to Alperen KARA's comment" }),
    );
    const replyBox = within(mineItem).getByLabelText('Reply to Alperen KARA');
    fireEvent.change(replyBox, { target: { value: 'Nested child reply' } });
    fireEvent.click(within(mineItem).getByRole('button', { name: 'Reply' }));

    const repliesList = await within(mineItem).findByRole('list', { name: 'Replies' });
    expect(await within(repliesList).findByText('Nested child reply')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 3 comments' })).toBeInTheDocument();

    // Delete parent comment WITH a reply: ConfirmModal required, becomes [deleted] without actions, reply stays!
    const mineDeleteBtns = within(mineItem).getAllByRole('button', { name: 'Delete comment' });
    fireEvent.click(mineDeleteBtns[0]!);
    const parentDialog = screen.getByRole('dialog', { name: 'Delete this comment?' });
    expect(parentDialog).toHaveTextContent('[deleted]');

    // Cancel first -> nothing changes.
    fireEvent.click(within(parentDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('My edited root comment')).toBeInTheDocument();

    // Confirm deletion -> becomes [deleted], actions removed from parent, reply remains, count drops to 2.
    fireEvent.click(within(mineItem).getAllByRole('button', { name: 'Delete comment' })[0]!);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    expect(await within(mineItem).findByText('[deleted]')).toBeInTheDocument();
    expect(screen.queryByText('My edited root comment')).not.toBeInTheDocument();
    expect(within(mineItem).getByText('Nested child reply')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 2 comments' })).toBeInTheDocument();

    // Delete the leaf reply -> it disappears completely and count drops to 1.
    const replyItem = within(mineItem).getByText('Nested child reply').closest('li') as HTMLElement;
    fireEvent.click(within(replyItem).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    await waitFor(() =>
      expect(within(mineItem).queryByText('Nested child reply')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Comments, 1 comment' })).toBeInTheDocument();
  });

  it('renders [deleted] placeholders without actions while keeping View N replies oldest-first and deduplicated', async () => {
    const post = makePost({ id: 'p1', comment_count: 3 });
    const placeholder = makeComment({
      id: 'cm-del',
      author: null,
      body: null,
      deleted_at: '2026-11-26T12:05:00Z',
      reply_count: 2,
    });
    const r1 = makeComment({
      id: 'r1',
      parent_id: 'cm-del',
      author: MIRA_SUMMARY,
      body: 'First reply (oldest)',
      created_at: '2026-11-26T12:06:00Z',
    });
    const r2 = makeComment({
      id: 'r2',
      parent_id: 'cm-del',
      author: ME_SUMMARY,
      body: 'Second reply (newer)',
      created_at: '2026-11-26T12:07:00Z',
    });

    stubApi((url) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(post);
      }
      if (url.includes('/api/v1/posts/p1/comments')) {
        return jsonResponse({ items: [placeholder], next_cursor: null });
      }
      if (url.includes('/api/v1/comments/cm-del/replies')) {
        return url.includes('cursor=rc2')
          ? // Repeat r1 across pages to verify deduplication.
            jsonResponse({ items: [r1, r2], next_cursor: null })
          : jsonResponse({ items: [r1], next_cursor: 'rc2' });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const deletedTag = await screen.findByText('[deleted]');
    const item = deletedTag.closest('li') as HTMLElement;

    // Placeholder has NO Reply, Edit, or Delete buttons.
    expect(within(item).queryByRole('button', { name: /reply to/i })).not.toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
    expect(within(item).queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();

    // Replies stay collapsed behind "View 2 replies" until expanded.
    expect(screen.queryByText('First reply (oldest)')).not.toBeInTheDocument();
    const toggle = within(item).getByRole('button', { name: 'View 2 replies' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(await within(item).findByText('First reply (oldest)')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(within(item).getByRole('button', { name: 'Load more replies' }));
    expect(await within(item).findByText('Second reply (newer)')).toBeInTheDocument();

    const repliesList = within(item).getByRole('list', { name: 'Replies' });
    const replyItems = within(repliesList).getAllByRole('listitem');
    expect(replyItems).toHaveLength(2);
    expect(replyItems[0]).toHaveTextContent('First reply (oldest)');
    expect(replyItems[1]).toHaveTextContent('Second reply (newer)');

    // Replies are not indented, so one that is not right under its parent says who it answers.
    expect(replyItems[0]).not.toHaveTextContent('Replying to');
    expect(replyItems[1]).toHaveTextContent('Replying to a deleted comment');
  });

  it('enforces COMMENT_MAX_LENGTH counter, renders comments strictly as plain text, and retains text on failed submit', async () => {
    const xssPayload = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const post = makePost({ id: 'p1', comment_count: 1 });
    const xssComment = makeComment({
      id: 'cm-xss',
      author: MIRA_SUMMARY,
      body: xssPayload,
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(post);
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [xssComment], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        return jsonResponse({ detail: 'Backend unavailable' }, 503);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    // XSS payload renders literally as plain text with zero injected DOM elements.
    expect(await screen.findByText(xssPayload)).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img[src="x"]')).toBeNull();

    // Character counter mirrors COMMENT_MAX_LENGTH in Unicode code points.
    const textarea = screen.getByLabelText('Add a comment');
    const submitBtn = screen.getByRole('button', { name: 'Comment' });

    fireEvent.change(textarea, { target: { value: '🚀'.repeat(COMMENT_MAX_LENGTH) } });
    expect(screen.getByText(/2,000 \/ 2,000/)).toHaveClass('is-near');
    expect(submitBtn).toBeEnabled();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(COMMENT_MAX_LENGTH + 2) } });
    expect(screen.getByText(/2,002 \/ 2,000/)).toHaveClass('is-over');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(submitBtn).toBeDisabled();

    // Failed submit retains typed text and displays an error alert.
    fireEvent.change(textarea, { target: { value: 'Keep my draft on error' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent('Backend unavailable');
    expect(textarea).toHaveValue('Keep my draft on error');
  });

  it('retries comments load and Load more comments independently without duplicates', async () => {
    let page1Attempts = 0;
    let page2Attempts = 0;
    const post = makePost({ id: 'p1', comment_count: 3 });
    const c3 = makeComment({ id: 'c3', body: 'Newest comment' });
    const c2 = makeComment({ id: 'c2', body: 'Middle comment' });
    const c1 = makeComment({ id: 'c1', body: 'Oldest comment' });

    stubApi((url) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(post);
      }
      if (!url.includes('/api/v1/posts/p1/comments')) {
        return undefined;
      }
      if (url.includes('cursor=cm_next')) {
        page2Attempts += 1;
        if (page2Attempts === 1) {
          return jsonResponse({ detail: 'Next page error' }, 503);
        }
        return jsonResponse({ items: [c2, c1], next_cursor: null });
      }
      page1Attempts += 1;
      if (page1Attempts === 1) {
        return jsonResponse({ detail: 'Comments unavailable' }, 503);
      }
      return jsonResponse({ items: [c3, c2], next_cursor: 'cm_next' });
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    // Post is visible even while comments failed independently.
    expect(await screen.findByText('Feed post body')).toBeInTheDocument();
    const initialErr = await screen.findByRole('alert');
    expect(initialErr).toHaveTextContent('Could not load comments');

    fireEvent.click(within(initialErr).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Newest comment')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more comments' }));
    const nextErr = await screen.findByRole('alert');
    expect(nextErr).toHaveTextContent('More comments did not load.');
    expect(screen.getByText('Newest comment')).toBeInTheDocument();

    fireEvent.click(within(nextErr).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Oldest comment')).toBeInTheDocument();
    expect(page1Attempts).toBe(2);
    expect(page2Attempts).toBe(2);
    expect(screen.getAllByText('Middle comment')).toHaveLength(1);
  });

  it('shows empty comment state when there are no comments and supports keyboard-focusable accessible controls', async () => {
    const post = makePost({ id: 'p1', like_count: 1, comment_count: 1 });
    const ownComment = makeComment({
      id: 'cm-own',
      author: ME_SUMMARY,
      body: 'Keyboard check comment',
    });

    stubApi((url) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(post);
      }
      if (url.includes('/api/v1/posts/p1/comments')) {
        return jsonResponse({ items: [ownComment], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const likeBtn = await screen.findByRole('button', { name: 'Like, 1 like' });
    const replyBtn = await screen.findByRole('button', {
      name: "Reply to Alperen KARA's comment",
    });
    const editBtn = screen.getByRole('button', { name: 'Edit comment' });
    const deleteBtn = screen.getByRole('button', { name: 'Delete comment' });

    for (const control of [likeBtn, replyBtn, editBtn, deleteBtn]) {
      expect(control.tagName).toBe('BUTTON');
      expect(control).toHaveAttribute('type', 'button');
      control.focus();
      expect(document.activeElement).toBe(control);
    }

    // Pressing Escape cancels ConfirmModal and returns focus to the Delete button.
    fireEvent.click(deleteBtn);
    expect(screen.getByRole('dialog', { name: 'Delete this comment?' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(deleteBtn);
  });

  it('shows the empty comments prompt when a post has zero comments', async () => {
    stubApi((url) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: 0 }));
      }
      if (url.includes('/api/v1/posts/p1/comments')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('No comments yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comment' })).toBeDisabled();
  });

  it('recovers own-post delete errors on HomePage with Retry and returns focus to menu trigger on Cancel/Escape', async () => {
    let deleteAttempts = 0;
    const myPost = makePost({ id: 'p-own', author: ME_SUMMARY, body: 'My feed post' });

    stubApi((url, init) => {
      if (url.includes('/api/v1/feed')) {
        return jsonResponse({ items: [myPost], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts/p-own') && init?.method === 'DELETE') {
        deleteAttempts += 1;
        return deleteAttempts === 1
          ? jsonResponse({ detail: 'Unavailable' }, 503)
          : jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);

    expect(await screen.findByText('My feed post')).toBeInTheDocument();
    const moreBtn = screen.getByRole('button', { name: 'More actions for this post' });
    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete post' }));

    // Pressing Escape cancels ConfirmModal and returns focus to the persistent menu trigger.
    expect(screen.getByRole('dialog', { name: 'Delete this post?' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(moreBtn);

    // First delete fails -> error alert appears with Retry and post stays in the feed.
    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete post' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete post' }),
    );

    const errAlert = await screen.findByRole('alert');
    expect(errAlert).toHaveTextContent('The post was not deleted. Try again.');
    expect(screen.getByText('My feed post')).toBeInTheDocument();

    // Retry reopens confirmation; confirming succeeds and removes the post.
    fireEvent.click(within(errAlert).getByRole('button', { name: 'Retry' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete post' }),
    );

    await waitFor(() => expect(screen.queryByText('My feed post')).not.toBeInTheDocument());
    expect(screen.getByText('Your post was deleted.')).toHaveAttribute('role', 'status');
    expect(deleteAttempts).toBe(2);
  });

  it('scrolls to #comments only once per navigation and not on subsequent likes or comment mutations', async () => {
    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollSpy,
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'p1', like_count: 1, comment_count: 0 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts/p1/likes/me') && init?.method === 'PUT') {
        return jsonResponse({ post_id: 'p1', liked_by_me: true, like_count: 2 }, 201);
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        return jsonResponse(makeComment({ id: 'cm-new', body: 'Hello' }), 201);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1#comments']);

    const likeBtn = await screen.findByRole('button', { name: 'Like, 1 like' });
    await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1));

    // Liking and commenting patch the post cache (new query.data object) but must not hijack scroll.
    fireEvent.click(likeBtn);
    await waitFor(() => expect(likeBtn).toHaveAccessibleName('Like, 2 likes'));

    fireEvent.change(screen.getByLabelText('Add a comment'), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(await screen.findByText('Hello')).toBeInTheDocument();

    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });

  it('does not leak in-flight like state or errors when switching postId on PostActionPills', async () => {
    const p1Like = deferred<Response>();
    stubApi((url, init) => {
      if (url.endsWith('/posts/p1/likes/me') && init?.method === 'PUT') {
        return p1Like.promise;
      }
      return undefined;
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (ui: ReactNode) => (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(
      wrap(
        <PostActionPills
          postId="p1"
          postUrl="/posts/p1"
          likedByMe={false}
          likeCount={2}
          commentCount={0}
        />,
      ),
    );

    const p1Btn = screen.getByRole('button', { name: 'Like, 2 likes' });
    await waitFor(() => {
      // Signed in once the session check is back; until then a like asks to log in.
      fireEvent.click(p1Btn);
      expect(p1Btn).toHaveAttribute('aria-busy', 'true');
    });
    expect(p1Btn).toHaveAccessibleName('Like, 3 likes');

    // Switch props to p2 while p1's request is still pending.
    rerender(
      wrap(
        <PostActionPills
          postId="p2"
          postUrl="/posts/p2"
          likedByMe={true}
          likeCount={10}
          commentCount={4}
        />,
      ),
    );

    const p2Btn = screen.getByRole('button', { name: 'Like, 10 likes' });
    expect(p2Btn).not.toHaveAttribute('aria-busy');
    expect(p2Btn).toHaveAttribute('aria-pressed', 'true');

    // p1 fails after switching -> must NOT corrupt p2's state or render an error alert on p2.
    await act(async () => {
      p1Like.reject(new TypeError('Failed to fetch'));
    });

    expect(p2Btn).toHaveAccessibleName('Like, 10 likes');
    expect(p2Btn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lets retried server comments replace local root comments in canonical order without stale fields', async () => {
    let listAttempts = 0;
    const cmLocal = makeComment({
      id: 'cm-local',
      author: ME_SUMMARY,
      body: 'Posted while list failed',
      created_at: '2026-11-26T12:15:00Z',
      reply_count: 0,
    });
    const cmNewer = makeComment({
      id: 'cm-newer',
      author: MIRA_SUMMARY,
      body: 'Even newer comment from server',
      created_at: '2026-11-26T12:16:00Z',
      reply_count: 0,
    });
    const cmOlder = makeComment({
      id: 'cm-older',
      author: MIRA_SUMMARY,
      body: 'Older comment from server',
      created_at: '2026-11-26T12:10:00Z',
      reply_count: 0,
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: 1 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        listAttempts += 1;
        if (listAttempts === 1) {
          return jsonResponse({ detail: 'Unavailable' }, 503);
        }
        return jsonResponse({
          items: [cmNewer, { ...cmLocal, reply_count: 3 }, cmOlder],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        return jsonResponse(cmLocal, 201);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const loadErr = await screen.findByRole('alert');
    expect(loadErr).toHaveTextContent('Could not load comments');

    // Create a comment while initial GET failed -> rendered from localRootComments.
    fireEvent.change(screen.getByLabelText('Add a comment'), {
      target: { value: 'Posted while list failed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(await screen.findByText('Posted while list failed')).toBeInTheDocument();

    // Retry GET /comments -> server returns newer comment + updated reply_count on cm-local.
    fireEvent.click(within(loadErr).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Even newer comment from server')).toBeInTheDocument();

    const items = within(screen.getByRole('list', { name: 'Comments' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Even newer comment from server');
    expect(items[1]).toHaveTextContent('Posted while list failed');
    expect(items[1]).toHaveTextContent('View 3 replies');
    expect(items[2]).toHaveTextContent('Older comment from server');
  });

  it('keeps chronological order without duplicates when replying to a collapsed multi-page reply thread', async () => {
    const root = makeComment({
      id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Parent with many replies',
      reply_count: 2,
    });
    const r1 = makeComment({
      id: 'r1',
      parent_id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Reply 1 (oldest)',
      created_at: '2026-11-26T12:11:00Z',
    });
    const r2 = makeComment({
      id: 'r2',
      parent_id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Reply 2 (middle)',
      created_at: '2026-11-26T12:12:00Z',
    });
    const r3 = makeComment({
      id: 'r3',
      parent_id: 'cm-root',
      author: ME_SUMMARY,
      body: 'Reply 3 (brand new)',
      created_at: '2026-11-26T12:15:00Z',
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: 3 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [root], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        return jsonResponse(r3, 201);
      }
      if (url.includes('/api/v1/comments/cm-root/replies')) {
        return url.includes('cursor=rc2')
          ? jsonResponse({ items: [r2, r3], next_cursor: null })
          : jsonResponse({ items: [r1], next_cursor: 'rc2' });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const rootItem = (await screen.findByText('Parent with many replies')).closest(
      'li',
    ) as HTMLElement;
    // Reply directly while replies are still collapsed.
    fireEvent.click(within(rootItem).getByRole('button', { name: "Reply to Mira Chen's comment" }));
    fireEvent.change(within(rootItem).getByLabelText('Reply to Mira Chen'), {
      target: { value: 'Reply 3 (brand new)' },
    });
    fireEvent.click(within(rootItem).getByRole('button', { name: 'Reply' }));

    expect(await within(rootItem).findByText('Reply 1 (oldest)')).toBeInTheDocument();
    expect(within(rootItem).getByText('Reply 3 (brand new)')).toBeInTheDocument();

    fireEvent.click(within(rootItem).getByRole('button', { name: 'Load more replies' }));
    expect(await within(rootItem).findByText('Reply 2 (middle)')).toBeInTheDocument();

    const replyItems = within(within(rootItem).getByRole('list', { name: 'Replies' })).getAllByRole(
      'listitem',
    );
    expect(replyItems).toHaveLength(3);
    expect(replyItems[0]).toHaveTextContent('Reply 1 (oldest)');
    expect(replyItems[1]).toHaveTextContent('Reply 2 (middle)');
    expect(replyItems[2]).toHaveTextContent('Reply 3 (brand new)');
    expect(
      within(rootItem).queryByRole('button', { name: 'Load more replies' }),
    ).not.toBeInTheDocument();
  });

  it('disables Save for whitespace-only edits, restores focus on inline form Cancel, and handles 409 delete conflict', async () => {
    const ownComment = makeComment({
      id: 'cm-own',
      author: ME_SUMMARY,
      body: 'Trimmed text',
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: 1 }));
      }
      if (url.includes('/api/v1/posts/p1/comments')) {
        return jsonResponse({ items: [ownComment], next_cursor: null });
      }
      if (url.endsWith('/api/v1/comments/cm-own') && init?.method === 'DELETE') {
        return jsonResponse({ detail: 'This comment is already deleted.' }, 409);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('Trimmed text')).toBeInTheDocument();

    // Whitespace-only edit keeps Save disabled; Cancel returns focus to Edit button.
    fireEvent.click(screen.getByRole('button', { name: 'Edit comment' }));
    const editBox = screen.getByLabelText('Edit comment');
    fireEvent.change(editBox, { target: { value: '  Trimmed text  ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit comment' })),
    );

    // Inline Reply Cancel returns focus to Reply button.
    const replyBtn = screen.getByRole('button', { name: "Reply to Alperen KARA's comment" });
    fireEvent.click(replyBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(replyBtn);

    // 409 delete conflict shows server message without misleading Retry button.
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );
    const conflictAlert = await screen.findByRole('alert');
    expect(conflictAlert).toHaveTextContent('This comment is already deleted.');
    expect(within(conflictAlert).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('reconciles a stale client leaf into [deleted] when a concurrent reply arrived before delete and syncs post comment_count across caches', async () => {
    // Client initially sees cm-mine with reply_count: 0, but before delete another user replies on server.
    let deletedOnServer = false;
    const concurrentReply = makeComment({
      id: 'cm-concurrent-reply',
      parent_id: 'cm-mine',
      author: MIRA_SUMMARY,
      body: 'Reply added concurrently on server',
      created_at: '2026-11-26T12:15:00Z',
    });

    stubApi((url, init) => {
      if (url.includes('/api/v1/feed') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: [makePost({ id: 'p1', comment_count: 1 })],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        // Authoritative server count stays 1 (cm-mine became [deleted] and concurrentReply is live).
        return jsonResponse(makePost({ id: 'p1', comment_count: 1 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        const item = deletedOnServer
          ? makeComment({
              id: 'cm-mine',
              author: null,
              body: null,
              deleted_at: '2026-11-26T12:20:00Z',
              reply_count: 1,
            })
          : makeComment({
              id: 'cm-mine',
              author: ME_SUMMARY,
              body: 'Looks like a leaf to the client',
              reply_count: 0,
            });
        return jsonResponse({ items: [item], next_cursor: null });
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        deletedOnServer = true;
        return jsonResponse(null, 204);
      }
      if (url.includes('/api/v1/comments/cm-mine/replies')) {
        return jsonResponse({ items: [concurrentReply], next_cursor: null });
      }
      return undefined;
    });

    const { queryClient } = renderRoutes(
      [
        { path: '/', element: <HomePage /> },
        { path: '/posts/:postId', element: <PostDetailPage /> },
      ],
      ['/posts/p1'],
    );

    // Seed the home feed cache with a stale comment_count (e.g. 4) to prove cross-cache sync.
    queryClient.setQueryData(['feed'], {
      pages: [{ items: [makePost({ id: 'p1', comment_count: 4 })], next_cursor: null }],
      pageParams: [null],
    });

    expect(await screen.findByText('Looks like a leaf to the client')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /view .* repl/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    // Server anonymized cm-mine because of the concurrent reply — UI shows [deleted] + View 1 reply.
    expect(await screen.findByText('[deleted]')).toBeInTheDocument();
    expect(screen.queryByText('Looks like a leaf to the client')).not.toBeInTheDocument();

    const viewToggle = screen.getByRole('button', { name: 'View 1 reply' });
    fireEvent.click(viewToggle);
    expect(await screen.findByText('Reply added concurrently on server')).toBeInTheDocument();

    // Authoritative server comment_count (1, NOT naive 1 - 1 = 0) stays in sync on detail & home feed caches.
    expect(screen.getByRole('button', { name: 'Comments, 1 comment' })).toBeInTheDocument();
    const cachedFeed = queryClient.getQueryData<{
      pages: Array<{ items: PostResponse[] }>;
    }>(['feed']);
    expect(cachedFeed?.pages[0]?.items[0]?.comment_count).toBe(1);
  });

  it('removes a stale client parent when the server hard-deletes it after its reply was deleted concurrently, without 404 reply refetches', async () => {
    let deletedOnServer = false;
    const staleReply = makeComment({
      id: 'cm-gone-reply',
      parent_id: 'cm-parent',
      author: MIRA_SUMMARY,
      body: 'Reply deleted elsewhere on server',
    });

    const fetchMock = stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: deletedOnServer ? 0 : 2 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: deletedOnServer
            ? []
            : [
                makeComment({
                  id: 'cm-parent',
                  author: ME_SUMMARY,
                  body: 'Stale parent on client',
                  reply_count: 1,
                }),
              ],
          next_cursor: null,
        });
      }
      if (url.includes('/api/v1/comments/cm-parent/replies')) {
        // After hard-delete, the server would 404 if the client tried to refetch replies.
        return deletedOnServer
          ? jsonResponse({ detail: 'Comment not found.' }, 404)
          : jsonResponse({ items: [staleReply], next_cursor: null });
      }
      if (url.endsWith('/api/v1/comments/cm-parent') && init?.method === 'DELETE') {
        deletedOnServer = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    // Expand stale replies so replies cache is populated and visibleReplyCount === 1.
    expect(await screen.findByText('Stale parent on client')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View 1 reply' }));
    expect(await screen.findByText('Reply deleted elsewhere on server')).toBeInTheDocument();

    const replyFetchesBeforeDelete = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/api/v1/comments/cm-parent/replies'),
    ).length;

    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    // Server hard-deleted cm-parent — no fake [deleted] placeholder remains and empty state returns.
    expect(await screen.findByText('No comments yet')).toBeInTheDocument();
    expect(screen.queryByText('[deleted]')).not.toBeInTheDocument();
    expect(screen.queryByText('Stale parent on client')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 0 comments' })).toBeInTheDocument();

    // No 404 refetch was fired for the hard-deleted comment's replies.
    const replyFetchesAfterDelete = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/api/v1/comments/cm-parent/replies'),
    ).length;
    expect(replyFetchesAfterDelete).toBe(replyFetchesBeforeDelete);
  });

  it('reconciles nested reply deletes for both stale-leaf anonymization and stale-parent hard-delete while syncing parent reply_count', async () => {
    let r1State: 'live' | 'anonymized' = 'live';
    let r2State: 'live' | 'removed' = 'live';
    const rootComment = makeComment({
      id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Root discussion',
      reply_count: 2,
    });
    const r1NestedChild = makeComment({
      id: 'cm-r1-child',
      parent_id: 'cm-r1',
      author: MIRA_SUMMARY,
      body: 'Concurrent nested reply on r1',
    });

    stubApi((url, init) => {
      const replyCount = r2State === 'removed' ? 1 : 2;
      // root (1) + live r1 or its concurrent child (1) + live r2 (1 or 0)
      const liveCommentCount = r2State === 'live' ? 3 : 2;

      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: liveCommentCount }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: [{ ...rootComment, reply_count: replyCount }],
          next_cursor: null,
        });
      }
      if (url.includes('/api/v1/comments/cm-root/replies')) {
        const items: CommentResponse[] = [
          r1State === 'anonymized'
            ? makeComment({
                id: 'cm-r1',
                parent_id: 'cm-root',
                author: null,
                body: null,
                deleted_at: '2026-11-26T12:20:00Z',
                reply_count: 1,
              })
            : makeComment({
                id: 'cm-r1',
                parent_id: 'cm-root',
                author: ME_SUMMARY,
                body: 'Nested stale leaf',
                reply_count: 0,
              }),
        ];
        if (r2State === 'live') {
          items.push(
            makeComment({
              id: 'cm-r2',
              parent_id: 'cm-root',
              author: ME_SUMMARY,
              body: 'Nested stale parent',
              reply_count: 1,
            }),
          );
        }
        return jsonResponse({ items, next_cursor: null });
      }
      if (url.includes('/api/v1/comments/cm-r1/replies')) {
        return jsonResponse({ items: [r1NestedChild], next_cursor: null });
      }
      if (url.endsWith('/api/v1/comments/cm-r1') && init?.method === 'DELETE') {
        r1State = 'anonymized';
        return jsonResponse(null, 204);
      }
      if (url.endsWith('/api/v1/comments/cm-r2') && init?.method === 'DELETE') {
        r2State = 'removed';
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const rootItem = (await screen.findByText('Root discussion')).closest('li') as HTMLElement;
    fireEvent.click(within(rootItem).getByRole('button', { name: 'View 2 replies' }));

    const r1Item = (await within(rootItem).findByText('Nested stale leaf')).closest(
      'li',
    ) as HTMLElement;
    const r2Item = within(rootItem).getByText('Nested stale parent').closest('li') as HTMLElement;

    // 1) Delete cm-r1 (looks like leaf to client, anonymized on server): stays open as [deleted] with View 1 reply.
    fireEvent.click(within(r1Item).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    expect(await within(r1Item).findByText('[deleted]')).toBeInTheDocument();
    expect(within(r1Item).getByRole('button', { name: 'View 1 reply' })).toBeInTheDocument();
    // Parent stays expanded with 2 child entries.
    expect(within(rootItem).getByRole('button', { name: 'Hide replies' })).toBeInTheDocument();

    // 2) Delete cm-r2 (looks like parent to client, hard-deleted on server): removed and parent reply_count syncs to 1.
    fireEvent.click(within(r2Item).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    await waitFor(() =>
      expect(within(rootItem).queryByText('Nested stale parent')).not.toBeInTheDocument(),
    );

    // Collapsing parent reveals the server-synced reply_count ("View 1 reply", not stale "View 2 replies").
    fireEvent.click(within(rootItem).getByRole('button', { name: 'Hide replies' }));
    expect(within(rootItem).getByRole('button', { name: 'View 1 reply' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 2 comments' })).toBeInTheDocument();
  });

  it('does not re-send DELETE when post-delete thread refresh fails and reconciles cleanly via Refresh', async () => {
    let deletedOnServer = false;
    let listFails = false;
    let postFails = false;
    let deleteCalls = 0;

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        if (postFails) {
          return jsonResponse({ detail: 'Post service unavailable' }, 503);
        }
        return jsonResponse(makePost({ id: 'p1', comment_count: deletedOnServer ? 5 : 2 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        if (listFails) {
          return jsonResponse({ detail: 'Comments unavailable' }, 503);
        }
        return jsonResponse({
          items: deletedOnServer
            ? []
            : [
                makeComment({
                  id: 'cm-mine',
                  author: ME_SUMMARY,
                  body: 'Delete then fail refresh',
                  reply_count: 0,
                }),
              ],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        deleteCalls += 1;
        deletedOnServer = true;
        listFails = true;
        postFails = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('Delete then fail refresh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 2 comments' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    const refreshAlert = await screen.findByRole('alert');
    expect(refreshAlert).toHaveTextContent(
      'Comment deleted, but the thread could not be refreshed.',
    );
    // Actions are hidden while refresh is pending so the user cannot re-delete or edit.
    expect(screen.queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
    // Fallback post count decremented once (2 -> 1) when GET /posts/p1 failed.
    expect(screen.getByRole('button', { name: 'Comments, 1 comment' })).toBeInTheDocument();

    // Retry Refresh while list STILL fails -> fallback count must NOT double-decrement (stays 1).
    fireEvent.click(within(refreshAlert).getByRole('button', { name: 'Refresh' }));
    await waitFor(() =>
      expect(within(refreshAlert).getByRole('button', { name: 'Refresh' })).toBeEnabled(),
    );
    expect(screen.getByRole('button', { name: 'Comments, 1 comment' })).toBeInTheDocument();
    expect(deleteCalls).toBe(1);

    // Recover backend -> clicking Refresh reconciles both thread and authoritative comment_count (5).
    listFails = false;
    postFails = false;
    fireEvent.click(within(refreshAlert).getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('No comments yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 5 comments' })).toBeInTheDocument();
    expect(deleteCalls).toBe(1);
  });

  it('shows View 1 reply and fetches fresh replies when a comment with a previously emptied replies cache is anonymized by a concurrent reply', async () => {
    let r1Deleted = false;
    let r2Arrived = false;
    let parentDeleted = false;

    const r1 = makeComment({
      id: 'cm-r1',
      parent_id: 'cm-parent',
      author: ME_SUMMARY,
      body: 'Initial reply to delete',
      created_at: '2026-11-26T12:05:00Z',
    });
    const r2 = makeComment({
      id: 'cm-r2',
      parent_id: 'cm-parent',
      author: MIRA_SUMMARY,
      body: 'Concurrent reply after r1 deleted',
      created_at: '2026-11-26T12:10:00Z',
    });

    stubApi((url, init) => {
      const liveReplies = [...(r1Deleted ? [] : [r1]), ...(r2Arrived ? [r2] : [])];
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          makePost({ id: 'p1', comment_count: (parentDeleted ? 0 : 1) + liveReplies.length }),
        );
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        const parent = parentDeleted
          ? makeComment({
              id: 'cm-parent',
              author: null,
              body: null,
              deleted_at: '2026-11-26T12:15:00Z',
              reply_count: liveReplies.length,
            })
          : makeComment({
              id: 'cm-parent',
              author: ME_SUMMARY,
              body: 'Parent whose cache empties',
              reply_count: liveReplies.length,
            });
        return jsonResponse({ items: [parent], next_cursor: null });
      }
      if (url.includes('/api/v1/comments/cm-parent/replies')) {
        return jsonResponse({ items: liveReplies, next_cursor: null });
      }
      if (url.endsWith('/api/v1/comments/cm-r1') && init?.method === 'DELETE') {
        r1Deleted = true;
        return jsonResponse(null, 204);
      }
      if (url.endsWith('/api/v1/comments/cm-parent') && init?.method === 'DELETE') {
        // Concurrent reply r2 arrived on server before this delete.
        r2Arrived = true;
        parentDeleted = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const parentItem = (await screen.findByText('Parent whose cache empties')).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(parentItem).getByRole('button', { name: 'View 1 reply' }));
    const r1Item = (await within(parentItem).findByText('Initial reply to delete')).closest(
      'li',
    ) as HTMLElement;

    // Delete r1 so feedKeys.replies('cm-parent') caches [] and collapses repliesOpen.
    fireEvent.click(within(r1Item).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );
    await waitFor(() =>
      expect(
        within(parentItem).queryByRole('button', { name: /view .* repl|hide replies/i }),
      ).not.toBeInTheDocument(),
    );

    // Delete cm-parent while concurrent reply r2 exists on server -> must render [deleted] + View 1 reply.
    fireEvent.click(within(parentItem).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    expect(await within(parentItem).findByText('[deleted]')).toBeInTheDocument();
    const viewBtn = within(parentItem).getByRole('button', { name: 'View 1 reply' });
    fireEvent.click(viewBtn);
    expect(
      await within(parentItem).findByText('Concurrent reply after r1 deleted'),
    ).toBeInTheDocument();
  });

  it('preserves PostDetailPage 404 state when the post itself is deleted before post-delete comment sync runs', async () => {
    let postDeleted = false;

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return postDeleted
          ? jsonResponse({ detail: 'Post not found.' }, 404)
          : jsonResponse(makePost({ id: 'p1', comment_count: 2 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return postDeleted
          ? jsonResponse({ detail: 'Post not found.' }, 404)
          : jsonResponse({
              items: [
                makeComment({
                  id: 'cm-mine',
                  author: ME_SUMMARY,
                  body: 'Comment on soon-deleted post',
                }),
              ],
              next_cursor: null,
            });
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        postDeleted = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('Comment on soon-deleted post')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    expect(await screen.findByText("This post isn't available")).toBeInTheDocument();
  });

  it('does not falsely decrement an already-synced server post count if GET /posts/:id fails on Refresh retry', async () => {
    let deletedOnServer = false;
    let listFails = false;
    let postFails = false;

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        if (postFails) {
          return jsonResponse({ detail: 'Post service unavailable' }, 503);
        }
        return jsonResponse(makePost({ id: 'p1', comment_count: deletedOnServer ? 5 : 2 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        if (listFails) {
          return jsonResponse({ detail: 'Comments unavailable' }, 503);
        }
        return jsonResponse({
          items: deletedOnServer
            ? []
            : [makeComment({ id: 'cm-mine', author: ME_SUMMARY, body: 'Count sync test' })],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        deletedOnServer = true;
        listFails = true;
        postFails = false;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('Count sync test')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    // First sync succeeded for GET /posts/p1 (count -> 5) while comments list failed.
    const refreshAlert = await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Comments, 5 comments' })).toBeInTheDocument();

    // On Refresh retry, comments recover while GET /posts/p1 transiently fails -> count must stay 5 (not 4!).
    listFails = false;
    postFails = true;
    fireEvent.click(within(refreshAlert).getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('No comments yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 5 comments' })).toBeInTheDocument();
  });

  it('reconciles a locally created root comment pending delete sync when CommentSection Retry recovers', async () => {
    let commentsFail = true;
    let postFails = false;
    let deletedOnServer = false;
    let createdOnServer = false;

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        if (postFails) {
          return jsonResponse({ detail: 'Post unavailable' }, 503);
        }
        return jsonResponse(
          makePost({ id: 'p1', comment_count: createdOnServer && !deletedOnServer ? 1 : 0 }),
        );
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        if (commentsFail) {
          return jsonResponse({ detail: 'Comments unavailable' }, 503);
        }
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        createdOnServer = true;
        return jsonResponse(
          makeComment({
            id: 'cm-local',
            author: ME_SUMMARY,
            body: 'Created during comments outage',
          }),
          201,
        );
      }
      if (url.endsWith('/api/v1/comments/cm-local') && init?.method === 'DELETE') {
        deletedOnServer = true;
        postFails = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    // Initial GET /comments fails.
    expect(await screen.findByText('Could not load comments')).toBeInTheDocument();

    // User creates a root comment (stored in localRootComments) and then deletes it while GET /comments still fails.
    fireEvent.change(screen.getByLabelText('Add a comment'), {
      target: { value: 'Created during comments outage' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    expect(await screen.findByText('Created during comments outage')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );
    expect(
      await screen.findByText('Comment deleted, but the thread could not be refreshed.'),
    ).toBeInTheDocument();

    // Backend recovers and user clicks CommentSection's top-level Retry (not CommentItem's Refresh).
    commentsFail = false;
    postFails = false;
    const sectionAlert = screen.getByText('Could not load comments').closest('[role="alert"]')!;
    fireEvent.click(within(sectionAlert as HTMLElement).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No comments yet')).toBeInTheDocument();
    expect(screen.queryByText('Created during comments outage')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 0 comments' })).toBeInTheDocument();
  });

  it('enters Refresh recovery mode without decrementing post count when a 409 delete conflict fails to refresh', async () => {
    let listFails = false;
    let postFails = false;
    let deleteCalls = 0;
    let serverAnonymized = false;

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        if (postFails) {
          return jsonResponse({ detail: 'Unavailable' }, 503);
        }
        return jsonResponse(makePost({ id: 'p1', comment_count: 3 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        if (listFails) {
          return jsonResponse({ detail: 'Unavailable' }, 503);
        }
        return jsonResponse({
          items: [
            serverAnonymized
              ? makeComment({
                  id: 'cm-mine',
                  author: null,
                  body: null,
                  deleted_at: '2026-11-26T12:15:00Z',
                  reply_count: 1,
                })
              : makeComment({
                  id: 'cm-mine',
                  author: ME_SUMMARY,
                  body: 'Already deleted elsewhere',
                }),
          ],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/comments/cm-mine') && init?.method === 'DELETE') {
        deleteCalls += 1;
        listFails = true;
        postFails = true;
        serverAnonymized = true;
        return jsonResponse({ detail: 'This comment is already deleted.' }, 409);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    expect(await screen.findByText('Already deleted elsewhere')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This comment is already deleted.');
    expect(within(alert).getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete comment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit comment' })).not.toBeInTheDocument();
    // 409 must NOT decrement post count on fallback.
    expect(screen.getByRole('button', { name: 'Comments, 3 comments' })).toBeInTheDocument();

    // Recover and click Refresh -> reconciles to [deleted] + View 1 reply without re-sending DELETE.
    listFails = false;
    postFails = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('[deleted]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View 1 reply' })).toBeInTheDocument();
    expect(deleteCalls).toBe(1);
  });

  it('reconciles depth-2 reply deletion, syncs its depth-1 parent reply_count, and collapses emptied replies', async () => {
    let r1aDeleted = false;
    const rootComment = makeComment({
      id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Depth 0 root',
      reply_count: 1,
    });
    const r1 = makeComment({
      id: 'cm-r1',
      parent_id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Depth 1 reply',
      reply_count: 1,
    });
    const r1a = makeComment({
      id: 'cm-r1a',
      parent_id: 'cm-r1',
      author: ME_SUMMARY,
      body: 'Depth 2 leaf reply',
      reply_count: 0,
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: r1aDeleted ? 2 : 3 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [rootComment], next_cursor: null });
      }
      if (url.includes('/api/v1/comments/cm-root/replies')) {
        return jsonResponse({
          items: [{ ...r1, reply_count: r1aDeleted ? 0 : 1 }],
          next_cursor: null,
        });
      }
      if (url.includes('/api/v1/comments/cm-r1/replies')) {
        return jsonResponse({
          items: r1aDeleted ? [] : [r1a],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/comments/cm-r1a') && init?.method === 'DELETE') {
        r1aDeleted = true;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const rootItem = (await screen.findByText('Depth 0 root')).closest('li') as HTMLElement;
    fireEvent.click(within(rootItem).getByRole('button', { name: 'View 1 reply' }));

    const r1Item = (await within(rootItem).findByText('Depth 1 reply')).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(r1Item).getByRole('button', { name: 'View 1 reply' }));

    const r1aItem = (await within(r1Item).findByText('Depth 2 leaf reply')).closest(
      'li',
    ) as HTMLElement;
    fireEvent.click(within(r1aItem).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    await waitFor(() =>
      expect(within(r1Item).queryByText('Depth 2 leaf reply')).not.toBeInTheDocument(),
    );
    expect(
      within(r1Item).queryByRole('button', { name: /view .* repl|hide replies/i }),
    ).not.toBeInTheDocument();
    expect(within(rootItem).getByText('Depth 1 reply')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comments, 2 comments' })).toBeInTheDocument();
  });

  it('removes a local reply created while hasNextPage is true when deleted and syncs parent reply_count cleanly', async () => {
    let r3Exists = false;
    const rootComment = makeComment({
      id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Multi-page parent',
      reply_count: 2,
    });
    const r1 = makeComment({
      id: 'cm-r1',
      parent_id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Page 1 reply',
      created_at: '2026-11-26T12:01:00Z',
    });
    const r2 = makeComment({
      id: 'cm-r2',
      parent_id: 'cm-root',
      author: MIRA_SUMMARY,
      body: 'Page 2 reply',
      created_at: '2026-11-26T12:02:00Z',
    });
    const r3 = makeComment({
      id: 'cm-r3',
      parent_id: 'cm-root',
      author: ME_SUMMARY,
      body: 'Local reply behind unloaded page 2',
      created_at: '2026-11-26T12:03:00Z',
    });

    stubApi((url, init) => {
      if (url.endsWith('/api/v1/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'p1', comment_count: r3Exists ? 4 : 3 }));
      }
      if (url.includes('/api/v1/posts/p1/comments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          items: [{ ...rootComment, reply_count: r3Exists ? 3 : 2 }],
          next_cursor: null,
        });
      }
      if (url.endsWith('/api/v1/posts/p1/comments') && init?.method === 'POST') {
        r3Exists = true;
        return jsonResponse(r3, 201);
      }
      if (url.includes('/api/v1/comments/cm-root/replies')) {
        return url.includes('cursor=rc2')
          ? jsonResponse({ items: r3Exists ? [r2, r3] : [r2], next_cursor: null })
          : jsonResponse({ items: [r1], next_cursor: 'rc2' });
      }
      if (url.endsWith('/api/v1/comments/cm-r3') && init?.method === 'DELETE') {
        r3Exists = false;
        return jsonResponse(null, 204);
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p1']);

    const rootItem = (await screen.findByText('Multi-page parent')).closest('li') as HTMLElement;
    fireEvent.click(within(rootItem).getByRole('button', { name: 'View 2 replies' }));
    expect(await within(rootItem).findByText('Page 1 reply')).toBeInTheDocument();

    // Create reply r3 while page 2 is still unloaded -> stored in localReplies.
    fireEvent.click(
      within(rootItem).getAllByRole('button', { name: "Reply to Mira Chen's comment" })[0]!,
    );
    fireEvent.change(within(rootItem).getByLabelText('Reply to Mira Chen'), {
      target: { value: 'Local reply behind unloaded page 2' },
    });
    fireEvent.click(within(rootItem).getByRole('button', { name: 'Reply' }));

    expect(await screen.findByRole('button', { name: 'Comments, 4 comments' })).toBeInTheDocument();
    const r3Item = (
      await within(rootItem).findByText('Local reply behind unloaded page 2', { selector: 'p' })
    ).closest('li') as HTMLElement;

    // Delete r3 while page 2 is still unloaded.
    fireEvent.click(within(r3Item).getByRole('button', { name: 'Delete comment' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete comment' }),
    );

    await waitFor(() =>
      expect(
        within(rootItem).queryByText('Local reply behind unloaded page 2'),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Comments, 3 comments' })).toBeInTheDocument();

    // Load page 2 -> only r1 and r2 exist, with parent reply_count back at 2.
    fireEvent.click(within(rootItem).getByRole('button', { name: 'Load more replies' }));
    expect(await within(rootItem).findByText('Page 2 reply')).toBeInTheDocument();
    fireEvent.click(within(rootItem).getByRole('button', { name: 'Hide replies' }));
    expect(within(rootItem).getByRole('button', { name: 'View 2 replies' })).toBeInTheDocument();
  });
});
