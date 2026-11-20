import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@features/account';
import type { PublicProfileResponse, UserResponse } from '@/types/account';
import type { MediaResponse, PostResponse } from '@/types/feed';
import * as feedApi from './api/feedApi';

// Uploads and publishing are controlled per test; every other API call goes through `fetch`.
vi.mock('./api/feedApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api/feedApi')>();
  return {
    ...actual,
    uploadMedia: vi.fn(actual.uploadMedia),
    createPost: vi.fn(actual.createPost),
    deleteMedia: vi.fn(actual.deleteMedia),
  };
});
const uploadMedia = vi.mocked(feedApi.uploadMedia);
const createPost = vi.mocked(feedApi.createPost);
const deleteMedia = vi.mocked(feedApi.deleteMedia);
import { ProfileCard } from './components/ProfileCard';
import { PostComposerPage } from './pages/PostComposerPage';
import { PostEditPage } from './pages/PostEditPage';

const ME: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

const MIRA: PublicProfileResponse = {
  id: 'e12d08af-a4c4-438c-a27b-1d034bc8e3fe',
  username: 'mira',
  display_name: 'Mira Chen',
  bio: 'Retrieval and evaluation for LLM apps.',
  avatar_url: null,
  interest_tags: [],
  follower_count: 1208,
  following_count: 64,
  followed_by_me: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFile(name: string, type: string, size = 2048): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function makePost(overrides: Partial<PostResponse> = {}): PostResponse {
  return {
    id: 'p1',
    author: { ...ME, followed_by_me: false },
    body: 'Original text',
    media: [],
    created_at: '2026-11-19T11:32:00Z',
    edited_at: null,
    community_id: null,
    ai_assisted: false,
    like_count: 0,
    comment_count: 0,
    liked_by_me: false,
    ...overrides,
  };
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;

/** Signed-in session plus per-test API handlers. */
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
    return Promise.resolve(jsonResponse({ detail: 'Unexpected call' }, 500));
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
  return router;
}

const composerRoutes: RouteObject[] = [
  { path: '/posts/new', element: <PostComposerPage /> },
  { path: '/posts/:postId', element: <div>Post detail stub</div> },
  { path: '/', element: <div>Home stub</div> },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function media(id: string, kind: MediaResponse['kind'] = 'image'): MediaResponse {
  return { id, kind, content_type: 'image/png', size_bytes: 2048, url: `https://cdn.test/${id}` };
}

describe('Post composer (07)', () => {
  beforeEach(() => {
    stubApi(() => undefined);
    uploadMedia.mockReset();
    createPost.mockReset();
    deleteMedia.mockReset().mockResolvedValue(undefined);
  });

  it('refuses mixed image + video, a fifth image and an oversized file before anything uploads', async () => {
    uploadMedia.mockImplementation(() => new Promise<MediaResponse>(() => undefined));

    renderRoutes(composerRoutes, ['/posts/new']);
    fireEvent.click(await screen.findByRole('tab', { name: /images/i }));
    const input = screen.getByLabelText('Add image');

    fireEvent.change(input, {
      target: {
        files: [
          makeFile('a.png', 'image/png'),
          makeFile('demo.mp4', 'video/mp4'),
          makeFile('raw-scan.png', 'image/png', 14.2 * 1024 * 1024),
          makeFile('b.png', 'image/png'),
          makeFile('c.png', 'image/png'),
          makeFile('d.png', 'image/png'),
          makeFile('e.png', 'image/png'),
        ],
      },
    });

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('3 files were not added')).toBeInTheDocument();
    expect(within(alert).getByText(/not both/)).toBeInTheDocument();
    expect(within(alert).getByText(/14\.2 MB\. Images can be up to 10 MB\./)).toBeInTheDocument();
    expect(within(alert).getByText(/up to 4 images/)).toBeInTheDocument();

    // Only the four valid images were sent; the video and the oversized file never left the browser.
    expect(uploadMedia).toHaveBeenCalledTimes(4);
    expect(uploadMedia.mock.calls.map(([file]) => file.name)).toEqual([
      'a.png',
      'b.png',
      'c.png',
      'd.png',
    ]);
    expect(screen.getByRole('tab', { name: /video/i })).toBeDisabled();
  });

  it('keeps Post disabled while an upload runs and publishes once on a double click', async () => {
    const upload = deferred<MediaResponse>();
    uploadMedia.mockImplementation((_file, options) => {
      options?.onProgress?.({ loaded: 64, total: 100, percent: 64 });
      return upload.promise;
    });
    const publish = deferred<PostResponse>();
    createPost.mockReturnValue(publish.promise);

    const router = renderRoutes(composerRoutes, ['/posts/new']);
    const postButton = await screen.findByRole('button', { name: 'Post' });
    expect(postButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Post text'), {
      target: { value: 'Quantized VLM notes' },
    });
    expect(postButton).toBeEnabled();

    fireEvent.click(screen.getByRole('tab', { name: /images/i }));
    fireEvent.change(screen.getByLabelText('Add image'), {
      target: { files: [makeFile('latency.png', 'image/png')] },
    });

    expect(screen.getByRole('progressbar', { name: 'Uploading latency.png' })).toHaveAttribute(
      'aria-valuenow',
      '64',
    );
    expect(screen.getByText('Waiting for 1 upload to finish')).toBeInTheDocument();
    expect(postButton).toBeDisabled();

    await act(async () => {
      upload.resolve(media('m1'));
    });
    await waitFor(() => expect(postButton).toBeEnabled());

    fireEvent.click(postButton);
    fireEvent.click(postButton);
    expect(createPost).toHaveBeenCalledTimes(1);
    expect(createPost).toHaveBeenCalledWith({ body: 'Quantized VLM notes', media_ids: ['m1'] });

    await act(async () => {
      publish.resolve(makePost({ id: 'new-post', body: 'Quantized VLM notes' }));
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/posts/new-post'));
  });

  it('keeps Post disabled until a failed upload is retried or removed', async () => {
    uploadMedia.mockRejectedValueOnce(new Error('Network down'));

    renderRoutes(composerRoutes, ['/posts/new']);
    fireEvent.change(await screen.findByLabelText('Post text'), { target: { value: 'Text' } });
    fireEvent.click(screen.getByRole('tab', { name: /images/i }));
    fireEvent.change(screen.getByLabelText('Add image'), {
      target: { files: [makeFile('shelf-03.jpg', 'image/jpeg')] },
    });

    expect(await screen.findByText('Upload failed')).toBeInTheDocument();
    expect(screen.getByText('Retry or remove the failed upload to post')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Post' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByRole('button', { name: 'Post' })).toBeEnabled();
  });

  it('counts characters against the 2,000 limit and blocks posting past it', async () => {
    renderRoutes(composerRoutes, ['/posts/new']);
    const textarea = await screen.findByLabelText('Post text');
    const postButton = screen.getByRole('button', { name: 'Post' });

    // Emoji count once, like the backend's code point count.
    fireEvent.change(textarea, { target: { value: '🚀'.repeat(2000) } });
    expect(screen.getByText(/2,000 \/ 2,000/)).toHaveClass('is-near');
    expect(postButton).toBeEnabled();

    fireEvent.change(textarea, { target: { value: 'a'.repeat(2003) } });
    expect(screen.getByText(/2,003 \/ 2,000/)).toHaveClass('is-over');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Shorten the text by 3 characters to post')).toBeInTheDocument();
    expect(postButton).toBeDisabled();
  });

  it('asks Discard changes / Keep editing when leaving with content', async () => {
    const router = renderRoutes(composerRoutes, ['/', '/posts/new']);
    fireEvent.change(await screen.findByLabelText('Post text'), { target: { value: 'Draft' } });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard this post?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(router.state.location.pathname).toBe('/posts/new');
    expect(screen.getByLabelText('Post text')).toHaveValue('Draft');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('Edit post (07, edit mode)', () => {
  it('sends only the text in PATCH and opens the post again', async () => {
    let patchBody: unknown = null;
    stubApi((url, init) => {
      if (url.endsWith('/posts/p1') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ media: [media('m1')] }));
      }
      if (url.endsWith('/posts/p1') && init?.method === 'PATCH') {
        patchBody = JSON.parse(String(init.body));
        return jsonResponse(makePost({ body: 'Updated text', edited_at: '2026-11-19T11:45:00Z' }));
      }
      return undefined;
    });

    const router = renderRoutes(
      [
        { path: '/posts/:postId/edit', element: <PostEditPage /> },
        { path: '/posts/:postId', element: <div>Post detail stub</div> },
      ],
      ['/posts/p1/edit'],
    );

    const textarea = await screen.findByLabelText('Post text');
    expect(textarea).toHaveValue('Original text');
    expect(screen.getByText(/can't be changed after posting/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();

    fireEvent.change(textarea, { target: { value: 'Updated text' } });
    fireEvent.click(save);

    await waitFor(() => expect(router.state.location.pathname).toBe('/posts/p1'));
    expect(patchBody).toEqual({ body: 'Updated text' });
  });

  it('refuses to edit someone else’s post', async () => {
    stubApi((url) =>
      url.endsWith('/posts/p2')
        ? jsonResponse(makePost({ id: 'p2', author: { ...MIRA, followed_by_me: true } }))
        : undefined,
    );
    renderRoutes([{ path: '/posts/:postId/edit', element: <PostEditPage /> }], ['/posts/p2/edit']);

    expect(
      await screen.findByRole('heading', { name: 'You can only edit your own posts' }),
    ).toBeInTheDocument();
  });
});

describe('Edit post body limit', () => {
  it('disables Save changes while the text is over the limit', async () => {
    stubApi((url) => (url.endsWith('/posts/p1') ? jsonResponse(makePost()) : undefined));
    renderRoutes([{ path: '/posts/:postId/edit', element: <PostEditPage /> }], ['/posts/p1/edit']);

    const textarea = await screen.findByLabelText('Post text');
    fireEvent.change(textarea, { target: { value: 'b'.repeat(2001) } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(screen.getByText('Shorten the text by 1 character to post')).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: 'b'.repeat(2000) } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
});

describe('Follow button (04)', () => {
  function renderCard(profile: PublicProfileResponse) {
    return renderRoutes(
      [{ path: '/', element: <ProfileCard profile={profile} isOwn={false} /> }],
      ['/'],
    );
  }

  it('rolls back the label and the count when follow fails', async () => {
    const followRequest = deferred<Response>();
    stubApi((url, init) =>
      url.endsWith(`/users/${MIRA.id}/followers/me`) && init?.method === 'PUT'
        ? followRequest.promise
        : undefined,
    );
    renderCard(MIRA);

    fireEvent.click(screen.getByRole('button', { name: 'Follow Mira Chen' }));

    // Optimistic: label and count change before the server answers.
    expect(screen.getByRole('button', { name: 'Following Mira Chen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('1,209')).toBeInTheDocument();

    await act(async () => {
      followRequest.resolve(
        jsonResponse({ detail: 'Unavailable', code: 'service_unavailable' }, 503),
      );
    });

    expect(await screen.findByRole('button', { name: 'Follow Mira Chen' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('1,208')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't follow Mira Chen");
  });

  it('uses the server count after a successful follow', async () => {
    stubApi((url, init) =>
      url.endsWith(`/users/${MIRA.id}/followers/me`) && init?.method === 'PUT'
        ? jsonResponse(
            {
              follower_id: ME.id,
              followee_id: MIRA.id,
              followed_by_me: true,
              follower_following_count: 19,
              followee_follower_count: 1210,
            },
            201,
          )
        : undefined,
    );
    renderCard(MIRA);

    fireEvent.click(screen.getByRole('button', { name: 'Follow Mira Chen' }));
    expect(await screen.findByText('1,210')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Following Mira Chen' })).toBeInTheDocument();
  });

  it('asks for confirmation before unfollowing', async () => {
    const fetchMock = stubApi((url, init) =>
      url.endsWith(`/users/${MIRA.id}/followers/me`) && init?.method === 'DELETE'
        ? jsonResponse({
            follower_id: ME.id,
            followee_id: MIRA.id,
            followed_by_me: false,
            follower_following_count: 18,
            followee_follower_count: 1208,
          })
        : undefined,
    );
    renderCard({ ...MIRA, followed_by_me: true, follower_count: 1209 });

    fireEvent.click(screen.getByRole('button', { name: 'Following Mira Chen' }));
    const dialog = screen.getByRole('dialog', { name: 'Unfollow Mira Chen?' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    expect(screen.getByText('1,209')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Following Mira Chen' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unfollow' }));
    expect(await screen.findByRole('button', { name: 'Follow Mira Chen' })).toBeInTheDocument();
    expect(screen.getByText('1,208')).toBeInTheDocument();
  });
});
