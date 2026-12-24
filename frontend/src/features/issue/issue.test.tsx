import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { appRoutes } from '@/app/router';
import { ISSUE_MAX_TAGS } from '@/config/issues';
import type { PublicProfileResponse, UserResponse } from '@/types/account';
import type { TagResponse } from '@/types/article';
import type {
  IssueReplyResponse,
  IssueResponse,
  IssueSummary,
  SolutionResponse,
} from '@/types/issue';

const AUTHOR_USER: UserResponse = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'mira',
  email: 'mira@example.com',
  display_name: 'Mira Chen',
  role: 'member',
  avatar_url: null,
};

const OTHER_USER: UserResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  avatar_url: null,
};

const MIRA_PROFILE: PublicProfileResponse = {
  id: AUTHOR_USER.id,
  username: AUTHOR_USER.username,
  display_name: AUTHOR_USER.display_name,
  bio: 'Retrieval and evaluation for LLM apps.',
  avatar_url: null,
  interest_tags: [],
  follower_count: 10,
  following_count: 3,
  followed_by_me: false,
};

const TAGS: TagResponse[] = [
  { id: 'bbbb1111-bbbb-4bbb-8bbb-bbbbbbbbbbb1', name: 'Evaluation', slug: 'evaluation' },
  { id: 'bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbb2', name: 'RAG', slug: 'rag' },
  { id: 'bbbb3333-bbbb-4bbb-8bbb-bbbbbbbbbbb3', name: 'LLM', slug: 'llm' },
  { id: 'bbbb4444-bbbb-4bbb-8bbb-bbbbbbbbbbb4', name: 'PyTorch', slug: 'pytorch' },
  { id: 'bbbb5555-bbbb-4bbb-8bbb-bbbbbbbbbbb5', name: 'Quantization', slug: 'quantization' },
  { id: 'bbbb6666-bbbb-4bbb-8bbb-bbbbbbbbbbb6', name: 'ONNX', slug: 'onnx' },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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

function makeSummary(overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    id: 'dddd1111-dddd-4ddd-8ddd-ddddddddddd1',
    author: {
      id: AUTHOR_USER.id,
      username: AUTHOR_USER.username,
      display_name: AUTHOR_USER.display_name,
      avatar_url: null,
      followed_by_me: false,
    },
    title: 'Why does recall drop on longer queries?',
    tags: [TAGS[0], TAGS[1]],
    status: 'open',
    created_at: '2026-12-01T10:00:00Z',
    edited_at: null,
    closed_at: null,
    reply_count: 2,
    solution_count: 2,
    ...overrides,
  };
}

function makeSolution(overrides: Partial<SolutionResponse> = {}): SolutionResponse {
  return {
    id: 'eeee1111-eeee-4eee-8eee-eeeeeeeeeee1',
    issue_id: 'dddd1111-dddd-4ddd-8ddd-ddddddddddd1',
    author: {
      id: OTHER_USER.id,
      username: OTHER_USER.username,
      display_name: OTHER_USER.display_name,
      avatar_url: null,
      followed_by_me: false,
    },
    body_md: 'Check the tokenizer truncation limit first.',
    is_accepted: false,
    accepted_at: null,
    created_at: '2026-12-01T11:00:00Z',
    edited_at: null,
    ...overrides,
  };
}

function makeDetail(overrides: Partial<IssueResponse> = {}): IssueResponse {
  const summary = makeSummary(overrides);
  return {
    ...summary,
    body_md: '## Observed behavior\n\nRecall drops when a query spans two paragraphs.',
    media: [],
    accepted_solution: null,
    ...overrides,
  };
}

function makeReply(overrides: Partial<IssueReplyResponse> = {}): IssueReplyResponse {
  return {
    id: 'ffff1111-ffff-4fff-8fff-fffffffffff1',
    parent_id: null,
    author: {
      id: OTHER_USER.id,
      username: OTHER_USER.username,
      display_name: OTHER_USER.display_name,
      avatar_url: null,
      followed_by_me: false,
    },
    body: 'Same behavior observed on `bge-large`.',
    created_at: '2026-12-01T10:30:00Z',
    edited_at: null,
    deleted_at: null,
    reply_count: 0,
    ...overrides,
  };
}

