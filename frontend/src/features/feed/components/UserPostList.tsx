import { Link } from 'react-router-dom';
import { EmptyState, ErrorAlert, LoadMore } from '@/components/ui';
import { flattenPages } from '@shared/utils/pages';
import { useUserPosts } from '../hooks/feedQueries';
import { FeedPostCard } from './FeedPostCard';

export interface UserPostListProps {
  userId: string;
  username: string;
  isOwn: boolean;
}

export function PostCardSkeleton() {
  return (
    <div className="aic-card aic-skeleton-card" aria-hidden="true">
      <div className="d-flex align-items-center gap-2 mb-3">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '140px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '100%' }} />
      <span className="aic-skeleton mb-2" style={{ width: '88%' }} />
      <span className="aic-skeleton" style={{ width: '56%' }} />
    </div>
  );
}

/** A member's posts, newest first, with cursor "Load more" (FR-05, FR-12). */
export function UserPostList({ userId, username, isOwn }: UserPostListProps) {
  const query = useUserPosts(userId);

  if (query.isPending) {
    return (
      <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading posts">
        <PostCardSkeleton />
        <PostCardSkeleton />
      </div>
    );
  }

  if (query.isError && !query.data) {
    return (
      <ErrorAlert
        title="Could not load posts"
        message="The post list did not load. Your profile details are still shown."
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }

  const posts = flattenPages(query.data);

  if (posts.length === 0) {
    return (
      <div className="aic-card">
        <EmptyState
          title="No posts yet"
          description={
            isOwn
              ? 'Share what you are building or learning. Your posts will show up here.'
              : `@${username} has not posted anything yet.`
          }
          action={
            isOwn ? (
              <Link to="/posts/new" className="btn btn-primary btn-sm">
                Create post
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div className="d-flex flex-column gap-3">
      {posts.map((post) => (
        <FeedPostCard key={post.id} post={post} />
      ))}

      <LoadMore query={query} errorMessage="More posts did not load." label="Load more posts" />
    </div>
  );
}
