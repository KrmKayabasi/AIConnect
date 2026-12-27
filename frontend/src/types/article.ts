import type { MediaResponse, UserSummary } from '@/types/feed';

export type ArticleStatus = 'draft' | 'published';

export interface TopicResponse {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface TopicListResponse {
  items: TopicResponse[];
}

export interface TopicCreateRequest {
  name: string;
  description?: string | null;
}

export interface TopicUpdateRequest {
  name: string;
}

export interface TagResponse {
  id: string;
  name: string;
  slug: string;
}

export interface TagListResponse {
  items: TagResponse[];
}

export interface TagCreateRequest {
  name: string;
}

export interface TagUpdateRequest {
  name: string;
}

export interface ArticleSummary {
  id: string;
  author: UserSummary;
  title: string;
  topic: TopicResponse | null;
  tags: TagResponse[];
  status: ArticleStatus;
  published_at: string | null;
  created_at: string;
  edited_at: string | null;
  excerpt: string;
  /** First image of the text, linked or uploaded, or null. */
  cover_image_url: string | null;
}

export interface ArticleResponse {
  id: string;
  author: UserSummary;
  title: string;
  topic: TopicResponse | null;
  tags: TagResponse[];
  status: ArticleStatus;
  published_at: string | null;
  created_at: string;
  edited_at: string | null;
  body_md: string;
  /** Uploaded images, written in the text as `![…](media:<id>)`. Each `url` expires. */
  media: MediaResponse[];
}

export interface ArticleCreateRequest {
  title: string;
  body_md: string;
  topic_id: string;
  tag_ids: string[];
}

export interface ArticleUpdateRequest {
  title?: string;
  body_md?: string;
  topic_id?: string;
  tag_ids?: string[];
}

export interface ListArticlesParams {
  topic_id?: string | null;
  tag_id?: string | null;
  cursor?: string | null;
  limit?: number;
}

export interface ListUserArticlesParams {
  cursor?: string | null;
  limit?: number;
}
