import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StudioProvider } from './StudioProvider';
import { HomeVista } from './HomeVista';
import { SaveButton } from './SaveButton';
import type { Entry } from './studio';

beforeEach(() => {
  // jsdom doesn't emulate the browser's top layer.
  const proto = HTMLDialogElement.prototype;
  const { showModal, close } = proto;
  proto.showModal = function () {
    this.open = true;
  };
  proto.close = function () {
    this.open = false;
  };
  return () => {
    proto.showModal = showModal;
    proto.close = close;
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

/** A small server: one newest-first list per signed-in user, paged two at a time. */
let lists: Record<string, Entry[]>;
let user: string;
let failWrites: boolean;
const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
function serve(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), 'http://localhost');
  const list = (lists[user] ??= []);
  const method = init?.method ?? 'GET';
  if (method === 'GET') {
    const start = Number(url.searchParams.get('cursor') ?? 0);
    return json({
      items: list.slice(start, start + 2),
      next_cursor: start + 2 < list.length ? String(start + 2) : null,
    });
  }
  if (failWrites) return json({ code: 'service_unavailable', detail: 'Down' }, 503);
  const [kind, id] = url.pathname.split('/').slice(-2) as [Entry['kind'], string];
  if (id === 'gone') return json({ code: 'not_found', detail: 'Post not found.' }, 404);
  const others = list.filter((item) => item.kind !== kind || item.id !== id);
  lists[user] = method === 'PUT' ? [{ kind, id }, ...others] : others;
  return method === 'PUT' ? json({ kind, id }, 201) : json(null, 204);
}
beforeEach(() => {
  lists = {};
  user = 'first';
  failWrites = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(serve(input, init))),
  );
});
afterEach(() => vi.unstubAllGlobals());

function app(client: QueryClient, userId?: string) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <StudioProvider userId={userId}>
          <SaveButton kind="article" id="a1" />
          <SaveButton kind="issue" id="a1" />
          <input aria-label="Search" />
        </StudioProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const pressed = (name: string, value: boolean) =>
  waitFor(() => expect(button(name)).toHaveAttribute('aria-pressed', String(value)));

it('preserves the shell across sign-in and isolates private lists on account changes', async () => {
  const client = newClient();
  const { rerender } = render(app(client));
  const input = screen.getByLabelText('Search');
  fireEvent.change(input, { target: { value: 'models' } });
  expect(screen.queryByRole('button', { name: 'Save article' })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  rerender(app(client, 'first'));
  expect(screen.getByLabelText('Search')).toHaveValue('models');
  click('Save article');
  await pressed('Save article', true);
  await pressed('Save issue', false);
  await waitFor(() => expect(lists.first).toEqual([{ kind: 'article', id: 'a1' }]));
  expect(localStorage).toHaveLength(0);

  user = 'second';
  rerender(app(client, 'second'));
  expect(button('Save article')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText('Saved')).toBeNull();
});

it('reads every page of the list, removes an item and undoes it', async () => {
  lists.first = [
    { kind: 'post', id: 'p1' },
    { kind: 'post', id: 'p2' },
    { kind: 'article', id: 'a1' },
  ];
  render(app(newClient(), 'first'));
  await pressed('Save article', true);
  click('Save article');
  await pressed('Save article', false);
  await waitFor(() => expect(lists.first).toHaveLength(2));
  click('Undo');
  await pressed('Save article', true);
  await waitFor(() => expect(lists.first[0]).toEqual({ kind: 'article', id: 'a1' }));
});

it('takes a failed save back, says so and offers another try', async () => {
  render(app(newClient(), 'first'));
  failWrites = true;
  click('Save issue');
  expect(await screen.findByText('Couldn’t save this issue')).toBeVisible();
  await pressed('Save issue', false);
  failWrites = false;
  click('Try again');
  await pressed('Save issue', true);
  await waitFor(() => expect(lists.first).toEqual([{ kind: 'issue', id: 'a1' }]));
});

it('moves a list from this browser to the account once, in the same order', async () => {
  const key = 'aic.saved.first';
  const local = [
    { kind: 'article', id: 'a1' },
    { kind: 'post', id: 'gone' },
    { kind: 'issue', id: 'a1' },
  ];
  localStorage.setItem(key, JSON.stringify(local));
  failWrites = true;
  const { unmount } = render(app(newClient(), 'first'));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(localStorage.getItem(key)).not.toBeNull();
  unmount();

  failWrites = false;
  render(app(newClient(), 'first'));
  await pressed('Save issue', true);
  await pressed('Save article', true);
  expect(lists.first).toEqual([local[0], local[2]]);
  expect(localStorage.getItem(key)).toBeNull();
});

it('rotates the scenery at five seconds without manual controls', () => {
  vi.useFakeTimers();
  const { container } = render(<HomeVista name="Orbit Finch" />);
  const sky = container.querySelector('.vista');
  expect(screen.queryByRole('button')).toBeNull();
  act(() => vi.advanceTimersByTime(4999));
  expect(sky).toHaveAttribute('data-scene', 'summit');
  act(() => vi.advanceTimersByTime(1));
  expect(sky).toHaveAttribute('data-scene', 'balloons');
  act(() => vi.advanceTimersByTime(60000));
  expect(sky).toHaveAttribute('data-scene', 'summit');
});
