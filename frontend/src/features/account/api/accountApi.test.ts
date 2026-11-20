import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  setAccessToken,
  setAuthFailureHandler,
  setTokenRefreshHandler,
} from '@shared/api/client';
import { isAbortError } from '@shared/api/upload';
import {
  deleteAccount,
  getMe,
  getProfile,
  getProfileByUsername,
  getTags,
  login,
  mapUserResponseToAuthUser,
  refresh,
  removeAvatar,
  sanitizeAvatarUrl,
  updateMe,
  uploadAvatar,
} from './accountApi';
import { parseAccountApiError } from './accountErrors';

interface SentXhr {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

class FakeXhr {
  static sent: SentXhr[] = [];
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

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  getAllResponseHeaders() {
    return 'content-type: application/json';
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('accountApi & accountErrors (WBS-4.4c)', () => {
  beforeEach(() => {
    FakeXhr.sent = [];
    FakeXhr.script = [];
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    setAccessToken('jwt-account-test');
  });

  afterEach(() => {
    setAccessToken(null);
    setTokenRefreshHandler(null);
    setAuthFailureHandler(null);
  });

  it('calls getProfile and getProfileByUsername with URL encoding and Bearer token', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      return Promise.resolve(jsonResponse({ id: 'u1', username: 'mira', url }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await getProfile('user/../../admin');
    await getProfileByUsername('mira chen');

    const [url1, init1] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const [url2] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url1).toMatch(/\/api\/v1\/users\/user%2F\.\.%2F\.\.%2Fadmin$/);
    expect((init1.headers as Headers).get('Authorization')).toBe('Bearer jwt-account-test');
    expect(url2).toMatch(/\/api\/v1\/users\/by-username\/mira%20chen$/);
  });

  it('calls PATCH /users/me with updateMe and DELETE /users/me/avatar with removeAvatar', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ id: 'u1' })));
    vi.stubGlobal('fetch', fetchMock);

    await updateMe({
      display_name: 'Ali Mert',
      bio: null,
      interest_tag_ids: ['t1', 't2'],
    });
    await removeAvatar();

    const [patchUrl, patchInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(patchUrl).toMatch(/\/api\/v1\/users\/me$/);
    expect(patchInit.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit.body))).toEqual({
      display_name: 'Ali Mert',
      bio: null,
      interest_tag_ids: ['t1', 't2'],
    });

