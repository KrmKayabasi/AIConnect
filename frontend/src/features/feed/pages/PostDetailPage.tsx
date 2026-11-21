import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmModal, EmptyState, ErrorAlert, PostCard } from '@/components/ui';
import { useAuth, useProfile } from '@features/account';
import { ApiError } from '@shared/api/client';
import type { PostResponse } from '@/types/feed';
import { deletePost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { PostActionPills } from '../components/PostActionPills';
import { PostMedia } from '../components/PostMedia';
import { ProfileCard } from '../components/ProfileCard';
import { usePost, useUserPosts } from '../hooks/feedQueries';
import {
  editedTooltip,
  formatPostAge,
  formatPostTimestamp,
  postPath,
  profilePath,
  toPostAuthor,
} from '../utils/postFormat';

function BackIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M19 12H5M11 6l-6 6 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 20h4L19 9l-4-4L4 16z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Owner menu: Edit and Delete. Closes on outside click and Escape. */
function OwnerMenu({ postId, onDelete }: { postId: string; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') {
        return;
      }
      if (event instanceof MouseEvent && rootRef.current?.contains(event.target as Node)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="aic-menu" ref={rootRef}>
      <Link to={`${postPath(postId)}/edit`} className="aic-pill aic-pill-sm">
        <EditIcon />
        Edit
      </Link>
      <button
        type="button"
        className="aic-icon-pill"
        aria-label="More actions for this post"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
          fill="currentColor"
        >
          <circle cx="5" cy="12" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="19" cy="12" r="1.7" />
        </svg>
      </button>
      {open ? (
        <div className="aic-menu-list" role="menu">
          <Link role="menuitem" to={`${postPath(postId)}/edit`} className="aic-menu-item">
            <EditIcon />
            Edit post
          </Link>
          <button
            type="button"
            role="menuitem"
            className="aic-menu-item aic-menu-item-danger"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            Delete post
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MoreFromAuthor({ post }: { post: PostResponse }) {
  const query = useUserPosts(post.author.id, 4);
  const others = (query.data?.pages[0]?.items ?? [])
    .filter((item) => item.id !== post.id)
    .slice(0, 3);
  if (others.length === 0) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby="more-from-title">
      <div className="d-flex justify-content-between align-items-baseline mb-1">
        <h2 id="more-from-title" className="aic-eyebrow-title">
          More from u/{post.author.username}
        </h2>
        <Link to={profilePath(post.author.username)} className="small fw-medium">
          See all
        </Link>
      </div>
      <ul className="aic-mini-posts">
        {others.map((item) => (
          <li key={item.id}>
            <Link to={postPath(item.id)} className="aic-mini-post">
              <span className="aic-mini-post-text">
                {item.body?.trim() ||
                  (item.media[0]?.kind === 'video' ? 'Video post' : 'Image post')}
              </span>
              <span className="aic-mini-post-meta">
                {formatPostAge(item.created_at)}
                {item.media.length > 0
                  ? ` · ${item.media[0]?.kind === 'video' ? 'video' : `${item.media.length} image${item.media.length === 1 ? '' : 's'}`}`
                  : ''}
                {item.edited_at ? ' · edited' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AuthorRail({ post, isOwn }: { post: PostResponse; isOwn: boolean }) {
  const profile = useProfile(post.author.username);
  return (
    <>
      {profile.data ? (
        <ProfileCard
          profile={profile.data}
          isOwn={isOwn}
          compact
          ownActions={
            <Link to="/profile/edit" className="btn aic-btn-surface w-100">
              Edit profile
            </Link>
          }
        />
      ) : null}
      <MoreFromAuthor post={post} />
    </>
  );
}

function PostDetailSkeleton() {
  return (
    <div className="aic-card" aria-busy="true" aria-label="Loading post">
      <div className="d-flex align-items-center gap-2 mb-3">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '160px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '100%' }} />
      <span className="aic-skeleton mb-2" style={{ width: '92%' }} />
      <span className="aic-skeleton mb-3" style={{ width: '60%' }} />
      <span className="aic-skeleton aic-skeleton-media" />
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const goBack = () => (location.key === 'default' ? navigate('/') : navigate(-1));

  if (query.isPending) {
    return (
      <div className="aic-page-grid">
        <div className="aic-page-main">
          <PostDetailSkeleton />
        </div>
      </div>
    );
  }

  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="aic-page-narrow">
        {notFound ? (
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
        ) : (
          <ErrorAlert
            title="Could not load the post"
            message="Check your connection and try again."
            onRetry={() => void query.refetch()}
            isRetrying={query.isRefetching}
          />
        )}
      </div>
    );
  }

  const post = query.data;
  const isOwn = Boolean(user && user.id === post.author.id);
  const author = toPostAuthor(post.author);

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePost(post.id);
      queryClient.removeQueries({ queryKey: feedKeys.post(post.id) });
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      navigate('/', { replace: true, state: { postDeleted: true } });
    } catch {
      setDeleting(false);
      setConfirmDelete(false);
      setDeleteError('The post was not deleted. Try again.');
    }
  };

  return (
    <div className="aic-page-grid">
      <div className="aic-page-main">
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
          timestamp={formatPostAge(post.created_at)}
          dateTime={post.created_at}
          edited={post.edited_at ? (editedTooltip(post) ?? true) : false}
          aiAssisted={post.ai_assisted}
          leading={
            <button type="button" className="aic-icon-pill" aria-label="Back" onClick={goBack}>
              <BackIcon />
            </button>
          }
          headerActions={
            isOwn ? <OwnerMenu postId={post.id} onDelete={() => setConfirmDelete(true)} /> : null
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
            <>
              <p className="aic-post-detail-time">
                <time dateTime={post.created_at}>{formatPostTimestamp(post.created_at)}</time>
                {post.edited_at ? (
                  <>
                    {' · '}
                    <span className="aic-edited-marker">{editedTooltip(post)}</span>
                  </>
                ) : null}
              </p>
              <PostActionPills postUrl={postPath(post.id)} />
            </>
          }
        >
          {post.body ? <p className="aic-post-text-body aic-post-text-lg">{post.body}</p> : null}
        </PostCard>

        <div className="aic-comments-placeholder" aria-disabled="true">
          Comments open in the next release
        </div>
      </div>

      <aside className="aic-page-rail" aria-label="About the author">
        <AuthorRail post={post} isOwn={isOwn} />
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
