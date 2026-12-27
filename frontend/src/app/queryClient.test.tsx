import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@features/account';
import { HomePage, PostDetailPage } from '@features/feed';
import { ApiError } from '@shared/api/client';
import type { UserResponse } from '@/types/account';
import { AppProviders } from './providers';
import { createAppQueryClient, shouldRetryQuery } from './queryClient';

const ME: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithAppQueryClient(routes: RouteObject[], initialEntries: string[]) {
  const router = createMemoryRouter(routes, { initialEntries });
  const queryClient = createAppQueryClient();
  // Keep the real production `retry: shouldRetryQuery` policy while removing backoff delay in tests.
  queryClient.setDefaultOptions({
    queries: {
      ...queryClient.getDefaultOptions().queries,
      retryDelay: 0,
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

describe('App QueryClient default retry policy (shouldRetryQuery)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it.each([400, 401, 403, 404, 409, 422, 429])(
    'does not retry non-transient HTTP %i ApiError',
    (status) => {
      const error = new ApiError(status, `HTTP_${status}`, 'Client error');
      expect(shouldRetryQuery(0, error)).toBe(false);
      expect(shouldRetryQuery(1, error)).toBe(false);
    },
  );

  it('does not retry aborted requests', () => {
    const abortError = new DOMException('Aborted', 'AbortError');
    expect(shouldRetryQuery(0, abortError)).toBe(false);

    const genericAbort = new Error('Aborted');
    genericAbort.name = 'AbortError';
    expect(shouldRetryQuery(0, genericAbort)).toBe(false);
  });

  it.each([0, 408, 500, 502, 503, 504])(
    'retries transient HTTP %i ApiError exactly once',
    (status) => {
      const error = new ApiError(status, `HTTP_${status}`, 'Transient error');
      expect(shouldRetryQuery(0, error)).toBe(true);
      expect(shouldRetryQuery(1, error)).toBe(false);
      expect(shouldRetryQuery(2, error)).toBe(false);
    },
  );

  it('retries unexpected non-ApiError failures exactly once', () => {
    expect(shouldRetryQuery(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryQuery(1, new TypeError('Failed to fetch'))).toBe(false);
  });

  it('stops immediately on 404 for usePost without retrying', async () => {
    let postAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(ME));
        }
        if (url.endsWith('/api/v1/posts/missing-post')) {
          postAttempts += 1;
          return Promise.resolve(jsonResponse({ detail: 'Not found', code: 'not_found' }, 404));
        }
        return Promise.resolve(jsonResponse({ detail: `Unexpected: ${url}` }, 500));
      }),
    );

    renderWithAppQueryClient(
      [{ path: '/posts/:postId', element: <PostDetailPage /> }],
      ['/posts/missing-post'],
    );

    expect(await screen.findByText("This post isn't available")).toBeInTheDocument();
    expect(postAttempts).toBe(1);
  });

  it('stops immediately on 403 for useHomeFeed without retrying', async () => {
    let feedAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(ME));
        }
        if (url.includes('/api/v1/feed')) {
          feedAttempts += 1;
          return Promise.resolve(jsonResponse({ detail: 'Forbidden', code: 'forbidden' }, 403));
        }
        return Promise.resolve(jsonResponse({ detail: `Unexpected: ${url}` }, 500));
      }),
    );

    renderWithAppQueryClient([{ path: '/', element: <HomePage /> }], ['/']);

    expect(await screen.findByText('Could not load your home feed')).toBeInTheDocument();
    expect(feedAttempts).toBe(1);
  });

  it('retries 503 once on useHomeFeed and recovers when the retry succeeds', async () => {
    let feedAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(ME));
        }
        if (url.includes('/api/v1/feed')) {
          feedAttempts += 1;
          if (feedAttempts === 1) {
            return Promise.resolve(jsonResponse({ detail: 'Temporary outage' }, 503));
          }
          return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
        }
        return Promise.resolve(jsonResponse({ detail: `Unexpected: ${url}` }, 500));
      }),
    );

    renderWithAppQueryClient([{ path: '/', element: <HomePage /> }], ['/?tab=following']);

    expect(await screen.findByText('Welcome to AI Connect')).toBeInTheDocument();
    expect(feedAttempts).toBe(2);
  });

  it('retries 503 once on useHomeFeed and stops after the second failure', async () => {
    let feedAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(ME));
        }
        if (url.includes('/api/v1/feed')) {
          feedAttempts += 1;
          return Promise.resolve(jsonResponse({ detail: 'Persistent outage' }, 503));
        }
        return Promise.resolve(jsonResponse({ detail: `Unexpected: ${url}` }, 500));
      }),
    );

    renderWithAppQueryClient([{ path: '/', element: <HomePage /> }], ['/']);

    expect(await screen.findByText('Could not load your home feed')).toBeInTheDocument();
    await waitFor(() => expect(feedAttempts).toBe(2));
  });

  it('wires shouldRetryQuery into AppProviders QueryClient defaults', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse({ detail: 'Unauthorized' }, 401))),
    );

    let capturedRetry: unknown;
    let capturedStaleTime: unknown;
    let capturedRefetchOnFocus: unknown;

    function Inspector() {
      const client = useQueryClient();
      const defaults = client.getDefaultOptions().queries;
      capturedRetry = defaults?.retry;
      capturedStaleTime = defaults?.staleTime;
      capturedRefetchOnFocus = defaults?.refetchOnWindowFocus;
      return <span>inspected</span>;
    }

    render(
      <AppProviders>
        <Inspector />
      </AppProviders>,
    );

    expect(screen.getByText('inspected')).toBeInTheDocument();
    expect(capturedRetry).toBe(shouldRetryQuery);
    expect(capturedStaleTime).toBe(30_000);
    expect(capturedRefetchOnFocus).toBe(false);
  });

  it('stops immediately on 404 for useCommentReplies without retrying', async () => {
    let replyAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({ access_token: 'jwt', token_type: 'bearer', expires_in: 900, user: ME }),
          );
        }
        if (url.endsWith('/users/me')) {
          return Promise.resolve(jsonResponse(ME));
        }
        if (url.endsWith('/api/v1/posts/p1')) {
          return Promise.resolve(
            jsonResponse({
              id: 'p1',
              author: {
                id: ME.id,
                username: ME.username,
                display_name: ME.display_name,
                avatar_url: null,
                followed_by_me: false,
              },
              body: 'Post body',
              media: [],
              created_at: '2026-11-26T12:00:00Z',
              edited_at: null,
              community_id: null,
              ai_assisted: false,
              like_count: 0,
              comment_count: 1,
              liked_by_me: false,
            }),
          );
        }
        if (url.includes('/api/v1/posts/p1/comments')) {
          return Promise.resolve(
            jsonResponse({
              items: [
                {
                  id: 'cm-gone',
                  parent_id: null,
                  author: {
                    id: ME.id,
                    username: ME.username,
                    display_name: ME.display_name,
                    avatar_url: null,
                    followed_by_me: false,
                  },
                  body: 'Comment deleted elsewhere',
                  created_at: '2026-11-26T12:01:00Z',
                  edited_at: null,
                  deleted_at: null,
                  reply_count: 1,
                },
              ],
              next_cursor: null,
            }),
          );
        }
        if (url.includes('/api/v1/comments/cm-gone/replies')) {
          replyAttempts += 1;
          return Promise.resolve(jsonResponse({ detail: 'Comment not found.' }, 404));
        }
        if (url.includes('/users/by-username/')) {
          return Promise.resolve(jsonResponse({ detail: 'Not found' }, 404));
        }
        if (url.includes('/posts?')) {
          return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
        }
        return Promise.resolve(jsonResponse({ detail: `Unexpected: ${url}` }, 500));
      }),
    );

    renderWithAppQueryClient(
      [{ path: '/posts/:postId', element: <PostDetailPage /> }],
      ['/posts/p1'],
    );

    fireEvent.click(await screen.findByRole('button', { name: 'View 1 reply' }));
    expect(await screen.findByText('Could not load replies.')).toBeInTheDocument();
    expect(replyAttempts).toBe(1);
  });
});
