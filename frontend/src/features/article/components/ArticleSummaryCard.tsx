import { useArticleRow } from '../hooks/useArticleTransition';
import { SaveButton } from '@/components/studio/SaveButton';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { ArticleSummary } from '@/types/article';
import { profilePath } from '@shared/utils/paths';
import { formatDate } from '@shared/utils/date';
import {
  articleListFilterPath,
  articlePath,
  formatArticleEditedTooltip,
} from '../utils/articleFormat';
import { ArticleCover } from './ArticleCover';

export interface ArticleSummaryCardProps {
  article: ArticleSummary;
  headingLevel?: 'h2' | 'h3';
}

export function ArticleCardSkeleton() {
  return (
    <div className="aic-article-row aic-article-row-skeleton" aria-hidden="true">
      <span className="aic-skeleton" style={{ width: '120px' }} />
      <span className="aic-skeleton" style={{ width: '72%', height: '1.25rem' }} />
      <span className="aic-skeleton" style={{ width: '94%' }} />
      <div className="d-flex align-items-center gap-2">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '140px' }} />
      </div>
    </div>
  );
}

/**
 * One article in a list (Paper "ArticleListItem"): rows sit on one white surface split by
 * hairlines, so a page of articles reads like a table of contents. Topic and date on top, the
 * title, a two-line excerpt, then the author and tags, with the cover on the right when the text
 * has an image. The whole row opens the article; the
 * topic, author and tags keep their own links. Render rows inside `.aic-article-list`.
 */
export function ArticleSummaryCard({ article, headingLevel = 'h2' }: ArticleSummaryCardProps) {
  const authorName = article.author.display_name || article.author.username;
  const authorHref = profilePath(article.author.username);
  const displayDate = article.published_at ?? article.created_at;
  const Heading = headingLevel;
  const { row, depart } = useArticleRow(article.id);

  return (
    <article ref={row} className="aic-article-row">
      <div className="aic-article-row-meta">
        {article.topic ? (
          <>
            <Link
              to={articleListFilterPath({ topicId: article.topic.id })}
              className="aic-article-row-topic"
            >
              {article.topic.name}
            </Link>
            <span aria-hidden="true">·</span>
          </>
        ) : null}
        <time dateTime={displayDate}>{formatDate(displayDate)}</time>
        {article.edited_at ? (
          <span title={formatArticleEditedTooltip(article.edited_at)}>· edited</span>
        ) : null}
        <SaveButton kind="article" id={article.id} />
      </div>

      <Heading className="aic-article-row-title">
        <Link onClick={depart} to={articlePath(article.id)} className="aic-article-row-link">
          {article.title}
        </Link>
      </Heading>

      {article.excerpt ? <p className="aic-article-row-excerpt">{article.excerpt}</p> : null}

      <div className="aic-article-row-foot">
        <Link to={authorHref} className="aic-article-row-author">
          <Avatar
            name={authorName}
            src={article.author.avatar_url}
            size="sm"
            tone="accent"
            decorative
          />
          <span>{authorName}</span>
        </Link>
        {article.tags.length > 0 ? (
          <ul className="aic-article-row-tags" aria-label="Tags">
            {article.tags.map((tag) => (
              <li key={tag.id}>
                <Link to={articleListFilterPath({ tagId: tag.id })} className="aic-tag-pill">
                  #{tag.name}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <ArticleCover url={article.cover_image_url} className="aic-article-row-cover" />
    </article>
  );
}
