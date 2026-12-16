import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';
import { AI_PAGE_SIZE, AI_POLL_INTERVAL_MS } from '@/config/ai';
import { ApiError } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type {
  AINoticeResponse,
  AIRequestCreate,
  AIRequestKind,
  AIRequestResponse,
  AIRequestStatus,
  AISuggestionDecision,
  AISuggestionStatus,
} from '@/types/ai';
import {
  acknowledgeAiNotice,
  cancelAiRequest,
  createAiRequest,
  decideAiSuggestion,
  getAiNotice,
  getAiRequest,
  getAiSuggestion,
  listAiRequests,
  listAiSuggestions,
} from './aiApi';
import { aiKeys, type AIRequestListFilters } from './queryKeys';

/** True while an AI request is still waiting on or running in the worker. */
export function isAiRequestActive(status: AIRequestStatus): boolean {
  return status === 'pending' || status === 'running';
}

/** True when any request in a list is still non-terminal (`pending` or `running`). */
export function hasActiveAiRequests(items: readonly AIRequestResponse[]): boolean {
  return items.some((item) => isAiRequestActive(item.status));
}

function dedupeById<T extends { id: string }>(data: InfiniteData<CursorPage<T>> | undefined): T[] {
  if (!data) {
    return [];
  }
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const page of data.pages) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        unique.push(item);
      }
    }
  }
  return unique;
}

function listMatchesRequest(queryKey: QueryKey, request: AIRequestResponse): boolean {
  if (!Array.isArray(queryKey) || queryKey[0] !== 'ai' || queryKey[1] !== 'requests') {
    return false;
  }
  if (queryKey[2] !== 'list') {
    return false;
  }
  const statusFilter = (queryKey[3] ?? null) as AIRequestStatus | null;
  const kindFilter = (queryKey[4] ?? null) as AIRequestKind | null;
  const statusOk = statusFilter === null || statusFilter === request.status;
  const kindOk = kindFilter === null || kindFilter === request.kind;
  return statusOk && kindOk;
}

/** Track `document.visibilityState !== 'hidden'` safely across browser and SSR/jsdom. */
export function useDocumentVisibility(): boolean {
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof document === 'undefined') {
      return true;
    }
    return document.visibilityState !== 'hidden';
  });

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const handleVisibilityChange = () => {
      setVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return visible;
}

/** Read the member's AI usage notice and acknowledgement state (FR-69). */
export function useAiNotice(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const query = useQuery({
    queryKey: aiKeys.notice(),
    queryFn: ({ signal }) => getAiNotice(signal),
    enabled,
  });

  return {
    ...query,
    isAcknowledged: Boolean(query.data?.acknowledged_at),
  };
}

/** Acknowledge the AI usage notice once and sync the notice cache (FR-69). */
export function useAcknowledgeAiNotice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => acknowledgeAiNotice(),
    onSuccess: (updated) => {
      queryClient.setQueryData(aiKeys.notice(), updated);
    },
  });
}

export interface UseAiRequestsOptions extends AIRequestListFilters {
  limit?: number;
  enabled?: boolean;
  pollWhileActive?: boolean;
  pollIntervalMs?: number;
}

/**
 * Paginated AI request list with automatic polling while any request is
 * `pending` or `running`. Polling pauses when the tab is hidden, stops once all
 * requests reach a terminal state, and refetches pending suggestions whenever an
 * active request transitions to `completed`.
 */
