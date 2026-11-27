import { useState } from 'react';
import { Link } from 'react-router-dom';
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

function Icon({ path, filled = false }: { path: string; filled?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={path}
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const HEART = 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z';
const BUBBLE = 'M4 12a8 8 0 1 1 3.2 6.4L4 20l1-3.6A8 8 0 0 1 4 12z';
const SHARE = 'M12 3v12M7 8l5-5 5 5M5 14v6h14v-6';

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
          <Icon path={HEART} filled={like.liked} />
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
            <Icon path={BUBBLE} />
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
            <Icon path={BUBBLE} />
            <span aria-hidden="true">Comments</span>
            <span className="aic-pill-count" aria-hidden="true">
              {numberFormat.format(commentCount)}
            </span>
          </Link>
        )}

        <button type="button" className="aic-pill" onClick={() => void share()}>
          <Icon path={SHARE} />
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
