import { useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@features/account';
import { FeedPostCard, PostComposerPage, deletePost, removePostFromCaches } from '@features/feed';
import type { PostResponse } from '@/types/feed';
import { Avatar, EmptyState, ImagePlusIcon, LoadingSpinner, SettingsIcon } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import {
  Collection,
  CommunityForm,
  Action,
  ActionGroup,
  Monogram,
  Problem,
  Panel,
} from '../components';
import {
  useCommunity,
  useCollection,
  pathFor,
  write,
  memberLabel,
  type Community,
  type Member,
} from '../api/community';

/**
 * The community header (Paper R10): a tinted cover, the two-letter tile, name, member count and
 * your role, Join or Joined (hover reads Leave), settings for admins, and Posts / Members tabs.
 */
function CommunityHeader({
  c,
  editing,
  onToggleEdit,
}: {
  c: Community;
  editing: boolean;
  onToggleEdit: () => void;
}) {
  const { user } = useAuth();
  const path = pathFor(c.id);
  const canEdit = c.my_role === 'admin' || user?.role === 'admin';
  const role =
    c.my_role === 'admin' ? 'You’re an admin' : c.joined_by_me ? 'You’re a member' : null;

  return (
    <header className="aic-community-hero">
      <div className="aic-community-cover" aria-hidden="true" />
      <div className="aic-community-hero-body">
        <Monogram name={c.name} size="lg" />
        <div className="aic-community-hero-text">
          <Link to="/communities" className="aic-community-hero-back">
            Communities
          </Link>
          <h1 className="aic-community-hero-name">{c.name}</h1>
          <p className="aic-community-hero-meta">
            <Link to={path + '/members'}>{memberLabel(c.member_count)}</Link>
            {role ? <span> · {role}</span> : null}
          </p>
        </div>
        <div className="aic-community-hero-actions">
          <ActionGroup>
            {c.joined_by_me ? (
              <Action
                label="Leave"
                confirm={'Leave ' + c.name + '? You can join again to post.'}
                run={() => write(path + '/members/me', 'DELETE')}
                variant="surface"
              >
                <span className="aic-joined-idle">Joined</span>
                <span className="aic-joined-hover" aria-hidden="true">
                  Leave
                </span>
              </Action>
            ) : (
              <Action
                label="Join"
                run={() => write(path + '/members/me', 'PUT')}
                variant="primary"
              />
            )}
            {canEdit ? (
              <button
                type="button"
                className={`aic-icon-button ${editing ? 'is-open' : ''}`.trim()}
                aria-label="Edit community"
                aria-expanded={editing}
                onClick={onToggleEdit}
              >
                <SettingsIcon size={18} aria-hidden="true" />
              </button>
            ) : null}
          </ActionGroup>
        </div>
      </div>
      <nav className="aic-community-tabs" aria-label="Community sections">
        <NavLink to={path} end>
          Posts
        </NavLink>
        <NavLink to={path + '/members'}>Members</NavLink>
      </nav>
    </header>
  );
}

function AboutCard({ c }: { c: Community }) {
  return (
    <section className="aic-card aic-community-panel" aria-labelledby="community-about-title">
      <h2 id="community-about-title" className="aic-community-panel-title">
        About
      </h2>
      <p className="aic-community-panel-text">{c.description || 'No description yet.'}</p>
      <Link to={pathFor(c.id) + '/members'} className="aic-community-panel-link">
        See all {memberLabel(c.member_count)}
      </Link>
    </section>
  );
}

function CommunityFeed({ c, editing }: { c: Community; editing: boolean }) {
  const { user } = useAuth();
  const path = pathFor(c.id);
  const feed = useCollection<PostResponse>(path + '/posts');
  const client = useQueryClient();
  const canEdit = c.my_role === 'admin' || user?.role === 'admin';
  const name = user?.displayName || user?.username || '';
  return (
    <div className="aic-page-grid">
      <div className="aic-page-main">
        {editing && canEdit ? (
          <Panel title="Edit community">
            <CommunityForm
              initial={c}
              label="Save changes"
              submit={(nextName, description) =>
                write(path, 'PATCH', { name: nextName, description })
              }
            />
          </Panel>
        ) : null}

        {c.joined_by_me ? (
          <Link to={path + '/new'} className="aic-card aic-community-composer">
            <Avatar name={name} src={user?.avatarUrl} size="md" tone="accent" decorative />
            <span className="aic-community-composer-prompt">Post to {c.name}</span>
            <span className="aic-community-composer-media" aria-hidden="true">
              <ImagePlusIcon size={18} />
            </span>
          </Link>
        ) : (
          <p className="aic-community-join-hint">Join {c.name} to post here.</p>
        )}

        <h2 className="visually-hidden">Community feed</h2>
        <div className="aic-community-feed d-flex flex-column gap-3">
          <Collection
            query={feed}
            empty="No posts yet."
            render={(post) => (
              <FeedPostCard
                key={post.id}
                post={post}
                headerActions={
                  (c.my_role === 'admin' || user?.id === post.author.id) && (
                    <ActionGroup>
                      <Action
                        label="Delete post"
                        confirm="Permanently delete this post and its comments and media?"
                        run={async () => {
                          await deletePost(post.id);
                          removePostFromCaches(client, post.id);
                        }}
                      />
                    </ActionGroup>
                  )
                }
              />
            )}
          />
        </div>
      </div>
      <aside className="aic-page-rail" aria-label={`About ${c.name}`}>
        <AboutCard c={c} />
      </aside>
    </div>
  );
}

function Members({ c }: { c: Community }) {
  const path = pathFor(c.id);
  const members = useCollection<Member>(path + '/members');
  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="community-members-title">
        <h2 id="community-members-title" className="visually-hidden">
          Members
        </h2>
        <div className="aic-community-list">
          <Collection
            query={members}
            empty="No members yet."
            render={(m) => {
              const memberPath = path + '/members/' + encodeURIComponent(m.id);
              const admin = m.role === 'admin';
              return (
                <article key={m.id} className="aic-community-row">
                  <Avatar
                    name={m.display_name || m.username}
                    src={m.avatar_url}
                    size="md"
                    tone="accent"
                    decorative
                  />
                  <div className="aic-community-row-text">
                    <h3 className="aic-community-row-name">
                      <Link to={'/u/' + encodeURIComponent(m.username)}>{m.display_name}</Link>
                      <span className="aic-community-row-count">@{m.username}</span>
                      {admin ? <span className="aic-status-pill is-approved">admin</span> : null}
                    </h3>
                  </div>
                  {c.my_role === 'admin' ? (
                    <div className="aic-community-row-action">
                      <ActionGroup>
                        <Action
                          label={admin ? 'Demote' : 'Promote'}
                          run={() =>
                            write(memberPath + '/role', 'PUT', {
                              role: admin ? 'member' : 'admin',
                            })
                          }
                        />
                        <Action
                          label="Remove"
                          confirm={'Remove ' + m.display_name + ' from ' + c.name + '?'}
                          run={() => write(memberPath, 'DELETE')}
                        />
                      </ActionGroup>
                    </div>
                  ) : null}
                </article>
              );
            }}
          />
        </div>
      </section>
      <aside className="aic-page-rail" aria-label={`About ${c.name}`}>
        <AboutCard c={c} />
      </aside>
    </div>
  );
}

