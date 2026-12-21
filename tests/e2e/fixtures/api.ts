/**
 * API helpers and Playwright fixtures for the AI Connect E2E suite (WBS-12.2b).
 *
 * Preconditions are prepared over the backend REST API (fast, no browser), while
 * the journeys themselves exercise the real UI. Every generated account uses a
 * unique name per run so the suite is safe to re-run against the same database.
 */
import { test as base, expect, request, type APIRequestContext } from '@playwright/test';

/** Backend origin; the REST API is mounted under /api/v1. */
export const API_URL = process.env.E2E_API_URL ?? 'http://localhost:8000';
export const API = `${API_URL}/api/v1`;

/**
 * Demo accounts seeded by backend/scripts/seed_demo.py (WBS-13.1a). The member
 * username is the lowercased handle; every demo member shares DEMO_SEED_PASSWORD,
 * which `make e2e` sets and exposes to the suite as E2E_DEMO_PASSWORD.
 */
export const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD ?? 'e2e-demo-pass';
export const DEMO_MEMBERS = ['prism', 'orbit', 'drift', 'lichen', 'ember'] as const;

/**
 * The administrator account seeded by backend/scripts/seed.py. `make e2e` seeds
 * it as e2e_admin / e2e-admin-pass and exposes both to the suite as
 * E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD. Used by J5 to approve a community
 * request from the admin review queue (FR-33, admin-only).
 */
export const ADMIN_USERNAME = process.env.E2E_ADMIN_USERNAME ?? 'e2e_admin';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-admin-pass';

export interface Credentials {
  username: string;
  email: string;
  password: string;
}

/** A short, collision-resistant token unique to this process and call. */
let counter = 0;
export function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Fresh, valid credentials. Username stays within the 30-char account limit. */
export function newCredentials(prefix = 'e2e'): Credentials {
  const username = `${prefix}_${uniqueSuffix()}`.slice(0, 30);
  return { username, email: `${username}@example.com`, password: 'E2e-Passw0rd!' };
}

async function body(res: Awaited<ReturnType<APIRequestContext['post']>>): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '<no body>';
  }
}

/** Register an account over the API (FR-01). Throws on any non-201 response. */
export async function register(ctx: APIRequestContext, creds: Credentials): Promise<void> {
  const res = await ctx.post(`${API}/auth/register`, {
    data: { username: creds.username, email: creds.email, password: creds.password },
  });
  if (res.status() !== 201) {
    throw new Error(`register ${creds.username} failed: ${res.status()} ${await body(res)}`);
  }
}

/**
 * Log in over the API (FR-02) and return a bearer access token. Login also sets
 * an HttpOnly refresh cookie on `ctx`, so the same context can call authenticated
 * endpoints with the returned token.
 */
export async function login(ctx: APIRequestContext, identifier: string, password: string): Promise<string> {
  const res = await ctx.post(`${API}/auth/login`, { data: { identifier, password } });
  if (res.status() !== 200) {
    throw new Error(`login ${identifier} failed: ${res.status()} ${await body(res)}`);
  }
  const json = (await res.json()) as { access_token?: string; accessToken?: string };
  const token = json.access_token ?? json.accessToken;
  if (!token) throw new Error(`login ${identifier} returned no access token`);
  return token;
}

/** Register + log in a brand-new account; returns its credentials and a token. */
export async function createAccount(
  ctx: APIRequestContext,
  prefix = 'e2e',
): Promise<Credentials & { token: string }> {
  const creds = newCredentials(prefix);
  await register(ctx, creds);
  const token = await login(ctx, creds.username, creds.password);
  return { ...creds, token };
}

export interface ApiTag {
  id: string;
  name: string;
  slug: string;
}

export interface ApiTopic {
  id: string;
  name: string;
  slug: string;
}

export interface ApiUser {
  id: string;
  username: string;
  display_name: string;
}

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export async function getMe(ctx: APIRequestContext, token: string): Promise<ApiUser> {
  const res = await ctx.get(`${API}/users/me`, { headers: authHeaders(token) });
  if (res.status() !== 200) {
    throw new Error(`getMe failed: ${res.status()} ${await body(res)}`);
  }
  return (await res.json()) as ApiUser;
}

export async function listTags(ctx: APIRequestContext, token: string): Promise<ApiTag[]> {
  const res = await ctx.get(`${API}/tags`, { headers: authHeaders(token) });
  if (res.status() !== 200) {
    throw new Error(`listTags failed: ${res.status()} ${await body(res)}`);
  }
  const json = (await res.json()) as { items?: ApiTag[] };
  return json.items ?? [];
}

