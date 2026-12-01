import { apiFetch } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type {
  ArticleCreateRequest,
  ArticleResponse,
  ArticleSummary,
  ArticleUpdateRequest,
  ListArticlesParams,
  ListUserArticlesParams,
  TagCreateRequest,
  TagListResponse,
  TagResponse,
  TagUpdateRequest,
  TopicCreateRequest,
  TopicListResponse,
  TopicResponse,
  TopicUpdateRequest,
} from '@/types/article';

function buildArticlesQuery(params?: ListArticlesParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.topic_id) {
    search.set('topic_id', params.topic_id);
  }
  if (params.tag_id) {
    search.set('tag_id', params.tag_id);
  }
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function buildCursorQuery(params?: ListUserArticlesParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** Published articles ordered newest first, with optional topic + tag intersection (FR-27). */
export async function listArticles(
  params?: ListArticlesParams,
  signal?: AbortSignal,
): Promise<CursorPage<ArticleSummary>> {
  return apiFetch<CursorPage<ArticleSummary>>(`/articles${buildArticlesQuery(params)}`, { signal });
}

/** Single article detail with full Markdown body (FR-26). */
export async function getArticle(
  articleId: string,
  signal?: AbortSignal,
): Promise<ArticleResponse> {
  return apiFetch<ArticleResponse>(`/articles/${encodeURIComponent(articleId)}`, { signal });
}

/** Publish a new article (FR-22). */
export async function createArticle(payload: ArticleCreateRequest): Promise<ArticleResponse> {
  return apiFetch<ArticleResponse>('/articles', { method: 'POST', body: payload });
}

/** Edit an existing article (author-only, FR-08, FR-24). */
export async function updateArticle(
  articleId: string,
  payload: ArticleUpdateRequest,
): Promise<ArticleResponse> {
  return apiFetch<ArticleResponse>(`/articles/${encodeURIComponent(articleId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an article (author-only, FR-08, FR-25). */
export async function deleteArticle(articleId: string): Promise<void> {
  return apiFetch<void>(`/articles/${encodeURIComponent(articleId)}`, { method: 'DELETE' });
}

/** Published articles by one user, newest first (FR-05). */
export async function listUserArticles(
  userId: string,
  params?: ListUserArticlesParams,
  signal?: AbortSignal,
): Promise<CursorPage<ArticleSummary>> {
  return apiFetch<CursorPage<ArticleSummary>>(
    `/users/${encodeURIComponent(userId)}/articles${buildCursorQuery(params)}`,
    { signal },
  );
}

/** All topics sorted alphabetically by backend (FR-27, FR-28). */
export async function listTopics(signal?: AbortSignal): Promise<TopicResponse[]> {
  const response = await apiFetch<TopicListResponse>('/topics', { signal });
  return response.items;
}

/** Create a topic (platform admin only, FR-09, FR-28). */
export async function createTopic(payload: TopicCreateRequest): Promise<TopicResponse> {
  return apiFetch<TopicResponse>('/topics', { method: 'POST', body: payload });
}

/** Rename a topic (platform admin only, FR-09, FR-28). */
export async function updateTopic(
  topicId: string,
  payload: TopicUpdateRequest,
): Promise<TopicResponse> {
  return apiFetch<TopicResponse>(`/topics/${encodeURIComponent(topicId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an unused topic (platform admin only, FR-09, FR-28). */
export async function deleteTopic(topicId: string): Promise<void> {
  return apiFetch<void>(`/topics/${encodeURIComponent(topicId)}`, { method: 'DELETE' });
}

/** All tags sorted alphabetically by backend (FR-27, FR-29). */
export async function listTags(signal?: AbortSignal): Promise<TagResponse[]> {
  const response = await apiFetch<TagListResponse>('/tags', { signal });
  return response.items;
}

/** Create a tag (platform admin only, FR-09, FR-29). */
export async function createTag(payload: TagCreateRequest): Promise<TagResponse> {
  return apiFetch<TagResponse>('/tags', { method: 'POST', body: payload });
}

/** Rename a tag (platform admin only, FR-09, FR-29). */
export async function updateTag(tagId: string, payload: TagUpdateRequest): Promise<TagResponse> {
  return apiFetch<TagResponse>(`/tags/${encodeURIComponent(tagId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an unused tag (platform admin only, FR-09, FR-29). */
export async function deleteTag(tagId: string): Promise<void> {
  return apiFetch<void>(`/tags/${encodeURIComponent(tagId)}`, { method: 'DELETE' });
}
