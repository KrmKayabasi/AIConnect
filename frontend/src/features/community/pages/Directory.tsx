import { SectionArt } from '@/components/motion/SectionArt';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Action, ActionGroup, Collection, CommunityForm, Monogram, Panel } from '../components';
import {
  useCollection,
  write,
  pathFor,
  memberLabel,
  type Community,
  type RequestRow,
  type Status,
} from '../api/community';

const STATUS_LABELS: Record<Status, string> = {
  pending: 'In review',
  approved: 'Approved',
  rejected: 'Declined',
  archived: 'Archived',
};

function CommunityRow({ community }: { community: Community }) {
  const path = pathFor(community.id);
  return (
    <article className="aic-community-row">
      <Monogram name={community.name} />
      <div className="aic-community-row-text">
        <h2 className="aic-community-row-name">
          <Link to={path}>{community.name}</Link>
          <span className="aic-community-row-count">{memberLabel(community.member_count)}</span>
        </h2>
        {community.description ? (
          <p className="aic-community-row-description">{community.description}</p>
        ) : null}
      </div>
      <div className="aic-community-row-action">
        <ActionGroup>
          {community.joined_by_me ? (
            <Action
              label={`Leave ${community.name}`}
              confirm={`Leave ${community.name}? You can join again to post.`}
              run={() => write(path + '/members/me', 'DELETE')}
              variant="surface"
            >
              Joined
            </Action>
          ) : (
            <Action
              label={`Join ${community.name}`}
              run={() => write(path + '/members/me', 'PUT')}
              variant="primary"
            >
              Join
            </Action>
          )}
        </ActionGroup>
      </div>
    </article>
  );
}

/**
 * The communities directory (Paper R9): one surface of rows with a two-letter tile, name,
 * member count and description, and Join or Joined on the right. The rail offers to request
 * a new community and lists your requests with their review status.
 */
export function Directory() {
  const directory = useCollection<Community>('/communities');
  const mine = useCollection<RequestRow>('/users/me/community-requests');
  const [requesting, setRequesting] = useState(false);

  return (
    <div className="aic-page-grid">
      <div className="aic-page-main">
        <header className="aic-page-header aic-page-header-lede section-mast">
          <SectionArt model="people" />
          <div>
            <h1 className="aic-page-title">Communities</h1>
            <p className="aic-page-subtitle">
              Smaller rooms for one subject. Join to post in them and see their posts in your feed.
            </p>
          </div>
        </header>

        <section className="aic-community-list" aria-label="All communities">
          <Collection
            query={directory}
            empty="No approved communities yet."
            render={(community) => <CommunityRow key={community.id} community={community} />}
          />
        </section>
      </div>

      <aside className="aic-page-rail" aria-label="Your communities">
        <Panel title="Start a community">
          <p className="aic-community-panel-text">
            Send a name and a short description. A platform admin reviews each request before it
            opens.
          </p>
          {requesting ? (
            <CommunityForm
              label="Submit request"
              submit={(name, description) =>
                write('/community-requests', 'POST', { name, description })
              }
            />
          ) : (
            <button
              type="button"
              className="btn aic-btn-surface"
              onClick={() => setRequesting(true)}
            >
              Request a community
            </button>
          )}
        </Panel>

        <Panel title="Your requests">
          <Collection
            query={mine}
            empty="You haven’t requested a community yet."
            render={(request) => (
              <article className="aic-community-request" key={request.id}>
                <div className="aic-community-request-head">
                  <strong>{request.name}</strong>
                  <span className={`aic-status-pill is-${request.status}`}>
                    {STATUS_LABELS[request.status]}
                  </span>
                </div>
                {request.rejection_reason ? (
                  <p className="aic-community-request-reason">Reason: {request.rejection_reason}</p>
                ) : null}
              </article>
            )}
          />
        </Panel>
      </aside>
    </div>
  );
}
