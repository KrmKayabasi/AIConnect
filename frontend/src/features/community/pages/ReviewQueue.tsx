import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateCommunityPosts } from '@features/feed';
import { Action, ActionGroup, Problem } from '../components';
import { pathFor, useQueue, write, type Status, type RequestRow } from '../api/community';

const STATUSES: { value: Status; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
];
const PAGE_SIZE = 20;

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function ReviewRow({ r }: { r: RequestRow }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const path = pathFor(r.id);
  const client = useQueryClient();
  const hideCommunity = async (archive: boolean) => {
    if (archive) await write(path + '/status', 'PUT', { status: 'archived' });
    else await write(path, 'DELETE');
    await invalidateCommunityPosts(client, r.id);
  };
  const review = (status: 'approved' | 'rejected') =>
    write('/admin/community-requests/' + r.id, 'PATCH', {
      status,
      ...(status === 'rejected' ? { rejection_reason: reason.trim() } : {}),
    });
  return (
    <section className="aic-review-row">
      <h2 className="aic-review-name">
        {r.status === 'approved' ? <Link to={path}>{r.name}</Link> : r.name}
      </h2>
      <p className="aic-review-meta">
        {r.requester?.display_name ?? 'Deleted account'} · {formatDate(r.created_at)}
      </p>
      {r.description ? <p className="aic-review-description">{r.description}</p> : null}
      {r.rejection_reason ? (
        <p className="aic-review-reason">Reason: {r.rejection_reason}</p>
      ) : null}

      <ActionGroup>
        {r.status === 'pending' && rejecting ? (
          <div className="aic-review-reject">
            <label className="form-label" htmlFor={r.id}>
              Rejection reason
            </label>
            <textarea
              id={r.id}
              value={reason}
              maxLength={500}
              rows={2}
              autoFocus
              className="form-control"
              aria-describedby={r.id + '-hint'}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="form-text" id={r.id + '-hint'}>
              The person who asked will see this.
            </p>
          </div>
        ) : null}
        {r.status === 'pending' ? (
          <>
            <Action label="Approve" variant="primary" run={() => review('approved')} />
            {rejecting ? (
              <>
                <Action
                  label="Reject"
                  variant="danger"
                  disabled={!reason.trim()}
                  run={() => review('rejected')}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={() => setRejecting(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-sm aic-btn-surface"
                onClick={() => setRejecting(true)}
              >
                Reject…
              </button>
            )}
          </>
        ) : null}
        {r.status === 'approved' && (
          <Action
            label="Archive"
            variant="surface"
            confirm={'Archive ' + r.name + ' and hide its community feed?'}
            run={() => hideCommunity(true)}
          />
        )}
        <span className="aic-review-delete">
          <Action
            label="Delete community"
            variant="quietDanger"
            confirm={'Permanently delete ' + r.name + ', its memberships, posts and media?'}
            run={() => hideCommunity(false)}
          />
        </span>
      </ActionGroup>
    </section>
  );
}

/** The platform administrator's queue of community requests (FR-42, FR-43). */
export function ReviewQueue() {
  const [status, setStatus] = useState<Status>('pending');
  const [page, setPage] = useState(1);
  const q = useQueue(status, page);
  if (q.data) {
    const lastPage = Math.max(1, Math.ceil(q.data.total / PAGE_SIZE));
    if (page > lastPage) setPage(lastPage);
  }
  return (
    <div className="aic-page-grid aic-home">
      <div className="aic-page-main">
        <header className="aic-admin-head">
          <h1 className="aic-explore-heading">Review queue</h1>
          <p>Community requests, oldest first.</p>
          <div className="aic-admin-filters" role="group" aria-label="Status">
            {STATUSES.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className="aic-chip"
                aria-pressed={status === value}
                onClick={() => {
                  setStatus(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <Problem error={q.error} retry={q.refetch} />
        {q.isPending && (
          <p className="aic-review-empty" role="status">
            Loading requests…
          </p>
        )}
        {q.data && !q.data.items.length && (
          <p className="aic-review-empty">No {status} requests.</p>
        )}
        {q.data?.items.map((r) => (
          <ReviewRow key={r.id} r={r} />
        ))}

        {q.data && (page > 1 || q.data.total > PAGE_SIZE) ? (
          <nav className="aic-review-pages" aria-label="Pages">
            <button
              type="button"
              className="btn btn-sm aic-btn-surface"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            Page {page}
            <button
              type="button"
              className="btn btn-sm aic-btn-surface"
              disabled={page * PAGE_SIZE >= q.data.total}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </nav>
        ) : null}
      </div>

      <aside className="aic-page-rail" aria-label="About reviewing">
        <section className="aic-card">
          <h2 className="aic-card-title">What each decision does</h2>
          <dl className="aic-review-help">
            <dt>Approve</dt>
            <dd>The community opens and members can join.</dd>
            <dt>Reject</dt>
            <dd>The request closes, and your reason is shown to the person who asked.</dd>
            <dt>Archive</dt>
            <dd>The community and its feed are hidden.</dd>
            <dt>Delete</dt>
            <dd>Memberships, posts and media are removed for good.</dd>
          </dl>
        </section>
      </aside>
    </div>
  );
}
