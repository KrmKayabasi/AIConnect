import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BackIcon,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  PlayIcon,
  PostCard,
} from '@/components/ui';
import { useAuth, useProfile } from '@features/account';
import { SuggestedForYouWidget } from '@features/recommendation';
import { ApiError } from '@shared/api/client';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import type { PublicProfileResponse } from '@/types/account';
import type { MediaResponse, PostResponse, UserSummary } from '@/types/feed';
import { deletePost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { CommentSection, CommentSkeleton } from '../components/CommentSection';
import { FollowButton } from '../components/FollowButton';
import { PostActionPills } from '../components/PostActionPills';
import { PostMedia } from '../components/PostMedia';
import { PostOwnerMenu } from '../components/PostOwnerMenu';
import { usePost, useUserPosts } from '../hooks/feedQueries';
import { useFollowToggle } from '../hooks/useFollowToggle';
import { numberFormat } from '../utils/bodyLimit';
import { removePostFromCaches } from '../utils/cacheHelpers';
import {
  editedTooltip,
  formatPostDate,
  formatPostDay,
  isLeadPost,
  postPath,
  profilePath,
  toPostAuthor,
} from '../utils/postFormat';

const countLabel = (count: number, noun: string) =>
  `${numberFormat.format(count)} ${noun}${count === 1 ? '' : 's'}`;

/** Follow for the post's author, in the author row so it is in reach on a phone too. */
function AuthorFollow({ author }: { author: UserSummary }) {
  const profile = useProfile(author.username);
  const follow = useFollowToggle({
    userId: author.id,
    displayName: author.display_name || author.username,
    followed: profile.data?.followed_by_me ?? author.followed_by_me ?? false,
  });
  return <FollowButton follow={follow} />;
}

function MiniPostThumb({ media }: { media: MediaResponse }) {
  if (media.kind === 'video') {
    return (
      <span className="aic-mini-post-thumb" aria-hidden="true">
        <PlayIcon size={18} filled />
      </span>
    );
  }
  return (
    <img
      className="aic-mini-post-thumb"
      src={media.url}
      alt=""
      loading="lazy"
      decoding="async"
      // Media links expire; the row reads fine without its picture.
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
    />
  );
}

function MoreFromAuthor({ post, name }: { post: PostResponse; name: string }) {
  const query = useUserPosts(post.author.id, 4);
  const others = (query.data?.pages[0]?.items ?? [])
    .filter((item) => item.id !== post.id)
    .slice(0, 3);
  if (others.length === 0) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby="more-from-title">
      <div className="aic-detail-rail-head">
        <h2 id="more-from-title" className="aic-card-title mb-0">
          More from {name}
        </h2>
        <Link to={profilePath(post.author.username)} className="aic-text-link fw-medium">
          See all
        </Link>
      </div>
      <ul className="aic-mini-posts">
        {others.map((item) => (
          <li key={item.id}>
            <Link to={postPath(item.id)} className="aic-mini-post">
              <span className="aic-mini-post-main">
                <span className="aic-mini-post-text">
                  {item.body?.trim() ||
                    (item.media[0]?.kind === 'video' ? 'Video post' : 'Image post')}
                </span>
                <span className="aic-mini-post-meta">
                  {formatPostDay(item.created_at)}
                  {item.like_count > 0 ? ` · ${countLabel(item.like_count, 'like')}` : ''}
                </span>
              </span>
              {item.media[0] ? <MiniPostThumb media={item.media[0]} /> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AboutAuthor({
  profile,
  name,
  isOwn,
}: {
  profile: PublicProfileResponse;
  name: string;
  isOwn: boolean;
}) {
  const base = profilePath(profile.username);
  return (
    <section className="aic-card aic-detail-about" aria-labelledby="about-author-title">
      <div className="aic-detail-rail-head">
        <h2 id="about-author-title" className="aic-card-title mb-0">
          {isOwn ? 'About you' : `About ${name}`}
        </h2>
        {isOwn ? (
          <Link to="/profile/edit" className="aic-text-link fw-medium">
            Edit profile
          </Link>
        ) : null}
      </div>
      {profile.bio ? <p className="aic-detail-bio">{profile.bio}</p> : null}
      {profile.interest_tags.length > 0 ? (
        <ul className="aic-tag-list" aria-label="Interests">
          {profile.interest_tags.map((tag) => (
            <li key={tag.id} className="aic-tag">
              {tag.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="aic-detail-counts">
        <Link to={`${base}/followers`}>
          <strong>{numberFormat.format(profile.follower_count)}</strong>{' '}
          {profile.follower_count === 1 ? 'follower' : 'followers'}
        </Link>
        <Link to={`${base}/following`}>
          <strong>{numberFormat.format(profile.following_count)}</strong> following
        </Link>
      </div>
    </section>
  );
}

function AuthorRail({ post, isOwn }: { post: PostResponse; isOwn: boolean }) {
  const profile = useProfile(post.author.username);
  const name = post.author.display_name || post.author.username;
  return (
    <>
      {profile.data ? <AboutAuthor profile={profile.data} name={name} isOwn={isOwn} /> : null}
      <MoreFromAuthor post={post} name={isOwn ? 'you' : name} />
    </>
  );
}

function PostDetailSkeleton() {
  return (
    <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading post">
      <div className="aic-card">
        <div className="d-flex align-items-center gap-2 mb-3">
          <span className="aic-skeleton aic-skeleton-circle" />
          <span className="aic-skeleton" style={{ width: '160px' }} />
        </div>
        <span className="aic-skeleton mb-2" style={{ width: '100%' }} />
        <span className="aic-skeleton mb-2" style={{ width: '92%' }} />
        <span className="aic-skeleton mb-3" style={{ width: '60%' }} />
        <span className="aic-skeleton aic-skeleton-media" />
      </div>
      <div className="aic-card d-flex flex-column gap-3" aria-hidden="true">
        <CommentSkeleton />
        <CommentSkeleton />
      </div>
    </div>
  );
}

/** Post detail (wireframe 08, FR-12). Route `/posts/:postId`. */
export function PostDetailPage() {
  const { postId } = useParams<{ postId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const query = usePost(postId);
  const commentComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const scrolledKeyRef = useRef<string | null>(null);
  const deletingRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const hasPostData = Boolean(query.data);

  // Reset post-scoped deletion state when switching posts via the author rail.
  useEffect(() => {
    deletingRef.current = false;
    setConfirmDelete(false);
    setDeleting(false);
    setDeleteError(null);
  }, [postId]);

  useEffect(() => {
    if (location.hash !== '#comments' || !hasPostData || !postId) {
      return;
    }
    const navKey = `${location.key}:${postId}:${location.hash}`;
    if (scrolledKeyRef.current === navKey) {
      return;
    }
    scrolledKeyRef.current = navKey;
    const section = document.getElementById('comments');
    if (section && typeof section.scrollIntoView === 'function') {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, location.key, postId, hasPostData]);

  const goBack = () => (location.key === 'default' ? navigate('/') : navigate(-1));

  const focusCommentComposer = () => {
    if (commentComposerRef.current) {
      if (typeof commentComposerRef.current.scrollIntoView === 'function') {
        commentComposerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      commentComposerRef.current.focus();
      return;
    }
    const section = document.getElementById('comments');
    if (section && typeof section.scrollIntoView === 'function') {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (query.isPending) {
    return (
      <div className="aic-page-grid aic-home aic-detail">
        <div className="aic-page-main">
          <PostDetailSkeleton />
        </div>
      </div>
    );
  }

  const notFound = query.isError && query.error instanceof ApiError && query.error.status === 404;

  if (notFound) {
    return (
      <div className="aic-page-narrow">
        <div className="aic-card">
          <EmptyState
            title="This post isn't available"
            description="It may have been deleted by its author."
            action={
              <Link to="/" className="btn btn-primary btn-sm">
                Back to feed
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  if (!query.data) {
    return (
      <div className="aic-page-narrow">
        <ErrorAlert
          title="Could not load the post"
          message="Check your connection and try again."
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      </div>
    );
  }

  const post = query.data;
  const isOwn = Boolean(user && user.id === post.author.id);
  const author = toPostAuthor(post.author);

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePost(post.id);
      removePostFromCaches(queryClient, post.id);
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      navigate('/', { replace: true, state: { postDeleted: true } });
    } catch {
      deletingRef.current = false;
      setDeleting(false);
      setConfirmDelete(false);
      setDeleteError('The post was not deleted. Try again.');
    }
  };

  return (
    <div className="aic-page-grid aic-home aic-detail">
      <div className="aic-page-main">
        <button type="button" className="aic-detail-back" onClick={goBack}>
          <BackIcon />
          Back
        </button>

        {deleteError ? (
          <ErrorAlert
            className="mb-3"
            message={deleteError}
            onRetry={() => setConfirmDelete(true)}
            onDismiss={() => setDeleteError(null)}
          />
        ) : null}

        <PostCard
          layout="card"
          className="aic-post-detail"
          author={author}
          authorHref={profilePath(post.author.username)}
          timestamp={formatPostDate(post.created_at)}
          timePlacement="footer"
          dateTime={post.created_at}
          edited={post.edited_at ? (editedTooltip(post) ?? true) : false}
          aiAssisted={post.ai_assisted}
          headerActions={
            isOwn ? (
              <PostOwnerMenu
                key={post.id}
                postId={post.id}
                onDelete={() => setConfirmDelete(true)}
              />
            ) : user ? (
              <AuthorFollow key={post.author.id} author={post.author} />
            ) : null
          }
          attachments={
            post.media.length > 0 ? (
              <PostMedia
                // Remount per post so the carousel index and retry state don't carry over when
                // the right-rail links move between posts.
                key={post.id}
                media={post.media}
                size="detail"
                ownerLabel={`${author.name}'s post`}
                onExpired={() => query.refetch({ throwOnError: true })}
              />
            ) : undefined
          }
          actions={
            <PostActionPills
              key={post.id}
              postId={post.id}
              postUrl={postPath(post.id)}
              likedByMe={post.liked_by_me}
              likeCount={post.like_count}
              commentCount={post.comment_count}
              onCommentsClick={focusCommentComposer}
            />
          }
        >
          {post.body ? (
            <p className={`aic-post-text-body ${isLeadPost(post) ? 'is-lead' : ''}`.trim()}>
              {post.body}
            </p>
          ) : null}
        </PostCard>

        <CommentSection
          key={post.id}
          postId={post.id}
          postAuthorId={post.author.id}
          commentCount={post.comment_count}
          composerRef={commentComposerRef}
        />
      </div>

      <aside className="aic-page-rail" aria-label="About the author">
        <AuthorRail post={post} isOwn={isOwn} />
        {user && isDesktop ? <SuggestedForYouWidget /> : null}
      </aside>

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this post?"
        description={
          post.media.length > 0
            ? `The post and its ${post.media.length === 1 ? 'media' : `${post.media.length} attachments`} are removed for everyone. This can't be undone.`
            : "The post is removed for everyone. This can't be undone."
        }
        confirmLabel="Delete post"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
