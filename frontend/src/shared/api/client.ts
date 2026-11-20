import { env } from '@/config/env';
import type { ApiErrorBody } from '@/types/api';

export const API_V1_PREFIX = '/api/v1';
export const API_BASE_URL = `${env.apiUrl}${API_V1_PREFIX}`;

const NON_REFRESHABLE_401_CODES = new Set(['token_invalid', 'unauthorized', 'invalid_credentials']);

export interface ApiErrorOptions {
  fieldErrors?: Record<string, string>;
  requestId?: string | null;
  retryAfterSeconds?: number;
  rawBody?: unknown;
}

function isApiErrorOptions(value: unknown): value is ApiErrorOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return (
    'fieldErrors' in value ||
    'requestId' in value ||
    'retryAfterSeconds' in value ||
    'rawBody' in value
  );
}

/**
 * Normalized API error aligned with the backend WBS-3.3a error envelope.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly fieldErrors: Record<string, string>;
  readonly requestId: string | null;
  readonly retryAfterSeconds?: number;
  readonly rawBody: unknown;

  constructor(
    status: number,
    code: string,
    detail: string,
    optionsOrRawBody: ApiErrorOptions | unknown = null,
  ) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;

    const options = isApiErrorOptions(optionsOrRawBody)
      ? optionsOrRawBody
      : { rawBody: optionsOrRawBody };

    this.fieldErrors = options.fieldErrors ?? {};
    this.requestId = options.requestId ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.rawBody = options.rawBody ?? null;

    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type TokenRefreshHandler = () => Promise<string | null>;
export type AuthFailureHandler = () => void;

const defaultTokenRefreshStub: TokenRefreshHandler = async () => null;

let currentAccessToken: string | null = null;
let sessionEpoch = 0;
let lastNotifiedFailureKey: string | null = null;
let refreshHandler: TokenRefreshHandler = defaultTokenRefreshStub;
let authFailureHandler: AuthFailureHandler | null = null;
let inFlightRefresh: Promise<RefreshOutcome> | null = null;

interface RefreshOutcome {
  token: string | null;
  status: 'refreshed' | 'failed' | 'superseded';
}

function notifyAuthFailureOnce(epoch: number, token: string): void {
  const key = `${epoch}:${token}`;
  if (lastNotifiedFailureKey === key) {
    return;
  }
  lastNotifiedFailureKey = key;
  authFailureHandler?.();
}

/** Return the in-memory access token (never stored in Web Storage). */
export function getAccessToken(): string | null {
  return currentAccessToken;
}

/** Update or clear the in-memory access token. */
export function setAccessToken(token: string | null): void {
  sessionEpoch += 1;
  currentAccessToken = token;
  inFlightRefresh = null;
  lastNotifiedFailureKey = null;
}

/** Register the handler invoked when an access token needs refreshing. */
export function setTokenRefreshHandler(handler: TokenRefreshHandler | null): void {
  refreshHandler = handler ?? defaultTokenRefreshStub;
}

/** Register the callback invoked when refresh fails or a session is rejected with 401. */
export function setAuthFailureHandler(handler: AuthFailureHandler | null): void {
  authFailureHandler = handler;
}

async function runSingleFlightRefreshDetailed(): Promise<RefreshOutcome> {
  if (!inFlightRefresh) {
    const startedEpoch = sessionEpoch;
    let settled = false;
    let refreshPromise: Promise<RefreshOutcome> | null = null;
    refreshPromise = (async () => {
      try {
        const nextToken = await refreshHandler();
        if (sessionEpoch !== startedEpoch) {
          return { token: null, status: 'superseded' };
        }
        if (!nextToken) {
          currentAccessToken = null;
          return { token: null, status: 'failed' };
        }
        currentAccessToken = nextToken;
        return { token: nextToken, status: 'refreshed' };
      } catch (error) {
        if (!isTransientServiceError(error) && sessionEpoch === startedEpoch) {
          currentAccessToken = null;
        }
        throw error;
      } finally {
        settled = true;
        if (refreshPromise && inFlightRefresh === refreshPromise) {
          inFlightRefresh = null;
        }
      }
    })();
    if (!settled) {
      inFlightRefresh = refreshPromise;
    }
    return refreshPromise;
  }
  return inFlightRefresh;
}

/**
 * Execute the registered refresh handler behind a single-flight lock so concurrent callers
 * share one refresh request instead of racing and triggering cookie reuse revocation.
 */
export async function runSingleFlightRefresh(): Promise<string | null> {
  const outcome = await runSingleFlightRefreshDetailed();
  return outcome.token;
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  baseUrl?: string;
  skipAuth?: boolean;
}

function isTransientServiceError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 503 || error.status === 0);
}

