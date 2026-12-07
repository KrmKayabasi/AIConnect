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
  ISSUE_BODY_MAX_LENGTH,
  ISSUE_BODY_MIN_LENGTH,
  ISSUE_MAX_TAGS,
  ISSUE_MIN_TAGS,
  ISSUE_TITLE_MAX_LENGTH,
  ISSUE_TITLE_MIN_LENGTH,
} from '@/config/issues';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import { useLeaveGuard } from '@shared/hooks/useLeaveGuard';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import { codePointLength } from '@shared/utils/validators';
import type { TagResponse } from '@/types/article';
import type { IssueResponse } from '@/types/issue';
import { createIssue, updateIssue } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssue, useIssueTags } from '../hooks/issueQueries';
import { formatIssueError, issuePath } from '../utils/issueFormat';

export interface IssueEditorPageProps {
  mode: 'create' | 'edit';
}

type EditorTab = 'write' | 'preview';

type IssueFieldKey = 'title' | 'body_md' | 'tag_ids';

type FieldErrors = Partial<Record<IssueFieldKey, string | null>>;

function sameSortedTagIds(left: readonly TagResponse[], right: readonly TagResponse[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const leftSorted = left.map((tag) => tag.id).sort();
  const rightSorted = right.map((tag) => tag.id).sort();
  return leftSorted.every((id, index) => id === rightSorted[index]);
}

function validateIssueTitle(value: string): string | null {
  const trimmed = value.trim();
  if (codePointLength(trimmed) < ISSUE_TITLE_MIN_LENGTH) {
    return 'Title is required.';
  }
  if (codePointLength(trimmed) > ISSUE_TITLE_MAX_LENGTH) {
    return `Title must be at most ${ISSUE_TITLE_MAX_LENGTH} characters.`;
  }
  return null;
}

function validateIssueBody(value: string): string | null {
  const trimmed = value.trim();
  if (codePointLength(trimmed) < ISSUE_BODY_MIN_LENGTH) {
    return 'Description is required.';
  }
  if (codePointLength(trimmed) > ISSUE_BODY_MAX_LENGTH) {
    return `Description must be at most ${ISSUE_BODY_MAX_LENGTH} characters.`;
  }
  return null;
}

function validateIssueTags(tags: readonly TagResponse[]): string | null {
  if (tags.length < ISSUE_MIN_TAGS) {
    return `Choose at least ${ISSUE_MIN_TAGS} existing tag.`;
  }
  if (tags.length > ISSUE_MAX_TAGS) {
    return `Choose at most ${ISSUE_MAX_TAGS} tags.`;
  }
  return null;
}

function extractIssueApiFieldErrors(error: ApiError): FieldErrors {
  const next: FieldErrors = {};
  for (const [rawField, message] of Object.entries(error.fieldErrors)) {
    const baseField = rawField.split('.')[0];
    if (baseField === 'title' || baseField === 'body_md' || baseField === 'tag_ids') {
      next[baseField] ??= message;
    }
  }
  return next;
}

interface IssueEditorFormProps {
  mode: 'create' | 'edit';
  initialIssue?: IssueResponse;
  tags: TagResponse[];
  taxonomyLoading: boolean;
  taxonomyError: boolean;
  taxonomyRefetching: boolean;
  onRetryTaxonomy: () => void;
}

function IssueEditorForm({
  mode,
  initialIssue,
  tags,
  taxonomyLoading,
  taxonomyError,
  taxonomyRefetching,
  onRetryTaxonomy,
}: IssueEditorFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const bodyFieldId = useId();
  const bodyHintId = `${bodyFieldId}-hint`;
  const bodyErrorId = `${bodyFieldId}-error`;
  const writeTabId = useId();
  const previewTabId = useId();

  const initialTitle = initialIssue?.title ?? '';
  const initialBody = initialIssue?.body_md ?? '';
  const initialTags = initialIssue?.tags ?? [];

  const [title, setTitle] = useState(initialTitle);
  const [bodyMd, setBodyMd] = useState(initialBody);
  const [selectedTags, setSelectedTags] = useState<TagResponse[]>(initialTags);
  const [selectedTagIdToAdd, setSelectedTagIdToAdd] = useState('');
  const [activeTab, setActiveTab] = useState<EditorTab>('write');

  const [touched, setTouched] = useState<Partial<Record<IssueFieldKey, boolean>>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const writeTabRef = useRef<HTMLButtonElement | null>(null);
  const previewTabRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusFieldsRef = useRef<IssueFieldKey[]>([]);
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

  const titleClientError = validateIssueTitle(title);
  const bodyClientError = validateIssueBody(bodyMd);
  const tagsClientError = validateIssueTags(selectedTags);

  const titleError =
    apiFieldErrors.title ?? (hasAttemptedSubmit || touched.title ? titleClientError : null);
  const bodyError =
    apiFieldErrors.body_md ?? (hasAttemptedSubmit || touched.body_md ? bodyClientError : null);
  const tagsError =
    apiFieldErrors.tag_ids ?? (hasAttemptedSubmit || touched.tag_ids ? tagsClientError : null);

  const isDirty =
    mode === 'create'
      ? title.trim().length > 0 || bodyMd.trim().length > 0 || selectedTags.length > 0
      : title !== initialTitle ||
        bodyMd !== initialBody ||
        !sameSortedTagIds(selectedTags, initialTags);

  const guard = useLeaveGuard(isDirty && !isSubmitting);

  const selectedTagIds = new Set(selectedTags.map((tag) => tag.id));
  const availableTags = tags.filter((tag) => !selectedTagIds.has(tag.id));
  const atTagLimit = selectedTags.length >= ISSUE_MAX_TAGS;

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

  const backHref = mode === 'edit' && initialIssue ? issuePath(initialIssue.id) : '/issues';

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

    const invalidFields: IssueFieldKey[] = [];
    if (titleClientError) {
      invalidFields.push('title');
    }
    if (bodyClientError) {
      invalidFields.push('body_md');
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
      tag_ids: selectedTags.map((tag) => tag.id),
    };

    try {
      const saved =
        mode === 'edit' && initialIssue
          ? await updateIssue(initialIssue.id, payload)
          : await createIssue(payload);

      queryClient.setQueryData(issueKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(saved.author.id) });

      guard.allowNextNavigation();
      navigate(issuePath(saved.id), { replace: mode === 'edit' });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const mapped = extractIssueApiFieldErrors(caught);
        setApiFieldErrors(mapped);
        const order: IssueFieldKey[] = ['title', 'body_md', 'tag_ids'];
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
      } else if (caught instanceof ApiError && caught.status === 409) {
        if (mode === 'edit' && initialIssue) {
          void queryClient.invalidateQueries({ queryKey: issueKeys.detail(initialIssue.id) });
        }
        setSubmitError(
          caught.detail ||
            'This issue is closed and can no longer be edited. Reopen it first; your text is kept.',
        );
      } else {
        setSubmitError(
          formatIssueError(caught, 'The issue was not saved. Your draft text is kept; try again.'),
        );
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
            <h1 className="aic-page-title">{mode === 'edit' ? 'Edit issue' : 'Open an issue'}</h1>
            <p className="aic-card-text mb-0">
              Describe the technical problem in Markdown and tag relevant topics.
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
                  label={mode === 'edit' ? 'Saving…' : 'Opening…'}
                  showLabel
                  inline
                />
              ) : mode === 'edit' ? (
                'Save changes'
              ) : (
                'Open issue'
              )}
            </button>
          </div>
        </header>

        {taxonomyError ? (
          <ErrorAlert
            className="mb-3"
            title="Could not load tags"
            message="Tags are needed before saving. Your text is kept."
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
            id="issue-title"
            name="title"
            label="Title"
            type="text"
            value={title}
            maxLength={ISSUE_TITLE_MAX_LENGTH}
            onChange={(event) => {
              setTitle(event.target.value);
              if (apiFieldErrors.title) {
                setApiFieldErrors((prev) => ({ ...prev, title: null }));
              }
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
            hint={`${titleLength} / ${ISSUE_TITLE_MAX_LENGTH} characters.`}
            error={titleError}
            disabled={isSubmitting}
            placeholder="Why does recall drop on longer queries?"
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
                    <span>Description (Markdown)</span>
                    <span className="text-danger" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <span id={bodyHintId} className="aic-editor-counter">
                    {bodyLength} / {ISSUE_BODY_MAX_LENGTH}
                  </span>
                </div>

                <textarea
                  id={bodyFieldId}
                  name="body_md"
                  rows={12}
                  className={`form-control aic-article-textarea ${bodyError ? 'is-invalid' : ''}`.trim()}
                  value={bodyMd}
                  onChange={(event) => {
                    setBodyMd(event.target.value);
                    if (apiFieldErrors.body_md) {
                      setApiFieldErrors((prev) => ({ ...prev, body_md: null }));
                    }
                  }}
                  onBlur={() => setTouched((prev) => ({ ...prev, body_md: true }))}
                  placeholder="Describe the observed behavior, setup, and what you tried..."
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

          <div>
            <FormField
              as="select"
              id="issue-tag-select"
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
                  ? `${selectedTags.length} / ${ISSUE_MAX_TAGS} selected · Remove a tag to add another.`
                  : `${selectedTags.length} / ${ISSUE_MAX_TAGS} selected · Choose ${ISSUE_MIN_TAGS}–${ISSUE_MAX_TAGS} tags.`
              }
              error={tagsError}
              wrapperClassName="mb-2"
              disabled={isSubmitting || taxonomyLoading || atTagLimit || availableTags.length === 0}
              required
            >
              <option value="">
                {taxonomyLoading
                  ? 'Loading tags…'
                  : tags.length === 0
                    ? 'No tags available'
                    : atTagLimit
                      ? `Maximum of ${ISSUE_MAX_TAGS} tags reached`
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
      </form>

      <ConfirmModal
        isOpen={guard.isBlocked || showDiscardModal}
        title="Discard unsaved changes?"
        description="Your edits to this issue have not been saved yet."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onConfirm={handleConfirmDiscard}
        onCancel={handleDismissDiscard}
      />
    </div>
  );
}

/** Create (`/issues/new`) and edit (`/issues/:issueId/edit`) issue editor (boards 12 & 14). */
export function IssueEditorPage({ mode }: IssueEditorPageProps) {
  const { issueId } = useParams<{ issueId: string }>();
  const { user } = useAuth();
  const issueQuery = useIssue(mode === 'edit' ? issueId : undefined);
  const tagsQuery = useIssueTags();

  if (mode === 'edit') {
    if (issueQuery.isPending) {
      return (
        <div className="aic-page-main aic-article-editor-shell">
          <div className="aic-card py-4" aria-busy="true" aria-label="Loading issue editor">
            <LoadingSpinner size="md" label="Loading issue..." showLabel />
          </div>
        </div>
      );
    }

    const notFound =
      issueQuery.isError && issueQuery.error instanceof ApiError && issueQuery.error.status === 404;

    if (notFound) {
      return (
        <div className="aic-page-main aic-reading-width">
          <div className="aic-card">
            <EmptyState
              title="This issue isn't available"
              description="It may have been deleted by its author."
              action={
                <Link to="/issues" className="btn btn-primary btn-sm">
                  Back to issues
                </Link>
              }
            />
          </div>
        </div>
      );
    }

    if (!issueQuery.data) {
      return (
        <div className="aic-page-main aic-reading-width">
          <ErrorAlert
            title="Could not load the issue"
            message="Check your connection and try again."
            onRetry={() => void issueQuery.refetch()}
            isRetrying={issueQuery.isRefetching}
          />
        </div>
      );
    }

    if (user && issueQuery.data.author.id !== user.id) {
      return (
        <div className="aic-page-main aic-reading-width">
          <div className="aic-card">
            <EmptyState
              title="Editing is limited to the author"
              description="Only the member who opened this issue can edit it."
              action={
                <Link to={issuePath(issueQuery.data.id)} className="btn btn-primary btn-sm">
                  Back to issue
                </Link>
              }
            />
          </div>
        </div>
      );
    }

    if (issueQuery.data.status === 'closed') {
      return (
        <div className="aic-page-main aic-reading-width">
          <div className="aic-card">
            <EmptyState
              title="This issue is closed"
              description="Closed issues are read-only. Reopen the issue first if you want to edit its title, description, or tags."
              action={
                <Link to={issuePath(issueQuery.data.id)} className="btn btn-primary btn-sm">
                  Back to issue
                </Link>
              }
            />
          </div>
        </div>
      );
    }
  }

  return (
    <IssueEditorForm
      key={mode === 'edit' && issueQuery.data ? issueQuery.data.id : 'new'}
      mode={mode}
      initialIssue={mode === 'edit' ? issueQuery.data : undefined}
      tags={tagsQuery.data ?? []}
      taxonomyLoading={tagsQuery.isPending}
      taxonomyError={tagsQuery.isError}
      taxonomyRefetching={tagsQuery.isRefetching}
      onRetryTaxonomy={() => void tagsQuery.refetch()}
    />
  );
}
