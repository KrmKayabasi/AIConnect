import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ConfirmModal, EmptyState, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { TAG_NAME_MAX_LENGTH, TOPIC_NAME_MAX_LENGTH } from '@/config/articles';
import { ApiError } from '@shared/api/client';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { codePointLength } from '@shared/utils/validators';
import {
  createTag,
  createTopic,
  deleteTag,
  deleteTopic,
  updateTag,
  updateTopic,
} from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticleTags, useTopics } from '../hooks/articleQueries';

type TaxonomyKind = 'topic' | 'tag';

interface TaxonomyItem {
  id: string;
  name: string;
  slug: string;
}

type FormMode = { kind: 'closed' } | { kind: 'create' } | { kind: 'rename'; item: TaxonomyItem };

interface RefusalState {
  itemName: string;
  message: string;
}

interface TaxonomyPanelProps {
  kind: TaxonomyKind;
  heading: string;
  pluralLabel: string;
  singularLabel: string;
  maxLength: number;
  items: TaxonomyItem[];
  isPending: boolean;
  isError: boolean;
  isRefetching: boolean;
  onRetryLoad: () => void;
  onCreate: (name: string) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<void>;
  onMutated: (action: 'create' | 'rename' | 'delete') => void;
}

function TaxonomyPanel({
  kind,
  heading,
  pluralLabel,
  singularLabel,
  maxLength,
  items,
  isPending,
  isError,
  isRefetching,
  onRetryLoad,
  onCreate,
  onRename,
  onDelete,
  onMutated,
}: TaxonomyPanelProps) {
  const inputId = useId();
  const [formMode, setFormMode] = useState<FormMode>({ kind: 'closed' });
  const [nameInput, setNameInput] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<TaxonomyItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<RefusalState | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const formRef = useRef<HTMLFormElement | null>(null);
  const submittingRef = useRef(false);
  const deletingRef = useRef(false);
  const pendingFocusRef = useRef(false);
  const [focusSeq, setFocusSeq] = useState(0);

  useEffect(() => {
    if (formMode.kind !== 'closed') {
      focusFirstInvalidField(formRef.current, ['name']);
    }
  }, [formMode]);

  useEffect(() => {
    void focusSeq;
    if (!submitting && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      focusFirstInvalidField(formRef.current, ['name']);
    }
  }, [submitting, focusSeq]);

  const openCreate = () => {
    setFormMode({ kind: 'create' });
    setNameInput('');
    setFieldError(null);
    setGeneralError(null);
  };

  const openRename = (item: TaxonomyItem) => {
    setFormMode({ kind: 'rename', item });
    setNameInput(item.name);
    setFieldError(null);
    setGeneralError(null);
  };

  const closeForm = () => {
    setFormMode({ kind: 'closed' });
    setNameInput('');
    setFieldError(null);
    setGeneralError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || formMode.kind === 'closed') {
      return;
    }

    const trimmed = nameInput.trim();
    if (!trimmed) {
      setFieldError(`${singularLabel} name is required.`);
      pendingFocusRef.current = true;
      setFocusSeq((n) => n + 1);
      return;
    }
    if (codePointLength(trimmed) > maxLength) {
      setFieldError(`${singularLabel} name must be at most ${maxLength} characters.`);
      pendingFocusRef.current = true;
      setFocusSeq((n) => n + 1);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFieldError(null);
    setGeneralError(null);

    try {
      if (formMode.kind === 'create') {
        await onCreate(trimmed);
        setStatusMessage(`Created ${kind} "${trimmed}".`);
        onMutated('create');
      } else {
        await onRename(formMode.item.id, trimmed);
        setStatusMessage(`Renamed ${kind} to "${trimmed}".`);
        onMutated('rename');
      }
      closeForm();
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 422)) {
        const message = caught.fieldErrors.name ?? caught.detail;
        setFieldError(message || `Could not save ${kind}.`);
        pendingFocusRef.current = true;
        setFocusSeq((n) => n + 1);
      } else if (caught instanceof ApiError && caught.status === 403) {
        setGeneralError(caught.detail || 'Platform administrator access is required.');
      } else {
        setGeneralError(`Could not save the ${kind}. Existing ${pluralLabel} were not changed.`);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deletingRef.current) {
      return;
    }
    const target = pendingDelete;
    deletingRef.current = true;
    setDeletingId(target.id);
    setGeneralError(null);
    setRefusal(null);

    try {
      await onDelete(target.id);
      if (formMode.kind === 'rename' && formMode.item.id === target.id) {
        closeForm();
      }
      setStatusMessage(`Deleted ${kind} "${target.name}".`);
      setPendingDelete(null);
      onMutated('delete');
    } catch (caught) {
      setPendingDelete(null);
      if (caught instanceof ApiError && caught.status === 409) {
        setRefusal({
          itemName: target.name,
          message: caught.detail || `This ${kind} is currently in use and cannot be deleted.`,
        });
      } else if (caught instanceof ApiError && caught.status === 403) {
        setGeneralError(caught.detail || 'Platform administrator access is required.');
      } else {
        setGeneralError(`Could not delete "${target.name}". Please try again.`);
      }
    } finally {
      deletingRef.current = false;
      setDeletingId(null);
    }
  };

  const activeRenameId = formMode.kind === 'rename' ? formMode.item.id : null;

  return (
    <section className="aic-card aic-taxonomy-panel" aria-label={heading}>
      <div className="aic-taxonomy-panel-head">
        <h2 className="aic-card-title mb-0">{heading}</h2>
        <button
          type="button"
          className="btn aic-btn-surface btn-sm"
          onClick={openCreate}
          disabled={submitting}
        >
          + New {kind}
        </button>
      </div>

      <div className="visually-hidden" role="status" aria-live="polite">
        {statusMessage}
      </div>

      {generalError ? (
        <ErrorAlert
          className="mt-3 mb-0"
          message={generalError}
          onDismiss={() => setGeneralError(null)}
        />
      ) : null}

      {refusal ? (
        <div className="aic-taxonomy-refusal mt-3" role="alert">
          <div className="d-flex flex-column gap-1">
            <strong className="aic-taxonomy-refusal-title">
              Cannot delete &ldquo;{refusal.itemName}&rdquo;
            </strong>
            <p className="mb-0 small">{refusal.message}</p>
            <p className="mb-0 small text-body-secondary">
              No {pluralLabel} or assignments were removed.
            </p>
          </div>
          <div className="mt-2">
            <button
              type="button"
              className="btn aic-btn-surface btn-sm"
              onClick={() => setRefusal(null)}
            >
              Close
            </button>
          </div>
        </div>
      ) : null}

      {formMode.kind !== 'closed' ? (
        <form
          ref={formRef}
          className="aic-taxonomy-form mt-3"
          onSubmit={handleSubmit}
          aria-label={
            formMode.kind === 'create' ? `New ${kind}` : `Rename ${kind} ${formMode.item.name}`
          }
          noValidate
        >
          <h3 className="aic-taxonomy-form-title">
            {formMode.kind === 'create' ? `New ${kind}` : `Rename ${kind}: ${formMode.item.name}`}
          </h3>

          <FormField
            id={inputId}
            name="name"
            label="Name"
            type="text"
            maxLength={maxLength}
            value={nameInput}
            onChange={(event) => {
              setNameInput(event.target.value);
              if (fieldError) {
                setFieldError(null);
              }
            }}
            hint={`1–${maxLength} characters.`}
            error={fieldError}
            disabled={submitting}
            required
          />

          <div className="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              className="btn aic-btn-surface btn-sm"
              onClick={closeForm}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={submitting}
              aria-busy={submitting || undefined}
            >
              {submitting ? (
                <LoadingSpinner size="sm" variant="inherit" label="Saving…" showLabel inline />
              ) : formMode.kind === 'create' ? (
                `Create ${kind}`
              ) : (
                'Save'
              )}
            </button>
          </div>
        </form>
      ) : null}

      <div className="mt-3">
        {isPending ? (
          <div
            className="d-flex flex-column gap-2"
            aria-busy="true"
            aria-label={`Loading ${pluralLabel}`}
          >
            <span className="aic-skeleton" style={{ width: '100%', height: '2.25rem' }} />
            <span className="aic-skeleton" style={{ width: '100%', height: '2.25rem' }} />
            <span className="aic-skeleton" style={{ width: '100%', height: '2.25rem' }} />
          </div>
        ) : isError && items.length === 0 ? (
          <ErrorAlert
            title={`Could not load ${pluralLabel}`}
            message="Check your connection and try again."
            onRetry={onRetryLoad}
            isRetrying={isRefetching}
          />
        ) : items.length === 0 ? (
          <EmptyState
            compact
            title={`No ${pluralLabel} yet`}
            description={`Create the first ${kind} for article authors and members.`}
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
                + New {kind}
              </button>
            }
          />
        ) : (
          <ul className="aic-taxonomy-list" aria-label={heading}>
            {items.map((item) => {
              const rowBusy = deletingId === item.id || (submitting && activeRenameId === item.id);
              return (
                <li key={item.id} className="aic-taxonomy-row">
                  <span className="aic-taxonomy-row-name">{item.name}</span>
                  <div className="aic-taxonomy-row-actions">
                    <button
                      type="button"
                      className="btn aic-btn-surface btn-sm"
                      aria-label={`Rename ${kind} ${item.name}`}
                      onClick={() => openRename(item)}
                      disabled={rowBusy}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="btn aic-btn-danger-soft btn-sm"
                      aria-label={`Delete ${kind} ${item.name}`}
                      onClick={() => {
                        setRefusal(null);
                        setGeneralError(null);
                        setPendingDelete(item);
                      }}
                      disabled={rowBusy}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(pendingDelete)}
        title={pendingDelete ? `Delete ${kind} "${pendingDelete.name}"?` : `Delete ${kind}?`}
        description={`If no content uses this ${kind}, it will be removed immediately.`}
        confirmLabel={`Delete ${kind}`}
        variant="danger"
        isConfirming={Boolean(deletingId)}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deletingId) {
            setPendingDelete(null);
          }
        }}
      />
    </section>
  );
}

