import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { ArticleSummary } from '@/types/article';
import {
  articleListFilterPath,
  articlePath,
  authorProfilePath,
  formatArticleEditedTooltip,
  formatArticlePublishedDate,
} from '../utils/articleFormat';

export interface ArticleSummaryCardProps {
  article: ArticleSummary;
  headingLevel?: 'h2' | 'h3';
}

export function ArticleCardSkeleton() {
  return (
    <div className="aic-card aic-skeleton-card" aria-hidden="true">
      <div className="d-flex align-items-center gap-2 mb-3">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '160px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '72%', height: '1rem' }} />
      <span className="aic-skeleton mb-2" style={{ width: '96%' }} />
      <span className="aic-skeleton mb-3" style={{ width: '64%' }} />
      <span className="aic-skeleton" style={{ width: '40%' }} />
    </div>
  );
}

/** Article summary card used on the main articles list (board 10) and profile Articles tab. */
export function ArticleSummaryCard({ article, headingLevel = 'h2' }: ArticleSummaryCardProps) {
  const authorName = article.author.display_name || article.author.username;
  const authorHref = authorProfilePath(article.author.username);
  const detailHref = articlePath(article.id);
  const displayDate = article.published_at ?? article.created_at;
  const editTooltip = formatArticleEditedTooltip(article.edited_at);
  const Heading = headingLevel;

  return (
    <article className="aic-card aic-article-card">
      <header className="aic-article-card-head">
        <Link
          to={authorHref}
          className="d-inline-flex flex-shrink-0"
          tabIndex={-1}
          aria-hidden="true"
        >
          <Avatar
            name={authorName}
            src={article.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
        </Link>
        <div className="aic-article-card-author">
          <Link to={authorHref} className="aic-post-link fw-semibold">
            {authorName}
          </Link>
          <span className="aic-article-handle">u/{article.author.username}</span>
        </div>
        <div className="aic-article-card-date">
          <time dateTime={displayDate}>{formatArticlePublishedDate(displayDate)}</time>
          {article.edited_at ? (
            <span className="aic-post-edited" title={editTooltip}>
              {' '}
              · edited
            </span>
          ) : null}
        </div>
      </header>

      <Heading className="aic-article-card-title">
        <Link to={detailHref} className="aic-article-title-link">
          {article.title}
        </Link>
      </Heading>

      {article.excerpt ? <p className="aic-article-card-excerpt">{article.excerpt}</p> : null}

      <footer className="aic-article-card-footer">
        <div className="aic-article-taxonomy">
          {article.topic ? (
            <Link
              to={articleListFilterPath({ topicId: article.topic.id })}
              className="aic-topic-chip"
            >
              {article.topic.name}
            </Link>
          ) : null}
          {article.tags.map((tag) => (
            <Link
              key={tag.id}
              to={articleListFilterPath({ tagId: tag.id })}
              className="aic-tag aic-tag-link"
            >
              {tag.name}
            </Link>
          ))}
        </div>

        <Link
          to={detailHref}
          className="aic-article-read-link"
          aria-label={`Read article: ${article.title}`}
        >
          Read article →
        </Link>
      </footer>
    </article>
  );
}