function buildUrl(path: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function prepareBodyAndHeaders(
  body: unknown,
  inputHeaders: HeadersInit | undefined,
  token: string | null,
  skipAuth: boolean,
): { headers: Headers; requestBody: BodyInit | undefined } {
  const headers = new Headers(inputHeaders);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (!skipAuth && token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (body === undefined || body === null) {
    return { headers, requestBody: undefined };
  }

  if (body instanceof FormData) {
    // Let the browser set multipart/form-data with the boundary string
    headers.delete('Content-Type');
    return { headers, requestBody: body };
  }

  if (
    typeof body === 'string' ||
    body instanceof URLSearchParams ||
    body instanceof Blob ||
    body instanceof ArrayBuffer
  ) {
    return { headers, requestBody: body };
  }

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return { headers, requestBody: JSON.stringify(body) };
}

async function parseResponsePayload(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const rawText = await response.text();
  if (!rawText) {
    return undefined;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      return rawText;
    }
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    return rawText;
  }
}

/** Map a backend `errors: [{ field, message }]` array into a field lookup record. */
export function extractFieldErrors(errors: unknown): Record<string, string> {
  if (!Array.isArray(errors)) {
    return {};
  }

  const mapped: Record<string, string> = {};
  for (const item of errors) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const { field, message } = item as { field?: unknown; message?: unknown };
    if (typeof field !== 'string' || typeof message !== 'string') {
      continue;
    }
    const trimmedField = field.trim();
    if (!trimmedField) {
      continue;
    }
    mapped[trimmedField] = message;
    if (trimmedField.startsWith('body.')) {
      mapped[trimmedField.slice(5)] = message;
    }
  }
  return mapped;
}

function parseRetryAfterHeader(response: Response, payload?: ApiErrorBody): number | undefined {
  if (payload && typeof payload.retry_after === 'number' && Number.isFinite(payload.retry_after)) {
    return payload.retry_after;
  }
  const headerValue = response.headers?.get?.('Retry-After');
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, Math.ceil((parsedDate - Date.now()) / 1000));
  }
  return undefined;
}

function extractErrorCode(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  const body = payload as ApiErrorBody;
  if (typeof body.code === 'string' && body.code.trim()) {
    return body.code.trim();
  }
  if (typeof body.error_code === 'string' && body.error_code.trim()) {
    return body.error_code.trim();
  }
  return undefined;
}

function shouldAttemptRefresh(code: string | undefined): boolean {
  if (!code) {
    return true;
  }
  return !NON_REFRESHABLE_401_CODES.has(code.toLowerCase());
}

function toApiError(response: Response, rawBody: unknown): ApiError {
  const { status, statusText } = response;
  const fallbackCode = `HTTP_${status}`;
  const fallbackDetail = statusText || `Request failed with status ${status}`;
  const headerRequestId = response.headers?.get?.('X-Request-ID') ?? null;

  if (rawBody && typeof rawBody === 'object') {
    const payload = rawBody as ApiErrorBody;
    const code = payload.code ?? payload.error_code ?? fallbackCode;
    const fieldErrors = extractFieldErrors(payload.errors);
    const requestId =
      typeof payload.request_id === 'string' && payload.request_id.trim()
        ? payload.request_id.trim()
        : headerRequestId;
    const retryAfterSeconds = parseRetryAfterHeader(response, payload);

    let detail = fallbackDetail;
    if (typeof payload.detail === 'string' && payload.detail.trim()) {
      detail = payload.detail;
    } else if (typeof payload.message === 'string' && payload.message.trim()) {
      detail = payload.message;
    } else if (Array.isArray(payload.detail)) {
      detail = 'Validation failed for one or more fields.';
    }

    return new ApiError(status, code, detail, {
      fieldErrors,
      requestId,
      retryAfterSeconds,
      rawBody,
    });
  }

  if (typeof rawBody === 'string' && rawBody.trim()) {
    return new ApiError(status, fallbackCode, rawBody, {
      requestId: headerRequestId,
      retryAfterSeconds: parseRetryAfterHeader(response),
      rawBody,
    });
  }

  return new ApiError(status, fallbackCode, fallbackDetail, {
    requestId: headerRequestId,
    retryAfterSeconds: parseRetryAfterHeader(response),
    rawBody,
  });
}

/** Absolute URL for an API path, using the same base and normalization as `apiFetch`. */
export function buildApiUrl(path: string, baseUrl: string = API_BASE_URL): string {
  return buildUrl(path, baseUrl);
}

/** Parse a `Response` body exactly like `apiFetch` does (JSON when possible, text otherwise). */
export function parseApiPayload(response: Response): Promise<unknown> {
  return parseResponsePayload(response);
}

/** Map a failed `Response` and its parsed body to the normalized `ApiError`. */
export function apiErrorFromResponse(response: Response, payload: unknown): ApiError {
  return toApiError(response, payload);
}

/** Token and session a request started under; captured before the first send. */
export interface AuthAttempt {
  token: string | null;
  epoch: number;
}

/**
 * Snapshot the current token and session for a request made outside `apiFetch`. Take it before
 * the first send so a 401 that arrives after logout/login is not retried under the new session.
 */
export function beginAuthAttempt(): AuthAttempt {
  return { token: currentAccessToken, epoch: sessionEpoch };
}

/**
 * 401 recovery for transports that cannot go through `apiFetch` (XHR uploads with progress).
 * Mirrors `apiFetch`: refreshes once behind the single-flight lock and notifies the auth-failure
 * handler when the session cannot be recovered. Returns the token to retry with, or `null`.
 */
