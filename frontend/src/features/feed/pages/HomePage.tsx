import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
} from '@/components/ui';
import { env } from '@/config/env';
import { useAuth } from '@features/account';
import { SuggestedForYouWidget, WhoToFollowWidget } from '@features/recommendation';
import { ApiError, API_BASE_URL } from '@shared/api/client';
import { useHealth } from '@shared/hooks/useHealth';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { normalizeProfilePath } from '@shared/utils/validators';
import type { PostResponse } from '@/types/feed';
import { deletePost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { FeedPostCard } from '../components/FeedPostCard';
import { PostOwnerMenu } from '../components/PostOwnerMenu';
import { PostCardSkeleton } from '../components/UserPostList';
import { useHomeFeed } from '../hooks/feedQueries';
import { flattenPages, removePostFromCaches } from '../utils/cacheHelpers';

interface HomeLocationState {
  postDeleted?: boolean;
}

function ConnectivityCheck() {
  const { accessToken } = useAuth();
  const { data: healthData, error: healthError, isFetching, refetch } = useHealth();

  return (
    <section className="aic-card" aria-label="Connectivity check">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div>
          <span className="fw-semibold small">
            Skeleton Connectivity Check (<code>useHealth</code> + <code>apiFetch</code>)
          </span>
          <div className="text-body-secondary small">
            REST API prefix: <code>{API_BASE_URL}</code> &middot; Auth header:{' '}
            <code>{accessToken ? 'Authorization: Bearer <token>' : 'none (guest)'}</code>
          </div>
        </div>
        <button
          type="button"
          className="btn aic-btn-surface btn-sm"
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          {isFetching ? (
            <LoadingSpinner size="sm" variant="secondary" label="Checking..." showLabel inline />
          ) : (
            'Check GET /health'
          )}
        </button>
      </div>

      {healthData ? (
        <div className="alert alert-success py-2 px-3 mb-0 small">
          Backend healthy: <code>{JSON.stringify(healthData)}</code>
        </div>
      ) : null}

      {healthError ? (
        <ErrorAlert
          variant="warning"
          title={healthError instanceof ApiError ? 'ApiError thrown' : 'Error'}
          message={`[${healthError.code} / status ${healthError.status}] ${healthError.message}`}
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : null}
    </section>
  );
}

/** Home feed (wireframe 06, FR-21): newest-first posts from self and followed members. */
export function HomePage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const locationState = location.state as HomeLocationState | null;
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const feedQuery = useHomeFeed(isAuthenticated);
  const {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError: nextPageFailed,
  } = feedQuery;

  const [profileLinkInput, setProfileLinkInput] = useState('/u/mira');
  const [profileLinkError, setProfileLinkError] = useState<string | null>(null);
  const [postToDelete, setPostToDelete] = useState<PostResponse | null>(null);
  const [failedDeletePost, setFailedDeletePost] = useState<PostResponse | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedBanner, setDeletedBanner] = useState(() => Boolean(locationState?.postDeleted));
  const deletingRef = useRef(false);

  const handleOpenProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const resolvedPath = normalizeProfilePath(profileLinkInput);
    if (!resolvedPath) {
      setProfileLinkError('Enter a valid local profile route such as /u/mira.');
      return;
    }
    setProfileLinkError(null);
    navigate(resolvedPath);
  };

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
  const inlineWidgets =
    isAuthenticated && !isDesktop ? (
      <div className="aic-home-inline-widgets" aria-label="Recommendations">
        <SuggestedForYouWidget enabled={isAuthenticated} />
        <WhoToFollowWidget enabled={isAuthenticated} />
      </div>
    ) : null;

  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="home-title">
        <header className="aic-page-header">
          <h1 id="home-title" className="aic-page-title">
            Home feed
          </h1>
        </header>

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

        {isAuthenticated && user ? (
          <Link to="/posts/new" className="aic-card aic-composer-entry">
            <Avatar
              name={user.displayName}
              initials={user.initials}
              src={user.avatarUrl}
              tone="accent"
              decorative
            />
            <span className="aic-composer-entry-input">Create a post</span>
            <span className="btn btn-primary btn-sm px-3" aria-hidden="true">
              Post
            </span>
          </Link>
        ) : !authLoading ? (
          <div className="aic-card d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <div className="fw-semibold">Join AI Connect</div>
              <div className="small text-body-secondary">
                Sign in or create an account to post, follow people, and read your home feed.
              </div>
            </div>
            <div className="d-flex gap-2">
              <Link to="/login" className="btn aic-btn-surface btn-sm">
                Log in
              </Link>
              <Link to="/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
            </div>
          </div>
        ) : null}

        {authLoading || (isAuthenticated && feedQuery.isPending) ? (
          <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading home feed">
            <PostCardSkeleton />
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : isAuthenticated && feedQuery.isError && !feedQuery.data ? (
          <ErrorAlert
            title="Could not load your home feed"
            message="Check your connection and try again."
            onRetry={() => void feedQuery.refetch()}
            isRetrying={feedQuery.isRefetching}
          />
        ) : isAuthenticated && feedQuery.data && posts.length === 0 && !hasNextPage ? (
          <div className="aic-card">
            <EmptyState
              title="Welcome to AI Connect"
              description="Your home feed shows posts from you and the people you follow. Follow members to add their posts here, or start by sharing what you are working on."
              action={
                <Link to="/posts/new" className="btn btn-primary btn-sm">
                  Create your first post
                </Link>
              }
            />
          </div>
        ) : isAuthenticated && posts.length > 0 ? (
          <div className="d-flex flex-column gap-3" aria-label="Home feed first post">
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

        {isAuthenticated && (posts.length > 1 || (feedQuery.data && hasNextPage)) ? (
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

        {env.isDev ? <ConnectivityCheck /> : null}
      </section>

      <aside
        className="aic-page-rail"
        aria-label={isAuthenticated && isDesktop ? 'Recommendations and shortcuts' : 'Shortcuts'}
      >
        {isAuthenticated && isDesktop ? (
          <>
            <SuggestedForYouWidget enabled={isAuthenticated} />
            <WhoToFollowWidget enabled={isAuthenticated} />
          </>
        ) : null}

        <section className="aic-card">
          <form onSubmit={handleOpenProfile} noValidate>
            <h2 className="aic-card-title mb-1">Have a profile link?</h2>
            <p className="aic-card-text mb-2">Visit someone you know.</p>
            <FormField
              label="Profile link"
              hideLabel
              controlSize="sm"
              value={profileLinkInput}
              onChange={(e) => setProfileLinkInput(e.target.value)}
              placeholder="/u/mira"
              error={profileLinkError}
              wrapperClassName="mb-2"
            />
            <button type="submit" className="btn aic-btn-surface btn-sm w-100">
              Open profile
            </button>
          </form>
        </section>
      </aside>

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
