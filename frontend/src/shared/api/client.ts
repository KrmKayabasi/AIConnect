import { env } from '@/config/env';
import type { ApiErrorBody } from '@/types/api';

export const API_V1_PREFIX = '/api/v1';
export const API_BASE_URL = `${env.apiUrl}${API_V1_PREFIX}`;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly rawBody: unknown;

  constructor(status: number, code: string, message: string, rawBody: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.rawBody = rawBody;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type TokenRefreshHandler = () => Promise<string | null>;

// Stub until WBS-4.1 wires POST /api/v1/auth/refresh
const defaultTokenRefreshStub: TokenRefreshHandler = async () => null;

let currentAccessToken: string | null = null;
let refreshHandler: TokenRefreshHandler = defaultTokenRefreshStub;

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function setAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export function setTokenRefreshHandler(handler: TokenRefreshHandler | null): void {
  refreshHandler = handler ?? defaultTokenRefreshStub;
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  baseUrl?: string;
  skipAuth?: boolean;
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

function toApiError(status: number, statusText: string, rawBody: unknown): ApiError {
  const fallbackCode = `HTTP_${status}`;
  const fallbackMessage = statusText || `Request failed with status ${status}`;

  if (rawBody && typeof rawBody === 'object') {
    const payload = rawBody as ApiErrorBody;
    const code = payload.code ?? payload.error_code ?? fallbackCode;

    let message = fallbackMessage;
    if (typeof payload.message === 'string' && payload.message.trim()) {
      message = payload.message;
    } else if (typeof payload.detail === 'string' && payload.detail.trim()) {
      message = payload.detail;
    } else if (Array.isArray(payload.detail)) {
      message = 'Validation failed for one or more fields.';
    }

    return new ApiError(status, code, message, rawBody);
  }

  if (typeof rawBody === 'string' && rawBody.trim()) {
    return new ApiError(status, fallbackCode, rawBody, rawBody);
  }

  return new ApiError(status, fallbackCode, fallbackMessage, rawBody);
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
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    const detail =
      error instanceof Error ? error.message : 'Unable to reach the backend service.';
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      `Backend service unreachable (${url}): ${detail}`,
      null,
    );
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const skipAuth = options.skipAuth ?? false;

  let response = await executeFetch(path, options, currentAccessToken);

  if (response.status === 401 && !skipAuth) {
    const refreshedToken = await refreshHandler();
    if (refreshedToken) {
      currentAccessToken = refreshedToken;
      response = await executeFetch(path, options, refreshedToken);
    }
  }

  const payload = await parseResponsePayload(response);

  if (!response.ok) {
    throw toApiError(response.status, response.statusText, payload);
  }

  return payload as T;
}
