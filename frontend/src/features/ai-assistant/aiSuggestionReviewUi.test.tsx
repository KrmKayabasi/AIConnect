import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from '@/app/router';
import { AuthProvider } from '@features/account';
import { PostComposerPage, PostDetailPage, PostEditPage } from '@features/feed';
import type { UserResponse } from '@/types/account';
import type { AINoticeResponse, AIRequestResponse, AISuggestionResponse } from '@/types/ai';
import type { MediaResponse, PostResponse } from '@/types/feed';
import { NOTES_PROMPT_PREFIX, TIGHTEN_PROMPT } from './aiTasks';
import { AiDiffView, AiSuggestionCard, clearComposerSessionStore } from './index';

let mockUploadHandler: (file: File) => MediaResponse | Promise<MediaResponse> = (file) => ({
  id: `m-${file.name}`,
  kind: file.type.startsWith('video/') ? 'video' : 'image',
  content_type: file.type || 'image/png',
  size_bytes: file.size || 2048,
  url: `https://cdn.test/${file.name}`,
});

vi.mock('@shared/api/upload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@shared/api/upload')>();
  return {
    ...actual,
    uploadFile: vi.fn((_path: string, file: File) => Promise.resolve(mockUploadHandler(file))),
  };
});

const ME: UserResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'mira',
  email: 'mira@example.com',
  display_name: 'Mira Chen',
  role: 'member',
  avatar_url: null,
};

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeFile(name: string, type: string, size = 2048): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function makeNotice(acknowledgedAt: string | null = '2026-12-10T10:00:00Z'): AINoticeResponse {
  return {
    text: 'Your prompt and selected content are sent to an external AI model provider. Review all output before sharing.',
    acknowledged_at: acknowledgedAt,
  };
}

function makeRequest(overrides: Partial<AIRequestResponse> = {}): AIRequestResponse {
  return {
    id: 'req-1',
    kind: 'post_draft',
    status: 'pending',
    created_at: '2026-12-14T10:00:00Z',
    completed_at: null,
    error_code: null,
    error_detail: null,
    suggestion_ids: [],
    ...overrides,
  };
}

function makeSuggestion(overrides: Partial<AISuggestionResponse> = {}): AISuggestionResponse {
  return {
    id: 'sug-1',
    request_id: 'req-1',
    kind: 'post_draft',
    content: 'Structured AI draft body',
    status: 'pending',
    created_at: '2026-12-14T10:00:02Z',
    decided_at: null,
    resulting_post_id: null,
    source_post_id: null,
    ai_generated: true,
    source_text: null,
    diff: null,
    ...overrides,
  };
}