export function CommunityPage({ view = 'feed' }: { view?: 'feed' | 'members' | 'compose' }) {
  const { communityId = '' } = useParams();
  const q = useCommunity(communityId);
  const [editing, setEditing] = useState(false);
  if (q.error instanceof ApiError && [404, 422].includes(q.error.status))
    return (
      <div className="aic-card">
        <EmptyState
          title="Not available"
          description="This community does not exist or is not open yet."
          action={<Link to="/communities">Back to communities</Link>}
        />
      </div>
    );
  if (q.error) return <Problem error={q.error} retry={q.refetch} />;
  if (!q.data)
    return (
      <div className="py-4">
        <LoadingSpinner size="md" label="Loading community…" showLabel />
      </div>
    );
  if (view === 'compose')
    return q.data.joined_by_me ? (
      <PostComposerPage key={communityId} community={{ id: q.data.id, name: q.data.name }} />
    ) : (
      <div className="aic-card">
        <EmptyState
          title={`Join ${q.data.name} first`}
          action={<Link to={pathFor(q.data.id)}>Join this community to post</Link>}
        />
      </div>
    );
  return (
    <div className="aic-community-page">
      <CommunityHeader c={q.data} editing={editing} onToggleEdit={() => setEditing(!editing)} />
      {view === 'members' ? (
        <Members key={communityId} c={q.data} />
      ) : (
        <CommunityFeed key={communityId} c={q.data} editing={editing} />
      )}
    </div>
  );
}
