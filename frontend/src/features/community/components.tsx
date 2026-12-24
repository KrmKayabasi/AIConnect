import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  ConfirmModal,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  LoadMore,
  PendingLabel,
} from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { dedupeById } from '@shared/utils/pages';
import { useCommunityAction } from './api/community';

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  const detail =
    error instanceof ApiError
      ? Object.values(error.fieldErrors).join(' ') || error.detail
      : error instanceof Error
        ? error.message
        : 'Please try again.';
  return <ErrorAlert message={detail} onRetry={retry} className="mb-0" />;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="aic-card aic-community-panel">
      <h2 className="aic-community-panel-title">{title}</h2>
      {children}
    </section>
  );
}
export function CommunityForm({
  initial,
  submit,
  label,
  disabled = false,
  onDone,
  onCancel,
}: {
  initial?: { name: string; description: string | null };
  submit: (name: string, description: string) => Promise<unknown>;
  label: string;
  /** Something else has to finish first, such as an upload. */
  disabled?: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [desc, setDesc] = useState(initial?.description ?? '');
  const action = useCommunityAction();
  return (
    <form
      className="aic-community-form"
      onSubmit={(e) => {
        e.preventDefault();
        action.mutate(() => submit(name.trim(), desc.trim()), { onSuccess: onDone });
      }}
    >
      <FormField
        label="Name"
        minLength={3}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
        wrapperClassName=""
        autoFocus
      />
      <FormField
        as="textarea"
        label="Description"
        rows={3}
        maxLength={500}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        wrapperClassName=""
      />
      <Problem error={action.error} />
      <div className="aic-community-form-actions">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={disabled || action.isPending || name.trim().length < 3}
          aria-busy={action.isPending || undefined}
        >
          <PendingLabel pending={action.isPending} pendingLabel="Saving…">
            {label}
          </PendingLabel>
        </button>
      </div>
    </form>
  );
}
const ActionContext = createContext<ReturnType<typeof useCommunityAction> | null>(null);

export function ActionGroup({ children }: { children: ReactNode }) {
  const action = useCommunityAction();
  return (
    <ActionContext.Provider value={action}>
      <div className="aic-action-group">
        <fieldset disabled={action.isPending} className="d-flex flex-wrap align-items-center gap-2">
          {children}
        </fieldset>
        <Problem error={action.error} />
      </div>
    </ActionContext.Provider>
  );
}

const ACTION_CLASSES = {
  primary: 'btn btn-sm btn-primary',
  surface: 'btn btn-sm aic-btn-surface',
  danger: 'btn btn-sm aic-btn-danger-soft',
  quietDanger: 'btn btn-sm aic-btn-danger-quiet',
} as const;

export function Action({
  label,
  confirm,
  run,
  disabled = false,
  variant,
  subject,
}: {
  label: string;
  confirm?: string;
  disabled?: boolean;
  run: () => Promise<unknown>;
  /** A confirmed action defaults to danger, others to surface. */
  variant?: keyof typeof ACTION_CLASSES;
  /** Whom the action is about, for the accessible name when a list repeats the label. */
  subject?: string;
}) {
  const [open, setOpen] = useState(false);
  const action = useContext(ActionContext);
  if (!action) throw new Error('Action requires an ActionGroup');
  const apply = () => action.mutate(run, { onSettled: () => setOpen(false) });
  return (
    <>
      <button
        type="button"
        className={ACTION_CLASSES[variant ?? (confirm ? 'danger' : 'surface')]}
        aria-label={subject ? `${label} ${subject}` : undefined}
        disabled={disabled || action.isPending}
        onClick={() => (confirm ? setOpen(true) : apply())}
      >
        {label}
      </button>
      <ConfirmModal
        isOpen={open}
        title={(subject ? `${label} ${subject}` : label) + '?'}
        description={confirm}
        confirmLabel={label}
        isConfirming={action.isPending}
        onCancel={() => setOpen(false)}
        onConfirm={apply}
      />
    </>
  );
}
export function Collection<T extends { id: string }>({
  query,
  empty,
  loading,
  matches,
  scanning,
  render,
}: {
  query: {
    data?: { pages: { items: T[] }[] };
    error: unknown;
    isPending: boolean;
    isFetchNextPageError: boolean;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => unknown;
    refetch: () => unknown;
  };
  empty: string;
  /** Placeholder in the shape of the list; a spinner without one. */
  loading?: ReactNode;
  matches?: (item: T) => boolean;
  scanning?: boolean;
  render: (item: T) => ReactNode;
}) {
  const all = dedupeById(query.data?.pages.flatMap((p) => p.items) ?? []);
  const items = matches ? all.filter(matches) : all;
  return (
    <>
      <Problem error={query.isFetchNextPageError ? null : query.error} retry={query.refetch} />
      {query.isPending ? (
        (loading ?? (
          <div className="py-3">
            <LoadingSpinner size="sm" label="Loading…" showLabel />
          </div>
        ))
      ) : !items.length && !scanning && !query.error ? (
        <p className="aic-community-empty">{empty}</p>
      ) : (
        items.map(render)
      )}
      {!scanning && (
        <LoadMore query={query} errorMessage="The rest did not load." className="aic-home-more" />
      )}
    </>
  );
}
