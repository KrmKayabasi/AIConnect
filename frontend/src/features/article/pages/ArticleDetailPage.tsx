import { useArticleArrival } from '../hooks/useArticleTransition';
import { QuoteTool } from '@/components/studio/QuoteTool';
import { readKey } from '@/components/studio/studio';
import { Reader } from '@/components/studio/Reader';
import { SaveButton } from '@/components/studio/SaveButton';
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  BackIcon,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  MarkdownContent,
  OwnerMenu,
  ShareIcon,
} from '@/components/ui';
import { useAuth, useProfile } from '@features/account';
import { FollowButton, ShareDialog, useFollowToggle } from '@features/feed';
import { ApiError } from '@shared/api/client';
import type { UserSummary } from '@/types/feed';
import type { PublicProfileResponse } from '@/types/account';
import { profilePath } from '@shared/utils/paths';
import { formatDate } from '@shared/utils/date';
import { deleteArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticle } from '../hooks/articleQueries';
import { useArticleOutline } from '../hooks/useArticleOutline';
import {
  articleEditPath,
  articleImageUrls,
  articleListFilterPath,
  articlePath,
  formatArticleEditedTooltip,
  readingMinutes,
} from '../utils/articleFormat';

function ArticleDetailSkeleton() {
  return (
    <div className="aic-article-sheet" aria-busy="true" aria-label="Loading article">
      <span className="aic-skeleton mb-3" style={{ width: '120px' }} />
      <span className="aic-skeleton mb-2" style={{ width: '86%', height: '2rem' }} />
      <span className="aic-skeleton mb-4" style={{ width: '58%', height: '2rem' }} />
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

function FollowAuthor({ profile }: { profile: PublicProfileResponse }) {
  const follow = useFollowToggle({
    userId: profile.id,
    displayName: profile.display_name || profile.username,
    followed: profile.followed_by_me,
    followerCount: profile.follower_count,
  });
  return <FollowButton follow={follow} size="sm" />;
}

/** "About the author" in the rail: name, handle, bio and Follow (not on your own article). */
function AuthorCard({ author, isSelf }: { author: UserSummary; isSelf: boolean }) {
  const profile = useProfile(author.username);
  const name = author.display_name || author.username;
  const href = profilePath(author.username);
  return (
    <section className="aic-card aic-article-author-card" aria-label="About the author">
      <div className="aic-article-author-card-head">
        <Avatar name={name} src={author.avatar_url} size="md" tone="accent" decorative />
        <div className="min-w-0">
          <Link to={href} className="aic-article-author-card-name">
            {name}
          </Link>
          <span className="aic-article-author-card-handle">@{author.username}</span>
        </div>
      </div>
      {profile.data?.bio ? <p className="aic-article-author-card-bio">{profile.data.bio}</p> : null}
      {!isSelf && profile.data ? <FollowAuthor profile={profile.data} /> : null}
    </section>
  );
}

/**
 * The article reader (Paper R7, FR-08, FR-24, FR-25, FR-26): breadcrumb, title, byline with
 * reading time, Share and the author's ··· menu, the shared safe Markdown body and its tags.
 * The right rail has "On this page" for longer articles and a card about the author.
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
  const [shareOpen, setShareOpen] = useState(false);
  const sheet = useArticleArrival(query.data?.id);
  const location = useLocation();
  const bodyRef = useRef<HTMLDivElement>(null);
  const outline = useArticleOutline(bodyRef, query.data?.body_md ?? '');

  if (query.isPending) {
    return (
      <div className="aic-article-layout">
        <div className="aic-article-column">
          <ArticleDetailSkeleton />
        </div>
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
  const authorHref = profilePath(article.author.username);
  const displayDate = article.published_at ?? article.created_at;
  const editedTooltip = formatArticleEditedTooltip(article.edited_at);
  const minutes = readingMinutes(article.body_md);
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
    <div className="aic-article-layout">
      <div className="aic-article-column">
        <nav className="aic-breadcrumb" aria-label="Breadcrumb">
          <Link to="/articles">
            <BackIcon size={14} aria-hidden="true" />
            Articles
          </Link>
          {article.topic ? (
            <>
              <span aria-hidden="true">/</span>
              <Link to={articleListFilterPath({ topicId: article.topic.id })} className="is-topic">
                {article.topic.name}
              </Link>
            </>
          ) : null}
          <Reader
            key={article.id}
            author={authorName}
            startOpen={new URLSearchParams(location.search).get('reader') === '1'}
            progressKey={user ? readKey(user.id, article.id) : undefined}
            imageUrls={articleImageUrls(article.media)}
            title={article.title}
            content={article.body_md}
            byline={authorName + ' · ' + minutes + ' min read'}
          />
        </nav>

        {deleteError ? (
          <ErrorAlert
            message={deleteError}
            onRetry={() => setConfirmDelete(true)}
            onDismiss={() => setDeleteError(null)}
          />
        ) : null}

        <article ref={sheet} className="aic-article-sheet aic-article-detail">
          <header className="aic-article-detail-head">
            <h1 className="aic-article-detail-title">{article.title}</h1>

            <div className="aic-article-byline">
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
              <div className="aic-article-byline-text">
                <div className="aic-article-byline-name">
                  <Link to={authorHref} className="aic-post-link fw-semibold">
                    {authorName}
                  </Link>
                  <span className="aic-article-handle">@{article.author.username}</span>
                </div>
                <p className="aic-article-detail-meta">
                  <time dateTime={displayDate}>{formatDate(displayDate)}</time>
                  <span> · {minutes} min read</span>
                  {article.edited_at ? (
                    <span title={editedTooltip}> · Edited {formatDate(article.edited_at)}</span>
                  ) : null}
                </p>
              </div>

              <div className="aic-article-byline-actions">
                <SaveButton kind="article" id={article.id} />
                <button
                  type="button"
                  className="aic-pill-button"
                  onClick={() => setShareOpen(true)}
                >
                  <ShareIcon size={16} aria-hidden="true" />
                  Share
                </button>
                {isAuthor ? (
                  <OwnerMenu
                    label="More actions for this article"
                    noun="article"
                    path={articlePath(article.id)}
                    editPath={articleEditPath(article.id)}
                    onDelete={() => {
                      setDeleteError(null);
                      setConfirmDelete(true);
                    }}
                  />
                ) : null}
              </div>
            </div>
          </header>

          <QuoteTool title={article.title} author={authorName} root={bodyRef} />
          <div ref={bodyRef}>
            <MarkdownContent
              content={article.body_md}
              className="aic-article-detail-body"
              imageUrls={articleImageUrls(article.media)}
            />
          </div>

          {article.tags.length > 0 ? (
            <footer className="aic-article-detail-tags" aria-label="Article tags">
              {article.tags.map((tag) => (
                <Link
                  key={tag.id}
                  to={articleListFilterPath({ tagId: tag.id })}
                  className="aic-tag-pill"
                  aria-label={tag.name}
                >
                  #{tag.name}
                </Link>
              ))}
            </footer>
          ) : null}
        </article>
      </div>

      <aside className="aic-article-aside" aria-label="About this article">
        {outline.items.length >= 2 ? (
          <nav className="aic-article-toc" aria-labelledby="article-toc-title">
            <h2 id="article-toc-title" className="aic-article-toc-title">
              On this page
            </h2>
            <ul>
              {outline.items.map((item) => (
                <li key={item.id} className={item.level === 3 ? 'is-sub' : undefined}>
                  <a
                    href={`#${item.id}`}
                    aria-current={outline.activeId === item.id ? 'location' : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(item.id)?.scrollIntoView({ block: 'start' });
                      history.replaceState(null, '', `#${item.id}`);
                    }}
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <AuthorCard author={article.author} isSelf={isAuthor} />
      </aside>

      <ShareDialog
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        path={articlePath(article.id)}
        text={article.title}
        noun="article"
      />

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
