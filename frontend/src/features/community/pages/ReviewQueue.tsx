import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateCommunityPosts } from '@features/feed';
import { Action, ActionGroup, Panel, Problem } from '../components';
import { pathFor, useQueue, write, type Status, type RequestRow } from '../api/community';
function ReviewRow({ r }: { r: RequestRow }) {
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
    <Panel title={r.name}>
      {r.description && <p>{r.description}</p>}
      <p className="small text-body-secondary">
        {r.requester?.display_name ?? 'Deleted account'} ·{' '}
        {new Date(r.created_at).toLocaleDateString()} · {r.status}
      </p>
      {r.rejection_reason && <p>Reason: {r.rejection_reason}</p>}
      {r.status === 'pending' && (
        <>
          <label className="form-label" htmlFor={r.id}>
            Rejection reason
          </label>
          <textarea
            id={r.id}
            value={reason}
            maxLength={500}
            className="form-control mb-2"
            onChange={(e) => setReason(e.target.value)}
          />
        </>
      )}
      <ActionGroup>
        {r.status === 'pending' && (
          <>
            <Action label="Approve" run={() => review('approved')} />
            <Action label="Reject" disabled={!reason.trim()} run={() => review('rejected')} />
          </>
        )}
        {r.status === 'approved' && (
          <Action
            label="Archive"
            confirm={'Archive ' + r.name + ' and hide its community feed?'}
            run={() => hideCommunity(true)}
          />
        )}
        <Action
          label="Delete community"
          confirm={'Permanently delete ' + r.name + ', its memberships, posts and media?'}
          run={() => hideCommunity(false)}
        />
      </ActionGroup>
    </Panel>
  );
}
export function ReviewQueue() {
  const [status, setStatus] = useState<Status>('pending');
  const [page, setPage] = useState(1);
  const q = useQueue(status, page);
  if (q.data) {
    const lastPage = Math.max(1, Math.ceil(q.data.total / 20));
    if (page > lastPage) setPage(lastPage);
  }
  return (
    <>
      <h1 className="aic-page-title">Community review queue</h1>
      <div className="d-flex flex-wrap justify-content-between align-items-end my-3 gap-2">
        <label>
          Status
          <select
            className="form-select"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as Status);
              setPage(1);
            }}
          >
            {['pending', 'approved', 'rejected', 'archived'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <small>Oldest first</small>
      </div>
      <Problem error={q.error} retry={q.refetch} />
      {q.isPending && <p role="status">Loading requests…</p>}
      {q.data && !q.data.items.length && <p>No {status} requests on this page.</p>}
      {q.data?.items.map((r) => (
        <ReviewRow key={r.id} r={r} />
      ))}
      <div className="d-flex align-items-center gap-3">
        <button
          type="button"
          className="btn btn-outline-secondary"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </button>
        Page {page}
        <button
          type="button"
          className="btn btn-outline-secondary"
          disabled={!q.data || page * 20 >= q.data.total}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </div>
    </>
  );
}
