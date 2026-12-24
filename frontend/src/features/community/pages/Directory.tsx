import { SearchIcon, Select } from '@/components/ui';
import { SectionArt } from '@/components/motion/SectionArt';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { Collection, CommunityForm } from '../components';
import { CommunityCover } from '../components/CommunityCover';
import { JoinButton } from '../components/JoinButton';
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

function CommunityCard({ community, eager }: { community: Community; eager: boolean }) {
  return (
    <article className="aic-community-card">
      <CommunityCover
        joined={community.joined_by_me}
        name={community.name}
        url={community.cover_image_url}
        eager={eager}
      />
      <div className="aic-community-card-text">
        <h2 className="aic-community-card-name">
          <Link to={pathFor(community.id)} className="aic-row-link">
            {community.name}
          </Link>
        </h2>
        {community.description ? (
          <p className="aic-community-card-description">{community.description}</p>
        ) : null}
        <p className="aic-community-card-count">{memberLabel(community.member_count)}</p>
      </div>
      <JoinButton community={community} />
    </article>
  );
}

function CardSkeletons() {
  return (
    <>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="aic-community-card" aria-hidden="true">
          <span className="aic-skeleton aic-community-cover" />
          <div className="aic-community-card-text">
            <span className="aic-skeleton" style={{ width: '45%', height: '1.25rem' }} />
            <span className="aic-skeleton" style={{ width: '90%' }} />
          </div>
        </div>
      ))}
    </>
  );
}

/** Ask for a new community (FR-41). The form replaces the button until it is sent or cancelled. */
function RequestCommunity({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = (done: boolean) => {
    setOpen(false);
    setSent(done);
    // The form leaves the page with the focus in it.
    requestAnimationFrame(() => rootRef.current?.querySelector('button')?.focus());
  };
  return (
    <div ref={rootRef} className={className}>
      {open ? (
        <CommunityForm
          label="Submit request"
          submit={(name, description) =>
            write('/community-requests', 'POST', { name, description })
          }
          onDone={() => close(true)}
          onCancel={() => close(false)}
        />
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          Request a community
        </button>
      )}
      <p className="aic-community-sent" role="status">
        {sent && !open ? 'Request sent. The answer shows up under Your requests.' : null}
      </p>
    </div>
  );
}

function OwnRequests() {
  const mine = useCollection<RequestRow>('/users/me/community-requests');
  return (
    <section className="aic-card" aria-labelledby="community-requests-title">
      <div className="aic-rec-widget-header">
        <h2 id="community-requests-title" className="aic-card-title mb-0">
          Your requests
        </h2>
      </div>
      <Collection
        query={mine}
        empty="You haven’t requested a community yet."
        render={(request) => (
          <article className="aic-community-request" key={request.id}>
            <div className="aic-community-request-head">
              <strong>
                {request.status === 'approved' ? (
                  <Link to={pathFor(request.id)}>{request.name}</Link>
                ) : (
                  request.name
                )}
              </strong>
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
    </section>
  );
}

/**
 * The communities directory (FR-45). Source: Paper > AIConnect > "Communities — yeni yorum", A:
 * covers side by side. The rail asks for a new community; without a rail that sits under the
 * title, so it never ends up below the whole list.
 */
export function Directory() {
  const directory = useCollection<Community>('/communities');
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const [params, setParams] = useSearchParams();
  const text = params.get('q') ?? '';
  const search = text.trim().toLowerCase();
  const membership = params.get('membership') ?? '';
  const active = Boolean(membership || search);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  function matches(c: Community) {
    const member =
      membership === 'joined'
        ? c.joined_by_me
        : membership === 'discover'
          ? !c.joined_by_me
          : membership === 'admin'
            ? c.my_role === 'admin'
            : true;
    return member && (c.name + ' ' + (c.description ?? '')).toLowerCase().includes(search);
  }
  // The directory API is cursor-only. Look through subsequent pages while filtering;
  // leave normal browsing paginated and let React Query reuse completed pages.
  const { hasNextPage, isFetching, isError, fetchNextPage } = directory;
  const scanning = active && hasNextPage && !isError;
  useEffect(() => {
    if (scanning && !isFetching) void fetchNextPage({ cancelRefetch: false });
  }, [scanning, isFetching, fetchNextPage, directory.data?.pages.length]);
  const firstPage = directory.data?.pages[0]?.items.slice(0, 4).map(({ id }) => id) ?? [];

  return (
    <div className="aic-page-grid aic-home aic-communities">
      <div className="aic-page-main">
        <header className="aic-communities-head">
          <div className="aic-page-header section-mast">
            <div>
              <h1 className="aic-page-title">Communities</h1>
              <p>Smaller rooms for one subject. Join one to post in it.</p>
            </div>
            <SectionArt model="people" />
          </div>
          {isDesktop ? null : <RequestCommunity className="aic-communities-request" />}
        </header>
        <div className="directory-tools">
          <label>
            <SearchIcon />
            <input
              type="search"
              aria-label="Search communities"
              placeholder="Search communities"
              value={text}
              onChange={(e) => change('q', e.target.value)}
            />
          </label>
          <Select
            aria-label="Filter communities"
            value={membership}
            onChange={(e) => change('membership', e.target.value)}
          >
            <option value="">All communities</option>
            <option value="joined">Joined</option>
            <option value="discover">Not joined</option>
            <option value="admin">I manage</option>
          </Select>
        </div>
        {active && (
          <div className="directory-status">
            <span role="status">
              {scanning || directory.isPending
                ? 'Finding communities…'
                : isError
                  ? 'Could not finish filtering'
                  : (directory.data?.pages.flatMap((p) => p.items).filter(matches).length ?? 0) +
                    ' matching'}
            </span>
            <button type="button" onClick={() => setParams({}, { replace: true })}>
              Clear filters
            </button>
          </div>
        )}

        <section
          className="aic-community-grid"
          aria-label="All communities"
          aria-busy={directory.isPending || undefined}
        >
          <Collection
            query={directory}
            matches={active ? matches : undefined}
            scanning={scanning}
            empty={active ? 'No communities match your filters.' : 'No approved communities yet.'}
            loading={<CardSkeletons />}
            render={(community) => (
              <CommunityCard
                key={community.id}
                community={community}
                eager={firstPage.includes(community.id)}
              />
            )}
          />
        </section>
      </div>

      <aside className="aic-page-rail" aria-label="Your communities">
        {isDesktop ? (
          <section className="aic-card" aria-labelledby="community-start-title">
            <h2 id="community-start-title" className="aic-card-title">
              Start a community
            </h2>
            <p className="aic-community-side-text">
              Send a name and a short description. An admin reads every request before the community
              opens.
            </p>
            <RequestCommunity />
          </section>
        ) : null}
        <OwnRequests />
      </aside>
    </div>
  );
}