type ApiHandler = (
  path: string,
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
    if (parsed.pathname.endsWith('/tags') && (!init?.method || init.method === 'GET')) {
      return Promise.resolve(jsonResponse({ items: TAGS }));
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

describe('Issues UI (WBS-7.2)', () => {
  beforeEach(() => {
    mockDesktopViewport(false);
  });

  it('filters issues by tag and status, clears filters, and paginates with Load more (FR-40)', async () => {
    const openEval = makeSummary({
      id: 'iss-1',
      title: 'Recall drop on long queries',
      status: 'open',
    });
    const closedRag = makeSummary({
      id: 'iss-2',
      title: 'Split near-duplicate prompts',
      status: 'closed',
      closed_at: '2026-12-01T12:00:00Z',
      tags: [TAGS[1]],
    });
    const extraOpen = makeSummary({
      id: 'iss-3',
      title: 'Quantization calibration dataset size',
      status: 'open',
      tags: [TAGS[4]],
    });

    const queries: Array<{ tag: string | null; status: string | null; cursor: string | null }> = [];

    installApi(OTHER_USER, (path, init, parsed) => {
      if (path.endsWith('/v1/issues') && (!init?.method || init.method === 'GET')) {
        const tag = parsed.searchParams.get('tag_id');
        const status = parsed.searchParams.get('status');
        const cursor = parsed.searchParams.get('cursor');
        queries.push({ tag, status, cursor });

        const filtered = [openEval, closedRag].filter((item) => {
          if (tag && !item.tags.some((t) => t.id === tag)) return false;
          if (status && item.status !== status) return false;
          return true;
        });

        if (!tag && !status) {
          if (!cursor) {
            return jsonResponse({ items: [openEval, closedRag], next_cursor: 'page-2' });
          }
          return jsonResponse({ items: [extraOpen], next_cursor: null });
        }
        return jsonResponse({ items: filtered, next_cursor: null });
      }
      return undefined;
    });

    const router = renderApp(['/issues']);
    const status = (name: string) =>
      within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name });

    // The list opens on the open issues.
    expect(await screen.findByText('Recall drop on long queries')).toBeInTheDocument();
    expect(screen.queryByText('Split near-duplicate prompts')).not.toBeInTheDocument();
    expect(status('Open')).toHaveAttribute('aria-pressed', 'true');
    expect(queries.every((q) => q.status === 'open')).toBe(true);

    // All shows both and marks the closed one.
    fireEvent.click(status('All'));
    const closedTitle = await screen.findByText('Split near-duplicate prompts');
    expect(router.state.location.search).toBe('?status=all');
    expect(screen.getByText('Recall drop on long queries')).toBeInTheDocument();
    const closedRow = closedTitle.closest('article')!;
    expect(within(closedRow).getByText(/, closed$/)).toBeInTheDocument();
    const tile = (row: Element) => row.querySelector('.aic-rec-item-tile svg')!.innerHTML;
    const openRow = screen.getByText('Recall drop on long queries').closest('article')!;
    expect(tile(closedRow)).not.toBe(tile(openRow));

    // Load more page 2
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Quantization calibration dataset size')).toBeInTheDocument();

    // Filter by status=closed and tag=RAG
    fireEvent.click(status('Closed'));
    fireEvent.change(screen.getByLabelText('Tag'), { target: { value: TAGS[1].id } });

    expect(await screen.findByText('Split near-duplicate prompts')).toBeInTheDocument();
    expect(screen.queryByText('Recall drop on long queries')).not.toBeInTheDocument();
    expect(queries.some((q) => q.tag === TAGS[1].id && q.status === 'closed')).toBe(true);

    expect(router.state.location.search).toBe(`?tag=${TAGS[1].id}&status=closed`);

    // The chosen tag takes the list's place, with focus; taking it off keeps the status.
    const chip = screen.getByRole('button', { name: `Remove tag ${TAGS[1].name}` });
    expect(chip).toHaveFocus();
    fireEvent.click(chip);
    await waitFor(() => expect(router.state.location.search).toBe('?status=closed'));
    expect(screen.getByLabelText('Tag')).toHaveFocus();

    fireEvent.click(status('Open'));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await screen.findByText('Recall drop on long queries')).toBeInTheDocument();
  });

  it('validates create/edit form, enforces tag bounds & leave guard, and renders live preview (FR-30, FR-36)', async () => {
    mockDesktopViewport(true);
    let createdPayload: Record<string, unknown> | null = null;
    const savedIssue = makeDetail({ id: 'iss-created', title: 'New embedding dimension issue' });

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues') && init?.method === 'POST') {
        createdPayload = JSON.parse(String(init.body));
        return jsonResponse(savedIssue, 201);
      }
      if (path.endsWith('/issues/iss-created')) {
        return jsonResponse(savedIssue);
      }
      if (path.endsWith('/issues/iss-created/solutions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (path.endsWith('/issues/iss-created/replies')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderApp(['/issues/new']);

    const titleInput = await screen.findByLabelText(/Title/i);
    const bodyInput = screen.getByLabelText(/Description in Markdown/i);

    // Live preview updates immediately
    fireEvent.change(bodyInput, { target: { value: 'Compare **cosine** vs dot product.' } });
    expect(await screen.findByText('cosine')).toBeInTheDocument();

    // Cancel triggers ConfirmModal leave guard when dirty
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

    // Empty title + zero tags shows field errors
    fireEvent.click(screen.getByRole('button', { name: 'Open issue' }));
    expect(screen.getByText('Title is required.')).toBeInTheDocument();
    expect(screen.getByText('Add at least 1 tag.')).toBeInTheDocument();

    // Fill title and add 1..ISSUE_MAX_TAGS tags
    fireEvent.change(titleInput, { target: { value: 'New embedding dimension issue' } });
    const tagInput = screen.getByRole('combobox', { name: /^Tags/i });
    for (let i = 0; i < ISSUE_MAX_TAGS; i += 1) {
      await pickTag(/^Tags/i, TAGS[i].name);
    }
    expect(tagInput).toHaveAttribute('readonly');

    // Remove 1 tag and submit
    fireEvent.click(screen.getByRole('button', { name: `Remove tag ${TAGS[4].name}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Open issue' }));

    expect(
      await screen.findByRole('heading', { name: 'New embedding dimension issue' }),
    ).toBeInTheDocument();
    expect(createdPayload).toMatchObject({
      title: 'New embedding dimension issue',
      body_md: 'Compare **cosine** vs dot product.',
    });
  });

  it('shows uploaded images, and takes one pasted while the title has focus (FR-30)', async () => {
    const issue = makeDetail({
      id: 'iss-img',
      body_md: '![Loss curve](media:m1)',
      media: [
        {
          id: 'm1',
          kind: 'image',
          content_type: 'image/png',
          size_bytes: 10,
          url: 'https://files.test/m1.png?sig=1',
        },
      ],
    });
    installApi(AUTHOR_USER, (path) => {
      if (path.endsWith('/issues/iss-img')) {
        return jsonResponse(issue);
      }
      return /\/issues\/iss-img\/(solutions|replies)$/.test(path)
        ? jsonResponse({ items: [], next_cursor: null })
        : undefined;
    });

    const router = renderApp(['/issues/iss-img']);
    expect(await screen.findByRole('img', { name: 'Loss curve' })).toHaveAttribute(
      'src',
      'https://files.test/m1.png?sig=1',
    );

    await act(() => router.navigate('/issues/new'));
    fireEvent.paste(await screen.findByLabelText(/Title/i), {
      clipboardData: {
        files: [new File(['x'], 'trace.png', { type: 'image/png' })],
        types: ['Files'],
        getData: () => '',
      },
    });
    expect(await screen.findByText(/trace\.png/)).toBeInTheDocument();
  });

  it('supports accept, replace, clear, close & reopen while preserving accepted solution, and hides closed forms (FR-34, FR-35)', async () => {
    const sol1 = makeSolution({
      id: 'sol-1',
      author: { ...OTHER_USER, followed_by_me: false },
      body_md: 'First proposed solution',
      created_at: '2026-12-01T11:00:00Z',
    });
    const sol2 = makeSolution({
      id: 'sol-2',
      author: { ...AUTHOR_USER, followed_by_me: false },
      body_md: 'Second proposed solution',
      created_at: '2026-12-01T12:00:00Z',
    });

    let issueState = makeDetail({
      id: 'iss-lifecycle',
      solution_count: 2,
      accepted_solution: null,
    });
    let solutionsState = [sol2, sol1];

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues/iss-lifecycle') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueState);
      }
      if (
        path.endsWith('/issues/iss-lifecycle/solutions') &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({ items: solutionsState, next_cursor: null });
      }
      if (
        path.endsWith('/issues/iss-lifecycle/replies') &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (path.endsWith('/issues/iss-lifecycle/accepted-solution') && init?.method === 'PUT') {
        const { solution_id } = JSON.parse(String(init.body));
        const chosen = solutionsState.find((s) => s.id === solution_id)!;
        const accepted = { ...chosen, is_accepted: true, accepted_at: '2026-12-01T13:00:00Z' };
        solutionsState = solutionsState.map((s) =>
          s.id === solution_id ? accepted : { ...s, is_accepted: false, accepted_at: null },
        );
        issueState = { ...issueState, accepted_solution: accepted };
        return jsonResponse(
          { issue_id: issueState.id, accepted_solution: accepted },
          issueState.accepted_solution ? 200 : 201,
        );
      }
      if (path.endsWith('/issues/iss-lifecycle/accepted-solution') && init?.method === 'DELETE') {
        solutionsState = solutionsState.map((s) => ({
          ...s,
          is_accepted: false,
          accepted_at: null,
        }));
        issueState = { ...issueState, accepted_solution: null };
        return jsonResponse({ issue_id: issueState.id, accepted_solution: null });
      }
      if (path.endsWith('/issues/iss-lifecycle/status') && init?.method === 'PUT') {
        const { status } = JSON.parse(String(init.body));
        issueState = {
          ...issueState,
          status,
          closed_at: status === 'closed' ? '2026-12-01T14:00:00Z' : null,
        };
        return jsonResponse(issueState);
      }
      if (path.endsWith('/issue-solutions/sol-2') && init?.method === 'DELETE') {
        solutionsState = solutionsState.filter((s) => s.id !== 'sol-2');
        issueState = {
          ...issueState,
          solution_count: solutionsState.length,
          accepted_solution:
            issueState.accepted_solution?.id === 'sol-2' ? null : issueState.accepted_solution,
        };
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    renderApp(['/issues/iss-lifecycle']);

    // Both solutions appear in paged list initially
    expect(await screen.findByText('First proposed solution')).toBeInTheDocument();
    expect(screen.getByText('Second proposed solution')).toBeInTheDocument();

    // Accept sol-2 (top-most Accept button belongs to sol-2 since newest-first)
    const acceptButtons = screen.getAllByRole('button', { name: /^Accept solution by /i });
    fireEvent.click(acceptButtons[0]);

    // Pinned accepted banner appears and sol-2 text is NOT duplicated!
    expect(
      await screen.findByRole('article', { name: 'Accepted solution by Mira Chen' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Second proposed solution')).toHaveLength(1);
    expect(screen.getAllByText('First proposed solution')).toHaveLength(1);

    // Replace accepted solution with sol-1
    fireEvent.click(screen.getByRole('button', { name: 'Accept solution by Alperen KARA' }));
    expect(
      await screen.findByRole('article', { name: 'Accepted solution by Alperen KARA' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('First proposed solution')).toHaveLength(1);
    expect(screen.getAllByText('Second proposed solution')).toHaveLength(1);

    // Close issue -> forms & Edit hide, read-only banner shows, accepted solution stays pinned,
    // AND author can still delete their own solution `sol-2`!
    fireEvent.click(screen.getByRole('button', { name: 'Close issue' }));
    expect(
      await screen.findByText(/This issue is closed, so it takes no new replies/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Propose a solution/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Add a reply/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole('article', { name: 'Accepted solution by Alperen KARA' }),
    ).toBeInTheDocument();

    // Own solution (sol-2) still has Delete button while closed; ConfirmModal deletes it
    const sol2Card = screen.getByRole('article', { name: 'Solution by Mira Chen' });
    fireEvent.click(within(sol2Card).getByRole('button', { name: 'Delete solution by Mira Chen' }));
    expect(screen.getByRole('heading', { name: 'Delete this solution?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete solution' }));
    await waitFor(() => {
      expect(screen.queryByText('Second proposed solution')).not.toBeInTheDocument();
    });

    // Reopen issue -> accepted solution stays accepted (FR-35) and Clear works
    fireEvent.click(screen.getAllByRole('button', { name: 'Reopen issue' })[0]);
    await waitFor(() => {
      expect(
        screen.queryByText(/This issue is closed, so it takes no new replies/),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole('article', { name: 'Accepted solution by Alperen KARA' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Propose a solution/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear accepted solution' }));
    await waitFor(() => {
      expect(screen.queryByRole('article', { name: /^Accepted solution/ })).not.toBeInTheDocument();
    });
  });

  it('renders [deleted] reply placeholders with children intact and preserves unsent text on 409 conflict (FR-38)', async () => {
    const parentReply = makeReply({
      id: 'rep-parent',
      author: { ...OTHER_USER, followed_by_me: false },
      body: 'Parent note from Alperen',
      reply_count: 1,
    });
    const childReply = makeReply({
      id: 'rep-child',
      parent_id: 'rep-parent',
      author: { ...AUTHOR_USER, followed_by_me: false },
      body: 'Child follow-up from Mira',
      reply_count: 0,
    });

    let issueState = makeDetail({ id: 'iss-thread', reply_count: 2 });
    let rootReplies = [parentReply];

    installApi(OTHER_USER, (path, init) => {
      if (path.endsWith('/issues/iss-thread') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueState);
      }
      if (path.endsWith('/issues/iss-thread/solutions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (path.endsWith('/issues/iss-thread/replies') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: rootReplies, next_cursor: null });
      }
      if (path.endsWith('/issue-replies/rep-parent/replies')) {
        return jsonResponse({ items: [childReply], next_cursor: null });
      }
      if (path.endsWith('/issue-replies/rep-parent') && init?.method === 'DELETE') {
        rootReplies = [
          {
            ...parentReply,
            author: null,
            body: null,
            deleted_at: '2026-12-01T15:00:00Z',
          },
        ];
        return new Response(null, { status: 204 });
      }
      if (
        path.endsWith('/issues/iss-thread/solutions') === false &&
        path.endsWith('/issues/iss-thread/replies') &&
        init?.method === 'POST'
      ) {
        issueState = { ...issueState, status: 'closed', closed_at: '2026-12-01T16:00:00Z' };
        return jsonResponse({ detail: 'This issue is closed.' }, 409);
      }
      return undefined;
    });

    renderApp(['/issues/iss-thread']);

    // Expand children, then delete parent -> turns into [deleted] placeholder with child still shown
    expect(await screen.findByText('Parent note from Alperen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View 1 reply' }));
    expect(await screen.findByText('Child follow-up from Mira')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete reply by Alperen KARA' }));
    expect(screen.getByRole('heading', { name: 'Delete this reply?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete reply' }));

    expect(await screen.findByText('[deleted]')).toBeInTheDocument();
    expect(screen.queryByText('Parent note from Alperen')).not.toBeInTheDocument();
    expect(screen.getByText('Child follow-up from Mira')).toBeInTheDocument();

    // Concurrent 409 conflict while posting a reply shows 409 error, switches to closed read-only view,
    // AND preserves the unsent draft text visibly without duplicate alerts.
    const replyBox = screen.getByLabelText(/Add a reply/i);
    fireEvent.change(replyBox, { target: { value: 'Unsent follow-up note' } });
    const replyForm = replyBox.closest('form')!;
    fireEvent.click(within(replyForm).getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText('This issue is closed.')).toBeInTheDocument();
    expect(screen.getAllByText('This issue is closed.')).toHaveLength(1);
    expect(
      await screen.findByText(/This issue is closed, so it takes no new replies/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Preserved unsent reply draft/i)).toHaveValue(
      'Unsent follow-up note',
    );
  });

  it('keeps unsent edits on 409, scopes preservation per issue across navigation, and keeps own reply deletable after close while editing', async () => {
    let issueA = makeDetail({ id: 'iss-edit-409', title: 'Initial issue title' });
    const issueB = makeDetail({
      id: 'iss-closed-b',
      title: 'Already closed B',
      status: 'closed',
      closed_at: '2026-12-01T15:00:00Z',
    });

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues/iss-edit-409') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueA);
      }
      if (path.endsWith('/issues/iss-edit-409') && init?.method === 'PATCH') {
        issueA = {
          ...issueA,
          status: 'closed',
          closed_at: '2026-12-01T16:30:00Z',
        };
        return jsonResponse({ detail: 'Issue is closed. Reopen it first.' }, 409);
      }
      if (path.endsWith('/issues/iss-closed-b') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueB);
      }
      return undefined;
    });

    const router = renderApp(['/issues/iss-edit-409/edit']);

    const titleInput = await screen.findByLabelText(/Title/i);
    fireEvent.change(titleInput, { target: { value: 'Updated title while closed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Issue is closed. Reopen it first.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    });
    expect(screen.getByLabelText(/Title/i)).toHaveValue('Updated title while closed');
    expect(screen.getByLabelText(/Title/i)).toHaveAttribute('readonly');

    await router.navigate('/issues/iss-closed-b/edit');
    const discardBtn = await screen.findByRole('button', { name: 'Discard changes' });
    fireEvent.click(discardBtn);
    expect(await screen.findByText('This issue is closed')).toBeInTheDocument();
  });

  it('keeps own reply deletable when issue closes while inline edit is open', async () => {
    const ownReply = makeReply({
      id: 'rep-own-editing',
      author: { ...AUTHOR_USER, followed_by_me: false },
      body: 'Reply currently being edited',
      reply_count: 0,
    });
    let issueState = makeDetail({ id: 'iss-close-edit', reply_count: 1 });
    let repliesState = [ownReply];

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues/iss-close-edit') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueState);
      }
      if (path.endsWith('/issues/iss-close-edit/solutions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (path.endsWith('/issues/iss-close-edit/replies')) {
        return jsonResponse({ items: repliesState, next_cursor: null });
      }
      if (path.endsWith('/issues/iss-close-edit/status') && init?.method === 'PUT') {
        issueState = { ...issueState, status: 'closed', closed_at: '2026-12-01T16:40:00Z' };
        return jsonResponse(issueState);
      }
      if (path.endsWith('/issue-replies/rep-own-editing') && init?.method === 'DELETE') {
        repliesState = [];
        issueState = { ...issueState, reply_count: 0 };
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    renderApp(['/issues/iss-close-edit']);

    expect(await screen.findByText('Reply currently being edited')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit reply by Mira Chen' }));
    expect(screen.getByRole('button', { name: 'Delete reply by Mira Chen' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Close issue' }));
    expect(
      await screen.findByText(/This issue is closed, so it takes no new replies/),
    ).toBeInTheDocument();

    const deleteButton = screen.getByRole('button', { name: 'Delete reply by Mira Chen' });
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);
    fireEvent.click(screen.getByRole('button', { name: 'Delete reply' }));
    await waitFor(() => {
      expect(screen.queryByText('Reply currently being edited')).not.toBeInTheDocument();
    });
  });

  it('deletes the accepted solution with FR-39 warning, preserves solution 409 draft, and handles leaf/closed replies cleanly', async () => {
    const acceptedSol = makeSolution({
      id: 'sol-acc',
      author: { ...AUTHOR_USER, followed_by_me: false },
      body_md: 'Accepted answer from Mira',
      is_accepted: true,
      accepted_at: '2026-12-01T12:00:00Z',
    });
    const parentReply = makeReply({
      id: 'rep-open-parent',
      author: { ...OTHER_USER, followed_by_me: false },
      body: 'Open parent comment',
      reply_count: 1,
    });
    const leafChild = makeReply({
      id: 'rep-leaf-child',
      parent_id: 'rep-open-parent',
      author: { ...AUTHOR_USER, followed_by_me: false },
      body: 'Leaf reply by Mira',
      reply_count: 0,
    });

    let issueState = makeDetail({
      id: 'iss-edge',
      solution_count: 1,
      reply_count: 2,
      accepted_solution: acceptedSol,
    });
    let solutionsState = [acceptedSol];
    let rootReplies = [parentReply];
    let childReplies = [leafChild];
    let deletedLeafChildGets = 0;

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues/iss-edge') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(issueState);
      }
      if (path.endsWith('/issues/iss-edge/solutions') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: solutionsState, next_cursor: null });
      }
      if (path.endsWith('/issues/iss-edge/solutions') && init?.method === 'POST') {
        issueState = { ...issueState, status: 'closed', closed_at: '2026-12-01T17:00:00Z' };
        return jsonResponse({ detail: 'Issue closed before solution submit.' }, 409);
      }
      if (path.endsWith('/issue-solutions/sol-acc') && init?.method === 'DELETE') {
        solutionsState = [];
        issueState = { ...issueState, solution_count: 0, accepted_solution: null };
        return new Response(null, { status: 204 });
      }
      if (path.endsWith('/issues/iss-edge/replies') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: rootReplies, next_cursor: null });
      }
      if (path.endsWith('/issue-replies/rep-open-parent/replies')) {
        return jsonResponse({ items: childReplies, next_cursor: null });
      }
      if (path.endsWith('/issue-replies/rep-leaf-child/replies')) {
        deletedLeafChildGets += 1;
        return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }
      if (
        path.endsWith('/issue-replies/rep-open-parent/replies') === false &&
        path.endsWith('/issues/iss-edge/replies') &&
        init?.method === 'POST'
      ) {
        return undefined;
      }
      if (path.endsWith('/issue-replies/rep-leaf-child') && init?.method === 'DELETE') {
        childReplies = [];
        rootReplies = [{ ...parentReply, reply_count: 0 }];
        issueState = { ...issueState, reply_count: 1 };
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    renderApp(['/issues/iss-edge']);

    // Delete accepted solution -> shows FR-39 warning copy and removes pinned banner
    const acceptedCard = await screen.findByRole('article', {
      name: 'Accepted solution by Mira Chen',
    });
    fireEvent.click(
      within(acceptedCard).getByRole('button', { name: 'Delete solution by Mira Chen' }),
    );
    expect(
      screen.getByText(
        /This is currently the accepted solution\. Deleting it will leave the issue/i,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete solution' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('article', { name: 'Accepted solution by Mira Chen' }),
      ).not.toBeInTheDocument();
    });

    // Propose a solution hits 409 -> issue refreshes to closed AND solution draft stays visible
    const solutionInput = screen.getByLabelText(/Propose a solution/i);
    fireEvent.change(solutionInput, { target: { value: 'Unsent solution text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose solution' }));

    expect(await screen.findByText('Issue closed before solution submit.')).toBeInTheDocument();
    expect(
      await screen.findByText(/This issue is closed, so it takes no new replies/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Preserved unsent solution draft/i)).toHaveValue(
      'Unsent solution text',
    );

    // While closed, expand parent reply and delete own leaf reply cleanly without 404 refetch on leaf children
    fireEvent.click(screen.getByRole('button', { name: 'View 1 reply' }));
    expect(await screen.findByText('Leaf reply by Mira')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reply to /i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete reply by Mira Chen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete reply' }));
    await waitFor(() => {
      expect(screen.queryByText('Leaf reply by Mira')).not.toBeInTheDocument();
    });
    expect(deletedLeafChildGets).toBe(0);
  });

  it('preserves child reply draft even if parent reply was hard-deleted (409)', async () => {
    const parentReply = makeReply({
      id: 'rep-gone',
      author: { ...OTHER_USER, followed_by_me: false },
      body: 'Parent about to be deleted',
      reply_count: 0,
    });
    let rootReplies = [parentReply];

    installApi(AUTHOR_USER, (path, init) => {
      if (path.endsWith('/issues/iss-parent-409') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makeDetail({ id: 'iss-parent-409', reply_count: 1 }));
      }
      if (path.endsWith('/issues/iss-parent-409/solutions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (
        path.endsWith('/issues/iss-parent-409/replies') &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({ items: rootReplies, next_cursor: null });
      }
      if (path.endsWith('/issues/iss-parent-409/replies') && init?.method === 'POST') {
        rootReplies = [];
        return jsonResponse({ detail: 'Cannot reply to a deleted reply.' }, 409);
      }
      return undefined;
    });

    renderApp(['/issues/iss-parent-409']);
    expect(await screen.findByText('Parent about to be deleted')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reply to Alperen KARA' }));
    const nestedBox = screen.getByRole('textbox', { name: 'Reply to Alperen KARA' });
    fireEvent.change(nestedBox, { target: { value: 'Nested reply saved on 409' } });
    fireEvent.click(within(nestedBox.closest('form')!).getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText('Cannot reply to a deleted reply.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Preserved unsent reply draft/i)).toHaveValue(
      'Nested reply saved on 409',
    );
  });

  it('renders formatted API validation error on invalid issue id (422)', async () => {
    installApi(AUTHOR_USER, (path) => {
      if (path.endsWith('/issues/not-a-uuid')) {
        return jsonResponse({ detail: 'Invalid issue identifier.' }, 422);
      }
      return undefined;
    });

    renderApp(['/issues/not-a-uuid']);
    expect(await screen.findByText('Could not load the issue')).toBeInTheDocument();
    expect(screen.getByText('Invalid issue identifier.')).toBeInTheDocument();
  });

  it('lists the member issues on the Profile Issues tab (FR-05, FR-31)', async () => {
    const miraIssue = makeSummary({ id: 'iss-profile-1', title: 'Attention mask edge case' });

    installApi(AUTHOR_USER, (path) => {
      if (path.endsWith(`/users/by-username/${AUTHOR_USER.username}`)) {
        return jsonResponse(MIRA_PROFILE);
      }
      if (path.endsWith(`/users/${AUTHOR_USER.id}/issues`)) {
        return jsonResponse({ items: [miraIssue], next_cursor: null });
      }
      return undefined;
    });

    renderApp(['/profile/issues']);

    expect(await screen.findByRole('heading', { name: 'Mira Chen' })).toBeInTheDocument();
    expect(await screen.findByText('Attention mask edge case')).toBeInTheDocument();
    expect(screen.queryByText(/once issue discussions are available/i)).not.toBeInTheDocument();
  });
});
