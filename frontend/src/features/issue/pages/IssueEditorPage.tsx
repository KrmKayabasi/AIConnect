import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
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

type IssueFieldKey = 'title' | 'body_md' | 'tag_ids';

type FieldErrors = Partial<Record<IssueFieldKey, string | null>>;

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
  liveStatus?: IssueResponse['status'];
  tags: TagResponse[];
  taxonomyLoading: boolean;
  taxonomyError: boolean;
  taxonomyRefetching: boolean;
  onRetryTaxonomy: () => void;
  onClosedConflict: () => void;
}

function IssueEditorForm({
  mode,
  initialIssue,
  liveStatus,
  tags,
  taxonomyLoading,
  taxonomyError,
  taxonomyRefetching,
  onRetryTaxonomy,
  onClosedConflict,
}: IssueEditorFormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isDesktop = useMediaQuery('(min-width: 1200px)');

  const initialTitle = initialIssue?.title ?? '';
  const initialBody = initialIssue?.body_md ?? '';
  const initialTags = initialIssue?.tags ?? [];

  const [title, setTitle] = useState(initialTitle);
  const [bodyMd, setBodyMd] = useState(initialBody);
  const [selectedTags, setSelectedTags] = useState<TagResponse[]>(initialTags);
  const [activeTab, setActiveTab] = useState<MarkdownEditorTab>('write');

  const [touched, setTouched] = useState<Partial<Record<IssueFieldKey, boolean>>>({});
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [closedConflict, setClosedConflict] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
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

  const issueClosedNow = closedConflict || liveStatus === 'closed';
  const guard = useLeaveGuard(isDirty && !isSubmitting);

  const titleLength = codePointLength(title);
  const backHref = mode === 'edit' && initialIssue ? issuePath(initialIssue.id) : '/issues';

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
    if (submittingRef.current || taxonomyLoading || issueClosedNow) {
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
        // Keep the editor mounted and read-only so unsent edits remain visible & copyable.
        setClosedConflict(true);
        onClosedConflict();
        if (mode === 'edit' && initialIssue) {
          void queryClient.invalidateQueries({ queryKey: issueKeys.detail(initialIssue.id) });
        }
        setSubmitError(
          caught.detail ||
            'This issue is closed and can no longer be edited. Your draft is preserved below so you can copy it before leaving.',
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
              {issueClosedNow ? 'Back to issue' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting || taxonomyLoading || issueClosedNow}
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
            onDismiss={issueClosedNow ? undefined : () => setSubmitError(null)}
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
            readOnly={isSubmitting || issueClosedNow}
            placeholder="Why does recall drop on longer queries?"
            required
          />

          <MarkdownSplitEditor
            name="body_md"
            label="Description (Markdown)"
            value={bodyMd}
            maxLength={ISSUE_BODY_MAX_LENGTH}
            onChange={(nextValue) => {
              setBodyMd(nextValue);
              if (apiFieldErrors.body_md) {
                setApiFieldErrors((prev) => ({ ...prev, body_md: null }));
              }
            }}
            onBlur={() => setTouched((prev) => ({ ...prev, body_md: true }))}
            placeholder="Describe the observed behavior, setup, and what you tried..."
            previewPlaceholder="Nothing to preview yet."
            error={bodyError}
            readOnly={isSubmitting || issueClosedNow}
            required
            rows={12}
            isDesktop={isDesktop}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />

          <TagPicker
            id="issue-tag-select"
            name="tag_ids"
            label="Tags"
            allTags={tags}
            selectedTags={selectedTags}
            minTags={ISSUE_MIN_TAGS}
            maxTags={ISSUE_MAX_TAGS}
            isLoading={taxonomyLoading}
            disabled={isSubmitting || issueClosedNow}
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
  const [preservedIssueId, setPreservedIssueId] = useState<string | null>(null);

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
            message={formatIssueError(issueQuery.error, 'Check your connection and try again.')}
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

    if (issueQuery.data.status === 'closed' && preservedIssueId !== issueQuery.data.id) {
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
      liveStatus={mode === 'edit' ? issueQuery.data?.status : undefined}
      tags={tagsQuery.data ?? []}
      taxonomyLoading={tagsQuery.isPending}
      taxonomyError={tagsQuery.isError}
      taxonomyRefetching={tagsQuery.isRefetching}
      onRetryTaxonomy={() => void tagsQuery.refetch()}
      onClosedConflict={() => setPreservedIssueId(issueQuery.data?.id ?? null)}
    />
  );
}
