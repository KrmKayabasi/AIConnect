import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from '@shared/api/client';
import { Directory } from './pages/Directory';
import { CommunityPage } from './pages/CommunityPage';
import { ReviewQueue } from './pages/ReviewQueue';
import { CommunityCover } from './components/CommunityCover';

vi.mock('@features/account', () => ({
  useAuth: () => ({
    user: { id: 'viewer', role: 'member', username: 'me', displayName: 'Me', initials: 'M' },
  }),
}));
const upload = vi.hoisted(() => vi.fn());
vi.mock('@shared/api/upload', async (original) => ({
  ...(await original<typeof import('@shared/api/upload')>()),
  uploadFile: upload,
}));
vi.mock('@shared/api/client', async (original) => ({
  ...(await original<typeof import('@shared/api/client')>()),
  apiFetch: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const detail = { id: 'atlas', name: 'Atlas', member_count: 1, my_role: null, joined_by_me: false };
const empty = { items: [], next_cursor: null };
function openPage(path = '/communities/atlas') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/communities" element={<Directory />} />
          <Route path="/communities/:communityId" element={<CommunityPage />} />
          <Route path="/communities/:communityId/new" element={<CommunityPage view="compose" />} />
          <Route
            path="/communities/:communityId/members"
            element={<CommunityPage view="members" />}
          />
          <Route path="/admin/communities" element={<ReviewQueue />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
const button = (name: string) => screen.findByRole('button', { name });
async function confirmAction(name: string, confirmLabel = name) {
  fireEvent.click(await button(name));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: confirmLabel }));
}
it('shows the feed before joining and unlocks the composer until leave is confirmed', async () => {
  let joined = false;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path.endsWith('/members/me')) {
      joined = options?.method === 'PUT';
      return {};
    }
    if (path.endsWith('/posts')) return empty;
    return { ...detail, joined_by_me: joined, member_count: joined ? 2 : 1 };
  });
  openPage();
  expect(await screen.findByText('No posts yet.')).toBeVisible();
  expect(screen.queryByPlaceholderText('Post to Atlas')).toBeNull();
  fireEvent.click(await button('Join to post here'));
  expect(await screen.findByPlaceholderText('Post to Atlas')).toBeVisible();
  fireEvent.click(await button('Joined Atlas'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(joined).toBe(true);
  await confirmAction('Joined Atlas', 'Leave');
  expect(await button('Join to post here')).toBeVisible();
  expect(screen.queryByPlaceholderText('Post to Atlas')).toBeNull();
});
it('guards a direct composer URL for a non-member', async () => {
  vi.mocked(apiFetch).mockResolvedValue(detail);
  openPage('/communities/atlas/new');
  expect(await screen.findByText('Join this community to post')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('posts to the community without leaving its page', async () => {
  const posts: unknown[] = [];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === '/posts' && options?.method === 'POST') {
      const { body, community_id } = options.body as { body: string; community_id: string };
      const post = {
        id: 'new',
        body,
        community_id,
        author: { id: 'viewer', username: 'me', display_name: 'Me', avatar_url: null },
        media: [],
        created_at: '2026-12-23T10:00:00Z',
        like_count: 0,
        comment_count: 0,
      };
      posts.push(post);
      return post;
    }
    if (path.endsWith('/posts')) return { ...empty, items: [...posts] };
    return { ...detail, joined_by_me: true };
  });
  openPage();
  fireEvent.change(await screen.findByLabelText('Post text'), { target: { value: 'Hello Atlas' } });
  fireEvent.click(await button('Post'));
  expect(await screen.findByText('Hello Atlas', { selector: 'p, p *, div' })).toBeVisible();
  expect(posts).toMatchObject([{ body: 'Hello Atlas', community_id: 'atlas' }]);
});
it.each([
  ['Joined Atlas', 'Leave'],
  ['Remove admin Alperen KARA', 'Remove admin'],
])('shows the last-admin refusal for %s', async (label, confirmLabel) => {
  const message = 'Assign another community admin first.';
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method) throw new ApiError(409, 'conflict', message);
    if (path.endsWith('/posts')) return empty;
    if (path.endsWith('/members'))
      return {
        ...empty,
        items: [{ id: 'viewer', username: 'alperen', display_name: 'Alperen KARA', role: 'admin' }],
      };
    return { ...detail, joined_by_me: true, my_role: 'admin' };
  });
  openPage('/communities/atlas' + (confirmLabel === 'Leave' ? '' : '/members'));
  await confirmAction(label, confirmLabel);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(await button(label)).toBeEnabled();
});
it('promotes and demotes a member and refreshes the displayed role', async () => {
  let role = 'member';
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path.endsWith('/members/other/role') && options?.method === 'PUT') {
      role = (options.body as { role: string }).role;
      return {};
    }
    if (path.endsWith('/members'))
      return {
        ...empty,
        items: [{ id: 'other', username: 'other', display_name: 'Other member', role }],
      };
    return { ...detail, my_role: 'admin', joined_by_me: true };
  });
  openPage('/communities/atlas/members');
  // An admin is demoted before removal (FR-84), so Remove is offered for members only.
  expect(await button('Remove Other member')).toBeVisible();
  fireEvent.click(await button('Make admin Other member'));
  const demote = await button('Remove admin Other member');
  expect(screen.queryByRole('button', { name: 'Remove Other member' })).toBeNull();
  fireEvent.click(demote);
  expect(await button('Make admin Other member')).toBeVisible();
  expect(role).toBe('member');
});
it('requires a nonblank rejection reason and sends the trimmed reason', async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    total: 1,
    items: [{ ...detail, status: 'pending', created_at: '2026-12-01' }],
  });
  openPage('/admin/communities');
  fireEvent.click(await button('Reject…'));
  const reason = screen.getByLabelText('Rejection reason');
  fireEvent.change(reason, { target: { value: '   ' } });
  expect(await button('Reject')).toBeDisabled();
  fireEvent.change(reason, { target: { value: '  Already covered by Atlas.  ' } });
  fireEvent.click(await button('Reject'));
  await vi.waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith('/admin/community-requests/atlas', {
      method: 'PATCH',
      body: { status: 'rejected', rejection_reason: 'Already covered by Atlas.' },
    }),
  );
});

