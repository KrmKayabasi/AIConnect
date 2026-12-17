import { BookmarkIcon, HeartIcon, ReplyIcon, RepostIcon, ViewsIcon } from './icons';
import { formatCompactCount } from './format';

export interface ActionBarProps {
  replies?: number;
  reposts?: number;
  likes?: number;
  views?: number;
  liked?: boolean;
  reposted?: boolean;
  bookmarked?: boolean;
  onReply?: () => void;
  onRepost?: () => void;
  onLike?: () => void;
  onBookmark?: () => void;
  /** Label of the share/repost action. AI Connect shares posts into communities. */
  repostLabel?: string;
  className?: string;
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Post interaction row: reply · share to community · like · views · save.
 * Evenly spread icons with counts, like the X post footer. Toggle actions expose
 * their state through `aria-pressed`.
 */
export function ActionBar({
  replies = 0,
  reposts = 0,
  likes = 0,
  views,
  liked = false,
  reposted = false,
  bookmarked = false,
  onReply,
  onRepost,
  onLike,
  onBookmark,
  repostLabel = 'Share to community',
  className,
}: ActionBarProps) {
  return (
    <div
      className={`aic-action-bar ${className ?? ''}`.trim()}
      role="group"
      aria-label="Post actions"
    >
      <button
        type="button"
        className="aic-action"
        onClick={onReply}
        aria-label={`Reply, ${pluralize(replies, 'reply', 'replies')}`}
      >
        <ReplyIcon />
        <span aria-hidden="true">{formatCompactCount(replies)}</span>
      </button>

      <button
        type="button"
        className={`aic-action aic-action-repost ${reposted ? 'is-active' : ''}`.trim()}
        onClick={onRepost}
        aria-pressed={reposted}
        aria-label={`${repostLabel}, ${pluralize(reposts, 'share')}`}
      >
        <RepostIcon strokeWidth={reposted ? 2.5 : undefined} />
        <span aria-hidden="true">{formatCompactCount(reposts)}</span>
      </button>

      <button
        type="button"
        className={`aic-action aic-action-like ${liked ? 'is-active' : ''}`.trim()}
        onClick={onLike}
        aria-pressed={liked}
        aria-label={`Like, ${pluralize(likes, 'like')}`}
      >
        <HeartIcon filled={liked} />
        <span aria-hidden="true">{formatCompactCount(likes)}</span>
      </button>

      {typeof views === 'number' ? (
        <span
          className="aic-action aic-action-static"
          role="img"
          aria-label={pluralize(views, 'view')}
        >
          <ViewsIcon />
          <span aria-hidden="true">{formatCompactCount(views)}</span>
        </span>
      ) : null}

      <button
        type="button"
        className={`aic-action ${bookmarked ? 'is-active' : ''}`.trim()}
        onClick={onBookmark}
        aria-pressed={bookmarked}
        aria-label={bookmarked ? 'Remove from saved' : 'Save'}
      >
        <BookmarkIcon filled={bookmarked} />
      </button>
    </div>
  );
}
