import type { InfiniteData, Query, QueryClient, QueryKey } from '@tanstack/react-query';
import type { CursorPage } from '@/types/api';
import type { CommentResponse, PostResponse } from '@/types/feed';
import { feedKeys } from '../api/queryKeys';

/** True when a comment has been anonymized into a `[deleted]` placeholder (FR-20). */
export function isCommentDeleted(comment: CommentResponse): boolean {
  return comment.deleted_at !== null || (comment.author === null && comment.body === null);
}

/** Latest, profile and community timelines all cache cursor pages of posts. */
function isPostListQuery(query: Query): boolean {
  const [scope, , resource] = query.queryKey;
  return (
    scope === 'latest' ||
    (scope === 'users' && resource === 'posts') ||
    (scope === 'communities' && typeof resource === 'string' && resource.endsWith('/posts'))
  );
}

/** The post as a feed or list already shows it, if one does. */
export function findCachedPost(client: QueryClient, postId: string): PostResponse | undefined {
  const lists = client.getQueriesData<InfiniteData<CursorPage<PostResponse>>>({
    predicate: (query) => query.queryKey[0] === feedKeys.feed[0] || isPostListQuery(query),
  });
  for (const [, data] of lists) {
    for (const page of data?.pages ?? []) {
      const found = page.items.find((post) => post.id === postId);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

/**
 * Following and Latest are reused for a while instead of refetched on every visit, so whatever
 * changes who or what they show has to say so.
 */
export function invalidateHomeFeeds(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: feedKeys.feed });
  void client.invalidateQueries({ queryKey: ['latest'] });
}

/** A new post in a community appears at the top of its feed. */
export function refreshCommunityFeed(client: QueryClient, communityId: string) {
  const path = `/communities/${encodeURIComponent(communityId)}/posts`;
  return client.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] === 'communities' && queryKey[2] === path,
  });
}

/** Archiving or deleting a community also changes profile lists and post availability. */
export function invalidateCommunityPosts(client: QueryClient, communityId: string) {
  invalidateHomeFeeds(client);
  return client.invalidateQueries({
    predicate: (query) => {
      const [scope, , resource] = query.queryKey;
      if (scope === 'users' && resource === 'posts') return true;
      return (
        scope === 'posts' &&
        query.queryKey.length === 2 &&
        (query.state.data as PostResponse | undefined)?.community_id === communityId
      );
    },
  });
}

function mapInfiniteItems<T extends { id: string }>(
  data: InfiniteData<CursorPage<T>> | undefined,
  mapper: (item: T) => T,
): InfiniteData<CursorPage<T>> | undefined {
  if (!data) {
    return data;
  }
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map(mapper),
    })),
  };
}

function filterInfiniteItems<T extends { id: string }>(
  data: InfiniteData<CursorPage<T>> | undefined,
  predicate: (item: T) => boolean,
): InfiniteData<CursorPage<T>> | undefined {
  if (!data) {
    return data;
  }
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter(predicate),
    })),
  };
}

/**
 * Put a newly published post at the top of the cached Following and Latest feeds (deduplicating
 * by id) so it appears immediately without a full reload. A community post belongs in both too:
 * only members can post, and the members' Following feed shows it.
 */
export function prependPostToFeedCache(queryClient: QueryClient, post: PostResponse): void {
  const prepend = (existing: InfiniteData<CursorPage<PostResponse>> | undefined) => {
    if (!existing || existing.pages.length === 0) {
      return existing;
    }
    const [firstPage, ...restPages] = existing.pages;
    if (!firstPage) {
      return existing;
    }
    return {
      ...existing,
      pages: [
        {
          ...firstPage,
          items: [post, ...firstPage.items.filter((item) => item.id !== post.id)],
        },
        ...restPages.map((page) => ({
          ...page,
          items: page.items.filter((item) => item.id !== post.id),
        })),
      ],
    };
  };
  queryClient.setQueryData<InfiniteData<CursorPage<PostResponse>>>(feedKeys.feed, prepend);
  queryClient.setQueriesData<InfiniteData<CursorPage<PostResponse>>>(
    { queryKey: ['latest'] },
    prepend,
  );
}

/** Patch a single post across detail, home feed and user-post caches. */
export function patchPostInCaches(
  queryClient: QueryClient,
  postId: string,
  updater: (post: PostResponse) => PostResponse,
): void {
  queryClient.setQueryData<PostResponse>(feedKeys.post(postId), (existing) =>
    existing ? updater(existing) : existing,
  );
  queryClient.setQueryData<InfiniteData<CursorPage<PostResponse>>>(feedKeys.feed, (existing) =>
    mapInfiniteItems(existing, (post) => (post.id === postId ? updater(post) : post)),
  );
  queryClient.setQueriesData<InfiniteData<CursorPage<PostResponse>>>(
    { predicate: isPostListQuery },
    (existing) => mapInfiniteItems(existing, (post) => (post.id === postId ? updater(post) : post)),
  );
}

