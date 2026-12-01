import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  MarkdownContent,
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
import { focusFirstInvalidField } from '@shared/utils/navigation';
import { codePointLength } from '@shared/utils/validators';
import type { ArticleResponse, TagResponse, TopicResponse } from '@/types/article';
import { createArticle, updateArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticle, useArticleTags, useTopics } from '../hooks/articleQueries';
import { articlePath, useMediaQuery } from '../utils/articleFormat';

export interface ArticleEditorPageProps {
  mode: 'create' | 'edit';
}

type EditorTab = 'write' | 'preview';

type ArticleFieldKey = 'title' | 'body_md' | 'topic_id' | 'tag_ids';

type FieldErrors = Partial<Record<ArticleFieldKey, string | null>>;

function sameSortedTagIds(left: readonly TagResponse[], right: readonly TagResponse[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const leftSorted = left.map((tag) => tag.id).sort();
  const rightSorted = right.map((tag) => tag.id).sort();
  return leftSorted.every((id, index) => id === rightSorted[index]);
}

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

  const bodyFieldId = useId();
  const bodyHintId = `${bodyFieldId}-hint`;
  const bodyErrorId = `${bodyFieldId}-error`;
  const writeTabId = useId();
  const previewTabId = useId();

  const initialTitle = initialArticle?.title ?? '';
  const initialBody = initialArticle?.body_md ?? '';
  const initialTopicId = initialArticle?.topic?.id ?? '';
  const initialTags = initialArticle?.tags ?? [];

  const [title, setTitle] = useState(initialTitle);
  const [bodyMd, setBodyMd] = useState(initialBody);
  const [topicId, setTopicId] = useState(initialTopicId);
  const [selectedTags, setSelectedTags] = useState<TagResponse[]>(initialTags);
  const [selectedTagIdToAdd, setSelectedTagIdToAdd] = useState('');
  const [activeTab, setActiveTab] = useState<EditorTab>('write');

  const [touched, setTouched] = useState<Partial<Record<ArticleFieldKey, boolean>>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const writeTabRef = useRef<HTMLButtonElement | null>(null);
  const previewTabRef = useRef<HTMLButtonElement | null>(null);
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

  const selectedTagIds = new Set(selectedTags.map((tag) => tag.id));
  const availableTags = tags.filter((tag) => !selectedTagIds.has(tag.id));
  const atTagLimit = selectedTags.length >= ARTICLE_MAX_TAGS;

  const topicChoices =
    initialArticle?.topic && !topics.some((topic) => topic.id === initialArticle.topic?.id)
      ? [initialArticle.topic, ...topics]
      : topics;

  const titleLength = codePointLength(title);
  const bodyLength = codePointLength(bodyMd);
  const bodyDescribedBy = [bodyHintId, bodyError ? bodyErrorId : null].filter(Boolean).join(' ');

  const selectTabWithFocus = (nextTab: EditorTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'write') {
      writeTabRef.current?.focus();
    } else {
      previewTabRef.current?.focus();
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      if (event.key === 'Home') {
        selectTabWithFocus('write');
      } else if (event.key === 'End') {
        selectTabWithFocus('preview');
      } else {
        selectTabWithFocus(activeTab === 'write' ? 'preview' : 'write');
      }
    }
  };

  const handleAddTag = () => {
    if (!selectedTagIdToAdd || atTagLimit || isSubmitting) {
      return;
    }
    const found = tags.find((tag) => tag.id === selectedTagIdToAdd);
    if (!found || selectedTagIds.has(found.id)) {
      return;
    }
    setSelectedTags((prev) => [...prev, found]);
    setSelectedTagIdToAdd('');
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

  return (
    <div className="aic-page-main aic-article-editor-shell">
      <form ref={formRef} onSubmit={handleSubmit} noValidate>
        <header className="aic-page-header">
          <div>
            <h1 className="aic-page-title">
              {mode === 'edit' ? 'Edit article' : 'Write an article'}
            </h1>
            <p className="aic-card-text mb-0">
              Write Markdown and review the rendered preview before publishing.
            </p>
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

        <div className="aic-card aic-article-editor-card">
          <FormField
            id="article-title"
            name="title"
            label="Title"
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
            placeholder="Evaluating small language models"
            required
          />

          <div className="mb-3">
            {!isDesktop ? (
              <div role="tablist" aria-label="Editor view" className="aic-editor-tablist mb-2">
                <button
                  ref={writeTabRef}
                  type="button"
                  role="tab"
                  id={writeTabId}
                  aria-selected={activeTab === 'write'}
                  tabIndex={activeTab === 'write' ? 0 : -1}
                  className="aic-editor-tablist-tab"
                  onClick={() => setActiveTab('write')}
                  onKeyDown={handleTabKeyDown}
                >
                  Write
                </button>
                <button
                  ref={previewTabRef}
                  type="button"
                  role="tab"
                  id={previewTabId}
                  aria-selected={activeTab === 'preview'}
                  tabIndex={activeTab === 'preview' ? 0 : -1}
                  className="aic-editor-tablist-tab"
                  onClick={() => setActiveTab('preview')}
                  onKeyDown={handleTabKeyDown}
                >
                  Preview
                </button>
              </div>
            ) : null}

            <div className={isDesktop ? 'aic-article-split' : 'aic-article-tabbed'}>
              <div
                role={isDesktop ? undefined : 'tabpanel'}
                aria-labelledby={isDesktop ? undefined : writeTabId}
                hidden={!isDesktop && activeTab !== 'write'}
                className="aic-article-pane"
              >
                <div className="d-flex align-items-baseline justify-content-between gap-2 mb-1">
                  <label
                    htmlFor={bodyFieldId}
                    className="form-label small fw-medium mb-0 d-inline-flex align-items-center gap-1"
                  >
                    <span>Markdown</span>
                    <span className="text-danger" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <span id={bodyHintId} className="aic-editor-counter">
                    {bodyLength} / {ARTICLE_BODY_MAX_LENGTH}
                  </span>
                </div>

                <textarea
                  id={bodyFieldId}
                  name="body_md"
                  rows={14}
                  className={`form-control aic-article-textarea ${bodyError ? 'is-invalid' : ''}`.trim()}
                  value={bodyMd}
                  onChange={(event) => {
                    setBodyMd(event.target.value);
                    if (apiFieldErrors.body_md) {
                      setApiFieldErrors((prev) => ({ ...prev, body_md: null }));
                    }
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, body_md: true }))}
                  placeholder="Write your article in Markdown..."
                  aria-invalid={Boolean(bodyError) || undefined}
                  aria-describedby={bodyDescribedBy}
                  disabled={isSubmitting}
                  required
                />

                {bodyError ? (
                  <div id={bodyErrorId} className="invalid-feedback d-block">
                    {bodyError}
                  </div>
                ) : null}
              </div>

              <div
                role={isDesktop ? undefined : 'tabpanel'}
                aria-labelledby={isDesktop ? undefined : previewTabId}
                tabIndex={!isDesktop && activeTab === 'preview' ? 0 : undefined}
                hidden={!isDesktop && activeTab !== 'preview'}
                className="aic-article-pane"
              >
                <div className="aic-article-preview-label">Live preview</div>
                <div className="aic-article-preview-box">
                  <MarkdownContent content={bodyMd} emptyPlaceholder="Nothing to preview yet." />
                </div>
              </div>
            </div>
          </div>

          <div className="aic-article-taxonomy-fields">
            <FormField
              as="select"
              id="article-topic"
              name="topic_id"
              label="Topic"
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

            <div>
              <FormField
                as="select"
                id="article-tag-select"
                name="tag_ids"
                label="Tags"
                value={selectedTagIdToAdd}
                onChange={(event) => {
                  setSelectedTagIdToAdd(event.target.value);
                  if (apiFieldErrors.tag_ids) {
                    setApiFieldErrors((prev) => ({ ...prev, tag_ids: null }));
                  }
                }}
                hint={
                  atTagLimit
                    ? `${selectedTags.length} / ${ARTICLE_MAX_TAGS} selected · Remove a tag to add another.`
                    : `${selectedTags.length} / ${ARTICLE_MAX_TAGS} selected · Choose ${ARTICLE_MIN_TAGS}–${ARTICLE_MAX_TAGS} tags.`
                }
                error={tagsError}
                wrapperClassName="mb-2"
                disabled={
                  isSubmitting || taxonomyLoading || atTagLimit || availableTags.length === 0
                }
                required
              >
                <option value="">
                  {taxonomyLoading
                    ? 'Loading tags…'
                    : tags.length === 0
                      ? 'No tags available'
                      : atTagLimit
                        ? `Maximum of ${ARTICLE_MAX_TAGS} tags reached`
                        : availableTags.length === 0
                          ? 'All available tags selected'
                          : 'Choose a tag to add...'}
                </option>
                {availableTags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </FormField>

              <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
                  onClick={handleAddTag}
                  disabled={!selectedTagIdToAdd || atTagLimit || isSubmitting}
                >
                  + Add tag
                </button>
              </div>

              <div className="aic-article-selected-tags" aria-label="Selected tags">
                {selectedTags.length > 0 ? (
                  selectedTags.map((tag) => (
                    <span key={tag.id} className="aic-tag aic-tag-removable">
                      <span>{tag.name}</span>
                      <button
                        type="button"
                        className="aic-tag-remove"
                        aria-label={`Remove tag ${tag.name}`}
                        onClick={() => handleRemoveTag(tag.id)}
                        disabled={isSubmitting}
                      >
                        &times;
                      </button>
                    </span>
                  ))
                ) : (
                  <span className="small text-body-secondary">No tags selected yet.</span>
                )}
              </div>
            </div>
          </div>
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