    const [deleteUrl, deleteInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(deleteUrl).toMatch(/\/api\/v1\/users\/me\/avatar$/);
    expect(deleteInit.method).toBe('DELETE');
  });

  it('uploads avatar via PUT /users/me/avatar with progress, cancellation, and 401 refresh retry', async () => {
    setTokenRefreshHandler(async () => 'refreshed-avatar-jwt');
    const file = new File(['pngdata'], 'me.png', { type: 'image/png' });
    const progressValues: number[] = [];

    FakeXhr.script.push((xhr) => {
      xhr.progress(30, 100);
      xhr.respond(401, { detail: 'Expired.', code: 'token_expired' });
    });
    FakeXhr.script.push((xhr) => {
      xhr.progress(100, 100);
      xhr.respond(201, { avatar_url: 'https://cdn.example.com/a.webp' });
    });

    const response = await uploadAvatar(file, {
      onProgress: (progress) => progressValues.push(progress.percent),
    });

    expect(response).toEqual({ avatar_url: 'https://cdn.example.com/a.webp' });
    expect(progressValues).toEqual([30, 0, 100]);
    expect(FakeXhr.sent[0]?.method).toBe('PUT');
    expect(FakeXhr.sent[0]?.url).toMatch(/\/api\/v1\/users\/me\/avatar$/);
    expect(FakeXhr.sent[0]?.headers.Authorization).toBe('Bearer jwt-account-test');
    expect(FakeXhr.sent[1]?.headers.Authorization).toBe('Bearer refreshed-avatar-jwt');
    expect((FakeXhr.sent[0]?.body as FormData).get('file')).toBeInstanceOf(File);

    const controller = new AbortController();
    FakeXhr.script.push(() => controller.abort());
    const aborted = await uploadAvatar(file, { signal: controller.signal }).catch(
      (error: unknown) => error,
    );
    expect(isAbortError(aborted)).toBe(true);
  });

  it('sends POST /users/me/deletion with password & credentials include, and fetches GET /tags items', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(null, 204))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: '1', name: 'llm', slug: 'llm' }] }))
      .mockResolvedValueOnce(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);

    await deleteAccount('MySecretPass! ');
    const [delUrl, delInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(delUrl).toMatch(/\/api\/v1\/users\/me\/deletion$/);
    expect(delInit.method).toBe('POST');
    expect(delInit.credentials).toBe('include');
    // Password must not be trimmed or altered.
    expect(JSON.parse(String(delInit.body))).toEqual({ password: 'MySecretPass! ' });

    const tags = await getTags();
    expect(tags).toEqual([{ id: '1', name: 'llm', slug: 'llm' }]);

    const fallbackTags = await getTags();
    expect(fallbackTags).toEqual([]);
  });

  it('normalizes nested backend field errors such as interest_tag_ids.0 and body.display_name', () => {
    const err = new ApiError(422, 'validation_error', 'Request validation failed.', {
      fieldErrors: {
        'body.display_name': 'Display name required.',
        'interest_tag_ids.0': 'Input should be a valid UUID.',
      },
    });
    const parsed = parseAccountApiError(err);
    expect(parsed.fieldErrors.display_name).toBe('Display name required.');
    expect(parsed.fieldErrors.interest_tag_ids).toBe('Input should be a valid UUID.');
  });

  it('sanitizes avatar_url across mapUserResponseToAuthUser and profile API calls, allowing only http, https, and single-slash paths', async () => {
    for (const unsafeUrl of [
      'javascript:alert(1)',
      'java\nscript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:image/svg+xml,%3Csvg/%3E',
      'blob:https://example.com/abc',
      '//evil.example/avatar.webp',
      '/\\evil.example/avatar.webp',
    ]) {
      expect(sanitizeAvatarUrl(unsafeUrl)).toBeNull();
      expect(
        mapUserResponseToAuthUser({
          id: 'u1',
          username: 'alperen',
          email: 'alperen@example.com',
          display_name: 'Alperen',
          role: 'member',
          avatar_url: unsafeUrl,
        }).avatarUrl,
      ).toBeNull();
    }

    expect(sanitizeAvatarUrl(' https://cdn.example.com/a.webp ')).toBe(
      'https://cdn.example.com/a.webp',
    );
    expect(sanitizeAvatarUrl('http://localhost:9000/a.webp')).toBe('http://localhost:9000/a.webp');
    expect(sanitizeAvatarUrl('/media/avatars/a.webp')).toBe('/media/avatars/a.webp');

    const fetchMock = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          id: 'u1',
          username: 'mira',
          display_name: 'Mira',
          bio: null,
          avatar_url: 'javascript:alert(1)',
          interest_tags: [],
          follower_count: 0,
          following_count: 0,
          followed_by_me: false,
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    expect((await getProfile('u1')).avatar_url).toBeNull();
    expect((await getProfileByUsername('mira')).avatar_url).toBeNull();
    expect((await updateMe({ display_name: 'Mira' })).avatar_url).toBeNull();

    const unsafeUserFetch = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          access_token: 't',
          token_type: 'bearer',
          expires_in: 900,
          user: {
            id: 'u1',
            username: 'mira',
            email: 'mira@example.com',
            display_name: 'Mira',
            role: 'member',
            avatar_url: 'javascript:alert(1)',
          },
          id: 'u1',
          username: 'mira',
          email: 'mira@example.com',
          display_name: 'Mira',
          role: 'member',
          avatar_url: 'javascript:alert(1)',
        }),
      ),
    );
    vi.stubGlobal('fetch', unsafeUserFetch);

    expect((await getMe()).avatar_url).toBeNull();
    expect(
      (await login({ identifier: 'mira', password: 'Secret123!' })).user.avatar_url,
    ).toBeNull();
    expect((await refresh()).user.avatar_url).toBeNull();

    FakeXhr.script.push((xhr) => {
      xhr.respond(200, { avatar_url: 'javascript:alert(1)' });
    });
    const file = new File(['pngdata'], 'me.png', { type: 'image/png' });
    expect(await uploadAvatar(file)).toEqual({ avatar_url: '' });
  });
});