export async function recoverAccessTokenAfter401(
  attempt: AuthAttempt,
  payload: unknown,
): Promise<string | null> {
  const { token: tokenUsed, epoch: startedEpoch } = attempt;
  // The session changed while the request was in flight (logout, or another login).
  if (!tokenUsed || sessionEpoch !== startedEpoch) {
    return null;
  }

  if (!shouldAttemptRefresh(extractErrorCode(payload))) {
    if (currentAccessToken === tokenUsed) {
      currentAccessToken = null;
      notifyAuthFailureOnce(startedEpoch, tokenUsed);
    }
    return null;
  }
  if (!currentAccessToken) {
    return null;
  }
  if (currentAccessToken !== tokenUsed) {
    return currentAccessToken;
  }

  let outcome: RefreshOutcome;
  try {
    outcome = await runSingleFlightRefreshDetailed();
  } catch (refreshError) {
    if (sessionEpoch === startedEpoch && !isTransientServiceError(refreshError)) {
      currentAccessToken = null;
      notifyAuthFailureOnce(startedEpoch, tokenUsed);
    }
    throw refreshError;
  }

  if (outcome.status === 'superseded' || sessionEpoch !== startedEpoch) {
    return null;
  }
  if (outcome.status === 'failed' || !outcome.token) {
    notifyAuthFailureOnce(startedEpoch, tokenUsed);
    return null;
  }
  return outcome.token;
}

/**
 * The retry after a refresh was rejected with 401 too. Like `apiFetch`, the session is treated
 * as gone: the token is cleared and the auth-failure handler runs, unless the session already
 * changed or another request swapped the token meanwhile.
 */
export function reportRetried401(attempt: AuthAttempt, retryToken: string): void {
  if (sessionEpoch === attempt.epoch && currentAccessToken === retryToken) {
    currentAccessToken = null;
    notifyAuthFailureOnce(attempt.epoch, retryToken);
  }
}

async function executeFetch(
  path: string,
  options: ApiFetchOptions,
  token: string | null,
): Promise<Response> {
  const {
    body,
    baseUrl = API_BASE_URL,
    skipAuth = false,
    headers: inputHeaders,
    ...restInit
  } = options;
  const url = buildUrl(path, baseUrl);

  const { headers, requestBody } = prepareBodyAndHeaders(body, inputHeaders, token, skipAuth);

  try {
    return await fetch(url, {
      ...restInit,
      headers,
      body: requestBody,
    });
  } catch (error) {
    if (
      (error instanceof Error ||
        (typeof DOMException !== 'undefined' && error instanceof DOMException)) &&
      error.name === 'AbortError'
    ) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : 'Unable to reach the backend service.';
    throw new ApiError(0, 'NETWORK_ERROR', `Backend service unreachable (${url}): ${detail}`, {
      rawBody: null,
    });
  }
}

/**
 * Execute an API request with in-memory Bearer injection, single-flight 401 refresh retry,
 * and normalized WBS-3.3a `ApiError` responses.
 */
export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const skipAuth = options.skipAuth ?? false;
  const tokenUsed = skipAuth ? null : currentAccessToken;
  const startedEpoch = sessionEpoch;

  let response = await executeFetch(path, options, tokenUsed);
  let payload = await parseResponsePayload(response);

  if (response.status === 401 && !skipAuth && tokenUsed && sessionEpoch === startedEpoch) {
    const errorCode = extractErrorCode(payload);

    if (shouldAttemptRefresh(errorCode)) {
      if (!currentAccessToken) {
        throw toApiError(response, payload);
      }

      let nextToken: string | null = null;
      if (currentAccessToken !== tokenUsed) {
        nextToken = currentAccessToken;
      } else {
        let outcome: RefreshOutcome;
        try {
          outcome = await runSingleFlightRefreshDetailed();
        } catch (refreshError) {
          if (sessionEpoch !== startedEpoch) {
            throw toApiError(response, payload);
          }
          if (!isTransientServiceError(refreshError)) {
            currentAccessToken = null;
            notifyAuthFailureOnce(startedEpoch, tokenUsed);
          }
          throw refreshError;
        }

        if (outcome.status === 'superseded' || sessionEpoch !== startedEpoch) {
          throw toApiError(response, payload);
        }

        if (outcome.status === 'failed' || !outcome.token) {
          notifyAuthFailureOnce(startedEpoch, tokenUsed);
          throw toApiError(response, payload);
        }

        nextToken = outcome.token;
      }

      response = await executeFetch(path, options, nextToken);
      payload = await parseResponsePayload(response);

      if (
        response.status === 401 &&
        sessionEpoch === startedEpoch &&
        currentAccessToken === nextToken
      ) {
        currentAccessToken = null;
        notifyAuthFailureOnce(startedEpoch, nextToken);
      }
    } else if (currentAccessToken === tokenUsed) {
      currentAccessToken = null;
      notifyAuthFailureOnce(startedEpoch, tokenUsed);
    }
  }

  if (!response.ok) {
    throw toApiError(response, payload);
  }

  return payload as T;
}
