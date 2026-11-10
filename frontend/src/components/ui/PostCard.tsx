import type { ReactNode } from 'react';
import { Avatar, type AvatarTone } from './Avatar';
import { MoreIcon } from './icons';

export interface PostAuthor {
  name: string;
  handle: string;
  avatarSrc?: string | null;
  initials?: string;
  avatarTone?: AvatarTone;
}

export interface PostCardProps {
  author: PostAuthor;
  /** Short relative time shown in the meta row, e.g. "2h". */
  timestamp: string;
  /** Machine-readable time for the <time> element (ISO 8601). */
  dateTime?: string;
  /** Community the post was shared in, rendered as "in Vision Lab". */
  community?: string;
  /** Post text. */
  children: ReactNode;
  /** Media, ResultDelta, ArtifactChip list, code blocks… rendered below the text. */
  attachments?: ReactNode;
  /** Usually an <ActionBar />. */
  actions?: ReactNode;
  /** Shows the "···" menu button when provided. */
  onMore?: () => void;
  className?: string;
}

/**
 * Feed post with the X layout: 40px avatar column, a single
 * "Name @handle · time" row, the text directly underneath, optional attachments,
 * then the action bar. No borders: posts are separated by spacing.
 */
export function PostCard({
  author,
  timestamp,
  dateTime,
  community,
  children,
  attachments,
  actions,
  onMore,
  className,
}: PostCardProps) {
  const handle = author.handle.replace(/^@+/, '');

  return (
    <article className={`aic-post ${className ?? ''}`.trim()} aria-label={`Post by ${author.name}`}>
      <Avatar
        name={author.name}
        initials={author.initials}
        src={author.avatarSrc}
        tone={author.avatarTone}
        decorative
      />

      <div className="aic-post-main">
        <div className="aic-post-text">
          <header className="aic-post-head">
            <div className="aic-post-meta">
              <span className="aic-post-name">{author.name}</span>
              <span className="aic-post-handle">@{handle}</span>
              <span className="aic-post-time" aria-hidden="true">
                ·
              </span>
              <time className="aic-post-time" dateTime={dateTime}>
                {timestamp}
              </time>
              {community ? <span className="aic-post-community">in {community}</span> : null}
            </div>

            {onMore ? (
              <button
                type="button"
                className="aic-icon-button"
                onClick={onMore}
                aria-label={`More options for ${author.name}'s post`}
              >
                <MoreIcon />
              </button>
            ) : null}
          </header>

          <div className="aic-post-body">{children}</div>
        </div>

        {attachments ? <div className="aic-post-attachments">{attachments}</div> : null}

        {actions}
      </div>
    </article>
  );
}