/** Remove a deleted post from detail, home feed and user-post caches. */
export function removePostFromCaches(queryClient: QueryClient, postId: string): void {
  queryClient.removeQueries({ queryKey: feedKeys.post(postId) });
  queryClient.setQueryData<InfiniteData<CursorPage<PostResponse>>>(feedKeys.feed, (existing) =>
    filterInfiniteItems(existing, (post) => post.id !== postId),
  );
  queryClient.setQueriesData<InfiniteData<CursorPage<PostResponse>>>(
    { predicate: isPostListQuery },
    (existing) => filterInfiniteItems(existing, (post) => post.id !== postId),
  );
}

/** Update a post's `comment_count` across all cached views after a comment change. */
export function adjustPostCommentCount(
  queryClient: QueryClient,
  postId: string,
  delta: number,
): void {
  if (delta === 0) {
    return;
  }
  patchPostInCaches(queryClient, postId, (post) => ({
    ...post,
    comment_count: Math.max(0, post.comment_count + delta),
  }));
}

/** Prepend a newly created root comment to page 0 (newest first), deduplicating by id. */
export function prependCommentToInfiniteCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  comment: CommentResponse,
): void {
  queryClient.setQueryData<InfiniteData<CursorPage<CommentResponse>>>(queryKey, (existing) => {
    if (!existing || existing.pages.length === 0) {
      return {
        pages: [{ items: [comment], next_cursor: null }],
        pageParams: [null],
      };
    }
    const [firstPage, ...restPages] = existing.pages;
    if (!firstPage) {
      return existing;
    }
    return {
      ...existing,
      pages: [
        {
          ...firstPage,
          items: [comment, ...firstPage.items.filter((item) => item.id !== comment.id)],
        },
        ...restPages.map((page) => ({
          ...page,
          items: page.items.filter((item) => item.id !== comment.id),
        })),
      ],
    };
  });
}

/** Append a newly created reply to the final loaded page (oldest first), deduplicating by id. */
export function appendCommentToInfiniteCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  comment: CommentResponse,
): void {
  queryClient.setQueryData<InfiniteData<CursorPage<CommentResponse>>>(queryKey, (existing) => {
    if (!existing || existing.pages.length === 0) {
      return {
        pages: [{ items: [comment], next_cursor: null }],
        pageParams: [null],
      };
    }
    const lastIndex = existing.pages.length - 1;
    return {
      ...existing,
      pages: existing.pages.map((page, index) => {
        const withoutDuplicate = page.items.filter((item) => item.id !== comment.id);
        return index === lastIndex
          ? { ...page, items: [...withoutDuplicate, comment] }
          : { ...page, items: withoutDuplicate };
      }),
    };
  });
}

/** Seed a newly created first reply into an empty replies cache so it renders without an extra fetch. */
export function seedRepliesCache(
  queryClient: QueryClient,
  parentId: string,
  reply: CommentResponse,
): void {
  queryClient.setQueryData<InfiniteData<CursorPage<CommentResponse>>>(
    feedKeys.replies(parentId),
    (existing) => {
      if (existing && existing.pages.length > 0) {
        return existing;
      }
      return {
        pages: [{ items: [reply], next_cursor: null }],
        pageParams: [null],
      };
    },
  );
}

/** Update a single comment in an infinite comments/replies cache. */
export function updateCommentInInfiniteCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  commentId: string,
  updater: (comment: CommentResponse) => CommentResponse,
): void {
  queryClient.setQueryData<InfiniteData<CursorPage<CommentResponse>>>(queryKey, (existing) =>
    mapInfiniteItems(existing, (item) => (item.id === commentId ? updater(item) : item)),
  );
}

/** Replace an updated (or anonymized) comment in an infinite comments/replies cache. */
export function replaceCommentInInfiniteCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  updated: CommentResponse,
): void {
  updateCommentInInfiniteCache(queryClient, queryKey, updated.id, () => updated);
}

/** True when `commentId` is present in any loaded page of an infinite comments/replies cache. */
export function hasCommentInInfiniteCache(
  queryClient: QueryClient,
  queryKey: QueryKey,
  commentId: string,
): boolean {
  const existing = queryClient.getQueryData<InfiniteData<CursorPage<CommentResponse>>>(queryKey);
  if (!existing) {
    return false;
  }
  return existing.pages.some((page) => page.items.some((item) => item.id === commentId));
}
