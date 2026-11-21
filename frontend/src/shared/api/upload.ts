import {
  ApiError,
  apiErrorFromResponse,
  beginAuthAttempt,
  buildApiUrl,
  parseApiPayload,
  recoverAccessTokenAfter401,
  reportRetried401,
} from './client';

export interface UploadProgress {
  loaded: number;
  total: number;
  /** 0–100, rounded down. */
  percent: number;
}

export interface UploadOptions {
  method?: 'POST' | 'PUT';
  /** Multipart field name the backend reads (`file` for /media and /users/me/avatar). */
  fieldName?: string;
  onProgress?: (progress: UploadProgress) => void;
  /** Aborting rejects with a `DOMException` named `AbortError`, like `fetch`. */
  signal?: AbortSignal;
  baseUrl?: string;
}

interface RawUploadResult {
  status: number;
  statusText: string;
  body: string;
  headers: Headers;
}

function abortError(): DOMException {
  return new DOMException('The upload was cancelled.', 'AbortError');
}

function parseHeaders(raw: string): Headers {
  const headers = new Headers();
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const separator = line.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    try {
      headers.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
    } catch {
      // Ignore header names the Headers API refuses; none of them matter to the client.
    }
  }
  return headers;
}

function sendOnce(
  url: string,
  file: Blob,
  token: string | null,
  options: UploadOptions,
): Promise<RawUploadResult> {
  return new Promise((resolve, reject) => {
    const { signal, onProgress, method = 'POST', fieldName = 'file' } = options;
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    // Like `apiFetch`: authenticated by the Bearer header, no cookies on cross-origin uploads.
    xhr.withCredentials = false;
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    const handleAbort = () => xhr.abort();
    signal?.addEventListener('abort', handleAbort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', handleAbort);

    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable) {
        return;
      }
      const total = event.total || file.size;
      onProgress({
        loaded: event.loaded,
        total,
        percent: total > 0 ? Math.min(100, Math.floor((event.loaded / total) * 100)) : 0,
      });
    };

    xhr.onload = () => {
      cleanup();
      resolve({
        status: xhr.status,
        statusText: xhr.statusText,
        body: typeof xhr.responseText === 'string' ? xhr.responseText : '',
        headers: parseHeaders(xhr.getAllResponseHeaders()),
      });
    };
    xhr.onerror = () => {
      cleanup();
      reject(
        new ApiError(0, 'NETWORK_ERROR', `Backend service unreachable (${url}).`, {
          rawBody: null,
        }),
      );
    };
    xhr.onabort = () => {
      cleanup();
      reject(abortError());
    };

    const form = new FormData();
    form.append(fieldName, file);
    xhr.send(form);
  });
}

function toResponse(result: RawUploadResult): Response {
  // A 204 Response cannot carry a body, and the Response constructor rejects bodies for it.
  const body = result.status === 204 || result.body === '' ? null : result.body;
  return new Response(body, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
}

/**
 * Upload one file as multipart form data with progress and cancellation.
 * `fetch` cannot report upload progress, so this uses XMLHttpRequest while keeping the
 * `apiFetch` contract: in-memory Bearer token, one refresh-and-retry on 401, and `ApiError`
 * for non-2xx responses. Used by post media (WBS-5.5) and the avatar upload (WBS-4.4c).
 */
export async function uploadFile<T = unknown>(
  path: string,
  file: Blob,
  options: UploadOptions = {},
): Promise<T> {
  const url = buildApiUrl(path, options.baseUrl);
  // Captured before the first send: a 401 for a request started under an earlier session must
  // not be retried with the token of whoever signed in since.
  const attempt = beginAuthAttempt();

  let result = await sendOnce(url, file, attempt.token, options);
  let response = toResponse(result);
  let payload = await parseApiPayload(response);

  if (result.status === 401 && attempt.token) {
    const nextToken = await recoverAccessTokenAfter401(attempt, payload);
    if (nextToken) {
      options.onProgress?.({ loaded: 0, total: file.size, percent: 0 });
      result = await sendOnce(url, file, nextToken, options);
      response = toResponse(result);
      payload = await parseApiPayload(response);
      if (result.status === 401) {
        reportRetried401(attempt, nextToken);
      }
    }
  }

  if (!response.ok) {
    throw apiErrorFromResponse(response, payload);
  }
  return payload as T;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException || error instanceof Error) &&
    (error as { name?: string }).name === 'AbortError'
  );
}
