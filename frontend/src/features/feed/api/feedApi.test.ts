import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createComment,
  deleteComment,
  getFeed,
  likePost,
  listComments,
  listReplies,
  unlikePost,
  updateComment,
} from './feedApi';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('feedApi (WBS-5.5b)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('calls GET /feed with optional cursor string or PageParams', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ items: [], next_cursor: null })),
    );

    await getFeed();
    await getFeed('cur_1');
    await getFeed({ cursor: 'cur_2', limit: 10 });

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toMatch(/\/api\/v1\/feed$/);
    expect(urls[1]).toMatch(/\/api\/v1\/feed\?cursor=cur_1$/);
    expect(urls[2]).toMatch(/\/api\/v1\/feed\?limit=10&cursor=cur_2$/);
  });

  it('calls PUT and DELETE /posts/{post_id}/likes/me and returns LikeResponse', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ post_id: 'p1', liked_by_me: true, like_count: 4 }, 201))
      .mockResolvedValueOnce(
        jsonResponse({ post_id: 'p1', liked_by_me: false, like_count: 3 }, 200),
      );

    const liked = await likePost('p1');
    const unliked = await unlikePost('p1');

    expect(liked).toEqual({ post_id: 'p1', liked_by_me: true, like_count: 4 });
    expect(unliked).toEqual({ post_id: 'p1', liked_by_me: false, like_count: 3 });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/v1\/posts\/p1\/likes\/me$/);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(String(fetchMock.mock.calls[1]?.[0])).toMatch(/\/api\/v1\/posts\/p1\/likes\/me$/);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('DELETE');
  });

  it('calls GET /posts/{post_id}/comments and GET /comments/{comment_id}/replies with cursors', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ items: [], next_cursor: null })),
    );

    await listComments('p1');
    await listComments('p1', 'c_next');
    await listReplies('cm1', 'r_next');

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toMatch(/\/api\/v1\/posts\/p1\/comments$/);
    expect(urls[1]).toMatch(/\/api\/v1\/posts\/p1\/comments\?cursor=c_next$/);
    expect(urls[2]).toMatch(/\/api\/v1\/comments\/cm1\/replies\?cursor=r_next$/);
  });

  it('creates, updates and deletes comments with exact OpenAPI payloads', async () => {
    const sample = {
      id: 'cm1',
      parent_id: null,
      author: null,
      body: 'Hello',
      created_at: '2026-11-20T10:00:00Z',
      edited_at: null,
      deleted_at: null,
      reply_count: 0,
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sample, 201))
      .mockResolvedValueOnce(jsonResponse({ ...sample, id: 'cm2', parent_id: 'cm1' }, 201))
      .mockResolvedValueOnce(jsonResponse({ ...sample, body: 'Edited' }, 200))
      .mockResolvedValueOnce(jsonResponse(null, 204));

    await createComment('p1', { body: 'Hello' });
    await createComment('p1', { body: 'Reply', parent_id: 'cm1' });
    await updateComment('cm1', { body: 'Edited' });
    await deleteComment('cm1');

    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ body: 'Hello' });

    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      body: 'Reply',
      parent_id: 'cm1',
    });

    expect(String(fetchMock.mock.calls[2]?.[0])).toMatch(/\/api\/v1\/comments\/cm1$/);
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ body: 'Edited' });

    expect(String(fetchMock.mock.calls[3]?.[0])).toMatch(/\/api\/v1\/comments\/cm1$/);
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
  });
});