it.each([404, 422])('offers a way back for unavailable and malformed IDs (%s)', async (status) => {
  vi.mocked(apiFetch).mockRejectedValue(new ApiError(status, 'unavailable', 'Details'));
  openPage('/communities/missing');
  expect(await screen.findByRole('heading', { name: 'Not available' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back to communities' })).toHaveAttribute(
    'href',
    '/communities',
  );
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it('shows joined communities and rejection reasons and refreshes request history after submission', async () => {
  const requests = [
    {
      ...detail,
      id: 'old',
      name: 'Past request',
      status: 'rejected',
      rejection_reason: 'Already exists',
    },
  ];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === '/communities') return { ...empty, items: [{ ...detail, joined_by_me: true }] };
    if (path === '/community-requests' && options?.method === 'POST') {
      requests.push({
        ...detail,
        id: 'new',
        name: 'Reading group',
        status: 'pending',
        rejection_reason: '',
      });
      return {};
    }
    return { ...empty, items: [...requests] };
  });
  openPage('/communities');
  expect(await screen.findByRole('link', { name: 'Atlas' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Joined Atlas' })).toBeVisible();
  expect(await screen.findByText('Reason: Already exists')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Request a community' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Reading group' } });
  fireEvent.click(await button('Submit request'));
  expect(await screen.findByText('Reading group')).toBeVisible();
  expect(apiFetch).toHaveBeenCalledWith('/community-requests', {
    method: 'POST',
    body: { name: 'Reading group', description: '' },
  });
});

it('serializes queue decisions and clamps the page when its final request is approved', async () => {
  let approved = false;
  let finish: () => void = () => {};
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === 'PATCH') {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      approved = true;
      return {};
    }
    const second = path.endsWith('page=2');
    return {
      total: approved ? 20 : 21,
      items:
        second && approved
          ? []
          : [
              {
                ...detail,
                id: second ? 'last' : 'first',
                name: second ? 'Last request' : 'First request',
                status: 'pending',
                created_at: '2026-12-01',
              },
            ],
    };
  });
  openPage('/admin/communities');
  await screen.findByText('First request');
  fireEvent.click(await button('Next'));
  await screen.findByText('Last request');
  fireEvent.click(await button('Reject…'));
  fireEvent.change(screen.getByLabelText('Rejection reason'), { target: { value: 'Duplicate' } });
  fireEvent.click(await button('Approve'));
  expect(await button('Delete community')).toBeDisabled();
  expect(await button('Reject')).toBeDisabled();
  finish();
  expect(await screen.findByText('First request')).toBeVisible();
  expect(await button('Previous')).toBeDisabled();
});

