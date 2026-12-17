import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BackIcon,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  MarkdownSplitEditor,
  TagPicker,
  sameSortedTagIds,
  type MarkdownEditorTab,
} from '@/components/ui';
import {
  ARTICLE_BODY_MAX_LENGTH,
  ARTICLE_BODY_MIN_LENGTH,
  ARTICLE_MAX_TAGS,
  ARTICLE_MIN_TAGS,
  ARTICLE_TITLE_MAX_LENGTH,
  ARTICLE_TITLE_MIN_LENGTH,
} from '@/config/articles';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import { useLeaveGuard } from '@shared/hooks/useLeaveGuard';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import { codePointLength } from '@shared/utils/validators';
import type { ArticleResponse, TagResponse, TopicResponse } from '@/types/article';
import { createArticle, updateArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticle, useArticleTags, useTopics } from '../hooks/articleQueries';
import { articlePath, readingMinutes } from '../utils/articleFormat';

export interface ArticleEditorPageProps {
  mode: 'create' | 'edit';
}

type ArticleFieldKey = 'title' | 'body_md' | 'topic_id' | 'tag_ids';

type FieldErrors = Partial<Record<ArticleFieldKey, string | null>>;

function validateArticleTitle(value: string): string | null {
  const trimmed = value.trim();
  if (codePointLength(trimmed) < ARTICLE_TITLE_MIN_LENGTH) {
    return 'Title is required.';
  }
  if (codePointLength(trimmed) > ARTICLE_TITLE_MAX_LENGTH) {
    return `Title must be at most ${ARTICLE_TITLE_MAX_LENGTH} characters.`;
  }
  return null;
}

function validateArticleBody(value: string): string | null {
  const trimmed = value.trim();
  if (codePointLength(trimmed) < ARTICLE_BODY_MIN_LENGTH) {
    return 'Article body is required.';
  }
  if (codePointLength(trimmed) > ARTICLE_BODY_MAX_LENGTH) {
    return `Article body must be at most ${ARTICLE_BODY_MAX_LENGTH} characters.`;
  }
  return null;
}

function validateArticleTopic(value: string): string | null {
  return value ? null : 'Select a topic.';
}

function validateArticleTags(tags: readonly TagResponse[]): string | null {
  if (tags.length < ARTICLE_MIN_TAGS) {
    return `Choose at least ${ARTICLE_MIN_TAGS} existing tag.`;
  }
  if (tags.length > ARTICLE_MAX_TAGS) {
    return `Choose at most ${ARTICLE_MAX_TAGS} tags.`;
  }
  return null;
}

function extractArticleApiFieldErrors(error: ApiError): FieldErrors {
  const next: FieldErrors = {};
  for (const [rawField, message] of Object.entries(error.fieldErrors)) {
    const baseField = rawField.split('.')[0];
    if (
      baseField === 'title' ||
      baseField === 'body_md' ||
      baseField === 'topic_id' ||
      baseField === 'tag_ids'
    ) {
      next[baseField] ??= message;
    }
  }
  return next;
}

interface ArticleEditorFormProps {
  mode: 'create' | 'edit';
  initialArticle?: ArticleResponse;
  topics: TopicResponse[];
  tags: TagResponse[];
  taxonomyLoading: boolean;
  taxonomyError: boolean;
  taxonomyRefetching: boolean;
  onRetryTaxonomy: () => void;
}