export function useAiRequests(options: UseAiRequestsOptions = {}) {
  const {
    status = null,
    kind = null,
    limit = AI_PAGE_SIZE,
    enabled = true,
    pollWhileActive = true,
    pollIntervalMs = AI_POLL_INTERVAL_MS,
  } = options;

  const queryClient = useQueryClient();
  const isTabVisible = useDocumentVisibility();

  const query = useInfiniteQuery({
    queryKey: aiKeys.requestList({ status, kind }),
    queryFn: ({ pageParam, signal }) =>
      listAiRequests(
        {
          status,
          kind,
          cursor: pageParam,
          limit,
        },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
    staleTime: 0,
    refetchIntervalInBackground: false,
    refetchInterval: (q) => {
      if (!enabled || !pollWhileActive || !isTabVisible) {
        return false;
      }
      const currentItems = dedupeById(q.state.data);
      return hasActiveAiRequests(currentItems) ? pollIntervalMs : false;
    },
  });

  const items = useMemo(() => dedupeById(query.data), [query.data]);
  const hasActiveRequests = useMemo(() => hasActiveAiRequests(items), [items]);
  const { refetch } = query;

  // Catch up immediately when returning to a visible tab if requests were active.
  const wasVisibleRef = useRef(isTabVisible);
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = isTabVisible;
    if (!wasVisible && isTabVisible && enabled && pollWhileActive && hasActiveRequests) {
      void refetch();
    }
  }, [isTabVisible, enabled, pollWhileActive, hasActiveRequests, refetch]);

  // Refetch pending suggestions whenever a polled request reaches `completed`.
  const prevStatusesRef = useRef<Map<string, AIRequestStatus>>(new Map());
  useEffect(() => {
    const prev = prevStatusesRef.current;
    let newlyCompleted = false;

    for (const item of items) {
      const priorInList = prev.get(item.id);
      const cachedDetail = queryClient.getQueryData<AIRequestResponse>(aiKeys.request(item.id));
      const priorStatus = priorInList ?? cachedDetail?.status;

      if (priorStatus && isAiRequestActive(priorStatus) && item.status === 'completed') {
        newlyCompleted = true;
      }
      if (cachedDetail && cachedDetail.status !== item.status) {
        queryClient.setQueryData(aiKeys.request(item.id), item);
      }
    }

    const nextMap = new Map<string, AIRequestStatus>();
    for (const item of items) {
      nextMap.set(item.id, item.status);
    }
    prevStatusesRef.current = nextMap;

    if (newlyCompleted) {
      void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
    }
  }, [items, queryClient]);

  return {
    ...query,
    items,
    hasActiveRequests,
    isPolling: Boolean(enabled && pollWhileActive && isTabVisible && hasActiveRequests),
  };
}

export interface UseAiRequestOptions {
  enabled?: boolean;
  pollWhileActive?: boolean;
  pollIntervalMs?: number;
}

/** Single AI request query with active polling and completion suggestion refresh. */
export function useAiRequest(requestId: string | undefined, options: UseAiRequestOptions = {}) {
  const { enabled = true, pollWhileActive = true, pollIntervalMs = AI_POLL_INTERVAL_MS } = options;
  const queryClient = useQueryClient();
  const isTabVisible = useDocumentVisibility();

  const query = useQuery({
    queryKey: aiKeys.request(requestId ?? ''),
    queryFn: ({ signal }) => getAiRequest(requestId as string, signal),
    enabled: Boolean(requestId) && enabled,
    staleTime: 0,
    refetchIntervalInBackground: false,
    refetchInterval: (q) => {
      if (!enabled || !pollWhileActive || !isTabVisible || !q.state.data) {
        return false;
      }
      return isAiRequestActive(q.state.data.status) ? pollIntervalMs : false;
    },
  });

  const currentStatus = query.data?.status;
  const currentId = query.data?.id;
  const isActive = currentStatus ? isAiRequestActive(currentStatus) : false;
  const { refetch } = query;

  const wasVisibleRef = useRef(isTabVisible);
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = isTabVisible;
    if (
      !wasVisible &&
      isTabVisible &&
      Boolean(requestId) &&
      enabled &&
      pollWhileActive &&
      isActive
    ) {
      void refetch();
    }
  }, [isTabVisible, requestId, enabled, pollWhileActive, isActive, refetch]);

  const prevStatusRef = useRef<{ id: string | undefined; status: AIRequestStatus | undefined }>({
    id: currentId,
    status: currentStatus,
  });
  useEffect(() => {
    const prev = prevStatusRef.current;
    if (
      currentId &&
      prev.id === currentId &&
      prev.status &&
      isAiRequestActive(prev.status) &&
      currentStatus === 'completed'
    ) {
      void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      void queryClient.invalidateQueries({ queryKey: aiKeys.requests() });
    }
    prevStatusRef.current = { id: currentId, status: currentStatus };
  }, [currentId, currentStatus, queryClient]);

  return query;
}

