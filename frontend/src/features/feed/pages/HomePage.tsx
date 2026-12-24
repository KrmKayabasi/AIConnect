import { HomeTour } from '../components/HomeTour';
import { HomeVista } from '@/components/studio/HomeVista';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmModal, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { SuggestedForYouWidget, WhoToFollowWidget } from '@features/recommendation';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import type { PostResponse } from '@/types/feed';
import { flattenPages } from '@shared/utils/pages';
import { deletePost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { FeedPostCard } from '../components/FeedPostCard';
import { InlineComposer } from '../components/InlineComposer';
import { PostOwnerMenu } from '../components/PostOwnerMenu';
import { PostCardSkeleton } from '../components/UserPostList';
import { useLatestFeed, useHomeFeed } from '../hooks/feedQueries';
import { removePostFromCaches } from '../utils/cacheHelpers';

const FEED_TABS = [
  { id: 'following', label: 'Following' },
  { id: 'latest', label: 'Latest' },
] as const;

interface HomeLocationState {
  postDeleted?: boolean;
  homeTour?: boolean;
}

type FeedTab = 'following' | 'latest';

/**
 * Home (wireframe 06), both feeds newest first. Following (FR-21) has the posts of the member, the
 * people they follow and the communities they joined; Latest (FR-88) has everyone's. `?tab=`
 * picks one. Without it a member gets Following, or Latest while Following is still empty, and a
 * signed-out visitor always gets Latest.
 */
export function HomePage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const locationState = location.state as HomeLocationState | null;
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const requestedTab: FeedTab | null =
    tabParam === 'following' || tabParam === 'latest' ? tabParam : null;
  // Decided once per visit: a first post or follow must not switch the feed being read.
  const [defaultTab, setDefaultTab] = useState<FeedTab | null>(null);

  const followingQuery = useHomeFeed(isAuthenticated && requestedTab !== 'latest');
  const followingPosts = flattenPages(followingQuery.data);
  const followingLoaded =
    followingPosts.length > 0 || (followingQuery.isSuccess && !followingQuery.isFetching);
  if (isAuthenticated && !requestedTab && defaultTab === null && followingLoaded) {
    setDefaultTab(followingPosts.length > 0 || followingQuery.hasNextPage ? 'following' : 'latest');
  }

  const tab: FeedTab = isAuthenticated ? (requestedTab ?? defaultTab ?? 'following') : 'latest';
  const undecided =
    isAuthenticated && !requestedTab && defaultTab === null && !followingQuery.isError;
  const latestQuery = useLatestFeed(user?.id, !authLoading && tab === 'latest');
  const feedQuery = tab === 'latest' ? latestQuery : followingQuery;
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = feedQuery;

  const [postToDelete, setPostToDelete] = useState<PostResponse | null>(null);
  const [failedDeletePost, setFailedDeletePost] = useState<PostResponse | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedBanner, setDeletedBanner] = useState(() => Boolean(locationState?.postDeleted));
  const deletingRef = useRef(false);

  const handleDeletePost = async () => {
    if (!postToDelete || deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    setFailedDeletePost(null);
    setDeletedBanner(false);
    const target = postToDelete;

    try {
      await deletePost(target.id);
      removePostFromCaches(queryClient, target.id);
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(target.author.id) });
      setPostToDelete(null);
      setDeletedBanner(true);
    } catch {
      setPostToDelete(null);
      setFailedDeletePost(target);
      setDeleteError('The post was not deleted. Try again.');
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const posts = flattenPages(feedQuery.data);
  const touring = Boolean(locationState?.homeTour && isAuthenticated);
  const inlineWidgets =
    isAuthenticated && !isDesktop ? (
      <div className="aic-home-inline-widgets" aria-label="Recommendations">
        <SuggestedForYouWidget enabled={isAuthenticated} showEmpty={touring} />
        <WhoToFollowWidget enabled={isAuthenticated} />
      </div>
    ) : null;

  return (
    <div className="aic-page-grid">
      {touring && (
        <HomeTour isAdmin={user?.role === 'admin'} close={() => navigate('/', { replace: true })} />
      )}
      <section className="aic-page-main" aria-labelledby="home-title">
        <HomeVista name={user?.displayName} />

        {deletedBanner ? (
          <div className="alert alert-success py-2 px-3 small mb-0" role="status">
            Your post was deleted.
          </div>
        ) : null}

        {deleteError ? (
          <ErrorAlert
            message={deleteError}
            onRetry={
              failedDeletePost
                ? () => {
                    setDeleteError(null);
                    setPostToDelete(failedDeletePost);
                  }
                : undefined
            }
            onDismiss={() => {
              setDeleteError(null);
              setFailedDeletePost(null);
            }}
          />
        ) : null}

        {isAuthenticated ? (
          <>
            <InlineComposer />
            <nav className="aic-tabs" aria-label="Feed">
              {FEED_TABS.map(({ id, label }) => (
                <Link
                  key={id}
                  to={`/?tab=${id}`}
                  replace
                  className={`aic-tab ${tab === id ? 'is-active' : ''}`.trim()}
                  aria-current={tab === id ? 'page' : undefined}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {tab === 'latest' && !requestedTab && followingPosts.length === 0 ? (
              <p className="aic-feed-hint">
                Your Following feed is still empty, so here are the latest posts from everyone.
                Follow people or join a <Link to="/communities">community</Link> to fill it.
              </p>
            ) : null}
          </>
        ) : authLoading ? null : (
          <section className="aic-card aic-guest-card" aria-labelledby="guest-title">
            <div>
              <h2 id="guest-title" className="aic-card-title">
                Join the people building with AI
              </h2>
              <p>Create an account to post, reply and follow the people you like here.</p>
            </div>
            <div className="aic-guest-actions">
              <Link to="/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
              <Link to="/login" className="btn aic-btn-surface btn-sm">
                Log in
              </Link>
            </div>
          </section>
        )}

        {authLoading || undecided || feedQuery.isPending ? (
          <div
            className="d-flex flex-column gap-3"
            aria-busy="true"
            data-tour-feed
            aria-label="Loading home feed"
          >
            <PostCardSkeleton />
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : feedQuery.isError && !feedQuery.data ? (
          <ErrorAlert
            title={
              tab === 'latest' ? 'Could not load the latest posts' : 'Could not load your home feed'
            }
            message="Check your connection and try again."
            onRetry={() => void feedQuery.refetch()}
            isRetrying={feedQuery.isRefetching}
          />
        ) : feedQuery.data && posts.length === 0 && !hasNextPage && tab === 'latest' ? (
          <div className="aic-card" data-tour-feed>
            <EmptyState
              title="No posts yet"
              description="The latest posts from everyone will show up here."
            />
          </div>
        ) : feedQuery.data && posts.length === 0 && !hasNextPage ? (
          <div className="aic-card" data-tour-feed>
            <EmptyState
              title="Welcome to AI Connect"
              description="Following shows posts from you, the people you follow and the communities you join. Follow members to add their posts here, or start by sharing what you are working on."
              action={
                <Link to="/posts/new" className="btn btn-primary btn-sm">
                  Create your first post
                </Link>
              }
            />
          </div>
        ) : posts.length > 0 ? (
          <div
            className="d-flex flex-column gap-3"
            data-tour-feed="post"
            aria-label="Home feed first post"
          >
            <FeedPostCard
              post={posts[0]}
              headerActions={
                user && user.id === posts[0].author.id ? (
                  <PostOwnerMenu postId={posts[0].id} onDelete={() => setPostToDelete(posts[0])} />
                ) : undefined
              }
            />
          </div>
        ) : null}

        {inlineWidgets}

        {!undecided && (posts.length > 1 || (feedQuery.data && hasNextPage)) ? (
          <div className="d-flex flex-column gap-3" aria-label="Home feed posts">
            {posts.slice(1).map((post) => (
              <FeedPostCard
                key={post.id}
                post={post}
                headerActions={
                  user && user.id === post.author.id ? (
                    <PostOwnerMenu postId={post.id} onDelete={() => setPostToDelete(post)} />
                  ) : undefined
                }
              />
            ))}

            {nextPageFailed ? (
              <ErrorAlert
                message="More posts did not load."
                onRetry={() => void fetchNextPage()}
                isRetrying={isFetchingNextPage}
              />
            ) : null}

            {hasNextPage && !nextPageFailed ? (
              <div className="d-flex justify-content-center">
                <button
                  type="button"
                  className="btn aic-btn-surface"
                  onClick={() => void fetchNextPage()}
                  disabled={isFetchingNextPage}
                  aria-busy={isFetchingNextPage || undefined}
                >
                  {isFetchingNextPage ? (
                    <LoadingSpinner size="sm" variant="inherit" label="Loading…" showLabel inline />
                  ) : (
                    'Load more'
                  )}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {isAuthenticated && isDesktop ? (
        <aside className="aic-page-rail" aria-label="Recommendations">
          <SuggestedForYouWidget enabled={isAuthenticated} showEmpty={touring} />
          <WhoToFollowWidget enabled={isAuthenticated} />
        </aside>
      ) : null}

      <ConfirmModal
        isOpen={Boolean(postToDelete)}
        title="Delete this post?"
        description={
          postToDelete && postToDelete.media.length > 0
            ? `The post and its ${postToDelete.media.length === 1 ? 'media' : `${postToDelete.media.length} attachments`} are removed for everyone. This can't be undone.`
            : "The post is removed for everyone. This can't be undone."
        }
        confirmLabel="Delete post"
        isConfirming={deleting}
        onCancel={() => setPostToDelete(null)}
        onConfirm={() => void handleDeletePost()}
      />
    </div>
  );
}