it('removes a post by another author from the community and cached profile after confirmed deletion', async () => {
  const post = {
    id: 'post1',
    body: 'A community update',
    author: { id: 'other', username: 'other', display_name: 'Other', avatar_url: null },
    media: [],
    created_at: '2026-12-01',
    like_count: 0,
    comment_count: 0,
  };
  let deleted = false;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === '/posts/post1' && options?.method === 'DELETE') {
      deleted = true;
      return;
    }
    if (path.endsWith('/posts')) return { ...empty, items: deleted ? [] : [post] };
    return { ...detail, my_role: 'admin', joined_by_me: true };
  });
  const client = openPage();
  client.setQueryData(['posts', 'post1'], post);
  client.setQueryData(['users', 'other', 'posts'], {
    pages: [{ ...empty, items: [post] }],
    pageParams: [null],
  });
  fireEvent.click(await button('More actions for this post'));
  expect(screen.queryByRole('menuitem', { name: 'Edit post' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete post' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete post' }));
  expect(await screen.findByText(/^No posts yet/)).toBeVisible();
  expect(client.getQueryData(['posts', 'post1'])).toBeUndefined();
  expect(client.getQueryData(['users', 'other', 'posts'])).toMatchObject({
    pages: [{ items: [] }],
  });
});

const picture = (name: string, type = 'image/png') => new File(['x'], name, { type });

it('saves a new cover together with the text and removes it again', async () => {
  let cover: string | null = null;
  const sent: unknown[] = [];
  let finishUpload: (media: object) => void = () => {};
  upload.mockReturnValue(new Promise((resolve) => (finishUpload = resolve)));
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === 'PATCH') {
      const body = options.body as { cover_media_id: string | null };
      sent.push(body);
      cover = body.cover_media_id && 'https://files.test/media1.png?sig=2';
      return {};
    }
    if (path.endsWith('/posts') || path.endsWith('/members')) return empty;
    return { ...detail, my_role: 'admin', joined_by_me: true, cover_image_url: cover };
  });
  openPage();
  fireEvent.click(await button('Edit community'));
  const file = screen.getByLabelText('Cover image');
  fireEvent.change(file, { target: { files: [picture('notes.pdf', 'application/pdf')] } });
  expect(screen.getByRole('alert')).toHaveTextContent('Use JPEG, PNG or WebP.');
  expect(upload).not.toHaveBeenCalled();

  fireEvent.change(file, { target: { files: [picture('robot.png')] } });
  expect(await button('Save changes')).toBeDisabled();
  finishUpload({ id: 'media1', url: 'https://files.test/media1.png?sig=1' });
  await vi.waitFor(() => expect(screen.getByText('Save changes')).toBeEnabled());
  fireEvent.click(await button('Save changes'));

  fireEvent.click(await button('Edit community'));
  fireEvent.click(await button('Remove'));
  expect(await button('Add cover')).toBeVisible();
  fireEvent.click(await button('Save changes'));
  await button('Edit community');
  expect(sent).toEqual([
    { name: 'Atlas', description: '', cover_media_id: 'media1' },
    { name: 'Atlas', description: '', cover_media_id: null },
  ]);
  // The community owns the saved upload; the editor must not delete it.
  expect(apiFetch).not.toHaveBeenCalledWith('/media/media1', { method: 'DELETE' });
});

