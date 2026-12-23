import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { ConfirmModal, ErrorAlert, LoadingSpinner } from '@/components/ui';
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

/** A two-letter tile for a community, tinted by its name so each one is easy to spot. */
const MONOGRAM_TONES = ['accent', 'positive', 'caution', 'info', 'critical'] as const;
export function Monogram({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const letters =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]!.toUpperCase())
      .join('') || '?';
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const tone = MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
  return (
    <span className={`aic-monogram is-${tone} is-${size}`} aria-hidden="true">
      {letters}
    </span>
  );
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
}: {
  initial?: { name: string; description: string | null };
  submit: (name: string, description: string) => Promise<unknown>;
  label: string;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [desc, setDesc] = useState(initial?.description ?? '');
  const action = useCommunityAction();
  const id = useId();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        action.mutate(() => submit(name.trim(), desc.trim()), {
          onSuccess: () => {
            if (!initial) {
              setName('');
              setDesc('');
            }
          },
        });
      }}
    >
      <label htmlFor={id} className="form-label">
        Name
      </label>
      <input
        className="form-control mb-3"
        id={id}
        required
        minLength={3}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor={id + '-description'} className="form-label">
        Description
      </label>
      <textarea
        className="form-control mb-3"
        rows={3}
        id={id + '-description'}
        maxLength={500}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
      />
      <Problem error={action.error} />
      <div className="d-flex align-items-center gap-2 mt-2">
        <button className="btn btn-primary" disabled={action.isPending || name.trim().length < 3}>
          {label}
        </button>
        {action.isSuccess && (
          <span role="status" className="aic-community-saved">
            Saved
          </span>
        )}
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
} as const;

export function Action({
  label,
  confirm,
  run,
  disabled = false,
  variant,
  children,
}: {
  label: string;
  confirm?: string;
  disabled?: boolean;
  run: () => Promise<unknown>;
  /** Join is primary; a confirmed action defaults to danger, others to surface. */
  variant?: keyof typeof ACTION_CLASSES;
  /** Visible content when it differs from `label`, which stays the accessible name. */
  children?: ReactNode;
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
        aria-label={children ? label : undefined}
        disabled={disabled || action.isPending}
        onClick={() => (confirm ? setOpen(true) : apply())}
      >
        {children ?? label}
      </button>
      <ConfirmModal
        isOpen={open}
        title={label + '?'}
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
  render: (item: T) => ReactNode;
}) {
  const items = dedupeById(query.data?.pages.flatMap((p) => p.items) ?? []);
  return (
    <>
      <Problem error={query.isFetchNextPageError ? null : query.error} retry={query.refetch} />
      {query.isPending ? (
        <div className="py-3">
          <LoadingSpinner size="sm" label="Loading…" showLabel />
        </div>
      ) : !items.length && !query.error ? (
        <p className="aic-community-empty">{empty}</p>
      ) : (
        items.map(render)
      )}
      {query.isFetchNextPageError && <Problem error={query.error} retry={query.fetchNextPage} />}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <button
          type="button"
          className="btn aic-btn-surface align-self-center mt-2"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Loading more...' : 'Load more'}
        </button>
      )}
    </>
  );
}
