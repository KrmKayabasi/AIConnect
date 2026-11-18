import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiFetch,
  getAccessToken,
  setAccessToken,
  setAuthFailureHandler,
  setTokenRefreshHandler,
} from './client';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

describe('shared apiFetch client (WBS-3.3a & token lifecycle)', () => {
  it('injects Authorization header from in-memory token unless skipAuth is set', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: true })));
    vi.stubGlobal('fetch', fetchMock);

    setAccessToken('jwt-memory-1');

    await apiFetch<{ ok: boolean }>('/users/me', {
      credentials: 'include',
    });

    const firstCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstCall[0]).toMatch(/\/api\/v1\/users\/me$/);
    expect(firstCall[1].credentials).toBe('include');
    const firstHeaders = firstCall[1].headers as Headers;
    expect(firstHeaders.get('Authorization')).toBe('Bearer jwt-memory-1');
    expect(firstHeaders.get('Accept')).toBe('application/json');

    await apiFetch<{ ok: boolean }>('/auth/login', {
      method: 'POST',
      body: { identifier: 'alperen', password: 'Password123!' },
      skipAuth: true,
      credentials: 'include',
    });

    const secondCall = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    const secondHeaders = secondCall[1].headers as Headers;
    expect(secondHeaders.get('Authorization')).toBeNull();
    expect(secondHeaders.get('Content-Type')).toBe('application/json');
  });

  it('normalizes WBS-3.3a validation errors, request_id, and Retry-After headers into ApiError', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            detail: 'Validation failed.',
            code: 'validation_error',
            errors: [
              { field: 'body.username', message: 'Username must be alphanumeric.' },
              { field: 'email', message: 'Enter a valid e-mail address.' },
            ],
            request_id: 'req-val-422',
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            detail: 'Too many requests.',
            code: 'rate_limited',
            errors: null,
          },
          429,
          {
            'Retry-After': '900',
            'X-Request-ID': 'req-hdr-429',
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    let caughtValidation: unknown;
    try {
      await apiFetch('/auth/register', { method: 'POST', skipAuth: true });
    } catch (error) {
      caughtValidation = error;
    }

    expect(caughtValidation).toBeInstanceOf(ApiError);
    const valErr = caughtValidation as ApiError;
    expect(valErr.status).toBe(422);
    expect(valErr.code).toBe('validation_error');
    expect(valErr.detail).toBe('Validation failed.');
    expect(valErr.requestId).toBe('req-val-422');
    expect(valErr.fieldErrors).toEqual({
      'body.username': 'Username must be alphanumeric.',
      username: 'Username must be alphanumeric.',
      email: 'Enter a valid e-mail address.',
    });

    let caughtRateLimit: unknown;
    try {
      await apiFetch('/auth/login', { method: 'POST', skipAuth: true });
    } catch (error) {
      caughtRateLimit = error;
    }

    expect(caughtRateLimit).toBeInstanceOf(ApiError);
    const rateErr = caughtRateLimit as ApiError;
    expect(rateErr.status).toBe(429);
    expect(rateErr.code).toBe('rate_limited');
    expect(rateErr.retryAfterSeconds).toBe(900);
    expect(rateErr.requestId).toBe('req-hdr-429');
  });

  it('shares one single-flight refresh across parallel 401 token_expired requests and retries them', async () => {
    let resolveRefresh: ((value: string | null) => void) | undefined;
    const refreshSpy = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    setAccessToken('expired-access-token');
    setTokenRefreshHandler(refreshSpy);

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const auth = (init?.headers as Headers | undefined)?.get('Authorization');

      if (auth === 'Bearer expired-access-token') {
        return Promise.resolve(
          jsonResponse(
            {
              detail: 'Access token has expired.',
              code: 'token_expired',
              errors: null,
              request_id: 'req-exp',
            },
            401,
          ),
        );
      }

      if (auth === 'Bearer rotated-access-token') {
        return Promise.resolve(jsonResponse({ path: url, ok: true }, 200));
      }

      return Promise.resolve(jsonResponse({ detail: 'Unexpected token' }, 500));
    });
    vi.stubGlobal('fetch', fetchMock);

    const pendingRequests = Promise.all([
      apiFetch<{ path: string; ok: boolean }>('/users/me'),
      apiFetch<{ path: string; ok: boolean }>('/posts'),
      apiFetch<{ path: string; ok: boolean }>('/notifications'),
    ]);

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(refreshSpy).toHaveBeenCalledTimes(1);
    });

    resolveRefresh?.('rotated-access-token');

    const results = await pendingRequests;
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBe('rotated-access-token');
    expect(results.map((item) => item.ok)).toEqual([true, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('clears the token and invokes authFailureHandler when single-flight refresh fails', async () => {
    const authFailureSpy = vi.fn();
    const refreshSpy = vi.fn().mockResolvedValue(null);

    setAccessToken('expired-jwt');
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          {
            detail: 'Access token has expired.',
            code: 'token_expired',
            errors: null,
            request_id: 'req-401-exp',
          },
          401,
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      status: 401,
      code: 'token_expired',
    });

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(authFailureSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });

  it('does not attempt refresh on non-refreshable 401 codes such as token_invalid or invalid_credentials', async () => {
    const refreshSpy = vi.fn().mockResolvedValue('should-not-run');
    const authFailureSpy = vi.fn();
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            detail: 'Invalid credentials.',
            code: 'invalid_credentials',
            errors: null,
            request_id: 'req-cred',
          },
          401,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            detail: 'Malformed token.',
            code: 'token_invalid',
            errors: null,
            request_id: 'req-inv',
          },
          401,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    // 1) Public login attempt: does not trigger refresh or authFailureHandler
    await expect(apiFetch('/auth/login', { method: 'POST', skipAuth: true })).rejects.toMatchObject(
      { status: 401, code: 'invalid_credentials' },
    );
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(authFailureSpy).not.toHaveBeenCalled();

    // 2) Authenticated call with invalid token: triggers authFailureHandler directly without refresh
    setAccessToken('tampered-jwt');
    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      status: 401,
      code: 'token_invalid',
    });
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(authFailureSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });

  it('preserves active session and token when an authenticated request returns 403 invalid_credentials', async () => {
    const refreshSpy = vi.fn().mockResolvedValue('should-not-run');
    const authFailureSpy = vi.fn();
    setAccessToken('active-jwt');
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          {
            error: 'Forbidden',
            detail: 'Invalid password.',
            code: 'invalid_credentials',
            request_id: 'req-del-403',
          },
          403,
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiFetch('/users/me/deletion', {
        method: 'POST',
        body: { password: 'WrongPassword123!' },
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'invalid_credentials',
      detail: 'Invalid password.',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((call[1].headers as Headers).get('Authorization')).toBe('Bearer active-jwt');
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(authFailureSpy).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('active-jwt');
  });

  it('preserves active token and avoids sign-out when refresh fails transiently with 503', async () => {
    const authFailureSpy = vi.fn();
    setAccessToken('current-jwt');
    setAuthFailureHandler(authFailureSpy);
    setTokenRefreshHandler(() =>
      Promise.reject(new ApiError(503, 'service_unavailable', 'Redis unavailable')),
    );

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          {
            detail: 'Access token has expired.',
            code: 'token_expired',
            errors: null,
            request_id: 'req-exp-503',
          },
          401,
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      status: 503,
      code: 'service_unavailable',
    });

    expect(authFailureSpy).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('current-jwt');
  });

  it('invokes refresh and authFailureHandler once across parallel and staggered 401 token_expired failures', async () => {
    const authFailureSpy = vi.fn();
    const refreshSpy = vi.fn().mockResolvedValue(null);

    setAccessToken('expired-jwt');
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse(
          {
            detail: 'Access token has expired.',
            code: 'token_expired',
            errors: null,
            request_id: 'req-staggered-401',
          },
          401,
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    // 1) Two parallel 401 requests share one refresh and notify authFailureHandler once.
    const parallelResults = await Promise.allSettled([apiFetch('/posts'), apiFetch('/issues')]);
    expect(parallelResults.every((r) => r.status === 'rejected')).toBe(true);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(authFailureSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();

    // 2) Staggered request that started with the same expired token before refresh finished:
    //    must NOT fire another /auth/refresh or a duplicate authFailureHandler call.
    setAccessToken('expired-jwt-2');
    let resolveSlowFetch: ((value: Response) => void) | undefined;
    const slowFetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/slow')) {
        return new Promise<Response>((resolve) => {
          resolveSlowFetch = resolve;
        });
      }
      return Promise.resolve(
        jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
      );
    });
    vi.stubGlobal('fetch', slowFetchMock);

    const slowPromise = apiFetch('/slow');
    await expect(apiFetch('/fast')).rejects.toMatchObject({ status: 401, code: 'token_expired' });
    expect(refreshSpy).toHaveBeenCalledTimes(2);
    expect(authFailureSpy).toHaveBeenCalledTimes(2);

    resolveSlowFetch?.(
      jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
    );
    await expect(slowPromise).rejects.toMatchObject({ status: 401, code: 'token_expired' });
    expect(refreshSpy).toHaveBeenCalledTimes(2);
    expect(authFailureSpy).toHaveBeenCalledTimes(2);
  });

  it('ignores delayed 401 responses (token_invalid or token_expired) from a superseded session', async () => {
    const authFailureSpy = vi.fn();
    const refreshSpy = vi.fn().mockResolvedValue('should-not-refresh');
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    let resolveOldInvalid: ((value: Response) => void) | undefined;
    let resolveOldExpired: ((value: Response) => void) | undefined;

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/old-invalid')) {
        return new Promise<Response>((resolve) => {
          resolveOldInvalid = resolve;
        });
      }
      if (url.endsWith('/old-expired')) {
        return new Promise<Response>((resolve) => {
          resolveOldExpired = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ ok: true }, 200));
    });
    vi.stubGlobal('fetch', fetchMock);

    setAccessToken('session-1-jwt');
    const oldInvalidReq = apiFetch('/old-invalid');
    const oldExpiredReq = apiFetch('/old-expired');

    // User logs out and signs into a brand new session before old requests settle.
    setAccessToken('session-2-jwt');

    resolveOldInvalid?.(jsonResponse({ detail: 'Session revoked.', code: 'token_invalid' }, 401));
    resolveOldExpired?.(
      jsonResponse({ detail: 'Access token expired.', code: 'token_expired' }, 401),
    );

    await expect(oldInvalidReq).rejects.toMatchObject({ status: 401, code: 'token_invalid' });
    await expect(oldExpiredReq).rejects.toMatchObject({ status: 401, code: 'token_expired' });
    expect(getAccessToken()).toBe('session-2-jwt');
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(authFailureSpy).not.toHaveBeenCalled();
  });

  it('does not refresh or trigger authFailureHandler when an unauthenticated request receives a non-JSON 401', async () => {
    const authFailureSpy = vi.fn();
    const refreshSpy = vi.fn().mockResolvedValue('should-not-run');
    setAccessToken(null);
    setTokenRefreshHandler(refreshSpy);
    setAuthFailureHandler(authFailureSpy);

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response('Unauthorized', {
          status: 401,
          headers: { 'Content-Type': 'text/plain' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/protected-resource')).rejects.toMatchObject({
      status: 401,
      code: 'HTTP_401',
    });

    expect(refreshSpy).not.toHaveBeenCalled();
    expect(authFailureSpy).not.toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
  });

  it('parses HTTP-date Retry-After headers and rejects past or invalid values', async () => {
    const futureDate = new Date(Date.now() + 120_000).toUTCString();
    const pastDate = new Date(Date.now() - 60_000).toUTCString();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ detail: 'Rate limited.', code: 'rate_limited' }, 429, {
          'Retry-After': futureDate,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ detail: 'Rate limited.', code: 'rate_limited' }, 429, {
          'Retry-After': pastDate,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ detail: 'Rate limited.', code: 'rate_limited' }, 429, {
          'Retry-After': 'not-a-date',
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    let err1: unknown;
    try {
      await apiFetch('/auth/login', { method: 'POST', skipAuth: true });
    } catch (error) {
      err1 = error;
    }
    expect(err1).toBeInstanceOf(ApiError);
    expect((err1 as ApiError).retryAfterSeconds).toBeGreaterThanOrEqual(115);
    expect((err1 as ApiError).retryAfterSeconds).toBeLessThanOrEqual(125);

    await expect(apiFetch('/auth/login', { method: 'POST', skipAuth: true })).rejects.toMatchObject(
      {
        status: 429,
        retryAfterSeconds: 0,
      },
    );
    await expect(apiFetch('/auth/login', { method: 'POST', skipAuth: true })).rejects.toMatchObject(
      {
        status: 429,
        retryAfterSeconds: undefined,
      },
    );
  });

  it('rethrows AbortError directly and wraps network failures as NETWORK_ERROR', async () => {
    const abortErr = new DOMException('The operation was aborted.', 'AbortError');
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(abortErr)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/feed', { skipAuth: true })).rejects.toBe(abortErr);
    await expect(apiFetch('/feed', { skipAuth: true })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});
