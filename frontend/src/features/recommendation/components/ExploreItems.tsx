import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArticleIcon, Avatar, IssueIcon } from '@/components/ui';
import { ArticleCover, articleListFilterPath, articlePath } from '@features/article';
import { formatCountLabel, issueListFilterPath, issuePath } from '@features/issue';
import type { ArticleSummary, TagResponse } from '@/types/article';
import type { UserSummary } from '@/types/feed';
import type { IssueSummary } from '@/types/issue';
import { formatDay } from '@shared/utils/date';
import { profilePath } from '@shared/utils/paths';

/** The tag that explains the suggestion: one of the member's interests, else the first one. */
function reasonTag(tags: TagResponse[], interestIds: ReadonlySet<string>): TagResponse | undefined {
  return tags.find((tag) => interestIds.has(tag.id)) ?? tags[0];
}

const nameOf = (author: UserSummary) => author.display_name || author.username;

const solutionLabel = (count: number) =>
  count === 0 ? 'No solutions' : formatCountLabel(count, 'solution', 'solutions');
const replyLabel = (count: number) =>
  count === 0 ? 'No replies' : formatCountLabel(count, 'reply', 'replies');

interface ByLineProps {
  tag: TagResponse | undefined;
  tagHref: (tagId: string) => string;
  author: UserSummary;
  date: string;
}

function ByLine({ tag, tagHref, author, date }: ByLineProps) {
  return (
    <p className="aic-explore-by">
      {tag ? (
        <>
          <Link to={tagHref(tag.id)} className="aic-explore-tag">
            #{tag.name}
          </Link>{' '}
        </>
      ) : null}
      by {nameOf(author)}, <time dateTime={date}>{formatDay(date)}</time>
    </p>
  );
}

const articleTagHref = (tagId: string) => articleListFilterPath({ tagId });
const issueTagHref = (tagId: string) => issueListFilterPath({ tagId });

interface ItemProps<T> {
  item: T;
  interestIds: ReadonlySet<string>;
}

/** The newest suggested article, set large, with its cover when it has one. */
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
            <Link to={articleTagHref(tag.id)} className="aic-explore-tag">
              #{tag.name}
            </Link>
          </>
        ) : null}
      </p>
      <h2 className="aic-explore-lead-title">
        <Link to={articlePath(item.id)} className="aic-explore-link">
          {item.title}
        </Link>
      </h2>
      {item.excerpt ? <p className="aic-explore-lead-text">{item.excerpt}</p> : null}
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
      </div>
    </article>
  );
}

/** One issue: the question on the left, how far its answers are on the right. */
export function IssueRow({ item, interestIds }: ItemProps<IssueSummary>) {
  return (
    <article className="aic-explore-issue">
      <div className="aic-explore-text">
        <h3 className="aic-explore-title">
          <Link to={issuePath(item.id)} className="aic-explore-link">
            {item.title}
          </Link>
        </h3>
        <ByLine
          tag={reasonTag(item.tags, interestIds)}
          tagHref={issueTagHref}
          author={item.author}
          date={item.created_at}
        />
      </div>
      <p className="aic-explore-issue-state">
        <span className={item.solution_count === 0 ? 'is-unsolved' : undefined}>
          {item.status === 'closed' ? 'Closed' : solutionLabel(item.solution_count)}
        </span>
        <span>{replyLabel(item.reply_count)}</span>
      </p>
    </article>
  );
}

interface RowProps {
  kind: 'article' | 'issue';
  children: ReactNode;
}

function Row({ kind, children }: RowProps) {
  const TypeIcon = kind === 'article' ? ArticleIcon : IssueIcon;
  return (
    <article className={`aic-explore-row is-${kind}`}>
      <span className="aic-rec-item-tile">
        <TypeIcon size={20} aria-hidden="true" />
        <span className="visually-hidden">{kind === 'article' ? 'Article' : 'Issue'}</span>
      </span>
      {children}
    </article>
  );
}

export function ArticleRow({ item, interestIds }: ItemProps<ArticleSummary>) {
  return (
    <Row kind="article">
      <div className="aic-explore-text">
        <h3 className="aic-explore-title">
          <Link to={articlePath(item.id)} className="aic-explore-link">
            {item.title}
          </Link>
        </h3>
        {item.excerpt ? <p className="aic-explore-excerpt">{item.excerpt}</p> : null}
        <ByLine
          tag={reasonTag(item.tags, interestIds)}
          tagHref={articleTagHref}
          author={item.author}
          date={item.published_at ?? item.created_at}
        />
      </div>
      <ArticleCover url={item.cover_image_url} className="aic-explore-cover" />
    </Row>
  );
}

/** An issue among articles in the mixed list. */
export function MixedIssueRow({ item, interestIds }: ItemProps<IssueSummary>) {
  return (
    <Row kind="issue">
      <div className="aic-explore-text">
        <h3 className="aic-explore-title">
          <Link to={issuePath(item.id)} className="aic-explore-link">
            {item.title}
          </Link>
        </h3>
        <p className="aic-explore-excerpt">
          {item.status === 'closed' ? 'Closed, ' : ''}
          {solutionLabel(item.solution_count)}, {replyLabel(item.reply_count).toLowerCase()}
        </p>
        <ByLine
          tag={reasonTag(item.tags, interestIds)}
          tagHref={issueTagHref}
          author={item.author}
          date={item.created_at}
        />
      </div>
    </Row>
  );
}

export function ExploreSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="aic-explore-row">
          <span className="aic-skeleton aic-explore-skeleton-tile" />
          <div className="aic-explore-text">
            <span className="aic-skeleton" style={{ width: '64%', height: '1.25rem' }} />
            <span className="aic-skeleton" style={{ width: '92%' }} />
            <span className="aic-skeleton" style={{ width: '38%' }} />
          </div>
        </div>
      ))}
    </div>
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
