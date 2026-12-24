import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HeartIcon, ReplyIcon, ShareIcon } from './icons';
import { formatCompactCount } from './format';

export interface ActionBarProps {
  comments?: number;
  likes?: number;
  liked?: boolean;
  /** Disables Like while a toggle is in flight. */
  likePending?: boolean;
  onLike?: () => void;
  /** Comments as a link (feed cards open the post's comments)… */
  commentsHref?: string;
  /** …or as a button (post detail focuses its comment box). */
  onComments?: () => void;
  onShare?: () => void;
  /** A further action between Like and Share, such as Save. */
  extra?: ReactNode;
  className?: string;
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * The one action row of a post: Comments · Like · Share, icon and count like the X post footer.
 * Like is red when on; each action gets a round hover tint in its colour.
 */
export function ActionBar({
  comments = 0,
  likes = 0,
  liked = false,
  likePending = false,
  onLike,
  commentsHref,
  onComments,
  onShare,
  extra,
  className,
}: ActionBarProps) {
  const commentLabel = `Comments, ${pluralize(comments, 'comment')}`;
  const commentContent = (
    <>
      <ReplyIcon />
      <span aria-hidden="true">{formatCompactCount(comments)}</span>
    </>
  );

  return (
    <div
      className={`aic-action-bar ${className ?? ''}`.trim()}
      role="group"
      aria-label="Post actions"
      data-no-open
    >
      {commentsHref ? (
        <Link to={commentsHref} className="aic-action" aria-label={commentLabel}>
          {commentContent}
        </Link>
      ) : (
        <button type="button" className="aic-action" onClick={onComments} aria-label={commentLabel}>
          {commentContent}
        </button>
      )}

      <button
        type="button"
        className={`aic-action aic-action-like ${liked ? 'is-active' : ''}`.trim()}
        // The like is optimistic, so the button stays live: a click while the request is out is
        // ignored instead of disabling the button (which flashed a busy cursor on every like).
        onClick={likePending ? undefined : onLike}
        aria-pressed={liked}
        aria-busy={likePending || undefined}
        aria-label={`Like, ${pluralize(likes, 'like')}`}
      >
        <HeartIcon filled={liked} />
        <span aria-hidden="true">{formatCompactCount(likes)}</span>
      </button>

      {extra}

      <button type="button" className="aic-action" onClick={onShare}>
        <ShareIcon />
        <span className="aic-action-label">Share</span>
      </button>
    </div>
  );
}
