import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest';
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
import { LockedMediaStrip } from './components/MediaStrip';
import { PostMedia } from './components/PostMedia';
import { ProfileCard } from './components/ProfileCard';
import { UserList } from './components/UserList';
import { PostComposerPage } from './pages/PostComposerPage';
import { PostDetailPage } from './pages/PostDetailPage';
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
    community: null,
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

function renderRoutes(
  routes: RouteObject[],
  initialEntries: string[],
  seed?: (client: QueryClient) => void,
) {
  const router = createMemoryRouter(routes, { initialEntries });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed?.(queryClient);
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

  it('accepts images mixed with one video and refuses a fifth file and an oversized file before anything uploads', async () => {
    uploadMedia.mockImplementation(() => new Promise<MediaResponse>(() => undefined));

    renderRoutes(composerRoutes, ['/posts/new']);
    const input = await screen.findByLabelText('Attach media');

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
    expect(within(alert).getByText(/14\.2 MB\. Images can be up to 10 MB\./)).toBeInTheDocument();
    expect(within(alert).getAllByText(/up to 4 files/)).toHaveLength(2);

    // Three images and the video were sent; the oversized file and the extras never left the browser.
    expect(uploadMedia).toHaveBeenCalledTimes(4);
    expect(uploadMedia.mock.calls.map(([file]) => file.name)).toEqual([
      'a.png',
      'demo.mp4',
      'b.png',
      'c.png',
    ]);
    expect(screen.getByRole('button', { name: /Media/ })).toBeDisabled();
  });

  it('keeps showing the local preview after the upload instead of loading the picture again', async () => {
    const { createObjectURL, revokeObjectURL } = URL;
    onTestFinished(() => {
      Object.assign(URL, { createObjectURL, revokeObjectURL });
    });
    URL.createObjectURL = () => 'blob:local-preview';
    URL.revokeObjectURL = () => undefined;
    const upload = deferred<MediaResponse>();
    uploadMedia.mockReturnValue(upload.promise);

    renderRoutes(composerRoutes, ['/posts/new']);
    fireEvent.change(await screen.findByLabelText('Attach media'), {
      target: { files: [makeFile('chart.png', 'image/png')] },
    });
    const preview = screen.getByAltText('Preview of chart.png');
    expect(preview).toHaveAttribute('src', 'blob:local-preview');

    await act(async () => {
      upload.resolve(media('m1'));
    });
    expect(await screen.findByRole('button', { name: 'Remove chart.png' })).toBeInTheDocument();
    expect(screen.getByAltText('Preview of chart.png')).toBe(preview);
    expect(preview).toHaveAttribute('src', 'blob:local-preview');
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
    fireEvent.change(screen.getByLabelText('Attach media'), {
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
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/posts/new-post');
      expect(screen.getByText('Post detail stub')).toBeInTheDocument();
    });
  });

  it('keeps Post disabled until a failed upload is retried or removed', async () => {
    uploadMedia.mockRejectedValueOnce(new Error('Network down'));

    renderRoutes(composerRoutes, ['/posts/new']);
    fireEvent.change(await screen.findByLabelText('Post text'), { target: { value: 'Text' } });
    fireEvent.change(screen.getByLabelText('Attach media'), {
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
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
      expect(screen.getByText('Home stub')).toBeInTheDocument();
    });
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

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/posts/p1');
      expect(screen.getByText('Post detail stub')).toBeInTheDocument();
    });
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
    // The label never offers Unfollow, so the pointer that clicked still reads "Following".
    expect(screen.getByRole('button', { name: 'Following Mira Chen' })).toHaveTextContent(
      /^Following$/,
    );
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

function images(prefix: string, count: number): MediaResponse[] {
  return Array.from({ length: count }, (_, index) => media(`${prefix}-${index + 1}`));
}

describe('Post detail (08)', () => {
  const detailRoutes: RouteObject[] = [
    { path: '/posts/:postId', element: <PostDetailPage /> },
    { path: '/posts/:postId/edit', element: <div>Edit stub</div> },
    { path: '/', element: <div>Home stub</div> },
  ];

  /** Posts by id; the rail's profile and "More from" lists answer 404 so nothing retries. */
  function stubPosts(posts: PostResponse[], extra?: FetchHandler) {
    return stubApi((url, init) => {
      const handled = extra?.(url, init);
      if (handled) {
        return handled;
      }
      const match = /\/posts\/([^/?]+)$/.exec(url);
      const post = match ? posts.find((item) => item.id === match[1]) : undefined;
      if (post && (!init?.method || init.method === 'GET')) {
        return jsonResponse(post);
      }
      if (url.includes('/users/by-username/') || /\/users\/[^/]+\/posts/.test(url)) {
        return jsonResponse({ detail: 'Not found' }, 404);
      }
      return undefined;
    });
  }

  it('opens from the copy in the feed, without a skeleton, then takes the current version', async () => {
    const response = deferred<Response>();
    stubPosts([], (url) => (/\/posts\/p1$/.test(url) ? response.promise : undefined));
    const router = renderRoutes(detailRoutes, ['/'], (client) =>
      client.setQueryData(['feed'], {
        pages: [{ items: [makePost({ body: 'Copy in the feed' })], next_cursor: null }],
        pageParams: [null],
      }),
    );

    await act(() => router.navigate('/posts/p1'));
    expect(screen.getByText('Copy in the feed')).toBeInTheDocument();
    expect(screen.queryByLabelText('Loading post')).not.toBeInTheDocument();

    await act(async () => response.resolve(jsonResponse(makePost({ body: 'Current version' }))));
    expect(await screen.findByText('Current version')).toBeInTheDocument();
  });

  it('shows the AI-assisted and edited badges', async () => {
    stubPosts([
      makePost({
        author: { ...MIRA, followed_by_me: false },
        ai_assisted: true,
        edited_at: '2026-11-19T12:05:00Z',
      }),
    ]);
    renderRoutes(detailRoutes, ['/posts/p1']);

    expect(await screen.findByText('Original text')).toBeInTheDocument();
    expect(screen.getByText('AI-assisted')).toBeInTheDocument();
    expect(screen.getByText('· edited')).toHaveAttribute(
      'title',
      expect.stringMatching(/^Edited /),
    );
  });

  it('follows the author from the author row, but not on your own post', async () => {
    const fetchMock = stubPosts(
      [makePost(), makePost({ id: 'p2', author: { ...MIRA, followed_by_me: false } })],
      (url, init) =>
        url.endsWith(`/users/${MIRA.id}/followers/me`) && init?.method === 'PUT'
          ? jsonResponse({ detail: 'Unavailable' }, 503)
          : undefined,
    );
    const router = renderRoutes(detailRoutes, ['/posts/p1']);

    expect(await screen.findByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Follow / })).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate('/posts/p2');
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Follow / }));
    expect(await screen.findByText(/^Couldn't follow/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`/users/${MIRA.id}/followers/me`),
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it('shows Edit and Delete only to the owner, inside the ··· menu', async () => {
    stubPosts([makePost(), makePost({ id: 'p2', author: { ...MIRA, followed_by_me: false } })]);
    const router = renderRoutes(detailRoutes, ['/posts/p1']);

    fireEvent.click(await screen.findByRole('button', { name: 'More actions for this post' }));
    expect(screen.getByRole('menuitem', { name: 'Edit post' })).toHaveAttribute(
      'href',
      '/posts/p1/edit',
    );
    expect(screen.getByRole('menuitem', { name: 'Copy link' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete post' })).toBeInTheDocument();

    await act(async () => {
      await router.navigate('/posts/p2');
    });
    expect(await screen.findByText('Original text')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'More actions for this post' }),
    ).not.toBeInTheDocument();
  });

  it('deletes only after the confirmation dialog', async () => {
    const fetchMock = stubPosts([makePost({ media: [media('m1')] })], (url, init) =>
      url.endsWith('/posts/p1') && init?.method === 'DELETE' ? jsonResponse(null, 204) : undefined,
    );
    const deleteCalls = () =>
      fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').length;
    const router = renderRoutes(detailRoutes, ['/posts/p1']);

    fireEvent.click(await screen.findByRole('button', { name: 'More actions for this post' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete post' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this post?' });
    expect(dialog).toHaveTextContent('The post and its media are removed for everyone.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deleteCalls()).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'More actions for this post' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete post' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete post' }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
      expect(screen.getByText('Home stub')).toBeInTheDocument();
    });
    expect(deleteCalls()).toBe(1);
  });

  it('closes the viewer from the dark area around the image, not from the image', async () => {
    stubPosts([makePost({ media: [media('m1'), media('m2')] })]);
    renderRoutes(detailRoutes, ['/posts/p1']);

    fireEvent.click(await screen.findByRole('button', { name: 'Open image 1 of 2' }));
    const image = within(screen.getByRole('dialog')).getByRole('img');
    fireEvent.mouseDown(image);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(image.parentElement!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the viewer at the tile that was clicked and moves with Next', async () => {
    stubPosts([makePost({ media: images('a', 3) })]);
    renderRoutes(detailRoutes, ['/posts/p1']);

    fireEvent.click(await screen.findByRole('button', { name: 'Open image 2 of 3' }));
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getByText('2 / 3')).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole('button', { name: 'Next' }));
    expect(within(viewer).getByText('3 / 3')).toBeInTheDocument();
    expect(within(viewer).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Post media (08)', () => {
  it('shows the smaller copy in the post and the full picture in the viewer', () => {
    const image = { ...media('m1'), preview_url: 'https://cdn.test/m1-small' };
    const { container } = render(<PostMedia media={[image]} ownerLabel="Mira Chen's post" />);

    const pictures = [...container.querySelectorAll('img')];
    expect(pictures).toHaveLength(2); // the picture and the blurred copy behind it
    for (const picture of pictures) {
      expect(picture).toHaveAttribute('src', 'https://cdn.test/m1-small');
      expect(picture).toHaveAttribute('loading', 'lazy');
    }

    fireEvent.click(screen.getByRole('button', { name: "Open image in Mira Chen's post" }));
    expect(within(screen.getByRole('dialog')).getByRole('img')).toHaveAttribute(
      'src',
      'https://cdn.test/m1',
    );
  });

  it('refetches once when an image URL has expired, then shows Reload on a second failure', async () => {
    const refetch = deferred<void>();
    const onExpired = vi.fn(() => refetch.promise);
    render(<PostMedia media={[media('m1')]} ownerLabel="Mira Chen's post" onExpired={onExpired} />);

    fireEvent.error(screen.getByRole('img'));
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Refreshing media…');

    await act(async () => {
      refetch.resolve();
    });
    fireEvent.error(await screen.findByRole('img'));

    expect(onExpired).toHaveBeenCalledTimes(1);
    const fallback = screen.getByRole('group', { name: 'Media unavailable' });
    expect(fallback).toHaveTextContent("Image couldn't load");
    expect(within(fallback).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('retries again after the refreshed media loaded once', async () => {
    const onExpired = vi.fn(() => Promise.resolve());
    render(<PostMedia media={[media('m1')]} ownerLabel="Mira Chen's post" onExpired={onExpired} />);

    fireEvent.error(screen.getByRole('img'));
    fireEvent.load(await screen.findByRole('img'));
    fireEvent.error(screen.getByRole('img'));

    expect(onExpired).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('group', { name: 'Media unavailable' })).not.toBeInTheDocument();
  });

  it('shows the fallback straight away when the video fails and no refresh is possible', () => {
    const { container } = render(
      <PostMedia media={[media('v1', 'video')]} ownerLabel="Mira Chen's post" />,
    );

    fireEvent.error(container.querySelector('video') as HTMLVideoElement);
    expect(screen.getByRole('group', { name: 'Media unavailable' })).toHaveTextContent(
      "Video couldn't load",
    );
  });
});

describe('Posts that mix images and a video', () => {
  it.each([
    ['image', 'video', "Video couldn't load"],
    ['video', 'image', "Image couldn't load"],
  ] as const)('names the file that failed, not the first one (%s first)', (first, failed, text) => {
    const { container } = render(
      <PostMedia media={[media('a', first), media('b', failed)]} ownerLabel="Mira Chen's post" />,
    );

    fireEvent.error(container.querySelector(failed === 'video' ? 'video' : 'img') as HTMLElement);
    expect(screen.getByRole('group', { name: 'Media unavailable' })).toHaveTextContent(text);
  });

  it.each([
    [['image', 'video', 'image'], '2 images and 1 video'],
    [['video', 'image'], '1 image and 1 video'],
    [['video'], '1 video'],
    [['image', 'image'], '2 images'],
  ] as const)('counts both kinds in edit mode: %j', (kinds, label) => {
    render(<LockedMediaStrip media={kinds.map((kind, i) => media(`m${i}`, kind))} />);
    expect(screen.getByText(/can't be changed after posting/)).toHaveTextContent(
      `${label} · can't be changed after posting`,
    );
  });
});

describe('Followers / following list (04)', () => {
  const ARDA = {
    id: 'a1',
    username: 'arda',
    display_name: 'Arda Y.',
    avatar_url: null,
    followed_by_me: false,
  };
  const SELIN = { ...ARDA, id: 's1', username: 'selin', display_name: 'Selin K.' };

  function renderList(kind: 'followers' | 'following') {
    return renderRoutes(
      [
        {
          path: '/',
          element: <UserList userId={MIRA.id} username="mira" kind={kind} viewerId={ME.id} />,
        },
      ],
      ['/'],
    );
  }

  it('pages followers with Load more and marks the viewer as You', async () => {
    const fetchMock = stubApi((url) => {
      if (url.includes(`/users/${MIRA.id}/followers`)) {
        return url.includes('cursor=c2')
          ? jsonResponse({ items: [SELIN], next_cursor: null })
          : jsonResponse({
              items: [ARDA, { ...ME, followed_by_me: false }],
              next_cursor: 'c2',
            });
      }
      return undefined;
    });
    renderList('followers');

    const list = await screen.findByRole('list', { name: 'Followers of @mira' });
    expect(within(list).getByRole('link', { name: 'Arda Y.' })).toBeInTheDocument();
    expect(within(list).getByText('You')).toBeInTheDocument();
    expect(within(list).queryByRole('link', { name: 'Selin K.' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await within(list).findByRole('link', { name: 'Selin K.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('cursor=c2'))).toBe(true);
  });

  it('shows an empty state when the member follows nobody', async () => {
    stubApi((url) =>
      url.includes(`/users/${MIRA.id}/following`)
        ? jsonResponse({ items: [], next_cursor: null })
        : undefined,
    );
    renderList('following');

    expect(await screen.findByText('Not following anyone yet')).toBeInTheDocument();
    expect(screen.getByText('@mira does not follow anyone yet.')).toBeInTheDocument();
  });

  it('refreshes the open list after following someone in it', async () => {
    const fetchMock = stubApi((url, init) => {
      if (url.endsWith(`/users/${ARDA.id}/followers/me`) && init?.method === 'PUT') {
        return jsonResponse(
          {
            follower_id: ME.id,
            followee_id: ARDA.id,
            followed_by_me: true,
            follower_following_count: 19,
            followee_follower_count: 3,
          },
          201,
        );
      }
      if (url.includes(`/users/${MIRA.id}/followers`)) {
        return jsonResponse({ items: [ARDA], next_cursor: null });
      }
      return undefined;
    });
    const listCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).includes(`/users/${MIRA.id}/followers`))
        .length;
    renderList('followers');

    fireEvent.click(await screen.findByRole('button', { name: 'Follow Arda Y.' }));

    expect(await screen.findByRole('button', { name: 'Following Arda Y.' })).toBeInTheDocument();
    await waitFor(() => expect(listCalls()).toBe(2));
  });
});
