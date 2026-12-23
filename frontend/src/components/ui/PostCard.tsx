import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, type AvatarTone } from './Avatar';
import { MoreIcon, SparkleIcon } from './icons';

export interface PostAuthor {
  name: string;
  handle: string;
  avatarSrc?: string | null;
  initials?: string;
  avatarTone?: AvatarTone;
}

export type PostCardLayout = 'timeline' | 'card';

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
  /**
   * `timeline` (default): X layout with a 40px avatar column.
   * `card`: the feed card (v4) — a white card with a compact author row above full-width text.
   */
  layout?: PostCardLayout;
  /** Profile link for the author name and avatar. */
  authorHref?: string;
  /** Post link for the timestamp (opens post detail). */
  href?: string;
  /** Shows an "edited" marker; a string is used as its tooltip (full edit time). */
  edited?: boolean | string;
  /** Shows the "AI-assisted" label (FR-68). */
  aiAssisted?: boolean;
  /** Extra controls in the header row, before the "···" button (e.g. Follow, Edit). */
  headerActions?: ReactNode;
  /** Root element; post detail uses `article` too, nested cards can use `div`. */
  as?: 'article' | 'div';
  /** Card layout only: control before the avatar (post detail puts a Back button here). */
  leading?: ReactNode;
  /**
   * Card layout: where the time and the "edited" marker go. `header` (default) puts them after
   * the handle; `footer` puts them at the right end of the action row (feed cards).
   */
  timePlacement?: 'header' | 'footer';
  /**
   * Card layout: called for a click anywhere on the card that is not on a link, button, field or
   * video, as on X and Reddit (the feed opens the post). Keyboard users reach the post through
   * the timestamp link. A modifier click receives `newTab: true`.
   */
  onOpen?: (newTab: boolean) => void;
}

// Clicks on these keep their own behaviour instead of opening the post.
const OWN_CLICK =
  'a, button, input, textarea, select, label, video, [role="menu"], [role="dialog"], [data-no-open]';

function AuthorName({ author, href }: { author: PostAuthor; href?: string }) {
  if (!href) {
    return <span className="aic-post-name">{author.name}</span>;
  }
  return (
    <Link to={href} className="aic-post-name aic-post-link">
      {author.name}
    </Link>
  );
}

function Timestamp({
  timestamp,
  dateTime,
  href,
}: {
  timestamp: string;
  dateTime?: string;
  href?: string;
}) {
  const time = (
    <time className="aic-post-time" dateTime={dateTime}>
      {timestamp}
    </time>
  );
  return href ? (
    <Link to={href} className="aic-post-link aic-post-time">
      {time}
    </Link>
  ) : (
    time
  );
}

export function AiAssistedBadge() {
  return (
    <span className="aic-ai-badge">
      <SparkleIcon size={11} />
      AI-assisted
    </span>
  );
}

/**
 * Feed post. The default `timeline` layout follows X: 40px avatar column, a single
 * "Name @handle · time" row, the text directly underneath, attachments, then the action bar.
 * The `card` layout is the v4 feed card used by the post, profile and detail screens.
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
  layout = 'timeline',
  authorHref,
  href,
  edited,
  aiAssisted,
  headerActions,
  as = 'article',
  leading,
  timePlacement = 'header',
  onOpen,
}: PostCardProps) {
  const handle = author.handle.replace(/^@+/, '');
  const Root = as;
  const editedTitle = typeof edited === 'string' ? edited : undefined;

  const moreButton = onMore ? (
    <button
      type="button"
      className="aic-icon-button"
      onClick={onMore}
      aria-label={`More options for ${author.name}'s post`}
    >
      <MoreIcon />
    </button>
  ) : null;

  const avatar = (
    <Avatar
      name={author.name}
      initials={author.initials}
      src={author.avatarSrc}
      tone={author.avatarTone}
      size="md"
      decorative
    />
  );

  if (layout === 'card') {
    const opensOnClick = Boolean(onOpen);
    const timeInFooter = timePlacement === 'footer';
    const handleCardClick = (event: MouseEvent<HTMLElement>) => {
      const target = event.target;
      if (
        !onOpen ||
        (target instanceof Element && target.closest(OWN_CLICK)) ||
        window.getSelection()?.toString()
      ) {
        return;
      }
      onOpen(event.metaKey || event.ctrlKey);
    };

    return (
      <Root
        className={`aic-post aic-post-card ${opensOnClick ? 'is-clickable' : ''} ${className ?? ''}`
          .replace(/\s+/g, ' ')
          .trim()}
        aria-label={`Post by ${author.name}`}
        onClick={opensOnClick ? handleCardClick : undefined}
      >
        <header className="aic-post-card-head">
          {leading}
          {authorHref ? (
            <Link to={authorHref} className="d-inline-flex" tabIndex={-1} aria-hidden="true">
              {avatar}
            </Link>
          ) : (
            avatar
          )}
          <div className="aic-post-card-meta">
            <div className="aic-post-meta">
              <AuthorName author={author} href={authorHref} />
              <span className="aic-post-handle">@{handle}</span>
              {timeInFooter ? null : (
                <>
                  <span className="aic-post-time" aria-hidden="true">
                    ·
                  </span>
                  <Timestamp timestamp={timestamp} dateTime={dateTime} href={href} />
                  {edited ? (
                    <span className="aic-post-edited" title={editedTitle}>
                      · edited
                    </span>
                  ) : null}
                </>
              )}
              {community ? <span className="aic-post-community">in {community}</span> : null}
              {aiAssisted && timeInFooter ? <AiAssistedBadge /> : null}
            </div>
          </div>
          {headerActions || moreButton ? (
            <div className="aic-post-card-actions">
              {headerActions}
              {moreButton}
            </div>
          ) : null}
        </header>

        {aiAssisted && !timeInFooter ? (
          <div>
            <AiAssistedBadge />
          </div>
        ) : null}

        <div className="aic-post-body">{children}</div>

        {attachments ? <div className="aic-post-attachments">{attachments}</div> : null}

        {timeInFooter ? (
          <div className="aic-post-foot">
            {actions}
            <div className="aic-post-foot-time">
              {edited ? (
                <>
                  <span className="aic-post-edited" title={editedTitle}>
                    Edited
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <Timestamp timestamp={timestamp} dateTime={dateTime} href={href} />
            </div>
          </div>
        ) : (
          actions
        )}
      </Root>
    );
  }

  return (
    <Root className={`aic-post ${className ?? ''}`.trim()} aria-label={`Post by ${author.name}`}>
      {avatar}

      <div className="aic-post-main">
        <div className="aic-post-text">
          <header className="aic-post-head">
            <div className="aic-post-meta">
              <AuthorName author={author} href={authorHref} />
              <span className="aic-post-handle">@{handle}</span>
              <span className="aic-post-time" aria-hidden="true">
                ·
              </span>
              <Timestamp timestamp={timestamp} dateTime={dateTime} href={href} />
              {edited ? (
                <span className="aic-post-edited" title={editedTitle}>
                  · edited
                </span>
              ) : null}
              {community ? <span className="aic-post-community">in {community}</span> : null}
            </div>

            {moreButton}
          </header>

          {aiAssisted ? <AiAssistedBadge /> : null}

          <div className="aic-post-body">{children}</div>
        </div>

        {attachments ? <div className="aic-post-attachments">{attachments}</div> : null}

        {actions}
      </div>
    </Root>
  );
}
