import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from '@shared/api/client';
import { CommunityPage } from './pages/CommunityPage';
import { ReviewQueue } from './pages/ReviewQueue';

vi.mock('@features/account', () => ({
  useAuth: () => ({ user: { id: 'viewer', role: 'member' } }),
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
}
const button = (name: string) => screen.findByRole('button', { name });
async function confirmAction(name: string) {
  fireEvent.click(await button(name));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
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
  expect(screen.queryByText('Create post')).toBeNull();
  fireEvent.click(await button('Join'));
  expect(await screen.findByRole('link', { name: 'Create post' })).toHaveAttribute(
    'href',
    '/communities/atlas/new',
  );
  fireEvent.click(await button('Leave'));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(joined).toBe(true);
  await confirmAction('Leave');
  expect(await button('Join')).toBeVisible();
  expect(screen.queryByText('Create post')).toBeNull();
});
it('guards a direct composer URL for a non-member', async () => {
  vi.mocked(apiFetch).mockResolvedValue(detail);
  openPage('/communities/atlas/new');
  expect(await screen.findByText('Join this community to post')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it.each(['Leave', 'Demote', 'Remove'])('shows the last-admin refusal for %s', async (label) => {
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
  openPage('/communities/atlas' + (label === 'Leave' ? '' : '/members'));
  if (label === 'Demote') fireEvent.click(await button(label));
  else await confirmAction(label);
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
  fireEvent.click(await button('Promote'));
  fireEvent.click(await button('Demote'));
  expect(await button('Promote')).toBeVisible();
  expect(role).toBe('member');
});
it('requires a nonblank rejection reason and sends the trimmed reason', async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    total: 1,
    items: [{ ...detail, status: 'pending', created_at: '2026-12-01' }],
  });
  openPage('/admin/communities');
  const reason = await screen.findByLabelText('Rejection reason');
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
