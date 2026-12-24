import { SaveButton } from '@/components/studio/SaveButton';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, ListRow, ListRowByLine } from '@/components/ui';
import { ArticleCover, articleListFilterPath, articlePath } from '@features/article';
import type { ArticleSummary, TagResponse } from '@/types/article';
import type { UserSummary } from '@/types/feed';
import { formatDay } from '@shared/utils/date';
import { profilePath } from '@shared/utils/paths';

/** The tag that explains the suggestion: one of the member's interests, else the first one. */
function reasonTag(tags: TagResponse[], interestIds: ReadonlySet<string>): TagResponse | undefined {
  return tags.find((tag) => interestIds.has(tag.id)) ?? tags[0];
}

const nameOf = (author: UserSummary) => author.display_name || author.username;

// The API cuts excerpts at a fixed length; a wide lead shows its excerpt whole, so mark the cut.
const withEllipsis = (excerpt: string) =>
  /[.!?…]$/.test(excerpt) ? excerpt : `${excerpt.replace(/[\s,;:]+$/, '')}…`;

const articleTagHref = (tagId: string) => articleListFilterPath({ tagId });

interface ItemProps<T> {
  item: T;
  interestIds: ReadonlySet<string>;
}

/** One of the newest suggested articles at the top, with its cover when it has one. */
export function LeadArticle({ item, interestIds }: ItemProps<ArticleSummary>) {
  const tag = reasonTag(item.tags, interestIds);
  const date = item.published_at ?? item.created_at;

  return (
    <article className="aic-explore-lead">
      <ArticleCover url={item.cover_image_url} className="aic-explore-lead-cover" />
      <p className="aic-explore-lead-reason">
        New article
        {tag ? (
          <>
            {' '}
            in{' '}
            <Link to={articleTagHref(tag.id)} className="aic-row-tag">
              #{tag.name}
            </Link>
          </>
        ) : null}
      </p>
      <h2 className="aic-explore-lead-title">
        <Link to={articlePath(item.id)} className="aic-row-link">
          {item.title}
        </Link>
      </h2>
      {item.excerpt ? <p className="aic-explore-lead-text">{withEllipsis(item.excerpt)}</p> : null}
      <div className="aic-explore-lead-foot">
        <Link to={profilePath(item.author.username)} className="aic-explore-author">
          <Avatar
            name={nameOf(item.author)}
            src={item.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
          {nameOf(item.author)}
        </Link>
        <time dateTime={date}>{formatDay(date)}</time>
        <SaveButton kind="article" id={item.id} />
      </div>
    </article>
  );
}

export function ArticleRow({ item, interestIds }: ItemProps<ArticleSummary>) {
  return (
    <ListRow kind="article">
      <div className="aic-row-text">
        <h3 className="aic-row-title">
          <Link to={articlePath(item.id)} className="aic-row-link">
            {item.title}
          </Link>
        </h3>
        {item.excerpt ? <p className="aic-row-excerpt">{item.excerpt}</p> : null}
        <ListRowByLine
          tag={reasonTag(item.tags, interestIds)}
          tagHref={articleTagHref}
          author={item.author}
          date={item.published_at ?? item.created_at}
        />
      </div>
      <ArticleCover url={item.cover_image_url} className="aic-explore-cover" />
      <SaveButton kind="article" id={item.id} />
    </ListRow>
  );
}

interface SectionProps {
  id: string;
  title: string;
  linkTo?: string;
  linkLabel?: string;
  children: ReactNode;
}

export function ExploreSection({ id, title, linkTo, linkLabel, children }: SectionProps) {
  return (
    <section className="aic-explore-section" aria-labelledby={id}>
      <div className="aic-rec-widget-header">
        <h2 id={id} className="aic-card-title mb-0">
          {title}
        </h2>
        {linkTo ? (
          <Link to={linkTo} className="aic-rec-see-all">
            {linkLabel}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}
