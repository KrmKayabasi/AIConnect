import { Link } from 'react-router-dom';
import { Collection, CommunityForm, Panel } from '../components';
import { useCollection, write, pathFor, type Community, type RequestRow } from '../api/community';
export function Directory() {
  const directory = useCollection<Community>('/communities');
  const mine = useCollection<RequestRow>('/users/me/community-requests');
  return (
    <>
      <h1 className="aic-page-title mb-4">Communities</h1>
      <div className="row g-3">
        <div className="col-12 col-xl-7">
          <Panel title="Directory">
            <Collection
              query={directory}
              empty="No approved communities yet."
              render={(c) => (
                <article key={c.id} className="border-top py-3">
                  <h3 className="h5">
                    <Link to={pathFor(c.id)}>{c.name}</Link>
                  </h3>
                  {c.description && <p>{c.description}</p>}
                  <small>
                    {c.member_count} {c.member_count === 1 ? 'member' : 'members'}
                  </small>{' '}
                  {c.joined_by_me && <span className="badge text-bg-light">Joined</span>}
                </article>
              )}
            />
          </Panel>
        </div>
        <div className="col-12 col-xl-5">
          <Panel title="Request a community">
            <CommunityForm
              label="Submit request"
              submit={(name, description) =>
                write('/community-requests', 'POST', { name, description })
              }
            />
          </Panel>
          <Panel title="My requests">
            <Collection
              query={mine}
              empty="You haven’t requested a community yet."
              render={(r) => (
                <article className="border-top py-3" key={r.id}>
                  <strong>{r.name}</strong> <span className="badge text-bg-light">{r.status}</span>
                  {r.rejection_reason && <p>Reason: {r.rejection_reason}</p>}
                </article>
              )}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
