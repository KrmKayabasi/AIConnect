import { apiFetch } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type {
  AINoticeAcknowledgement,
  AINoticeResponse,
  AIRequestCreate,
  AIRequestResponse,
  AIRequestStatusUpdate,
  AISuggestionDecision,
  AISuggestionResponse,
  ListAIRequestsParams,
  ListAISuggestionsParams,
} from '@/types/ai';

const encodeId = (value: string) => encodeURIComponent(value);

function buildRequestsQuery(params?: ListAIRequestsParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.status) {
    search.set('status', params.status);
  }
  if (params.kind) {
    search.set('kind', params.kind);
  }
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function buildSuggestionsQuery(params?: ListAISuggestionsParams): string {
  const search = new URLSearchParams();
  // Explicit status filter per API catalogue rule (defaults to `pending`).
  search.set('status', params?.status ?? 'pending');
  if (params?.request_id) {
    search.set('request_id', params.request_id);
  }
  if (params?.for_post_id) {
    search.set('for_post_id', params.for_post_id);
  } else if (params?.for_new_post) {
    search.set('for_new_post', 'true');
  }
  if (params?.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params?.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  return `?${search.toString()}`;
}

/** Read the member's AI usage notice and acknowledgement timestamp (FR-69). */
export function getAiNotice(signal?: AbortSignal): Promise<AINoticeResponse> {
  return apiFetch<AINoticeResponse>('/users/me/ai-notice', { signal });
}

/** Acknowledge the AI usage notice once (FR-69); repeating is idempotent. */
export function acknowledgeAiNotice(): Promise<AINoticeResponse> {
  const body: AINoticeAcknowledgement = { acknowledged: true };
  return apiFetch<AINoticeResponse>('/users/me/ai-notice', {
    method: 'PUT',
    body,
  });
}

/** Submit an asynchronous AI inference, post draft, or post edit request (FR-57 – FR-60). */
export function createAiRequest(payload: AIRequestCreate): Promise<AIRequestResponse> {
  return apiFetch<AIRequestResponse>('/ai/requests', {
    method: 'POST',
    body: payload,
  });
}

/** List the caller's AI requests, newest first, with optional status/kind filters. */
export function listAiRequests(
  params?: ListAIRequestsParams,
  signal?: AbortSignal,
): Promise<CursorPage<AIRequestResponse>> {
  return apiFetch<CursorPage<AIRequestResponse>>(`/ai/requests${buildRequestsQuery(params)}`, {
    signal,
  });
}

/** Read a single AI request's status and produced suggestion IDs (FR-61). */
export function getAiRequest(requestId: string, signal?: AbortSignal): Promise<AIRequestResponse> {
  return apiFetch<AIRequestResponse>(`/ai/requests/${encodeId(requestId)}`, { signal });
}

/** Cancel a pending or running AI request (FR-63); never auto-publishes. */
export function cancelAiRequest(requestId: string): Promise<AIRequestResponse> {
  const body: AIRequestStatusUpdate = { status: 'cancelled' };
  return apiFetch<AIRequestResponse>(`/ai/requests/${encodeId(requestId)}/status`, {
    method: 'PUT',
    body,
  });
}

/** List the caller's AI suggestions with an explicit `status` filter (default `pending`). */
export function listAiSuggestions(
  params?: ListAISuggestionsParams,
  signal?: AbortSignal,
): Promise<CursorPage<AISuggestionResponse>> {
  return apiFetch<CursorPage<AISuggestionResponse>>(
    `/ai/suggestions${buildSuggestionsQuery(params)}`,
    { signal },
  );
}

/** Read a single AI suggestion including `source_text` and word-level `diff` for edits. */
export function getAiSuggestion(
  suggestionId: string,
  signal?: AbortSignal,
): Promise<AISuggestionResponse> {
  return apiFetch<AISuggestionResponse>(`/ai/suggestions/${encodeId(suggestionId)}`, { signal });
}

/** Record Accept / Edit / Reject decision on a suggestion (FR-64 – FR-66). */
export function decideAiSuggestion(
  suggestionId: string,
  decision: AISuggestionDecision,
): Promise<AISuggestionResponse> {
  const body: AISuggestionDecision =
    decision.status === 'edited'
      ? { status: 'edited', content: decision.content }
      : { status: decision.status };
  return apiFetch<AISuggestionResponse>(`/ai/suggestions/${encodeId(suggestionId)}`, {
    method: 'PATCH',
    body,
  });
}
