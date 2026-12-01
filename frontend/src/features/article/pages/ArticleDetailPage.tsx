import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, EmptyState, ErrorAlert, MarkdownContent } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import { deleteArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticle } from '../hooks/articleQueries';
import {
  articleEditPath,
  articleListFilterPath,
  authorProfilePath,
  formatArticleEditedTooltip,
  formatArticleTimestamp,
} from '../utils/articleFormat';

function ArticleDetailSkeleton() {
  return (
    <div className="aic-card aic-reading-width" aria-busy="true" aria-label="Loading article">
      <span className="aic-skeleton mb-3" style={{ width: '120px', height: '1.25rem' }} />
      <span className="aic-skeleton mb-3" style={{ width: '78%', height: '1.75rem' }} />
      <div className="d-flex align-items-center gap-2 mb-4">
        <span className="aic-skeleton aic-skeleton-circle" />
        <span className="aic-skeleton" style={{ width: '180px' }} />
      </div>
      <span className="aic-skeleton mb-2" style={{ width: '100%' }} />
      <span className="aic-skeleton mb-2" style={{ width: '94%' }} />
      <span className="aic-skeleton mb-2" style={{ width: '88%' }} />
      <span className="aic-skeleton" style={{ width: '62%' }} />
    </div>
  );
}

/**
 * Full article reader with shared safe Markdown rendering, topic/tag filter links, and
 * author-only edit/delete actions (board 11, FR-08, FR-24, FR-25, FR-26).
 */
export function ArticleDetailPage() {
  const { articleId } = useParams<{ articleId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useArticle(articleId);

  const deletingRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (query.isPending) {
    return (
      <div className="aic-page-main aic-reading-width">
        <div className="mb-2">
          <Link to="/articles" className="aic-pill aic-pill-sm">
            ← Back to articles
          </Link>
        </div>
        <ArticleDetailSkeleton />
      </div>
    );
  }

  const notFound = query.isError && query.error instanceof ApiError && query.error.status === 404;

  if (notFound) {
    return (
      <div className="aic-page-main aic-reading-width">
        <div className="aic-card">
          <EmptyState
            title="This article isn't available"
            description="It may have been deleted by its author."
            action={
              <Link to="/articles" className="btn btn-primary btn-sm">
                Back to articles
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  if (!query.data) {
    return (
      <div className="aic-page-main aic-reading-width">
        <ErrorAlert
          title="Could not load the article"
          message="Check your connection and try again."
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      </div>
    );
  }

  const article = query.data;
  const authorName = article.author.display_name || article.author.username;
  const authorHref = authorProfilePath(article.author.username);
  const displayDate = article.published_at ?? article.created_at;
  const editedTooltip = formatArticleEditedTooltip(article.edited_at);
  // Only the author sees Edit and Delete (FR-08); platform admins have no bypass.
  const isAuthor = Boolean(user && user.id === article.author.id);

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteArticle(article.id);
      queryClient.removeQueries({ queryKey: articleKeys.detail(article.id), exact: true });
      void queryClient.invalidateQueries({ queryKey: articleKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: articleKeys.userArticles(article.author.id) });
      navigate('/articles', { replace: true });
    } catch {
      deletingRef.current = false;
      setDeleting(false);
      setConfirmDelete(false);
      setDeleteError('The article was not deleted. Your content is intact; try again.');
    }
  };

  return (
    <div className="aic-page-main aic-reading-width">
      <div className="d-flex align-items-center justify-content-between gap-2">
        <Link to="/articles" className="aic-pill aic-pill-sm">
          ← Back to articles
        </Link>
      </div>

      {deleteError ? (
        <ErrorAlert
          message={deleteError}
          onRetry={() => setConfirmDelete(true)}
          onDismiss={() => setDeleteError(null)}
        />
      ) : null}

      <article className="aic-card aic-article-detail">
        <header className="aic-article-detail-head">
          {article.topic ? (
            <div className="mb-2">
              <Link
                to={articleListFilterPath({ topicId: article.topic.id })}
                className="aic-topic-chip"
              >
                {article.topic.name}
              </Link>
            </div>
          ) : null}

          <h1 className="aic-article-detail-title">{article.title}</h1>

          <div className="aic-article-detail-bar">
            <div className="aic-article-detail-author">
              <Link
                to={authorHref}
                className="d-inline-flex flex-shrink-0"
                tabIndex={-1}
                aria-hidden="true"
              >
                <Avatar
                  name={authorName}
                  src={article.author.avatar_url}
                  size="md"
                  tone="accent"
                  decorative
                />
              </Link>
              <div className="min-w-0">
                <div className="d-flex flex-wrap align-items-baseline gap-2">
                  <Link to={authorHref} className="aic-post-link fw-semibold">
                    {authorName}
                  </Link>
                  <span className="aic-article-handle">u/{article.author.username}</span>
                </div>
                <p className="aic-article-detail-meta">
                  <span>
                    Published{' '}
                    <time dateTime={displayDate}>{formatArticleTimestamp(displayDate)}</time>
                  </span>
                  {article.edited_at ? (
                    <span className="aic-post-edited" title={editedTooltip}>
                      {' '}
                      · edited
                    </span>
                  ) : null}
                </p>
              </div>
            </div>

            {isAuthor ? (
              <div className="aic-article-detail-actions">
                <Link to={articleEditPath(article.id)} className="btn aic-btn-surface btn-sm">
                  Edit
                </Link>
                <button
                  type="button"
                  className="btn aic-btn-danger-soft btn-sm"
                  onClick={() => {
                    setDeleteError(null);
                    setConfirmDelete(true);
                  }}
                >
                  Delete
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <hr className="aic-article-divider" />

        <MarkdownContent content={article.body_md} className="aic-article-detail-body" />

        {article.tags.length > 0 ? (
          <footer className="aic-article-detail-tags" aria-label="Article tags">
            {article.tags.map((tag) => (
              <Link
                key={tag.id}
                to={articleListFilterPath({ tagId: tag.id })}
                className="aic-tag aic-tag-link"
              >
                {tag.name}
              </Link>
            ))}
          </footer>
        ) : null}
      </article>

      <ConfirmModal
        isOpen={confirmDelete}
        title="Delete this article?"
        description="This article will be permanently removed for everyone. This can't be undone."
        confirmLabel="Delete article"
        variant="danger"
        isConfirming={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
