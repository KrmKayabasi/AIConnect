import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartIcon, ReplyIcon, ShareIcon } from '@/components/ui';
import { useLikeToggle } from '../hooks/useLikeToggle';
import { numberFormat } from '../utils/bodyLimit';

export interface PostActionPillsProps {
  postId: string;
  postUrl: string;
  likedByMe: boolean;
  likeCount: number;
  commentCount: number;
  /** On the post detail page, clicking Comments focuses the comment composer instead of navigating. */
  onCommentsClick?: () => void;
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${numberFormat.format(count)} ${count === 1 ? singular : plural}`;
}

/**
 * Like / Comments / Share row (FR-17, FR-18, wireframes 06 & 08).
 * Like updates optimistically, disables while pending, adopts `LikeResponse`, and rolls back on error.
 */
export function PostActionPills({
  postId,
  postUrl,
  likedByMe,
  likeCount,
  commentCount,
  onCommentsClick,
}: PostActionPillsProps) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const like = useLikeToggle({ postId, liked: likedByMe, likeCount });

  const share = async () => {
    const absolute =
      typeof window !== 'undefined' ? new URL(postUrl, window.location.origin).toString() : postUrl;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    window.setTimeout(() => setCopied('idle'), 2500);
  };

  return (
    <div className="aic-pill-group">
      <div className="aic-pill-row">
        <button
          type="button"
          className={`aic-pill aic-pill-like ${like.liked ? 'is-active' : ''}`.trim()}
          aria-pressed={like.liked}
          aria-label={`Like, ${pluralize(like.likeCount, 'like')}`}
          aria-busy={like.pending || undefined}
          disabled={like.pending}
          onClick={() => void like.toggle()}
        >
          <HeartIcon size={16} filled={like.liked} />
          <span aria-hidden="true">Like</span>
          <span className="aic-pill-count" aria-hidden="true">
            {numberFormat.format(like.likeCount)}
          </span>
        </button>

        {onCommentsClick ? (
          <button
            type="button"
            className="aic-pill"
            aria-label={`Comments, ${pluralize(commentCount, 'comment')}`}
            onClick={onCommentsClick}
          >
            <ReplyIcon size={16} />
            <span aria-hidden="true">Comments</span>
            <span className="aic-pill-count" aria-hidden="true">
              {numberFormat.format(commentCount)}
            </span>
          </button>
        ) : (
          <Link
            to={`${postUrl}#comments`}
            className="aic-pill"
            aria-label={`Comments, ${pluralize(commentCount, 'comment')}`}
          >
            <ReplyIcon size={16} />
            <span aria-hidden="true">Comments</span>
            <span className="aic-pill-count" aria-hidden="true">
              {numberFormat.format(commentCount)}
            </span>
          </Link>
        )}

        <button type="button" className="aic-pill" onClick={() => void share()}>
          <ShareIcon />
          Share
        </button>

        <span className="aic-pill-status" role="status" aria-live="polite">
          {copied === 'copied' ? 'Link copied' : copied === 'failed' ? 'Copy failed' : ''}
        </span>
      </div>

      {like.error ? (
        <div className="aic-like-error" role="alert">
          <span>{like.error}</span>
          <button
            type="button"
            className="btn-close btn-close-sm"
            aria-label="Dismiss like error"
            onClick={like.dismissError}
          />
        </div>
      ) : null}
    </div>
  );
}
