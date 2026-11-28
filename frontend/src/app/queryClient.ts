import { QueryClient, type QueryClientConfig } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error ||
      (typeof DOMException !== 'undefined' && error instanceof DOMException)) &&
    error.name === 'AbortError'
  );
}

/**
 * Default TanStack Query retry policy for API requests.
 * Stops immediately on aborted requests and non-transient 4xx client errors
 * (400, 401, 403, 404, 409, 422, 429, …), while retrying transient failures
 * (network errors, 408 timeouts, 5xx) at most once.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (isAbortError(error)) {
    return false;
  }
  if (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408
  ) {
    return false;
  }
  return failureCount < 1;
}

export const APP_QUERY_CLIENT_CONFIG: QueryClientConfig = {
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: shouldRetryQuery,
      refetchOnWindowFocus: false,
    },
  },
};

export function createAppQueryClient(): QueryClient {
  return new QueryClient(APP_QUERY_CLIENT_CONFIG);
}
