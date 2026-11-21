import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  getAccessToken,
  setAccessToken,
  setAuthFailureHandler,
  setTokenRefreshHandler,
} from './client';
import { isAbortError, uploadFile } from './upload';

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Minimal XMLHttpRequest stand-in: each test scripts the response of every send. */
class FakeXhr {
  static sent: Sent[] = [];
  static instances: FakeXhr[] = [];
  static script: Array<(xhr: FakeXhr) => void> = [];

  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  withCredentials = false;
  status = 0;
  statusText = '';
  responseText = '';
  private method = '';
  private url = '';
  private headers: Record<string, string> = {};
  private responseHeaders = 'content-type: application/json';

  constructor() {
    FakeXhr.instances.push(this);
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  getAllResponseHeaders() {
    return this.responseHeaders;
  }

  send(body: unknown) {
    FakeXhr.sent.push({ method: this.method, url: this.url, headers: { ...this.headers }, body });
    const step = FakeXhr.script.shift();
    step?.(this);
  }

  abort() {
    this.onabort?.();
  }

  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent);
  }

  respond(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.();
  }
}

beforeEach(() => {
  FakeXhr.sent = [];
  FakeXhr.instances = [];
  FakeXhr.script = [];
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});

afterEach(() => {
  setAccessToken(null);
  setTokenRefreshHandler(null);
  setAuthFailureHandler(null);
});

const file = new File(['abc'], 'chart.png', { type: 'image/png' });

describe('uploadFile (XHR multipart with progress)', () => {
  it('sends the file as multipart with the bearer token and reports progress', async () => {
    setAccessToken('jwt-1');
    const progress: number[] = [];
    FakeXhr.script.push((xhr) => {
      xhr.progress(1, 4);
      xhr.progress(4, 4);
      xhr.respond(201, { id: 'm1' });
    });

    const result = await uploadFile<{ id: string }>('/media', file, {
      onProgress: (p) => progress.push(p.percent),
    });

    expect(result).toEqual({ id: 'm1' });
    expect(progress).toEqual([25, 100]);
    expect(FakeXhr.sent[0]?.method).toBe('POST');
    expect(FakeXhr.sent[0]?.url).toMatch(/\/api\/v1\/media$/);
    expect(FakeXhr.sent[0]?.headers.Authorization).toBe('Bearer jwt-1');
    expect((FakeXhr.sent[0]?.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('maps an error response to ApiError with field errors', async () => {
    FakeXhr.script.push((xhr) =>
      xhr.respond(422, {
        detail: 'Validation failed.',
        code: 'validation_error',
        errors: [{ field: 'file', message: 'Images can be up to 10 MB.' }],
      }),
    );

    const error = await uploadFile('/media', file).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(422);
    expect((error as ApiError).fieldErrors.file).toBe('Images can be up to 10 MB.');
  });

  it('refreshes the token once on 401 and retries with the new one', async () => {
    setAccessToken('expired-jwt');
    setTokenRefreshHandler(async () => 'fresh-jwt');
    FakeXhr.script.push((xhr) => xhr.respond(401, { detail: 'Expired.', code: 'token_expired' }));
    FakeXhr.script.push((xhr) => xhr.respond(201, { id: 'm2' }));

    const result = await uploadFile<{ id: string }>('/media', file);

    expect(result).toEqual({ id: 'm2' });
    expect(FakeXhr.sent.map((sent) => sent.headers.Authorization)).toEqual([
      'Bearer expired-jwt',
      'Bearer fresh-jwt',
    ]);
  });

  it('signs out when the retry after a refresh is rejected with 401 too', async () => {
    const authFailure = vi.fn();
    setAuthFailureHandler(authFailure);
    setAccessToken('expired-jwt');
    setTokenRefreshHandler(async () => 'fresh-jwt');
    FakeXhr.script.push((xhr) => xhr.respond(401, { detail: 'Expired.', code: 'token_expired' }));
    FakeXhr.script.push((xhr) => xhr.respond(401, { detail: 'Revoked.', code: 'token_expired' }));

    const error = await uploadFile('/media', file).catch((caught: unknown) => caught);

    expect((error as ApiError).status).toBe(401);
    expect(FakeXhr.sent).toHaveLength(2);
    expect(getAccessToken()).toBeNull();
    expect(authFailure).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 401 under a session that started while the upload was in flight', async () => {
    const authFailure = vi.fn();
    const refresh = vi.fn(async () => 'fresh-jwt');
    setAuthFailureHandler(authFailure);
    setTokenRefreshHandler(refresh);
    setAccessToken('old-session-jwt');
    FakeXhr.script.push((xhr) => {
      // Logout and a new login happen before the server answers the first upload.
      setAccessToken(null);
      setAccessToken('new-session-jwt');
      xhr.respond(401, { detail: 'Expired.', code: 'token_expired' });
    });

    const error = await uploadFile('/media', file).catch((caught: unknown) => caught);

    expect((error as ApiError).status).toBe(401);
    expect(FakeXhr.sent).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(authFailure).not.toHaveBeenCalled();
    expect(getAccessToken()).toBe('new-session-jwt');
  });

  it('cancels with an AbortError when the signal aborts', async () => {
    const controller = new AbortController();
    FakeXhr.script.push(() => controller.abort());

    const error = await uploadFile('/media', file, { signal: controller.signal }).catch(
      (caught: unknown) => caught,
    );

    expect(isAbortError(error)).toBe(true);
  });
});