export async function listTopics(ctx: APIRequestContext, token: string): Promise<ApiTopic[]> {
  const res = await ctx.get(`${API}/topics`, { headers: authHeaders(token) });
  if (res.status() !== 200) {
    throw new Error(`listTopics failed: ${res.status()} ${await body(res)}`);
  }
  const json = (await res.json()) as { items?: ApiTopic[] };
  return json.items ?? [];
}

export async function createArticle(
  ctx: APIRequestContext,
  token: string,
  payload: { title: string; body_md: string; topic_id: string; tag_ids: string[] },
): Promise<{ id: string; title: string }> {
  const res = await ctx.post(`${API}/articles`, {
    headers: authHeaders(token),
    data: payload,
  });
  if (res.status() !== 201) {
    throw new Error(`createArticle failed: ${res.status()} ${await body(res)}`);
  }
  return (await res.json()) as { id: string; title: string };
}

export async function createPost(
  ctx: APIRequestContext,
  token: string,
  text: string,
): Promise<{ id: string; body: string }> {
  const res = await ctx.post(`${API}/posts`, {
    headers: authHeaders(token),
    data: { body: text },
  });
  if (res.status() !== 201) {
    throw new Error(`createPost failed: ${res.status()} ${await body(res)}`);
  }
  return (await res.json()) as { id: string; body: string };
}

export async function createComment(
  ctx: APIRequestContext,
  token: string,
  postId: string,
  text: string,
): Promise<{ id: string; body: string }> {
  const res = await ctx.post(`${API}/posts/${encodeURIComponent(postId)}/comments`, {
    headers: authHeaders(token),
    data: { body: text },
  });
  if (res.status() !== 201) {
    throw new Error(`createComment failed: ${res.status()} ${await body(res)}`);
  }
  return (await res.json()) as { id: string; body: string };
}

export async function followUser(
  ctx: APIRequestContext,
  token: string,
  userId: string,
): Promise<void> {
  const res = await ctx.put(`${API}/users/${encodeURIComponent(userId)}/followers/me`, {
    headers: authHeaders(token),
  });
  if (!res.ok()) {
    throw new Error(`followUser ${userId} failed: ${res.status()} ${await body(res)}`);
  }
}

export async function listUserPosts(
  ctx: APIRequestContext,
  token: string,
  userId: string,
): Promise<{ items: Array<{ id: string; body: string | null }> }> {
  const res = await ctx.get(`${API}/users/${encodeURIComponent(userId)}/posts`, {
    headers: authHeaders(token),
  });
  if (res.status() !== 200) {
    throw new Error(`listUserPosts failed: ${res.status()} ${await body(res)}`);
  }
  return (await res.json()) as { items: Array<{ id: string; body: string | null }> };
}

export async function getPublicProfileStatus(
  ctx: APIRequestContext,
  username: string,
  token?: string,
): Promise<number> {
  const res = await ctx.get(`${API}/users/by-username/${encodeURIComponent(username)}`, {
    headers: token ? authHeaders(token) : undefined,
  });
  return res.status();
}

export async function waitForSearchHit(
  ctx: APIRequestContext,
  params: {
    token: string;
    q: string;
    type?: string;
    tagId?: string;
    targetId: string;
    timeoutMs?: number;
  },
): Promise<void> {
  const timeoutMs = params.timeoutMs ?? 10_000;
  const deadline = Date.now() + timeoutMs;
  const search = new URLSearchParams({ q: params.q });
  if (params.type) search.set('type', params.type);
  if (params.tagId) search.set('tag_id', params.tagId);

  while (Date.now() < deadline) {
    const res = await ctx.get(`${API}/search?${search.toString()}`, {
      headers: authHeaders(params.token),
    });
    if (res.status() === 200) {
      const json = (await res.json()) as { items?: Array<{ id: string }> };
      if (json.items?.some((item) => item.id === params.targetId)) {
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for search hit ${params.targetId}`);
}

/**
 * Register a fresh member over the API and return its credentials. UI journeys
 * use this to prepare accounts, then sign them in through the browser.
 */
export async function registerMember(ctx: APIRequestContext, prefix = 'e2e'): Promise<Credentials> {
  const creds = newCredentials(prefix);
  await register(ctx, creds);
  return creds;
}

/**
 * A disposable API context bound to the backend. Create preconditions with this
 * before driving the browser.
 */
export const test = base.extend<{ api: APIRequestContext }>({
  api: async ({}, use) => {
    const ctx = await request.newContext({ baseURL: API_URL });
    await use(ctx);
    await ctx.dispose();
  },
});

export { expect };