/**
 * Submit a new AI request (`post_draft`, `post_edit`, or `media_inference`).
 * Seeds the pending request into active caches to start polling immediately and
 * resets the cached notice flag if the backend returns `403`.
 */
export function useCreateAiRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AIRequestCreate) => createAiRequest(payload),
    onSuccess: (created) => {
      queryClient.setQueryData(aiKeys.request(created.id), created);

      const cachedLists = queryClient.getQueriesData<InfiniteData<CursorPage<AIRequestResponse>>>({
        queryKey: aiKeys.requests(),
      });
      for (const [key, data] of cachedLists) {
        if (!data || !listMatchesRequest(key, created)) {
          continue;
        }
        const alreadyPresent = data.pages.some((page) =>
          page.items.some((item) => item.id === created.id),
        );
        if (alreadyPresent || data.pages.length === 0) {
          continue;
        }
        const [firstPage, ...restPages] = data.pages;
        queryClient.setQueryData<InfiniteData<CursorPage<AIRequestResponse>>>(key, {
          ...data,
          pages: [{ ...firstPage, items: [created, ...firstPage.items] }, ...restPages],
        });
      }

      void queryClient.invalidateQueries({ queryKey: aiKeys.requests(), exact: false });
      if (created.status === 'completed') {
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      }
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 403) {
        queryClient.setQueryData<AINoticeResponse>(aiKeys.notice(), (prev) =>
          prev ? { ...prev, acknowledged_at: null } : prev,
        );
        void queryClient.invalidateQueries({ queryKey: aiKeys.notice() });
      }
    },
  });
}

/** Cancel a pending or running AI request (FR-63). */
export function useCancelAiRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) => cancelAiRequest(requestId),
    onSuccess: (updated) => {
      queryClient.setQueryData(aiKeys.request(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: aiKeys.requests() });
    },
    onError: (error, requestId) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: aiKeys.request(requestId) });
        void queryClient.invalidateQueries({ queryKey: aiKeys.requests() });
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      }
    },
  });
}

export interface UseAiSuggestionsOptions {
  status?: AISuggestionStatus;
  requestId?: string | null;
  forPostId?: string | null;
  forNewPost?: boolean;
  limit?: number;
  enabled?: boolean;
}

/**
 * List AI suggestions with an explicit `status` filter (defaulting to `'pending'`).
 */
export function useAiSuggestions(options: UseAiSuggestionsOptions = {}) {
  const {
    status = 'pending',
    requestId = null,
    forPostId = null,
    forNewPost = false,
    limit = AI_PAGE_SIZE,
    enabled = true,
  } = options;

  const query = useInfiniteQuery({
    queryKey: aiKeys.suggestionList({ status, requestId, forPostId, forNewPost }),
    queryFn: ({ pageParam, signal }) =>
      listAiSuggestions(
        {
          status,
          request_id: requestId,
          for_post_id: forPostId,
          for_new_post: forNewPost,
          cursor: pageParam,
          limit,
        },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled,
  });

  const items = useMemo(() => dedupeById(query.data), [query.data]);

  return {
    ...query,
    items,
  };
}

/** Read a single AI suggestion (including `source_text` and `diff` for edits). */
export function useAiSuggestion(
  suggestionId: string | undefined,
  options: { enabled?: boolean } = {},
) {
  const enabled = options.enabled ?? true;
  return useQuery({
    queryKey: aiKeys.suggestion(suggestionId ?? ''),
    queryFn: ({ signal }) => getAiSuggestion(suggestionId as string, signal),
    enabled: Boolean(suggestionId) && enabled,
  });
}

export interface DecideAiSuggestionVariables {
  suggestionId: string;
  decision: AISuggestionDecision;
}

/** Decide on a pending AI suggestion (`accepted`, `edited`, or `rejected`); refetches on `409`. */
export function useDecideAiSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ suggestionId, decision }: DecideAiSuggestionVariables) =>
      decideAiSuggestion(suggestionId, decision),
    onSuccess: (updated) => {
      queryClient.setQueryData(aiKeys.suggestion(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
    },
    onError: (error, variables) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestion(variables.suggestionId) });
        void queryClient.invalidateQueries({ queryKey: aiKeys.suggestions() });
      }
    },
  });
}
