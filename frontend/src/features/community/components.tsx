import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { dedupeById } from '@features/feed';
import { ConfirmModal } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { useCommunityAction } from './api/community';

export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  const detail =
    error instanceof ApiError
      ? Object.values(error.fieldErrors).join(' ') || error.detail
      : error instanceof Error
        ? error.message
        : 'Please try again.';
  return (
    <div role="alert" className="alert alert-danger">
      {detail}{' '}
      {retry && (
        <button type="button" className="btn btn-link" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  );
}
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="aic-card p-3 p-md-4 mb-3 text-break">
      <h2 className="h5 mb-3">{title}</h2>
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
      <label htmlFor={id}>Name</label>
      <input
        className="form-control mb-3"
        id={id}
        required
        minLength={3}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <label htmlFor={id + '-description'}>Description</label>
      <textarea
        className="form-control mb-3"
        id={id + '-description'}
        maxLength={500}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
      />
      <Problem error={action.error} />
      <button className="btn btn-primary" disabled={action.isPending || name.trim().length < 3}>
        {label}
      </button>
      {action.isSuccess && (
        <span role="status" className="ms-2">
          Saved
        </span>
      )}
    </form>
  );
}
const ActionContext = createContext<ReturnType<typeof useCommunityAction> | null>(null);

export function ActionGroup({ children }: { children: ReactNode }) {
  const action = useCommunityAction();
  return (
    <ActionContext.Provider value={action}>
      <div>
        <fieldset disabled={action.isPending} className="d-flex flex-wrap align-items-center gap-2">
          {children}
        </fieldset>
        <Problem error={action.error} />
      </div>
    </ActionContext.Provider>
  );
}

export function Action({
  label,
  confirm,
  run,
  disabled = false,
}: {
  label: string;
  confirm?: string;
  disabled?: boolean;
  run: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const action = useContext(ActionContext);
  if (!action) throw new Error('Action requires an ActionGroup');
  const apply = () => action.mutate(run, { onSettled: () => setOpen(false) });
  return (
    <>
      <button
        type="button"
        className={'btn btn-sm ' + (confirm ? 'btn-outline-danger' : 'btn-outline-primary')}
        disabled={disabled || action.isPending}
        onClick={() => (confirm ? setOpen(true) : apply())}
      >
        {label}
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
        <p role="status">Loading…</p>
      ) : !items.length && !query.error ? (
        <p>{empty}</p>
      ) : (
        items.map(render)
      )}
      {query.isFetchNextPageError && <Problem error={query.error} retry={query.fetchNextPage} />}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <button
          type="button"
          className="btn btn-outline-secondary mt-2"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Loading more...' : 'Load more'}
        </button>
      )}
    </>
  );
}