function ArticleEditorForm({
  mode,
  initialArticle,
  topics,
  tags,
  taxonomyLoading,
  taxonomyError,
  taxonomyRefetching,
  onRetryTaxonomy,
}: ArticleEditorFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const initialTitle = initialArticle?.title ?? '';
  const initialBody = initialArticle?.body_md ?? '';
  const initialTopicId = initialArticle?.topic?.id ?? '';
  const initialTags = initialArticle?.tags ?? [];

  const [title, setTitle] = useState(initialTitle);
  const [bodyMd, setBodyMd] = useState(initialBody);
  const [topicId, setTopicId] = useState(initialTopicId);
  const [selectedTags, setSelectedTags] = useState<TagResponse[]>(initialTags);
  const [activeTab, setActiveTab] = useState<MarkdownEditorTab>('write');

  const [touched, setTouched] = useState<Partial<Record<ArticleFieldKey, boolean>>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const pendingFocusFieldsRef = useRef<ArticleFieldKey[]>([]);
  const [focusSeq, setFocusSeq] = useState(0);

  useEffect(() => {
    void focusSeq;
    if (isSubmitting || pendingFocusFieldsRef.current.length === 0) {
      return;
    }
    const fields = pendingFocusFieldsRef.current;
    if (!isDesktop && fields[0] === 'body_md' && activeTab !== 'write') {
      setActiveTab('write');
      return;
    }
    pendingFocusFieldsRef.current = [];
    focusFirstInvalidField(formRef.current, fields);
  }, [isSubmitting, focusSeq, activeTab, isDesktop]);

  const titleClientError = validateArticleTitle(title);
  const bodyClientError = validateArticleBody(bodyMd);
  const topicClientError = validateArticleTopic(topicId);
  const tagsClientError = validateArticleTags(selectedTags);

  const titleError =
    apiFieldErrors.title ?? (hasAttemptedSubmit || touched.title ? titleClientError : null);
  const bodyError =
    apiFieldErrors.body_md ?? (hasAttemptedSubmit || touched.body_md ? bodyClientError : null);
  const topicError =
    apiFieldErrors.topic_id ?? (hasAttemptedSubmit || touched.topic_id ? topicClientError : null);
  const tagsError =
    apiFieldErrors.tag_ids ?? (hasAttemptedSubmit || touched.tag_ids ? tagsClientError : null);

  const isDirty =
    mode === 'create'
      ? title.trim().length > 0 ||
        bodyMd.trim().length > 0 ||
        topicId !== '' ||
        selectedTags.length > 0
      : title !== initialTitle ||
        bodyMd !== initialBody ||
        topicId !== initialTopicId ||
        !sameSortedTagIds(selectedTags, initialTags);

  const guard = useLeaveGuard(isDirty && !isSubmitting);

  const topicChoices =
    initialArticle?.topic && !topics.some((topic) => topic.id === initialArticle.topic?.id)
      ? [initialArticle.topic, ...topics]
      : topics;

  const titleLength = codePointLength(title);

  const handleAddTag = (tag: TagResponse) => {
    setSelectedTags((prev) => [...prev, tag]);
    setTouched((prev) => ({ ...prev, tag_ids: true }));
    if (apiFieldErrors.tag_ids) {
      setApiFieldErrors((prev) => ({ ...prev, tag_ids: null }));
    }
  };

  const handleRemoveTag = (tagId: string) => {
    setSelectedTags((prev) => prev.filter((tag) => tag.id !== tagId));
    setTouched((prev) => ({ ...prev, tag_ids: true }));
    if (apiFieldErrors.tag_ids) {
      setApiFieldErrors((prev) => ({ ...prev, tag_ids: null }));
    }
  };

  const backHref = mode === 'edit' && initialArticle ? articlePath(initialArticle.id) : '/articles';

  const handleCancelClick = () => {
    if (isDirty) {
      setShowDiscardModal(true);
      return;
    }
    navigate(backHref);
  };

  const handleConfirmDiscard = () => {
    setShowDiscardModal(false);
    if (guard.isBlocked) {
      guard.proceed();
      return;
    }
    guard.allowNextNavigation();
    navigate(backHref);
  };

  const handleDismissDiscard = () => {
    setShowDiscardModal(false);
    if (guard.isBlocked) {
      guard.stay();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || taxonomyLoading) {
      return;
    }

    setHasAttemptedSubmit(true);
    setSubmitError(null);
    setApiFieldErrors({});

    const invalidFields: ArticleFieldKey[] = [];
    if (titleClientError) {
      invalidFields.push('title');
    }
    if (bodyClientError) {
      invalidFields.push('body_md');
    }
    if (topicClientError) {
      invalidFields.push('topic_id');
    }
    if (tagsClientError) {
      invalidFields.push('tag_ids');
    }

    if (invalidFields.length > 0) {
      if (!isDesktop && invalidFields[0] === 'body_md') {
        setActiveTab('write');
      }
      pendingFocusFieldsRef.current = invalidFields;
      setFocusSeq((n) => n + 1);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload = {
      title,
      body_md: bodyMd,
      topic_id: topicId,
      tag_ids: selectedTags.map((tag) => tag.id),
    };

    try {
      const saved =
        mode === 'edit' && initialArticle
          ? await updateArticle(initialArticle.id, payload)
          : await createArticle(payload);

      queryClient.setQueryData(articleKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: articleKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: articleKeys.userArticles(saved.author.id) });

      guard.allowNextNavigation();
      navigate(articlePath(saved.id), { replace: mode === 'edit' });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const mapped = extractArticleApiFieldErrors(caught);
        setApiFieldErrors(mapped);
        const order: ArticleFieldKey[] = ['title', 'body_md', 'topic_id', 'tag_ids'];
        const firstServerFields = order.filter((field) => Boolean(mapped[field]));
        if (firstServerFields.length > 0) {
          if (!isDesktop && firstServerFields[0] === 'body_md') {
            setActiveTab('write');
          }
          pendingFocusFieldsRef.current = firstServerFields;
          setFocusSeq((n) => n + 1);
        } else {
          setSubmitError(caught.detail || 'Check your inputs and try again.');
        }
      } else if (caught instanceof ApiError && caught.status === 403) {
        setSubmitError(caught.detail || 'Only the author can edit this article.');
      } else {
        setSubmitError('The article was not saved. Your draft text is kept; try again.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const words = bodyMd.trim() ? bodyMd.trim().split(/\s+/).length : 0;

  return (
    <div className="aic-article-editor-shell">
      <form ref={formRef} onSubmit={handleSubmit} noValidate>
        <header className="aic-article-editor-bar">
          <button
            type="button"
            className="aic-icon-button"
            aria-label="Back"
            onClick={handleCancelClick}
            disabled={isSubmitting}
          >
            <BackIcon size={18} aria-hidden="true" />
          </button>
          <div className="aic-article-editor-bar-title">
            <h1>{mode === 'edit' ? 'Edit article' : 'New article'}</h1>
            <span>{mode === 'edit' ? 'Published' : 'Not published yet'}</span>
          </div>
          <div className="aic-article-editor-header-actions">
            <button
              type="button"
              className="btn aic-btn-surface"
              onClick={handleCancelClick}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting || taxonomyLoading}
              aria-busy={isSubmitting || undefined}
            >
              {isSubmitting ? (
                <LoadingSpinner
                  size="sm"
                  variant="inherit"
                  label={mode === 'edit' ? 'Saving…' : 'Publishing…'}
                  showLabel
                  inline
                />
              ) : mode === 'edit' ? (
                'Save changes'
              ) : (
                'Publish article'
              )}
            </button>
          </div>
        </header>

        {taxonomyError ? (
          <ErrorAlert
            className="mb-3"
            title="Could not load topics or tags"
            message="Topics and tags are needed before saving. Your draft text is kept."
            onRetry={onRetryTaxonomy}
            isRetrying={taxonomyRefetching}
          />
        ) : null}

        {submitError ? (
          <ErrorAlert
            className="mb-3"
            message={submitError}
            onDismiss={() => setSubmitError(null)}
          />
        ) : null}

        <div className="aic-article-editor-grid">
          <div className="aic-article-sheet aic-article-editor-sheet">
            <FormField
              id="article-title"
              name="title"
              label="Title"
              wrapperClassName="aic-article-editor-title"
              type="text"
              value={title}
              maxLength={ARTICLE_TITLE_MAX_LENGTH}
              onChange={(event) => {
                setTitle(event.target.value);
                if (apiFieldErrors.title) {
                  setApiFieldErrors((prev) => ({ ...prev, title: null }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
              hint={`${titleLength} / ${ARTICLE_TITLE_MAX_LENGTH} characters.`}
              error={titleError}
              disabled={isSubmitting}
              placeholder="Title"
              required
            />

            <p className="aic-article-editor-stats" aria-live="polite">
              Markdown · {words.toLocaleString('en')} {words === 1 ? 'word' : 'words'} ·{' '}
              {readingMinutes(bodyMd)} min read
            </p>

            <MarkdownSplitEditor
              name="body_md"
              label="Markdown"
              value={bodyMd}
              maxLength={ARTICLE_BODY_MAX_LENGTH}
              onChange={(nextValue) => {
                setBodyMd(nextValue);
                if (apiFieldErrors.body_md) {
                  setApiFieldErrors((prev) => ({ ...prev, body_md: null }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, body_md: true }))}
              placeholder="Write your article in Markdown..."
              previewPlaceholder="Nothing to preview yet."
              error={bodyError}
              disabled={isSubmitting}
              required
              rows={14}
              isDesktop={isDesktop}
              activeTab={activeTab}
              onTabChange={setActiveTab}
            />
          </div>

          <aside className="aic-card aic-article-settings" aria-labelledby="article-settings-title">
            <h2 id="article-settings-title" className="aic-article-settings-title">
              Article settings
            </h2>
            <FormField
              as="select"
              id="article-topic"
              name="topic_id"
              label="Topic"
              wrapperClassName="mb-0"
              value={topicId}
              onChange={(event) => {
                setTopicId(event.target.value);
                setTouched((prev) => ({ ...prev, topic_id: true }));
                if (apiFieldErrors.topic_id) {
                  setApiFieldErrors((prev) => ({ ...prev, topic_id: null }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, topic_id: true }))}
              error={topicError}
              disabled={isSubmitting || taxonomyLoading}
              required
            >
              <option value="">{taxonomyLoading ? 'Loading topics…' : 'Select a topic...'}</option>
              {topicChoices.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </FormField>

            <TagPicker
              id="article-tag-select"
              name="tag_ids"
              label="Tags"
              allTags={tags}
              selectedTags={selectedTags}
              minTags={ARTICLE_MIN_TAGS}
              maxTags={ARTICLE_MAX_TAGS}
              isLoading={taxonomyLoading}
              disabled={isSubmitting}
              required
              error={tagsError}
              onAddTag={handleAddTag}
              onRemoveTag={handleRemoveTag}
              onSelectChange={() => {
                if (apiFieldErrors.tag_ids) {
                  setApiFieldErrors((prev) => ({ ...prev, tag_ids: null }));
                }
              }}
            />
          </aside>
        </div>
      </form>

      <ConfirmModal
        isOpen={guard.isBlocked || showDiscardModal}
        title="Discard unsaved changes?"
        description="Your edits to this article have not been saved yet."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onConfirm={handleConfirmDiscard}
        onCancel={handleDismissDiscard}
      />
    </div>
  );
}

/** Create (`/articles/new`) and edit (`/articles/:articleId/edit`) article editor (board 12). */
export function ArticleEditorPage({ mode }: ArticleEditorPageProps) {
  const { articleId } = useParams<{ articleId: string }>();
  const { user } = useAuth();
  const articleQuery = useArticle(mode === 'edit' ? articleId : undefined);
  const topicsQuery = useTopics();
  const tagsQuery = useArticleTags();

  const taxonomyLoading = topicsQuery.isPending || tagsQuery.isPending;
  const taxonomyError = topicsQuery.isError || tagsQuery.isError;
  const retryTaxonomy = () => {
    if (topicsQuery.isError) {
      void topicsQuery.refetch();
    }
    if (tagsQuery.isError) {
      void tagsQuery.refetch();
    }
  };

  if (mode === 'edit') {
    if (articleQuery.isPending) {
      return (
        <div className="aic-page-main aic-article-editor-shell">
          <div className="aic-card py-4" aria-busy="true" aria-label="Loading article editor">
            <LoadingSpinner size="md" label="Loading article..." showLabel />
          </div>
        </div>
      );
    }

    const notFound =
      articleQuery.isError &&
      articleQuery.error instanceof ApiError &&
      articleQuery.error.status === 404;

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

    if (!articleQuery.data) {
      return (
        <div className="aic-page-main aic-reading-width">
          <ErrorAlert
            title="Could not load the article"
            message="Check your connection and try again."
            onRetry={() => void articleQuery.refetch()}
            isRetrying={articleQuery.isRefetching}
          />
        </div>
      );
    }

    if (user && articleQuery.data.author.id !== user.id) {
      return (
        <div className="aic-page-main aic-reading-width">
          <div className="aic-card">
            <EmptyState
              title="Editing is limited to the author"
              description="Only the member who published this article can edit it."
              action={
                <Link to={articlePath(articleQuery.data.id)} className="btn btn-primary btn-sm">
                  Back to article
                </Link>
              }
            />
          </div>
        </div>
      );
    }
  }

  return (
    <ArticleEditorForm
      key={mode === 'edit' && articleQuery.data ? articleQuery.data.id : 'new'}
      mode={mode}
      initialArticle={mode === 'edit' ? articleQuery.data : undefined}
      topics={topicsQuery.data ?? []}
      tags={tagsQuery.data ?? []}
      taxonomyLoading={taxonomyLoading}
      taxonomyError={taxonomyError}
      taxonomyRefetching={topicsQuery.isRefetching || tagsQuery.isRefetching}
      onRetryTaxonomy={retryTaxonomy}
    />
  );
}
