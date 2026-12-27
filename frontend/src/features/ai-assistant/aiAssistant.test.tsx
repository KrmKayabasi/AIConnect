import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AI_LIMITS,
  AI_MAX_MEDIA_PER_REQUEST,
  AI_MAX_VIDEOS_PER_REQUEST,
  AI_PROMPT_MAX_LENGTH,
  AI_VIDEO_MAX_BYTES,
} from '@/config/ai';
import { AuthProvider, ProfilePage } from '@features/account';
import { CommunityPage } from '@features/community';
import { HomePage, PostComposerPage, PostDetailPage, PostEditPage } from '@features/feed';
import type { PublicProfileResponse, UserResponse } from '@/types/account';
import type { AINoticeResponse, AIRequestResponse, AISuggestionResponse } from '@/types/ai';
import type { MediaResponse, PostResponse } from '@/types/feed';
import {
  clearComposerSessionStore,
  hasUnsavedEditsSinceSource,
  listAiRequests,
  listAiSuggestions,
  useAiRequest,
  useAiSuggestion,
  validateInferenceMedia,
  type ComposerAiController,
} from './index';

let mockUploadHandler: (file: File) => MediaResponse | Promise<MediaResponse> = (file) => ({
  id: 'm-default',
  kind: file.type.startsWith('video/') ? 'video' : 'image',
  content_type: file.type || 'image/png',
  size_bytes: file.size || 2048,
  url: 'https://cdn.test/m-default',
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

const MIRA_PROFILE: PublicProfileResponse = {
  id: ME.id,
  username: ME.username,
  display_name: ME.display_name,
  bio: 'Evaluating language models.',
  avatar_url: null,
  interest_tags: [],
  follower_count: 10,
  following_count: 5,
  followed_by_me: false,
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
    text: 'AI features send the content you choose to an external model provider. Nothing is published without your review and approval.',
    acknowledged_at: acknowledgedAt,
  };
}

function makeRequest(overrides: Partial<AIRequestResponse> = {}): AIRequestResponse {
  return {
    id: 'req-1',
    kind: 'post_draft',
    status: 'pending',
    created_at: '2026-12-13T10:00:00Z',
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
    created_at: '2026-12-13T10:00:02Z',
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
    created_at: '2026-12-13T09:00:00Z',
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

function DetailHooksProbe({
  requestId,
  suggestionId,
}: {
  requestId: string;
  suggestionId: string;
}) {
  const reqQuery = useAiRequest(requestId, { pollIntervalMs: 25 });
  const sugQuery = useAiSuggestion(suggestionId);
  return (
    <div>
      <div data-testid="single-req-status">{reqQuery.data?.status ?? 'loading'}</div>
      <div data-testid="single-sug-source">{sugQuery.data?.source_text ?? 'none'}</div>
      <div data-testid="single-sug-diff">
        {sugQuery.data?.diff?.map((d) => `${d.op}:${d.text}`).join('|') ?? 'none'}
      </div>
    </div>
  );
}

function AiProbe({
  ai,
  onController,
}: {
  ai: ComposerAiController;
  onController: (ctrl: ComposerAiController) => void;
}) {
  useEffect(() => {
    onController(ai);
  }, [ai, onController]);

  return (
    <section aria-label="AI probe">
      <div data-testid="ai-needs-notice">{String(ai.needsNotice)}</div>
      <div data-testid="ai-polling">{String(ai.isPolling)}</div>
      <div data-testid="ai-applied-id">{ai.appliedSuggestionId ?? 'none'}</div>
      <div data-testid="ai-request-statuses">
        {ai.requests.map((r) => `${r.id}:${r.status}`).join(',') || 'empty'}
      </div>
      <div data-testid="ai-pending-suggestions">
        {ai.pendingSuggestions.map((s) => `${s.id}:${s.status}`).join(',') || 'empty'}
      </div>
      {ai.error ? <div role="status">{ai.error.message}</div> : null}
    </section>
  );
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('WBS-10.4a AI hooks, request polling & publication with provenance', () => {
  const originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(
    Document.prototype,
    'visibilityState',
  );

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
    if (originalVisibilityDescriptor) {
      Object.defineProperty(document, 'visibilityState', originalVisibilityDescriptor);
    } else {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      });
    }
  });

  it('matches backend AI limits and builds explicit API query parameters', async () => {
    expect(AI_PROMPT_MAX_LENGTH).toBe(2000);
    expect(AI_MAX_MEDIA_PER_REQUEST).toBe(4);
    expect(AI_MAX_VIDEOS_PER_REQUEST).toBe(1);
    expect(AI_VIDEO_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(AI_LIMITS.pollIntervalMs).toBe(2000);

    const calls: string[] = [];
    installApi((url) => {
      calls.push(url);
      return jsonResponse({ items: [], next_cursor: null });
    });

    await listAiSuggestions();
    await listAiSuggestions({ request_id: 'req-9', cursor: 'cur-2', limit: 10 });
    await listAiRequests({ status: 'completed', kind: 'post_edit', cursor: 'r-cur', limit: 15 });
    await listAiSuggestions({ for_new_post: true });
    await listAiSuggestions({ for_post_id: 'post-42' });
    await listAiSuggestions({ for_post_id: 'post-42', for_new_post: true });

    expect(calls[0]).toMatch(/\/api\/v1\/ai\/suggestions\?status=pending$/);
    expect(calls[1]).toContain('status=pending');
    expect(calls[1]).toContain('request_id=req-9');
    expect(calls[1]).toContain('cursor=cur-2');
    expect(calls[1]).toContain('limit=10');
    expect(calls[2]).toContain('/api/v1/ai/requests?');
    expect(calls[2]).toContain('status=completed');
    expect(calls[2]).toContain('kind=post_edit');
    expect(calls[2]).toContain('cursor=r-cur');
    expect(calls[2]).toContain('limit=15');
    expect(calls[3]).toContain('for_new_post=true');
    expect(calls[3]).not.toContain('for_post_id=');
    expect(calls[4]).toContain('for_post_id=post-42');
    expect(calls[4]).not.toContain('for_new_post=');
    expect(calls[5]).toContain('for_post_id=post-42');
    expect(calls[5]).not.toContain('for_new_post=');
  });

  it('polls while pending/running, refetches pending suggestions on completion, and stops once terminal', async () => {
    let requestPollCount = 0;
    let suggestionPollCount = 0;
    let requestStatus: AIRequestResponse['status'] = 'pending';
    let created = false;
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        created = true;
        return jsonResponse(makeRequest({ id: 'req-poll', status: 'pending' }), 201);
      }
      if (url.includes('/ai/requests') && (!init?.method || init.method === 'GET')) {
        requestPollCount += 1;
        if (!created) {
          return jsonResponse({ items: [], next_cursor: null });
        }
        const current = requestStatus;
        if (requestStatus === 'pending') {
          requestStatus = 'running';
        } else if (requestStatus === 'running') {
          requestStatus = 'completed';
        }
        return jsonResponse({
          items: [
            makeRequest({
              id: 'req-poll',
              status: current,
              completed_at: current === 'completed' ? '2026-12-13T10:00:05Z' : null,
              suggestion_ids: current === 'completed' ? ['sug-poll'] : [],
            }),
          ],
          next_cursor: null,
        });
      }
      if (url.includes('/ai/suggestions')) {
        expect(url).toContain('status=pending');
        suggestionPollCount += 1;
        const items =
          requestStatus === 'completed' || created
            ? [makeSuggestion({ id: 'sug-poll', request_id: 'req-poll' })]
            : [];
        return jsonResponse({
          items: suggestionPollCount >= 2 ? items : [],
          next_cursor: null,
        });
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              aiPollIntervalMs={25}
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    await waitFor(() => {
      expect(screen.getByTestId('ai-request-statuses')).toHaveTextContent('empty');
    });

    await act(async () => {
      await latestAi.requestDraft({ prompt: 'Draft an evaluation summary' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('ai-request-statuses')).toHaveTextContent('req-poll:completed');
      expect(screen.getByTestId('ai-pending-suggestions')).toHaveTextContent('sug-poll:pending');
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('false');
    });

    const settledCalls = requestPollCount;
    expect(suggestionPollCount).toBeGreaterThanOrEqual(2);

    // Wait several poll intervals to confirm polling truly stopped once terminal.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 110));
    });
    expect(requestPollCount).toBe(settledCalls);
  });

  it('pauses request polling when the tab is hidden and resumes when visible again', async () => {
    let requestPollCount = 0;
    let status: AIRequestResponse['status'] = 'pending';

    installApi((url) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests')) {
        requestPollCount += 1;
        return jsonResponse({
          items: [makeRequest({ id: 'req-vis', status })],
          next_cursor: null,
        });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              aiPollIntervalMs={25}
              renderAiAssistant={(ai) => <AiProbe ai={ai} onController={() => undefined} />}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    await waitFor(() => {
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('true');
      expect(requestPollCount).toBeGreaterThanOrEqual(2);
    });

    await act(async () => {
      setDocumentVisibility('hidden');
    });
    await waitFor(() => {
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('false');
    });

    const hiddenBaseline = requestPollCount;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 110));
    });
    expect(requestPollCount).toBe(hiddenBaseline);

    status = 'completed';
    await act(async () => {
      setDocumentVisibility('visible');
    });

    await waitFor(() => {
      expect(requestPollCount).toBeGreaterThan(hiddenBaseline);
      expect(screen.getByTestId('ai-request-statuses')).toHaveTextContent('req-vis:completed');
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('false');
    });
  });

  it('brings back the AI notice on 403 and clears it upon acknowledgement while keeping the draft', async () => {
    let notice: AINoticeResponse = makeNotice('2026-12-01T10:00:00Z');
    let noticeGets = 0;
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice') && (!init?.method || init.method === 'GET')) {
        noticeGets += 1;
        return jsonResponse(notice);
      }
      if (url.endsWith('/users/me/ai-notice') && init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({ acknowledged: true });
        notice = makeNotice('2026-12-13T12:00:00Z');
        return jsonResponse(notice);
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        notice = makeNotice(null);
        return jsonResponse(
          {
            code: 'forbidden',
            detail: 'Acknowledge the AI usage notice before using AI features.',
          },
          403,
        );
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    const textarea = await screen.findByLabelText('Post text');
    fireEvent.change(textarea, { target: { value: 'Unsent draft before 403' } });

    await waitFor(() => {
      expect(screen.getByTestId('ai-needs-notice')).toHaveTextContent('false');
    });
    const beforeGets = noticeGets;

    await act(async () => {
      await latestAi.requestDraft({ prompt: 'Expand notes' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('ai-needs-notice')).toHaveTextContent('true');
      expect(noticeGets).toBeGreaterThan(beforeGets);
    });
    expect(textarea).toHaveValue('Unsent draft before 403');

    await act(async () => {
      await latestAi.acknowledgeNotice();
    });
    await waitFor(() => {
      expect(screen.getByTestId('ai-needs-notice')).toHaveTextContent('false');
    });
  });

  it('maps 429 Retry-After, 422 field errors, 409 decision refetch, 503 and network errors without losing drafts', async () => {
    let suggestionGets = 0;
    let requestMode: '429' | '429-one' | '422-prompt' | '422-media' | '422-model' | '503' | 'net' =
      '429';
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions') && (!init?.method || init.method === 'GET')) {
        suggestionGets += 1;
        return jsonResponse({
          items:
            suggestionGets === 1 ? [makeSuggestion({ id: 'sug-race', request_id: 'req-1' })] : [],
          next_cursor: null,
        });
      }
      if (url.endsWith('/ai/suggestions/sug-race') && init?.method === 'PATCH') {
        return jsonResponse(
          { code: 'conflict', detail: 'This AI suggestion has already been decided.' },
          409,
        );
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        if (requestMode === '429') {
          return jsonResponse({ code: 'rate_limited', detail: 'Too many requests.' }, 429, {
            'Retry-After': '42',
          });
        }
        if (requestMode === '429-one') {
          return jsonResponse({ code: 'rate_limited', detail: 'Too many requests.' }, 429, {
            'Retry-After': '1',
          });
        }
        if (requestMode === '422-prompt') {
          return jsonResponse(
            {
              code: 'validation_error',
              detail: 'Prompt invalid.',
              errors: [{ field: 'prompt', message: 'Prompt must be at most 2000 characters.' }],
            },
            422,
          );
        }
        if (requestMode === '422-media') {
          return jsonResponse(
            {
              code: 'validation_error',
              detail: 'Media invalid.',
              errors: [
                { field: 'media_ids', message: 'At most 4 images are allowed per request.' },
              ],
            },
            422,
          );
        }
        if (requestMode === '422-model') {
          return jsonResponse(
            {
              code: 'validation_error',
              detail: 'Model invalid.',
              errors: [{ field: 'model_id', message: "Unknown model identifier: 'bad-model'" }],
            },
            422,
          );
        }
        if (requestMode === '503') {
          return jsonResponse(
            { code: 'service_unavailable', detail: 'AI suggestions are temporarily unavailable.' },
            503,
          );
        }
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    const textarea = await screen.findByLabelText('Post text');
    fireEvent.change(textarea, { target: { value: 'Preserved draft text' } });

    // 429 plural + singular Retry-After
    requestMode = '429';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'Hi' });
    });
    expect(latestAi.error?.message).toBe('Try again in 42 seconds.');
    expect(latestAi.error?.retryAfterSeconds).toBe(42);
    expect(textarea).toHaveValue('Preserved draft text');

    requestMode = '429-one';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'Hi' });
    });
    expect(latestAi.error?.message).toBe('Try again in 1 second.');

    // 422 field errors on prompt, media_ids, model_id
    requestMode = '422-prompt';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'x' });
    });
    expect(latestAi.error?.fieldErrors.prompt).toBe('Prompt must be at most 2000 characters.');

    requestMode = '422-media';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'x' });
    });
    expect(latestAi.error?.fieldErrors.media_ids).toBe('At most 4 images are allowed per request.');

    requestMode = '422-model';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'x', modelId: 'bad-model' });
    });
    expect(latestAi.error?.fieldErrors.model_id).toBe("Unknown model identifier: 'bad-model'");

    // 503 & network error
    requestMode = '503';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'x' });
    });
    expect(latestAi.error?.message).toBe('AI is unavailable. Your draft is kept.');
    expect(textarea).toHaveValue('Preserved draft text');

    requestMode = 'net';
    await act(async () => {
      await latestAi.requestDraft({ prompt: 'x' });
    });
    expect(latestAi.error?.message).toBe('AI is unavailable. Your draft is kept.');
    expect(textarea).toHaveValue('Preserved draft text');

    // 409 on decision refetches suggestions and surfaces already-decided message
    await waitFor(() => {
      expect(screen.getByTestId('ai-pending-suggestions')).toHaveTextContent('sug-race:pending');
    });
    const beforeGets = suggestionGets;
    await act(async () => {
      await latestAi.acceptSuggestion('sug-race');
    });
    await waitFor(() => {
      expect(suggestionGets).toBeGreaterThan(beforeGets);
      expect(screen.getByTestId('ai-pending-suggestions')).toHaveTextContent('empty');
    });
    expect(latestAi.error?.isAlreadyDecided).toBe(true);
    expect(latestAi.error?.message).toMatch(/already been decided/i);
    expect(textarea).toHaveValue('Preserved draft text');
  });

  it('sends ai_suggestion_id on Publish only after Accept or Edit (never Reject or plain post), never auto-publishes (NFR-28), and preserves 409 without resending', async () => {
    let postedEditRequest: Record<string, unknown> | null = null;
    const postBodies: Array<Record<string, unknown>> = [];
    const createdPostsById = new Map<string, PostResponse>();
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        postedEditRequest = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse(makeRequest({ id: 'req-edit-new', kind: 'post_edit' }), 201);
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions/sug-accept') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({ status: 'accepted' });
        return jsonResponse(
          makeSuggestion({
            id: 'sug-accept',
            status: 'accepted',
            content: 'Accepted AI post copy',
          }),
        );
      }
      if (url.includes('/ai/suggestions/sug-used') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({ status: 'accepted' });
        return jsonResponse(
          makeSuggestion({
            id: 'sug-used',
            status: 'accepted',
            content: 'Accepted suggestion already spent elsewhere',
          }),
        );
      }
      if (url.includes('/ai/suggestions/sug-edit') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({
          status: 'edited',
          content: 'Edited AI post copy',
        });
        return jsonResponse(
          makeSuggestion({
            id: 'sug-edit',
            kind: 'post_edit',
            status: 'edited',
            source_post_id: null,
            source_text: 'Draft notes to tighten',
            content: 'Edited AI post copy',
          }),
        );
      }
      if (url.includes('/ai/suggestions/sug-reject') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({ status: 'rejected' });
        return jsonResponse(makeSuggestion({ id: 'sug-reject', status: 'rejected' }));
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/posts') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>;
        postBodies.push(parsed);
        if (parsed.ai_suggestion_id === 'sug-used') {
          return jsonResponse(
            {
              code: 'conflict',
              detail: 'This AI suggestion has already been used to publish.',
              errors: [{ field: 'ai_suggestion_id', message: 'Suggestion already used.' }],
            },
            409,
          );
        }
        const postId = `post-${postBodies.length}`;
        const createdPost = makePost({
          id: postId,
          body: String(parsed.body ?? ''),
          ai_assisted: Boolean(parsed.ai_suggestion_id),
        });
        createdPostsById.set(postId, createdPost);
        return jsonResponse(createdPost, 201);
      }
      const postMatch = url.match(/\/posts\/(post-\d+)$/);
      if (postMatch && createdPostsById.has(postMatch[1])) {
        return jsonResponse(createdPostsById.get(postMatch[1]));
      }
      return undefined;
    });

    const composerRoutes: RouteObject[] = [
      {
        path: '/posts/new',
        element: (
          <PostComposerPage
            renderAiAssistant={(ai) => (
              <AiProbe
                ai={ai}
                onController={(ctrl) => {
                  latestAi = ctrl;
                }}
              />
            )}
          />
        ),
      },
      { path: '/posts/:postId', element: <PostDetailPage /> },
    ];

    // 1a) Clean Accept fills composer without auto-publishing and Publish sends ai_suggestion_id -> PostDetail shows badge
    renderRoutes(composerRoutes, ['/posts/new']);
    const textarea = await screen.findByLabelText('Post text');

    await act(async () => {
      await latestAi.acceptSuggestion('sug-accept');
    });
    expect(textarea).toHaveValue('Accepted AI post copy');
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-accept');
    expect(postBodies).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('AI-assisted')).toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      body: 'Accepted AI post copy',
      media_ids: [],
      ai_suggestion_id: 'sug-accept',
    });

    cleanup();

    // 1b) 409 on an already-used suggestion shows message, preserves text, and retries STILL send ai_suggestion_id (never auto-stripped)
    postBodies.length = 0;
    createdPostsById.clear();
    renderRoutes(composerRoutes, ['/posts/new']);
    const conflictBox = await screen.findByLabelText('Post text');

    await act(async () => {
      await latestAi.acceptSuggestion('sug-used');
    });
    expect(conflictBox).toHaveValue('Accepted suggestion already spent elsewhere');
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-used');

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(
      await screen.findByText('This AI suggestion has already been used to publish.'),
    ).toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      body: 'Accepted suggestion already spent elsewhere',
      media_ids: [],
      ai_suggestion_id: 'sug-used',
    });
    expect(conflictBox).toHaveValue('Accepted suggestion already spent elsewhere');
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-used');

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(
      await screen.findByText('This AI suggestion has already been used to publish.'),
    ).toBeInTheDocument();
    expect(postBodies).toHaveLength(2);
    expect(postBodies[1]).toEqual({
      body: 'Accepted suggestion already spent elsewhere',
      media_ids: [],
      ai_suggestion_id: 'sug-used',
    });

    cleanup();

    // 2) Reject leaves composer text unchanged and publishing after Reject sends NO ai_suggestion_id and shows NO AI-assisted badge
    postBodies.length = 0;
    createdPostsById.clear();
    renderRoutes(composerRoutes, ['/posts/new']);
    const box2 = await screen.findByLabelText('Post text');
    fireEvent.change(box2, { target: { value: 'Human written post' } });

    await act(async () => {
      await latestAi.rejectSuggestion('sug-reject');
    });
    expect(box2).toHaveValue('Human written post');
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('none');
    expect(postBodies).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    // The composer holds the same text, so wait until it has made way for the post.
    await waitFor(() => expect(box2).not.toBeInTheDocument());
    expect(await screen.findByText('Human written post')).toBeInTheDocument();
    expect(screen.queryByText('AI-assisted')).not.toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      body: 'Human written post',
      media_ids: [],
    });
    expect(postBodies[0]).not.toHaveProperty('ai_suggestion_id');
    cleanup();

    // 3) Plain post with no suggestion sends NO ai_suggestion_id and shows NO AI-assisted badge
    postBodies.length = 0;
    createdPostsById.clear();
    renderRoutes(composerRoutes, ['/posts/new']);
    const box3 = await screen.findByLabelText('Post text');
    fireEvent.change(box3, { target: { value: 'Plain human post' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(box3).not.toBeInTheDocument());
    expect(await screen.findByText('Plain human post')).toBeInTheDocument();
    expect(screen.queryByText('AI-assisted')).not.toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      body: 'Plain human post',
      media_ids: [],
    });
    expect(postBodies[0]).not.toHaveProperty('ai_suggestion_id');
    cleanup();

    // 4) Edit request on /posts/new sends current composer text as source_text without source_post_id;
    //    editSuggestion fills composer without publishing and Publish sends ai_suggestion_id
    postBodies.length = 0;
    createdPostsById.clear();
    renderRoutes(composerRoutes, ['/posts/new']);
    const box4 = await screen.findByLabelText('Post text');
    fireEvent.change(box4, { target: { value: 'Draft notes to tighten' } });

    await act(async () => {
      await latestAi.requestEdit({ prompt: 'Tighten clarity' });
    });
    expect(postedEditRequest).toEqual({
      kind: 'post_edit',
      prompt: 'Tighten clarity',
      source_text: 'Draft notes to tighten',
    });

    await act(async () => {
      await latestAi.editSuggestion('sug-edit', 'Edited AI post copy');
    });
    expect(box4).toHaveValue('Edited AI post copy');
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-edit');
    expect(postBodies).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('AI-assisted')).toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      body: 'Edited AI post copy',
      media_ids: [],
      ai_suggestion_id: 'sug-edit',
    });
  });

  it('sends uploaded image or video media_ids on inference and enforces AI media/video limits', async () => {
    const postedRequests: Array<Record<string, unknown>> = [];
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postedRequests.push(body);
        return jsonResponse(
          makeRequest({ id: `req-${postedRequests.length}`, kind: 'media_inference' }),
          201,
        );
      }
      if (url.includes('/media/') && init?.method === 'DELETE') {
        return jsonResponse(null, 204);
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    // Check pure validator boundaries directly. A mixed post sends its images only: the models
    // take one kind per request.
    expect(
      validateInferenceMedia([
        { id: 'i1', kind: 'image', content_type: 'image/png', size_bytes: 100, url: 'u1' },
        { id: 'v1', kind: 'video', content_type: 'video/mp4', size_bytes: 100, url: 'u2' },
      ]),
    ).toMatchObject({ valid: true, mediaIds: ['i1'] });
    expect(
      validateInferenceMedia([
        {
          id: 'v-big',
          kind: 'video',
          content_type: 'video/mp4',
          size_bytes: AI_VIDEO_MAX_BYTES + 1,
          url: 'u',
        },
      ]).error,
    ).toMatch(/10 MiB/);

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    // Upload 2 images -> media_inference sends those 2 image IDs
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: {
        files: [makeFile('chart1.png', 'image/png'), makeFile('chart2.png', 'image/png')],
      },
    });
    await waitFor(() => {
      expect(latestAi.completedMedia.map((m) => m.id)).toEqual(['m-chart1.png', 'm-chart2.png']);
    });

    await act(async () => {
      await latestAi.requestInference({ prompt: 'Compare latency charts' });
    });
    expect(postedRequests[0]).toEqual({
      kind: 'media_inference',
      media_ids: ['m-chart1.png', 'm-chart2.png'],
      prompt: 'Compare latency charts',
    });

    // Clear images, switch to Video tab, and upload an oversized video (> AI_VIDEO_MAX_BYTES)
    fireEvent.click(screen.getByRole('button', { name: 'Remove chart1.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove chart2.png' }));
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: { files: [makeFile('large.mp4', 'video/mp4', AI_VIDEO_MAX_BYTES + 1024)] },
    });
    await waitFor(() => {
      expect(latestAi.completedMedia[0]?.id).toBe('m-large.mp4');
    });

    await act(async () => {
      await latestAi.requestInference();
    });
    expect(postedRequests).toHaveLength(1);
    expect(latestAi.error?.fieldErrors.media_ids).toMatch(/10 MiB/);

    // Replace with <= AI_VIDEO_MAX_BYTES video -> media_inference sends single video id
    fireEvent.click(screen.getByRole('button', { name: 'Remove large.mp4' }));
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: { files: [makeFile('clip.mp4', 'video/mp4', AI_VIDEO_MAX_BYTES - 1024)] },
    });
    await waitFor(() => {
      expect(latestAi.completedMedia[0]?.id).toBe('m-clip.mp4');
    });
    await act(async () => {
      await latestAi.requestInference();
    });
    expect(postedRequests[1]).toEqual({
      kind: 'media_inference',
      media_ids: ['m-clip.mp4'],
    });
  });

  it('sends source_text and source_post_id on PostEditPage, attaches ai_suggestion_id on Save, and guards 409 without resending', async () => {
    const requestBodies: Array<Record<string, unknown>> = [];
    const patchBodies: Array<Record<string, unknown>> = [];
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        requestBodies.push(body);
        return jsonResponse(makeRequest({ id: 'req-edit', kind: 'post_edit' }), 201);
      }
      if (url.includes('/ai/suggestions/sug-edit-1') && init?.method === 'PATCH') {
        return jsonResponse(
          makeSuggestion({
            id: 'sug-edit-1',
            request_id: 'req-edit',
            kind: 'post_edit',
            status: 'accepted',
            source_post_id: 'post-42',
            source_text: 'Original post body',
            content: 'Tightened post body',
            diff: [
              { op: 'delete', text: 'Original' },
              { op: 'insert', text: 'Tightened' },
              { op: 'equal', text: ' post body' },
            ],
          }),
        );
      }
      if (url.includes('/ai/suggestions/sug-edit-used') && init?.method === 'PATCH') {
        return jsonResponse(
          makeSuggestion({
            id: 'sug-edit-used',
            request_id: 'req-edit',
            kind: 'post_edit',
            status: 'accepted',
            source_post_id: 'post-42',
            source_text: 'Original post body',
            content: 'Already spent tightened body',
          }),
        );
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/posts/post-42') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'post-42', body: 'Original post body' }));
      }
      if (url.endsWith('/posts/post-42') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patchBodies.push(body);
        if (body.ai_suggestion_id === 'sug-edit-used') {
          return jsonResponse(
            {
              code: 'conflict',
              detail: 'This AI suggestion has already been used to publish.',
            },
            409,
          );
        }
        return jsonResponse(
          makePost({
            id: 'post-42',
            body: String(body.body),
            ai_assisted: Boolean(body.ai_suggestion_id),
            edited_at: '2026-12-13T11:00:00Z',
          }),
        );
      }
      return undefined;
    });

    const editRoutes: RouteObject[] = [
      {
        path: '/posts/:postId/edit',
        element: (
          <PostEditPage
            renderAiAssistant={(ai) => (
              <AiProbe
                ai={ai}
                onController={(ctrl) => {
                  latestAi = ctrl;
                }}
              />
            )}
          />
        ),
      },
      { path: '/posts/:postId', element: <PostDetailPage /> },
    ];

    // Part A: Clean edit request + Save attaches ai_suggestion_id and navigates to detail with AI-assisted badge
    const router = renderRoutes(editRoutes, ['/posts/post-42/edit']);

    const textarea = await screen.findByLabelText('Post text');
    expect(textarea).toHaveValue('Original post body');

    await act(async () => {
      await latestAi.requestEdit({ prompt: 'Tighten wording' });
    });
    expect(requestBodies[0]).toEqual({
      kind: 'post_edit',
      prompt: 'Tighten wording',
      source_text: 'Original post body',
      source_post_id: 'post-42',
    });

    await act(async () => {
      await latestAi.acceptSuggestion('sug-edit-1');
    });
    expect(textarea).toHaveValue('Tightened post body');
    expect(patchBodies).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(router.router.state.location.pathname).toBe('/posts/post-42');
      expect(screen.getByText('AI-assisted')).toBeInTheDocument();
    });
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toEqual({
      body: 'Tightened post body',
      ai_suggestion_id: 'sug-edit-1',
    });

    cleanup();

    // Part B: 409 on Save with an already-used suggestion preserves edits and keeps sending ai_suggestion_id on retry
    patchBodies.length = 0;
    renderRoutes(editRoutes, ['/posts/post-42/edit']);
    const editBox = await screen.findByLabelText('Post text');

    await act(async () => {
      await latestAi.acceptSuggestion('sug-edit-used');
    });
    expect(editBox).toHaveValue('Already spent tightened body');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('This AI suggestion has already been used to publish.'),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toEqual({
      body: 'Already spent tightened body',
      ai_suggestion_id: 'sug-edit-used',
    });
    expect(editBox).toHaveValue('Already spent tightened body');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('This AI suggestion has already been used to publish.'),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(2);
    expect(patchBodies[1]).toEqual({
      body: 'Already spent tightened body',
      ai_suggestion_id: 'sug-edit-used',
    });
  });

  it('shows the AI-assisted badge across Home feed, Post detail, Profile posts, and Community feed only when ai_assisted is true', async () => {
    const aiPost = makePost({ id: 'p-ai', body: 'AI-assisted post text', ai_assisted: true });
    const plainPost = makePost({ id: 'p-plain', body: 'Human-only post text', ai_assisted: false });
    const page = { items: [aiPost, plainPost], next_cursor: null };

    installApi((url) => {
      if (url.includes('/feed')) {
        return jsonResponse(page);
      }
      if (url.endsWith(`/users/${ME.id}/posts`) || url.includes(`/users/${ME.id}/posts?`)) {
        return jsonResponse(page);
      }
      if (url.endsWith(`/users/by-username/${ME.username}`)) {
        return jsonResponse(MIRA_PROFILE);
      }
      if (url.endsWith('/posts/p-ai')) {
        return jsonResponse(aiPost);
      }
      if (url.endsWith('/posts/p-plain')) {
        return jsonResponse(plainPost);
      }
      if (url.includes('/communities/comm-1/posts')) {
        return jsonResponse(page);
      }
      if (url.endsWith('/communities/comm-1')) {
        return jsonResponse({
          id: 'comm-1',
          name: 'ML Systems',
          description: 'Systems',
          member_count: 3,
          my_role: 'member',
          joined_by_me: true,
        });
      }
      return undefined;
    });

    // 1. Home feed
    renderRoutes([{ path: '/', element: <HomePage /> }], ['/']);
    expect(await screen.findByText('AI-assisted post text')).toBeInTheDocument();
    expect(screen.getAllByText('AI-assisted')).toHaveLength(1);
    cleanup();

    // 2. Post detail (true shows badge, false omits it)
    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p-ai']);
    expect(await screen.findByText('AI-assisted post text')).toBeInTheDocument();
    expect(screen.getAllByText('AI-assisted')).toHaveLength(1);
    cleanup();

    renderRoutes([{ path: '/posts/:postId', element: <PostDetailPage /> }], ['/posts/p-plain']);
    expect(await screen.findByText('Human-only post text')).toBeInTheDocument();
    expect(screen.queryByText('AI-assisted')).not.toBeInTheDocument();
    cleanup();

    // 3. Profile posts list
    renderRoutes([{ path: '/profile', element: <ProfilePage section="posts" /> }], ['/profile']);
    expect(await screen.findByText('AI-assisted post text')).toBeInTheDocument();
    expect(screen.getAllByText('AI-assisted')).toHaveLength(1);
    cleanup();

    // 4. Community feed
    renderRoutes(
      [{ path: '/communities/:communityId', element: <CommunityPage /> }],
      ['/communities/comm-1'],
    );
    expect(await screen.findByText('AI-assisted post text')).toBeInTheDocument();
    expect(screen.getAllByText('AI-assisted')).toHaveLength(1);
  });

  it('cancels an active request via PUT status and reads single request/suggestion details', async () => {
    let cancelCalled = false;
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests/req-single/status') && init?.method === 'PUT') {
        cancelCalled = true;
        expect(JSON.parse(String(init.body))).toEqual({ status: 'cancelled' });
        return jsonResponse(
          makeRequest({
            id: 'req-single',
            status: 'cancelled',
            completed_at: '2026-12-13T10:05:00Z',
          }),
        );
      }
      if (url.endsWith('/ai/requests/req-single')) {
        return jsonResponse(makeRequest({ id: 'req-single', status: 'running' }));
      }
      if (url.endsWith('/ai/suggestions/sug-diff')) {
        return jsonResponse(
          makeSuggestion({
            id: 'sug-diff',
            request_id: 'req-single',
            kind: 'post_edit',
            source_post_id: null,
            source_text: 'Old text',
            content: 'New text',
            diff: [
              { op: 'delete', text: 'Old' },
              { op: 'insert', text: 'New' },
              { op: 'equal', text: ' text' },
            ],
          }),
        );
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({
          items: [
            makeRequest({
              id: 'req-single',
              status: cancelCalled ? 'cancelled' : 'running',
            }),
          ],
          next_cursor: null,
        });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              aiPollIntervalMs={25}
              renderAiAssistant={(ai) => (
                <>
                  <AiProbe
                    ai={ai}
                    onController={(ctrl) => {
                      latestAi = ctrl;
                    }}
                  />
                  <DetailHooksProbe requestId="req-single" suggestionId="sug-diff" />
                </>
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    await waitFor(() => {
      expect(screen.getByTestId('single-req-status')).toHaveTextContent('running');
      expect(screen.getByTestId('single-sug-source')).toHaveTextContent('Old text');
      expect(screen.getByTestId('single-sug-diff')).toHaveTextContent(
        'delete:Old|insert:New|equal: text',
      );
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('true');
    });

    await act(async () => {
      await latestAi.cancelRequest('req-single');
    });

    await waitFor(() => {
      expect(cancelCalled).toBe(true);
      expect(screen.getByTestId('ai-request-statuses')).toHaveTextContent('req-single:cancelled');
      expect(screen.getByTestId('ai-polling')).toHaveTextContent('false');
    });
  });

  it('clears appliedSuggestionId on 422 ai_suggestion_id errors in PostComposerPage and PostEditPage so retry succeeds', async () => {
    const postBodies: Array<Record<string, unknown>> = [];
    const patchBodies: Array<Record<string, unknown>> = [];
    const createdPostsById = new Map<string, PostResponse>();
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions/sug-wrong-post') && init?.method === 'PATCH') {
        return jsonResponse(
          makeSuggestion({
            id: 'sug-wrong-post',
            status: 'accepted',
            content: 'Text from mismatched suggestion',
          }),
        );
      }
      if (url.includes('/ai/suggestions/sug-wrong-edit') && init?.method === 'PATCH') {
        return jsonResponse(
          makeSuggestion({
            id: 'sug-wrong-edit',
            kind: 'post_edit',
            source_post_id: 'post-99',
            status: 'accepted',
            source_text: 'Original post body',
            content: 'Edited from mismatched suggestion',
          }),
        );
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.endsWith('/posts') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postBodies.push(body);
        if (body.ai_suggestion_id === 'sug-wrong-post') {
          return jsonResponse(
            {
              code: 'validation_error',
              detail: 'Invalid suggestion.',
              errors: [
                {
                  field: 'ai_suggestion_id',
                  message: 'This suggestion belongs to a different post.',
                },
              ],
            },
            422,
          );
        }
        const created = makePost({
          id: 'post-recovered',
          body: String(body.body ?? ''),
          ai_assisted: false,
        });
        createdPostsById.set(created.id, created);
        return jsonResponse(created, 201);
      }
      if (url.endsWith('/posts/post-42') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(makePost({ id: 'post-42', body: 'Original post body' }));
      }
      if (url.endsWith('/posts/post-42') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patchBodies.push(body);
        if (body.ai_suggestion_id === 'sug-wrong-edit') {
          return jsonResponse(
            {
              code: 'validation_error',
              detail: 'Invalid suggestion.',
              errors: [
                {
                  field: 'ai_suggestion_id',
                  message: 'This edit suggestion is not bound to this post.',
                },
              ],
            },
            422,
          );
        }
        return jsonResponse(
          makePost({
            id: 'post-42',
            body: String(body.body),
            ai_assisted: false,
            edited_at: '2026-12-13T11:30:00Z',
          }),
        );
      }
      const postMatch = url.match(/\/posts\/(post-recovered|post-42)$/);
      if (postMatch && createdPostsById.has(postMatch[1])) {
        return jsonResponse(createdPostsById.get(postMatch[1]));
      }
      return undefined;
    });

    // 1. PostComposerPage 422 on ai_suggestion_id clears provenance and unblocks Publish
    const composerRouter = renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
        { path: '/posts/:postId', element: <PostDetailPage /> },
      ],
      ['/posts/new'],
    );

    const composerBox = await screen.findByLabelText('Post text');
    await act(async () => {
      await latestAi.acceptSuggestion('sug-wrong-post');
    });
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-wrong-post');

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(
      await screen.findByText('This suggestion belongs to a different post.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('none');
    expect(composerBox).toHaveValue('Text from mismatched suggestion');

    fireEvent.click(screen.getByRole('button', { name: 'Post' }));
    await waitFor(() => {
      expect(composerRouter.router.state.location.pathname).toBe('/posts/post-recovered');
    });
    expect(postBodies).toEqual([
      {
        body: 'Text from mismatched suggestion',
        media_ids: [],
        ai_suggestion_id: 'sug-wrong-post',
      },
      {
        body: 'Text from mismatched suggestion',
        media_ids: [],
      },
    ]);

    cleanup();

    // 2. PostEditPage 422 on ai_suggestion_id clears provenance and unblocks Save
    const editRouter = renderRoutes(
      [
        {
          path: '/posts/:postId/edit',
          element: (
            <PostEditPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
        { path: '/posts/:postId', element: <PostDetailPage /> },
      ],
      ['/posts/post-42/edit'],
    );

    const editBox = await screen.findByLabelText('Post text');
    await act(async () => {
      await latestAi.acceptSuggestion('sug-wrong-edit');
    });
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('sug-wrong-edit');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('This edit suggestion is not bound to this post.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ai-applied-id')).toHaveTextContent('none');
    expect(editBox).toHaveValue('Edited from mismatched suggestion');

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(editRouter.router.state.location.pathname).toBe('/posts/post-42');
    });
    expect(patchBodies).toEqual([
      {
        body: 'Edited from mismatched suggestion',
        ai_suggestion_id: 'sug-wrong-edit',
      },
      {
        body: 'Edited from mismatched suggestion',
      },
    ]);
  });

  it('scopes pending edit suggestions via server attributes across fresh tabs/restarts (FR-67, FR-68) without relying on sessionStorage', async () => {
    const suggestionUrls: string[] = [];
    const decisionPatchUrls: string[] = [];
    let simulateUnfilteredBackend = false;
    let latestAi!: ComposerAiController;

    const allSuggestions: AISuggestionResponse[] = [
      makeSuggestion({
        id: 'sug-server',
        request_id: 'req-prior-draft',
        kind: 'post_draft',
        source_post_id: null,
      }),
      makeSuggestion({
        id: 'sug-inference',
        request_id: 'req-prior-inference',
        kind: 'media_inference',
        source_post_id: null,
        content: 'Media caption suggestion',
      }),
      makeSuggestion({
        id: 'sug-edit-new',
        request_id: 'req-edit-new',
        kind: 'post_edit',
        source_post_id: null,
        source_text: 'New draft',
        content: 'Improved new draft',
      }),
      makeSuggestion({
        id: 'sug-edit-a',
        request_id: 'req-edit-a',
        kind: 'post_edit',
        source_post_id: 'post-A',
        source_text: 'Post A text',
        content: 'Post A improved text',
      }),
      makeSuggestion({
        id: 'sug-edit-b',
        request_id: 'req-edit-b',
        kind: 'post_edit',
        source_post_id: 'post-B',
        source_text: 'Post B text',
        content: 'Post B improved text',
      }),
    ];

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse(
          makeRequest({
            id: body.source_post_id === 'post-A' ? 'req-edit-a' : 'req-draft-1',
            kind: (body.kind as AIRequestResponse['kind']) ?? 'post_draft',
            status: 'completed',
            suggestion_ids: [body.source_post_id === 'post-A' ? 'sug-edit-a' : 'sug-server'],
          }),
          201,
        );
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions/') && init?.method === 'PATCH') {
        decisionPatchUrls.push(url);
        return jsonResponse(makeSuggestion());
      }
      if (url.includes('/ai/suggestions')) {
        suggestionUrls.push(url);
        if (simulateUnfilteredBackend) {
          return jsonResponse({ items: allSuggestions, next_cursor: null });
        }
        const parsedUrl = new URL(url, 'https://aiconnect.test');
        const forPostId = parsedUrl.searchParams.get('for_post_id');
        const forNewPost = parsedUrl.searchParams.get('for_new_post') === 'true';
        const filtered = allSuggestions.filter((item) => {
          if (item.kind !== 'post_edit') {
            return true;
          }
          if (forPostId) {
            return item.source_post_id === forPostId;
          }
          if (forNewPost) {
            return item.source_post_id === null;
          }
          return true;
        });
        return jsonResponse({ items: filtered, next_cursor: null });
      }
      if (url.endsWith('/posts/post-A')) {
        return jsonResponse(makePost({ id: 'post-A', body: 'Post A text' }));
      }
      if (url.endsWith('/posts/post-B')) {
        return jsonResponse(makePost({ id: 'post-B', body: 'Post B text' }));
      }
      return undefined;
    });

    const editRoutes: RouteObject[] = [
      {
        path: '/posts/:postId/edit',
        element: (
          <PostEditPage
            renderAiAssistant={(ai) => (
              <AiProbe
                ai={ai}
                onController={(ctrl) => {
                  latestAi = ctrl;
                }}
              />
            )}
          />
        ),
      },
      {
        path: '/posts/new',
        element: (
          <PostComposerPage
            renderAiAssistant={(ai) => (
              <AiProbe
                ai={ai}
                onController={(ctrl) => {
                  latestAi = ctrl;
                }}
              />
            )}
          />
        ),
      },
    ];

    // 1. `/posts/new` requests `for_new_post=true`, shows drafts, inference, and unbound edits; hides bound edits.
    renderRoutes(editRoutes, ['/posts/new']);
    await waitFor(() => {
      const text = screen.getByTestId('ai-pending-suggestions').textContent ?? '';
      expect(text).toContain('sug-server:pending');
      expect(text).toContain('sug-inference:pending');
      expect(text).toContain('sug-edit-new:pending');
    });
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-a');
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-b');
    expect(suggestionUrls.at(-1)).toContain('for_new_post=true');
    expect(suggestionUrls.at(-1)).not.toContain('for_post_id=');
    cleanup();

    // 2. Creating an edit request on `/posts/post-A/edit` must NOT depend on or populate edit-scope sessionStorage.
    renderRoutes(editRoutes, ['/posts/post-A/edit']);
    await screen.findByLabelText('Post text');
    await act(async () => {
      await latestAi.requestEdit({ prompt: 'Improve Post A' });
    });
    expect(window.sessionStorage.getItem('aic.ai.edit_request_scopes.v1')).toBeNull();
    await waitFor(() => {
      const text = screen.getByTestId('ai-pending-suggestions').textContent ?? '';
      expect(text).toContain('sug-server:pending');
      expect(text).toContain('sug-inference:pending');
      expect(text).toContain('sug-edit-a:pending');
    });
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-new');
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-b');
    expect(suggestionUrls.at(-1)).toContain('for_post_id=post-A');
    expect(suggestionUrls.at(-1)).not.toContain('for_new_post=');
    cleanup();

    // 3. Simulating a brand-new tab / browser restart / other device (cleared sessionStorage) on `/posts/post-B/edit`:
    //    even if the API returns unfiltered items, client defense-in-depth still hides `sug-edit-a` and `sug-edit-new`.
    clearComposerSessionStore();
    simulateUnfilteredBackend = true;
    renderRoutes(editRoutes, ['/posts/post-B/edit']);
    await waitFor(() => {
      const text = screen.getByTestId('ai-pending-suggestions').textContent ?? '';
      expect(text).toContain('sug-server:pending');
      expect(text).toContain('sug-inference:pending');
      expect(text).toContain('sug-edit-b:pending');
    });
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-a');
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-new');

    // Direct calls to acceptSuggestion/editSuggestion on cached mismatched edit suggestions refuse client-side without PATCHing.
    await act(async () => {
      const res = await latestAi.acceptSuggestion('sug-edit-a');
      expect(res).toBeNull();
    });
    expect(decisionPatchUrls).toHaveLength(0);
    expect(latestAi.appliedSuggestionId).toBeNull();
    expect(latestAi.error?.status).toBe(422);
    expect(latestAi.error?.fieldErrors.ai_suggestion_id).toMatch(/another post/i);
    expect(screen.getByLabelText('Post text')).toHaveValue('Post B text');

    await act(async () => {
      const res = await latestAi.editSuggestion('sug-edit-new', 'Override');
      expect(res).toBeNull();
    });
    expect(decisionPatchUrls).toHaveLength(0);
    expect(latestAi.appliedSuggestionId).toBeNull();
    expect(latestAi.error?.fieldErrors.ai_suggestion_id).toMatch(/creating a new post/i);
    cleanup();

    // 4. Returning to `/posts/post-A/edit` with cleared sessionStorage still shows `sug-edit-a` (FR-67 across tabs/devices).
    clearComposerSessionStore();
    simulateUnfilteredBackend = false;
    renderRoutes(editRoutes, ['/posts/post-A/edit']);
    await waitFor(() => {
      expect(screen.getByTestId('ai-pending-suggestions')).toHaveTextContent('sug-edit-a:pending');
    });
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-b');
    expect(screen.getByTestId('ai-pending-suggestions')).not.toHaveTextContent('sug-edit-new');
  });

  it('warns before overwriting newer manual composer edits and applies only after confirmation', async () => {
    const patchCalls: Array<Record<string, unknown>> = [];
    let latestAi!: ComposerAiController;

    const editSuggestionItem = makeSuggestion({
      id: 'sug-edit-warn',
      request_id: 'req-edit-warn',
      kind: 'post_edit',
      source_post_id: 'post-42',
      source_text: 'Original post body',
      content: 'AI tightened body',
    });

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        return jsonResponse(
          makeRequest({
            id: 'req-edit-warn',
            kind: 'post_edit',
            status: 'completed',
            suggestion_ids: ['sug-edit-warn'],
          }),
          201,
        );
      }
      if (url.includes('/ai/suggestions/sug-edit-warn') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        patchCalls.push(body);
        return jsonResponse(
          makeSuggestion({
            ...editSuggestionItem,
            status: body.status as 'accepted' | 'edited',
            content: typeof body.content === 'string' ? body.content : editSuggestionItem.content,
          }),
        );
      }
      if (url.includes('/ai/requests')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      if (url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [editSuggestionItem], next_cursor: null });
      }
      if (url.endsWith('/posts/post-42')) {
        return jsonResponse(makePost({ id: 'post-42', body: 'Original post body' }));
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/:postId/edit',
          element: (
            <PostEditPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/post-42/edit'],
    );

    const textarea = await screen.findByLabelText('Post text');
    expect(hasUnsavedEditsSinceSource('Original post body', editSuggestionItem)).toBe(false);

    await act(async () => {
      await latestAi.requestEdit({ prompt: 'Tighten wording' });
    });
    await waitFor(() => {
      expect(screen.getByTestId('ai-pending-suggestions')).toHaveTextContent(
        'sug-edit-warn:pending',
      );
    });

    // User continues typing after submitting the edit request.
    fireEvent.change(textarea, { target: { value: 'Original post body + manual addition' } });
    expect(
      hasUnsavedEditsSinceSource('Original post body + manual addition', editSuggestionItem),
    ).toBe(true);

    // Accepting without forceReplace warns and does NOT mutate server state or overwrite manual text.
    let acceptResult: AISuggestionResponse | null = null;
    await act(async () => {
      acceptResult = await latestAi.acceptSuggestion('sug-edit-warn');
    });
    expect(acceptResult).toBeNull();
    expect(patchCalls).toHaveLength(0);
    expect(textarea).toHaveValue('Original post body + manual addition');
    expect(latestAi.appliedSuggestionId).toBeNull();
    expect(latestAi.pendingOverwrite).toEqual({
      suggestionId: 'sug-edit-warn',
      mode: 'accepted',
      sourceText: 'Original post body',
      message: expect.stringMatching(/overwrite/i),
    });

    // Dismissing clears the warning and preserves the manual draft.
    act(() => {
      latestAi.dismissOverwrite();
    });
    expect(latestAi.pendingOverwrite).toBeNull();
    expect(textarea).toHaveValue('Original post body + manual addition');

    // Editing without forceReplace also warns before PATCHing.
    let editResult: AISuggestionResponse | null = null;
    await act(async () => {
      editResult = await latestAi.editSuggestion('sug-edit-warn', 'Amended AI text');
    });
    expect(editResult).toBeNull();
    expect(patchCalls).toHaveLength(0);
    expect(textarea).toHaveValue('Original post body + manual addition');
    expect(latestAi.pendingOverwrite).toEqual({
      suggestionId: 'sug-edit-warn',
      mode: 'edited',
      editedContent: 'Amended AI text',
      sourceText: 'Original post body',
      message: expect.stringMatching(/overwrite/i),
    });

    // Explicit confirmation applies the pending edited decision and clears the warning.
    await act(async () => {
      await latestAi.confirmOverwrite();
    });
    expect(patchCalls).toEqual([{ status: 'edited', content: 'Amended AI text' }]);
    expect(textarea).toHaveValue('Amended AI text');
    expect(latestAi.appliedSuggestionId).toBe('sug-edit-warn');
    expect(latestAi.pendingOverwrite).toBeNull();
  });

  it('validates prompts client-side via validateAiPrompt before submitting requestDraft, requestEdit, and requestInference', async () => {
    const postRequestCalls: Array<Record<string, unknown>> = [];
    let latestAi!: ComposerAiController;

    installApi((url, init) => {
      if (url.endsWith('/users/me/ai-notice')) {
        return jsonResponse(makeNotice());
      }
      if (url.endsWith('/ai/requests') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postRequestCalls.push(body);
        return jsonResponse(
          makeRequest({
            id: `req-${postRequestCalls.length}`,
            kind: (body.kind as AIRequestResponse['kind']) ?? 'media_inference',
          }),
          201,
        );
      }
      if (url.includes('/ai/requests') || url.includes('/ai/suggestions')) {
        return jsonResponse({ items: [], next_cursor: null });
      }
      return undefined;
    });

    renderRoutes(
      [
        {
          path: '/posts/new',
          element: (
            <PostComposerPage
              renderAiAssistant={(ai) => (
                <AiProbe
                  ai={ai}
                  onController={(ctrl) => {
                    latestAi = ctrl;
                  }}
                />
              )}
            />
          ),
        },
      ],
      ['/posts/new'],
    );

    await screen.findByLabelText('Post text');
    const tooLongPrompt = 'a'.repeat(AI_PROMPT_MAX_LENGTH + 1);

    // Blank prompts blocked client-side for draft and edit
    await act(async () => {
      expect(await latestAi.requestDraft({ prompt: '   ' })).toBeNull();
    });
    expect(latestAi.error?.status).toBe(422);
    expect(latestAi.error?.fieldErrors.prompt).toMatch(/required/i);

    await act(async () => {
      expect(await latestAi.requestEdit({ prompt: '' })).toBeNull();
    });
    expect(latestAi.error?.status).toBe(422);
    expect(latestAi.error?.fieldErrors.prompt).toMatch(/required/i);

    // Oversized prompts blocked client-side for draft and edit
    await act(async () => {
      expect(await latestAi.requestDraft({ prompt: tooLongPrompt })).toBeNull();
    });
    expect(latestAi.error?.fieldErrors.prompt).toContain(String(AI_PROMPT_MAX_LENGTH));

    await act(async () => {
      expect(await latestAi.requestEdit({ prompt: tooLongPrompt })).toBeNull();
    });
    expect(latestAi.error?.fieldErrors.prompt).toContain(String(AI_PROMPT_MAX_LENGTH));
    expect(postRequestCalls).toHaveLength(0);

    // Upload a valid image and verify oversized prompt is blocked on inference too
    fireEvent.change(screen.getByLabelText('Attach media'), {
      target: { files: [makeFile('diagram.png', 'image/png')] },
    });
    await waitFor(() => {
      expect(latestAi.completedMedia.map((m) => m.id)).toEqual(['m-diagram.png']);
    });

    await act(async () => {
      expect(await latestAi.requestInference({ prompt: tooLongPrompt })).toBeNull();
    });
    expect(postRequestCalls).toHaveLength(0);
    expect(latestAi.error?.fieldErrors.prompt).toContain(String(AI_PROMPT_MAX_LENGTH));

    // Blank optional prompt on inference is allowed and omits `prompt` in the submitted payload
    await act(async () => {
      const created = await latestAi.requestInference({ prompt: '   ' });
      expect(created?.id).toBe('req-1');
    });
    expect(postRequestCalls).toEqual([
      {
        kind: 'media_inference',
        media_ids: ['m-diagram.png'],
      },
    ]);
  });
});