/**
 * Platform administrator taxonomy manager for topics and tags (board 13, FR-09, FR-28, FR-29).
 */
export function TaxonomyAdminPage() {
  const queryClient = useQueryClient();
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const [activeTab, setActiveTab] = useState<TaxonomyKind>('topic');

  const topicsTabId = useId();
  const tagsTabId = useId();
  const topicsTabRef = useRef<HTMLButtonElement | null>(null);
  const tagsTabRef = useRef<HTMLButtonElement | null>(null);

  const topicsQuery = useTopics();
  const tagsQuery = useArticleTags();

  const selectTabWithFocus = (next: TaxonomyKind) => {
    setActiveTab(next);
    if (next === 'topic') {
      topicsTabRef.current?.focus();
    } else {
      tagsTabRef.current?.focus();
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
        selectTabWithFocus('topic');
      } else if (event.key === 'End') {
        selectTabWithFocus('tag');
      } else {
        selectTabWithFocus(activeTab === 'topic' ? 'tag' : 'topic');
      }
    }
  };

  return (
    <div className="aic-page-main aic-taxonomy-page">
      <header className="aic-page-header">
        <div>
          <p className="aic-eyebrow-title mb-1">Platform admin</p>
          <h1 className="aic-page-title">Topics &amp; tags</h1>
          <p className="aic-card-text mb-0">
            Shared by article editors, issue tags and profile interests.
          </p>
        </div>
      </header>

      {!isDesktop ? (
        <div role="tablist" aria-label="Taxonomy sections" className="aic-editor-tablist mb-2">
          <button
            ref={topicsTabRef}
            type="button"
            role="tab"
            id={topicsTabId}
            aria-selected={activeTab === 'topic'}
            tabIndex={activeTab === 'topic' ? 0 : -1}
            className="aic-editor-tablist-tab"
            onClick={() => setActiveTab('topic')}
            onKeyDown={handleTabKeyDown}
          >
            Topics
          </button>
          <button
            ref={tagsTabRef}
            type="button"
            role="tab"
            id={tagsTabId}
            aria-selected={activeTab === 'tag'}
            tabIndex={activeTab === 'tag' ? 0 : -1}
            className="aic-editor-tablist-tab"
            onClick={() => setActiveTab('tag')}
            onKeyDown={handleTabKeyDown}
          >
            Tags
          </button>
        </div>
      ) : null}

      <div className={isDesktop ? 'aic-taxonomy-grid' : 'aic-taxonomy-single'}>
        <div
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? undefined : topicsTabId}
          hidden={!isDesktop && activeTab !== 'topic'}
        >
          <TaxonomyPanel
            kind="topic"
            heading="Topics"
            pluralLabel="topics"
            singularLabel="Topic"
            maxLength={TOPIC_NAME_MAX_LENGTH}
            items={topicsQuery.data ?? []}
            isPending={topicsQuery.isPending}
            isError={topicsQuery.isError}
            isRefetching={topicsQuery.isRefetching}
            onRetryLoad={() => void topicsQuery.refetch()}
            onCreate={(name) => createTopic({ name })}
            onRename={(id, name) => updateTopic(id, { name })}
            onDelete={(id) => deleteTopic(id)}
            onMutated={(action) => {
              void queryClient.invalidateQueries({ queryKey: articleKeys.topics });
              if (action !== 'create') {
                void queryClient.invalidateQueries({ queryKey: articleKeys.all });
              }
            }}
          />
        </div>

        <div
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? undefined : tagsTabId}
          hidden={!isDesktop && activeTab !== 'tag'}
        >
          <TaxonomyPanel
            kind="tag"
            heading="Tags"
            pluralLabel="tags"
            singularLabel="Tag"
            maxLength={TAG_NAME_MAX_LENGTH}
            items={tagsQuery.data ?? []}
            isPending={tagsQuery.isPending}
            isError={tagsQuery.isError}
            isRefetching={tagsQuery.isRefetching}
            onRetryLoad={() => void tagsQuery.refetch()}
            onCreate={(name) => createTag({ name })}
            onRename={(id, name) => updateTag(id, { name })}
            onDelete={(id) => deleteTag(id)}
            onMutated={(action) => {
              void queryClient.invalidateQueries({ queryKey: articleKeys.tags });
              if (action !== 'create') {
                void queryClient.invalidateQueries({ queryKey: articleKeys.all });
                void queryClient.invalidateQueries({ queryKey: ['issues'] });
                void queryClient.invalidateQueries({ queryKey: ['users'] });
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
