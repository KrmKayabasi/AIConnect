import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setAccessToken, setAuthFailureHandler, setTokenRefreshHandler } from '@shared/api/client';

function createDefaultTestFetch(): typeof fetch {
  return vi.fn((input: RequestInfo | URL) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.endsWith('/health') || url.endsWith('/health/ready')) {
      return Promise.resolve(
        new Response(JSON.stringify({ status: 'ok', service: 'aiconnect-api' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }

    return Promise.resolve(
      new Response(
        JSON.stringify({
          detail: 'Invalid or expired refresh token.',
          code: 'token_invalid',
          errors: null,
          request_id: 'test-req-default',
        }),
        {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  setAccessToken(null);
  setTokenRefreshHandler(null);
  setAuthFailureHandler(null);
  vi.stubGlobal('fetch', createDefaultTestFetch());
});

afterEach(() => {
  cleanup();
  setAccessToken(null);
  setTokenRefreshHandler(null);
  setAuthFailureHandler(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