function makePost(overrides: Partial<PostResponse> = {}): PostResponse {
  return {
    id: 'post-1',
    author: {
      id: ME.id,
      username: ME.username,
      display_name: ME.display_name,
      avatar_url: null,
      followed_by_me: false,
    },
    body: 'Sample post',
    media: [],
    created_at: '2026-12-14T09:00:00Z',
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

function installApi(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const handled = handler(url, init);
    if (handled) {
      return Promise.resolve(handled);
    }
    if (url.endsWith('/auth/refresh')) {
      return Promise.resolve(
        jsonResponse({
          access_token: 'jwt-token',
          token_type: 'bearer',
          expires_in: 900,
          user: ME,
        }),
      );
    }
    if (url.endsWith('/users/me')) {
      return Promise.resolve(jsonResponse(ME));
    }
    if (url.includes('/feed')) {
      return Promise.resolve(jsonResponse({ items: [], next_cursor: null }));
    }
    return Promise.resolve(jsonResponse({ detail: `Unhandled URL: ${url}` }, 500));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderRoutes(routes: RouteObject[], initialEntries: string[]) {
  const router = createMemoryRouter(routes, { initialEntries });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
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

describe('WBS-10.4b AI suggestion review panel & composer integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearComposerSessionStore();
    mockUploadHandler = (file) => ({
      id: `m-${file.name}`,
      kind: file.type.startsWith('video/') ? 'video' : 'image',
      content_type: file.type || 'image/png',
      size_bytes: file.size || 2048,
      url: `https://cdn.test/${file.name}`,
    });
  });

  afterEach(() => {
    cleanup();
    clearComposerSessionStore();
  });

  it('gates the request form behind the first-use notice until acknowledged and hides it afterwards (FR-69)', async () => {
    let notice = makeNotice(null);

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(notice);
      }
      if (url.endsWith('/users/me/ai-notice') && init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({ acknowledged: true });
        notice = makeNotice('2026-12-14T10:15:00Z');
        return jsonResponse(notice);
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/new', element: <PostComposerPage /> }], ['/posts/new']);

    expect(await screen.findByText('Before your first AI request')).toBeInTheDocument();
    expect(screen.getByText(notice.text)).toBeInTheDocument();
    expect(screen.queryByLabelText('Your notes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge' }));

    await waitFor(() => {
      expect(screen.queryByText('Before your first AI request')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Your notes')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    });

    cleanup();

    // Returning later when the notice is already acknowledged does not show it again.
    renderRoutes([{ path: '/posts/new', element: <PostComposerPage /> }], ['/posts/new']);
    await waitFor(() => {
      expect(screen.getByLabelText('Your notes')).toBeInTheDocument();
    });
    expect(screen.queryByText('Before your first AI request')).not.toBeInTheDocument();
  });

  it('keeps the composer editable while AI requests run, supports notice -> draft -> Accept -> Publish with AI-assisted badge, and supports image inference', async () => {
    const postPayloads: Array<Record<string, unknown>> = [];
    const createdPosts = new Map<string, PostResponse>();
    let requests: AIRequestResponse[] = [];
    let suggestions: AISuggestionResponse[] = [];
    let pollStep = 0;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (body.kind === 'media_inference') {
          const req = makeRequest({
            id: 'req-img-1',
            kind: 'media_inference',
            status: 'completed',
            completed_at: '2026-12-14T10:01:00Z',
            suggestion_ids: ['sug-img-1'],
          });
          requests = [req, ...requests];
          suggestions = [
            makeSuggestion({
              id: 'sug-img-1',
              request_id: 'req-img-1',
              kind: 'media_inference',
              content: 'Alt caption: throughput rises 2x across quantized checkpoints.',
            }),
            ...suggestions,
          ];
          return jsonResponse(req, 201);
        }

        pollStep = 1;
        const draftReq = makeRequest({ id: 'req-draft-1', kind: 'post_draft', status: 'pending' });
        requests = [draftReq, ...requests];
        return jsonResponse(draftReq, 201);
      }
      if (url.includes('/ai/requests') && (!init?.method || init.method === 'GET')) {
        if (pollStep === 1) {
          pollStep = 2;
          requests = requests.map((item) =>
            item.id === 'req-draft-1' ? { ...item, status: 'running' } : item,
          );
        } else if (pollStep === 2) {
          pollStep = 3;
          requests = requests.map((item) =>
            item.id === 'req-draft-1'
              ? {
                  ...item,
                  status: 'completed',
                  completed_at: '2026-12-14T10:02:00Z',
                  suggestion_ids: ['sug-draft-1'],
                }
              : item,
          );
          suggestions = [
            makeSuggestion({
              id: 'sug-draft-1',
              request_id: 'req-draft-1',
              content: 'Benchmark summary: p95 stayed below 180 ms.',
            }),
            ...suggestions,
          ];
        }
        return jsonResponse({ items: requests, next_cursor: null });
      }
      if (url.includes('/ai/suggestions/sug-draft-1') && init?.method === 'PATCH') {
        suggestions = suggestions.filter((s) => s.id !== 'sug-draft-1');
        return jsonResponse(
          makeSuggestion({
            id: 'sug-draft-1',
            request_id: 'req-draft-1',
            status: 'accepted',
            content: 'Benchmark summary: p95 stayed below 180 ms.',
          }),
        );
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: suggestions, next_cursor: null });
      }
      if (url.endsWith('/posts') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        postPayloads.push(parsed);
        const created = makePost({
          id: 'post-new-1',
          body: String(parsed.body ?? ''),
          ai_assisted: Boolean(parsed.ai_suggestion_id),
        });
        createdPosts.set(created.id, created);
        return jsonResponse(created, 201);
      }
      if (url.endsWith('/posts/post-new-1')) {
        return jsonResponse(createdPosts.get('post-new-1'));
      }
      return undefined;
    });

    renderRoutes(
      [
        { path: '/posts/new', element: <PostComposerPage aiPollIntervalMs={25} /> },
        { path: '/posts/:postId', element: <PostDetailPage /> },
      ],
      ['/posts/new'],
    );

    // Only the tasks that fit an empty post are offered
    await screen.findByLabelText('Your notes');
    expect(screen.queryByRole('button', { name: 'Tighten my text' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pull numbers from my charts' }),
    ).not.toBeInTheDocument();

    // Attach an image -> the chart task appears and one click produces an inference suggestion
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: { files: [makeFile('chart.png', 'image/png')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Pull numbers from my charts' }));
    expect(
      await screen.findByText('Alt caption: throughput rises 2x across quantized checkpoints.'),
    ).toBeInTheDocument();

    // Request a draft while the composer stays editable (NFR-15)
    fireEvent.click(screen.getByRole('button', { name: 'Ask something else' }));
    expect(screen.getByText('Suggestion ready')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your notes'), {
      target: { value: 'Summarize benchmark latency' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Composer remains editable while request runs and before Accept
    const postTextarea = screen.getByLabelText('Post text');
    fireEvent.change(postTextarea, { target: { value: 'User manual draft remains editable' } });
    expect(postTextarea).toHaveValue('User manual draft remains editable');

    // Once completed, Accept fills composer with suggestion text and never publishes automatically
    await waitFor(() => {
      expect(screen.getByText('Benchmark summary: p95 stayed below 180 ms.')).toBeInTheDocument();
      expect(screen.getAllByText('AI-generated').length).toBeGreaterThanOrEqual(1);
    });
    expect(postPayloads).toHaveLength(0);

    const draftCard = screen.getByTestId('ai-suggestion-sug-draft-1');
    fireEvent.click(within(draftCard).getByRole('button', { name: 'Use this' }));

    await waitFor(() => {
      expect(postTextarea).toHaveValue('Benchmark summary: p95 stayed below 180 ms.');
    });
    expect(postPayloads).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('AI-assisted')).toBeInTheDocument();
    expect(postPayloads[0]).toMatchObject({
      body: 'Benchmark summary: p95 stayed below 180 ms.',
      ai_suggestion_id: 'sug-draft-1',
    });
  });

  it('shows failed requests with Retry sending identical inputs and supports cancelling slow requests without generating suggestions (FR-62, FR-63)', async () => {
    const submittedPayloads: Array<Record<string, unknown>> = [];
    let reqCounter = 0;
    let requests: AIRequestResponse[] = [];
    let cancelledId: string | null = null;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        reqCounter += 1;
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        submittedPayloads.push(parsed);
        const created = makeRequest({
          id: `req-${reqCounter}`,
          kind: (parsed.kind as AIRequestResponse['kind']) ?? 'post_draft',
          status: reqCounter === 1 ? 'failed' : reqCounter === 2 ? 'pending' : 'running',
          error_detail: reqCounter === 1 ? 'The AI model timed out before answering.' : null,
        });
        requests = [created, ...requests];
        return jsonResponse(created, 201);
      }
      const cancelMatch = url.match(/\/ai\/requests\/(req-\d+)\/status$/);
      if (cancelMatch && init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({ status: 'cancelled' });
        cancelledId = cancelMatch[1];
        requests = requests.map((item) =>
          item.id === cancelledId
            ? { ...item, status: 'cancelled', completed_at: '2026-12-14T10:05:00Z' }
            : item,
        );
        return jsonResponse(requests.find((item) => item.id === cancelledId));
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: requests, next_cursor: null });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes(
      [{ path: '/posts/new', element: <PostComposerPage aiPollIntervalMs={5000} /> }],
      ['/posts/new'],
    );

    fireEvent.change(await screen.findByLabelText('Your notes'), {
      target: { value: 'Compare FP8 and INT4 throughput' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // 1. Failed request shows Failed badge, safe error message, and Retry
    const failedItem = await screen.findByTestId('ai-request-req-1');
    expect(within(failedItem).getByText('This did not finish')).toBeInTheDocument();
    expect(
      within(failedItem).getByText('The AI model timed out before answering.'),
    ).toBeInTheDocument();

    fireEvent.click(within(failedItem).getByRole('button', { name: /^Retry/ }));

    await waitFor(() => {
      expect(submittedPayloads).toHaveLength(2);
    });
    expect(submittedPayloads[1]).toEqual(submittedPayloads[0]);
    expect(submittedPayloads[1]).toEqual({
      kind: 'post_draft',
      prompt: `${NOTES_PROMPT_PREFIX}Compare FP8 and INT4 throughput`,
    });

    const retriedItem = await screen.findByTestId('ai-request-req-2');
    expect(within(retriedItem).getByText('Writing a suggestion…')).toBeInTheDocument();

    // 2. Cancel removes the active button, marks the request Cancelled, and shows no suggestions
    fireEvent.click(within(retriedItem).getByRole('button', { name: /^Cancel/ }));
    await waitFor(() => {
      expect(cancelledId).toBe('req-2');
      expect(within(retriedItem).getByText('Cancelled')).toBeInTheDocument();
      expect(
        within(retriedItem).queryByRole('button', { name: /^Cancel/ }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Use this' })).not.toBeInTheDocument();
  });

  it('opens an edit beside the text, marks what goes and what comes, and adds chart numbers instead of replacing', async () => {
    const source = 'Quality held, so yeah, a big surprise.';
    let requests: AIRequestResponse[] = [];
    let suggestions: AISuggestionResponse[] = [];
    const payloads: Array<Record<string, unknown>> = [];

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        payloads.push(parsed);
        const isEdit = parsed.kind === 'post_edit';
        const id = isEdit ? 'req-edit' : 'req-charts';
        const created = makeRequest({
          id,
          kind: isEdit ? 'post_edit' : 'media_inference',
          status: 'completed',
        });
        requests = [created, ...requests];
        suggestions = [
          isEdit
            ? makeSuggestion({
                id: 'sug-edit',
                request_id: id,
                kind: 'post_edit',
                source_text: source,
                content: 'Quality held, a surprise.',
                diff: [
                  { op: 'equal', text: 'Quality held, ' },
                  { op: 'delete', text: 'so yeah, a big surprise.' },
                  { op: 'insert', text: 'a surprise.' },
                ],
              })
            : makeSuggestion({
                id: 'sug-charts',
                request_id: id,
                kind: 'media_inference',
                content: 'INT4 reaches 412 tokens/s.',
              }),
          ...suggestions,
        ];
        return jsonResponse(created, 201);
      }
      const patchMatch = url.match(/\/ai\/suggestions\/([^?]+)$/);
      if (patchMatch && init?.method === 'PATCH') {
        const target = suggestions.find((item) => item.id === patchMatch[1])!;
        suggestions = suggestions.filter((item) => item.id !== patchMatch[1]);
        return jsonResponse({ ...target, status: 'accepted' });
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: requests, next_cursor: null });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: suggestions, next_cursor: null });
      }
      return undefined;
    });

    renderRoutes([{ path: '/posts/new', element: <PostComposerPage /> }], ['/posts/new']);

    await screen.findByLabelText('Your notes');
    const textarea = screen.getByLabelText('Post text');
    fireEvent.change(textarea, { target: { value: source } });
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: { files: [makeFile('chart.png', 'image/png')] },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Tighten my text' }));
    const pane = await screen.findByTestId('ai-suggestion-sug-edit');
    expect(payloads[0]).toEqual({
      kind: 'post_edit',
      prompt: TIGHTEN_PROMPT,
      source_text: source,
    });
    expect(within(pane).getByText('AI-generated')).toBeInTheDocument();
    expect(pane.querySelector('ins')).toHaveTextContent('a surprise.');
    expect(document.querySelector('del')).toHaveTextContent('so yeah, a big surprise.');

    // The text stays editable; the marks go once it is no longer the text they were made for.
    fireEvent.change(textarea, { target: { value: `${source} More.` } });
    expect(screen.getByLabelText('Post text')).toBe(textarea);
    expect(document.querySelector('del')).toBeNull();
    fireEvent.change(textarea, { target: { value: source } });

    fireEvent.click(within(pane).getByRole('button', { name: 'Use this' }));
    await waitFor(() => expect(textarea).toHaveValue('Quality held, a surprise.'));

    fireEvent.click(await screen.findByRole('button', { name: 'Pull numbers from my charts' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add to my text' }));
    await waitFor(() =>
      expect(textarea).toHaveValue('Quality held, a surprise.\n\nINT4 reaches 412 tokens/s.'),
    );
  });

  it('renders edit diffs with <ins>/<del> and Diff/Result toggle, supports inline Edit Confirm/Cancel, warns before overwrite, and keeps draft on Reject (FR-64–66, NFR-18)', async () => {
    const decisionCalls: Array<{ id: string; body: Record<string, unknown> }> = [];
    let suggestions: AISuggestionResponse[] = [
      makeSuggestion({
        id: 'sug-edit-1',
        request_id: 'req-edit-1',
        kind: 'post_edit',
        source_post_id: 'post-42',
        source_text: 'The model did better.',
        content: 'Recall improved on longer queries.',
        diff: [
          { op: 'delete', text: 'The model did better.' },
          { op: 'equal', text: ' ' },
          { op: 'insert', text: 'Recall improved on longer queries.' },
        ],
      }),
      makeSuggestion({
        id: 'sug-rej-1',
        request_id: 'req-draft-2',
        content: 'Unwanted draft text',
      }),
    ];

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      const patchMatch = url.match(/\/ai\/suggestions\/([^?]+)$/);
      if (patchMatch && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        decisionCalls.push({ id: patchMatch[1], body });
        const target = suggestions.find((item) => item.id === patchMatch[1])!;
        suggestions = suggestions.filter((item) => item.id !== patchMatch[1]);
        return jsonResponse({
          ...target,
          status: body.status,
          content: typeof body.content === 'string' ? body.content : target.content,
          decided_at: '2026-12-14T10:10:00Z',
        });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: suggestions, next_cursor: null });
      }
      if (url.endsWith('/posts/post-42')) {
        return jsonResponse(makePost({ id: 'post-42', body: 'The model did better.' }));
      }
      return undefined;
    });

    renderRoutes(
      [{ path: '/posts/:postId/edit', element: <PostEditPage /> }],
      ['/posts/post-42/edit'],
    );

    const postBox = await screen.findByLabelText('Post text');
    expect(postBox).toHaveValue('The model did better.');

    const editCard = await screen.findByTestId('ai-suggestion-sug-edit-1');
    expect(within(editCard).getByText('AI-generated')).toBeInTheDocument();

    // Word diff uses <del> and <ins> and toggles to Result view
    const diffContainer = within(editCard).getByTestId('ai-diff-view');
    const delNode = diffContainer.querySelector('del');
    const insNode = diffContainer.querySelector('ins');
    expect(delNode).toHaveTextContent('The model did better.');
    expect(insNode).toHaveTextContent('Recall improved on longer queries.');

    fireEvent.click(within(editCard).getByRole('button', { name: 'Result' }));
    expect(within(editCard).getByTestId('ai-result-view')).toHaveTextContent(
      'Recall improved on longer queries.',
    );
    expect(within(editCard).queryByTestId('ai-diff-view')).not.toBeInTheDocument();

    fireEvent.click(within(editCard).getByRole('button', { name: 'Diff' }));
    expect(within(editCard).getByTestId('ai-diff-view')).toBeInTheDocument();

    // Edit -> Cancel sends ZERO API calls and preserves original text
    fireEvent.click(within(editCard).getByRole('button', { name: 'Edit first' }));
    expect(decisionCalls).toHaveLength(0);
    const inlineEditor = within(editCard).getByLabelText('Edit suggestion text');
    expect(inlineEditor).toHaveValue('Recall improved on longer queries.');
    fireEvent.change(inlineEditor, { target: { value: 'Unsaved scratch edit' } });
    fireEvent.click(within(editCard).getByRole('button', { name: 'Cancel' }));
    expect(decisionCalls).toHaveLength(0);
    expect(postBox).toHaveValue('The model did better.');
    expect(within(editCard).getByRole('button', { name: 'Use this' })).toBeInTheDocument();

    // Edit -> Confirm sends edited decision, warns when body diverged, and applies on confirmation
    fireEvent.change(postBox, { target: { value: 'The model did better + manual note' } });
    fireEvent.click(within(editCard).getByRole('button', { name: 'Edit first' }));
    const editor2 = within(editCard).getByLabelText('Edit suggestion text');
    fireEvent.change(editor2, { target: { value: 'Recall improved across long queries.' } });
    fireEvent.click(within(editCard).getByRole('button', { name: 'Confirm' }));

    expect(decisionCalls).toHaveLength(0);
    expect(await within(editCard).findByRole('button', { name: 'Replace draft' })).toBeVisible();
    fireEvent.click(within(editCard).getByRole('button', { name: 'Replace draft' }));

    await waitFor(() => {
      expect(decisionCalls).toEqual([
        {
          id: 'sug-edit-1',
          body: { status: 'edited', content: 'Recall improved across long queries.' },
        },
      ]);
      expect(postBox).toHaveValue('Recall improved across long queries.');
    });

    // Reject removes the rejected card and leaves the composer text untouched
    const rejectCard = await screen.findByTestId('ai-suggestion-sug-rej-1');
    fireEvent.click(within(rejectCard).getByRole('button', { name: 'Discard' }));

    await waitFor(() => {
      expect(decisionCalls[1]).toEqual({ id: 'sug-rej-1', body: { status: 'rejected' } });
      expect(screen.queryByTestId('ai-suggestion-sug-rej-1')).not.toBeInTheDocument();
    });
    expect(postBox).toHaveValue('Recall improved across long queries.');
  });

  it('re-shows pending suggestions completed while away when returning to the composer (FR-67)', async () => {
    let completedWhileAway = false;

    installApi((url) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({
          items: completedWhileAway
            ? [
                makeSuggestion({
                  id: 'sug-return-1',
                  request_id: 'req-away-1',
                  content: 'Suggestion ready after returning to the composer.',
                }),
              ]
            : [],
          next_cursor: null,
        });
      }
      return undefined;
    });

    const { router } = renderRoutes(
      [
        {
          path: '/',
          element: (
            <div>
              <h1>Home stub</h1>
              <Link to="/posts/new">Go to composer</Link>
            </div>
          ),
        },
        {
          path: '/posts/new',
          element: (
            <div>
              <Link to="/">Back home</Link>
              <PostComposerPage />
            </div>
          ),
        },
      ],
      ['/posts/new'],
    );

    await screen.findByLabelText('Your notes');
    expect(screen.queryByTestId('ai-suggestion-sug-return-1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Back home' }));
    await screen.findByRole('heading', { name: 'Home stub' });

    completedWhileAway = true;
    await act(async () => {
      await router.navigate('/posts/new');
    });

    expect(
      await screen.findByText('Suggestion ready after returning to the composer.'),
    ).toBeInTheDocument();
  });

  it('shows at most the newest five requests and suggestions even when the server sends more', async () => {
    const history = Array.from({ length: 8 }, (_, i) => 8 - i);
    let suggestions: AISuggestionResponse[] = [];
    installApi((url) => {
      if (url.endsWith('/users/me/ai-notice')) return jsonResponse(makeNotice());
      if (url.includes('/ai/requests'))
        return jsonResponse({
          items: history.map((n) => makeRequest({ id: 'req-' + n, status: 'running' })),
          next_cursor: 'older',
        });
      if (url.includes('/ai/suggestions'))
        return jsonResponse({ items: suggestions, next_cursor: 'older' });
      return undefined;
    });
    const routes = [{ path: '/posts/new', element: <PostComposerPage /> }];
    renderRoutes(routes, ['/posts/new']);
    const rows = await screen.findAllByTestId(/^ai-request-req-/);
    expect(rows.map((el) => el.dataset.testid)).toEqual(
      history.slice(0, 5).map((n) => 'ai-request-req-' + n),
    );

    // An open suggestion takes the task list's place.
    cleanup();
    suggestions = history.map((n) => makeSuggestion({ id: 'sug-' + n, request_id: 'old-' + n }));
    renderRoutes(routes, ['/posts/new']);
    expect(await screen.findByText('1 of 5')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more suggestions' })).toBeNull();
  });

  it('keeps Load more suggestions visible when a page filters empty and restores post-bound edits in a fresh session (FR-67, FR-68)', async () => {
    let pageCalls = 0;

    installApi((url) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions')) {
        pageCalls += 1;
        if (pageCalls === 1) {
          return jsonResponse({
            items: [
              makeSuggestion({
                id: 'sug-wrong-post-leak',
                kind: 'post_edit',
                source_post_id: 'post-99',
                source_text: 'Post 99 text',
                content: 'Other post edit text',
              }),
            ],
            next_cursor: 'page-2',
          });
        }
        return jsonResponse({
          items: [
            makeSuggestion({
              id: 'sug-own-edit',
              kind: 'post_edit',
              source_post_id: 'post-42',
              source_text: 'Original post 42',
              content: 'Improved post 42',
            }),
          ],
          next_cursor: null,
        });
      }
      if (url.endsWith('/posts/post-42')) {
        return jsonResponse(makePost({ id: 'post-42', body: 'Original post 42' }));
      }
      return undefined;
    });

    clearComposerSessionStore();
    renderRoutes(
      [{ path: '/posts/:postId/edit', element: <PostEditPage /> }],
      ['/posts/post-42/edit'],
    );

    expect(await screen.findByLabelText('Post text')).toHaveValue('Original post 42');
    const loadMoreBtn = await screen.findByRole('button', { name: 'Load more suggestions' });
    expect(screen.queryByTestId('ai-suggestion-sug-wrong-post-leak')).not.toBeInTheDocument();

    fireEvent.click(loadMoreBtn);
    expect(await screen.findByText('Improved post 42')).toBeInTheDocument();
  });

  it('renders all 26 payloads from tests/security/xss_payloads.txt safely as text in suggestion cards and diff segments', () => {
    const payloads = loadXssPayloads();
    expect(payloads).toHaveLength(26);

    const noopAi = {
      isDecidingSuggestion: false,
      pendingOverwrite: null,
      acceptSuggestion: vi.fn(),
      editSuggestion: vi.fn(),
      rejectSuggestion: vi.fn(),
      confirmOverwrite: vi.fn(),
      dismissOverwrite: vi.fn(),
    } as never;

    for (const [index, payload] of payloads.entries()) {
      const { container: diffContainer, unmount: unmountDiff } = render(
        <AiDiffView
          diff={[
            { op: 'delete', text: payload },
            { op: 'equal', text: ` ${payload} ` },
            { op: 'insert', text: payload },
          ]}
          content={payload}
        />,
      );

      expect(
        diffContainer.querySelectorAll(
          'script, iframe, svg, img, object, embed, style, link, meta, a',
        ),
      ).toHaveLength(0);
      for (const el of Array.from(diffContainer.querySelectorAll('*'))) {
        for (const attr of Array.from(el.attributes)) {
          expect(attr.name).not.toMatch(/^on/i);
        }
      }
      expect(diffContainer.querySelector('del')).toHaveTextContent(payload);
      expect(diffContainer.querySelector('ins')).toHaveTextContent(payload);
      unmountDiff();

      const { container: cardContainer, unmount: unmountCard } = render(
        <AiSuggestionCard
          suggestion={makeSuggestion({ id: `sug-xss-${index}`, content: payload })}
          ai={noopAi}
        />,
      );
      const bodyEl = cardContainer.querySelector('.aic-ai-suggestion-text');
      expect(bodyEl).not.toBeNull();
      expect(
        bodyEl!.querySelectorAll('script, iframe, svg, img, object, embed, style, link, meta, a'),
      ).toHaveLength(0);
      expect(bodyEl).toHaveTextContent(payload);
      unmountCard();
    }
  });

  it('redirects /ai-assistant to /posts/new with the AI panel and offers Post in the side nav', async () => {
    installApi((url) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    const { router } = renderRoutes(appRoutes, ['/ai-assistant']);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/posts/new');
      expect(screen.getByRole('heading', { name: 'New post' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Ask AI' })).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: 'Create a post' })).toHaveAttribute(
      'href',
      '/posts/new',
    );
    expect(screen.queryByText(/Coming soon/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/WBS-10\.4 Placeholder/i)).not.toBeInTheDocument();
  });
});