it('takes a cover that is dropped or pasted on the editor', async () => {
  upload.mockResolvedValue({ id: 'media1', url: 'https://files.test/media1.png' });
  vi.mocked(apiFetch).mockImplementation(async (path) =>
    path.endsWith('/posts') || path.endsWith('/members')
      ? empty
      : { ...detail, my_role: 'admin', joined_by_me: true, cover_image_url: null },
  );
  openPage();
  fireEvent.click(await button('Edit community'));
  fireEvent.drop(screen.getByRole('region', { name: 'Edit Atlas' }), {
    dataTransfer: { types: ['Files'], files: [picture('robot.png')] },
  });
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  fireEvent.paste(document.body, {
    clipboardData: { types: ['Files'], files: [picture('kite.png')], getData: () => '' },
  });
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
});

it('deletes an uploaded cover when the edit is cancelled', async () => {
  upload.mockResolvedValue({ id: 'media1', url: 'https://files.test/media1.png' });
  vi.mocked(apiFetch).mockImplementation(async (path) =>
    path.endsWith('/posts') || path.endsWith('/members')
      ? empty
      : { ...detail, my_role: 'admin', joined_by_me: true, cover_image_url: null },
  );
  openPage();
  fireEvent.click(await button('Edit community'));
  fireEvent.change(screen.getByLabelText('Cover image'), {
    target: { files: [picture('robot.png')] },
  });
  await vi.waitFor(() => expect(screen.getByText('Save changes')).toBeEnabled());
  fireEvent.click(await button('Cancel'));
  expect(apiFetch).toHaveBeenCalledWith('/media/media1', { method: 'DELETE' });
  expect(vi.mocked(apiFetch).mock.calls.some(([, o]) => o?.method === 'PATCH')).toBe(false);
});

it('keeps the loaded cover when only its signature changes, and falls back to initials', () => {
  const cover = (url: string | null) => <CommunityCover name="paper kite exchange" url={url} />;
  const { container, rerender } = render(cover('https://files.test/a.png?sig=1'));
  const src = () => container.querySelector('img')?.getAttribute('src');
  rerender(cover('https://files.test/a.png?sig=2'));
  expect(src()).toBe('https://files.test/a.png?sig=1');
  // An expired link is replaced by the newer one; a picture that is gone by the initials.
  fireEvent.error(container.querySelector('img')!);
  expect(src()).toBe('https://files.test/a.png?sig=2');
  fireEvent.error(container.querySelector('img')!);
  expect(src()).toBeUndefined();
  expect(container).toHaveTextContent('PK');
  rerender(cover('https://files.test/b.png?sig=1'));
  expect(src()).toBe('https://files.test/b.png?sig=1');
});

it('combines a description search with membership across directory pages', async () => {
  vi.mocked(apiFetch).mockImplementation(async (path) => {
    if (path === '/communities')
      return { items: [{ ...detail, description: 'Robotics' }], next_cursor: 'more' };
    if (path === '/communities?cursor=more')
      return {
        ...empty,
        items: [
          { ...detail, id: 'lunar', name: 'Lunar', description: 'Robotics', joined_by_me: true },
        ],
      };
    return empty;
  });
  openPage('/communities');
  await screen.findByText('Atlas');
  fireEvent.change(screen.getByLabelText('Filter communities'), { target: { value: 'joined' } });
  fireEvent.change(screen.getByLabelText('Search communities'), { target: { value: 'ROBOT' } });
  expect(await screen.findByText('Lunar')).toBeVisible();
  expect(screen.queryByText('Atlas')).toBeNull();
  fireEvent.change(screen.getByLabelText('Search communities'), { target: { value: 'space' } });
  expect(await screen.findByText('No communities match your filters.')).toBeVisible();
  fireEvent.click(await button('Clear filters'));
  expect(screen.getByText('Atlas')).toBeVisible();
});
