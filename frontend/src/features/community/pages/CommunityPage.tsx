import { useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@features/account';
import {
  FeedPostCard,
  InlineComposer,
  PostCardSkeleton,
  PostComposerPage,
  PostOwnerMenu,
  deletePost,
  removePostFromCaches,
} from '@features/feed';
import type { PostResponse } from '@/types/feed';
import { Avatar, ConfirmModal, EmptyState, RowSkeleton } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { flattenPages } from '@shared/utils/pages';
import { profilePath } from '@shared/utils/paths';
import { Collection, Action, ActionGroup, Problem } from '../components';
import { CommunityCover } from '../components/CommunityCover';
import { CommunityEditor } from '../components/CommunityEditor';
import { JoinButton } from '../components/JoinButton';
import {
  useCommunity,
  useCollection,
  useCommunityAction,
  pathFor,
  write,
  type Community,
  type Member,
} from '../api/community';

const RAIL_MEMBERS = 4;
const nameOf = (member: Member) => member.display_name || member.username;

function CommunityHead({ c, onEdit }: { c: Community; onEdit?: () => void }) {
  return (
    <header>
      <CommunityCover
        joined={c.joined_by_me}
        name={c.name}
        url={c.cover_image_url}
        className="is-page"
        eager
      />
      <div className="aic-community-head">
        <div className="aic-community-head-text">
          <h1 className="aic-explore-heading">{c.name}</h1>
          {c.description ? <p>{c.description}</p> : null}
        </div>
        <div className="aic-community-head-actions">
          <JoinButton community={c} primary />
          {onEdit ? (
            <button type="button" className="btn aic-community-edit-btn" onClick={onEdit}>
              Edit community
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function CommunityFeed({ c }: { c: Community }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const feed = useCollection<PostResponse>(pathFor(c.id) + '/posts');
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const [target, setTarget] = useState<PostResponse | null>(null);
  const removal = useCommunityAction();

  return (
    <div className="aic-page-grid">
      <div className="aic-page-main">
        <h2 className="visually-hidden">Community feed</h2>
        {c.joined_by_me ? <InlineComposer community={c} /> : null}
        <Problem error={removal.error} />
        <div className={`aic-home-feed ${c.joined_by_me ? '' : 'is-reader'}`.trim()}>
          <Collection
            query={feed}
            empty={c.joined_by_me ? 'No posts yet. Write the first one.' : 'No posts yet.'}
            loading={
              <div aria-busy="true" aria-label="Loading posts">
                <PostCardSkeleton />
                <PostCardSkeleton />
              </div>
            }
            render={(post) => {
              const own = user?.id === post.author.id;
              return (
                <FeedPostCard
                  key={post.id}
                  post={post}
                  headerActions={
                    own || c.my_role === 'admin' ? (
                      <PostOwnerMenu
                        postId={post.id}
                        canEdit={own}
                        onDelete={() => setTarget(post)}
                      />
                    ) : undefined
                  }
                />
              );
            }}
          />
        </div>
        <ConfirmModal
          isOpen={target !== null}
          title="Delete this post?"
          description="The post, its comments and its media are removed for everyone. This can't be undone."
          confirmLabel="Delete post"
          isConfirming={removal.isPending}
          onCancel={() => setTarget(null)}
          onConfirm={() => {
            if (!target) return;
            removal.mutate(
              async () => {
                await deletePost(target.id);
                removePostFromCaches(client, target.id);
              },
              { onSettled: () => setTarget(null) },
            );
          }}
        />
      </div>
      {isDesktop ? (
        <aside className="aic-page-rail" aria-label={`Members of ${c.name}`}>
          <SomeMembers c={c} />
        </aside>
      ) : null}
    </div>
  );
}

function MemberName({ member }: { member: Member }) {
  return (
    <>
      <Avatar name={nameOf(member)} src={member.avatar_url} size="md" tone="accent" decorative />
      <div className="aic-user-row-text">
        <span className="aic-community-member-name">
          <Link to={profilePath(member.username)} className="aic-user-row-name">
            {nameOf(member)}
          </Link>
          {member.role === 'admin' ? <span className="aic-status-pill is-admin">Admin</span> : null}
        </span>
        <span className="aic-user-row-handle">@{member.username}</span>
      </div>
    </>
  );
}

/** The rail's glimpse of who is here, admins first. An extra: hidden while loading or on error. */
function SomeMembers({ c }: { c: Community }) {
  const path = pathFor(c.id) + '/members';
  const members = flattenPages(useCollection<Member>(path).data);
  if (members.length === 0) return null;
  const shown = [
    ...members.filter((member) => member.role === 'admin'),
    ...members.filter((member) => member.role !== 'admin'),
  ].slice(0, RAIL_MEMBERS);
  return (
    <section className="aic-card" aria-labelledby="community-some-members">
      <div className="aic-rec-widget-header">
        <h2 id="community-some-members" className="aic-card-title mb-0">
          Members
        </h2>
        <Link to={path} className="aic-rec-see-all">
          See all
        </Link>
      </div>
      <ul className="aic-user-list">
        {shown.map((member) => (
          <li key={member.id} className="aic-user-row">
            <MemberName member={member} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function MemberActions({ c, member }: { c: Community; member: Member }) {
  const { user } = useAuth();
  const path = `${pathFor(c.id)}/members/${encodeURIComponent(member.id)}`;
  const setRole = (role: Member['role']) => () => write(path + '/role', 'PUT', { role });
  const name = nameOf(member);
  return (
    <ActionGroup>
      {member.role === 'admin' ? (
        <Action
          label="Remove admin"
          subject={name}
          variant="surface"
          confirm={
            user?.id === member.id
              ? `You stay a member of ${c.name}, but you can no longer edit it or manage its members.`
              : undefined
          }
          run={setRole('member')}
        />
      ) : (
        <>
          <Action label="Make admin" subject={name} run={setRole('admin')} />
          <Action
            label="Remove"
            subject={name}
            variant="quietDanger"
            confirm={`${name} leaves ${c.name} but can join again. Their posts stay.`}
            run={() => write(path, 'DELETE')}
          />
        </>
      )}
    </ActionGroup>
  );
}

function Members({ c }: { c: Community }) {
  const members = useCollection<Member>(pathFor(c.id) + '/members');
  const manages = c.my_role === 'admin';
  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-labelledby="community-members-title">
        <h2 id="community-members-title" className="visually-hidden">
          Members
        </h2>
        <Collection
          query={members}
          empty="No members yet."
          loading={
            <div aria-busy="true" aria-label="Loading members">
              <RowSkeleton rows={5} round short />
            </div>
          }
          render={(member) => (
            <article key={member.id} className="aic-user-row aic-community-member">
              <MemberName member={member} />
              {manages ? <MemberActions c={c} member={member} /> : null}
            </article>
          )}
        />
      </section>
      {manages ? (
        <aside className="aic-page-rail" aria-label="For admins">
          <section className="aic-card" aria-labelledby="community-admins-title">
            <h2 id="community-admins-title" className="aic-card-title">
              What admins can do
            </h2>
            <p className="aic-community-side-text">
              Change the name, description and cover, remove posts and members, and make other
              members admins. To remove an admin, first take the role back. A community always keeps
              at least one admin.
            </p>
          </section>
        </aside>
      ) : null}
    </div>
  );
}

function HeadSkeleton() {
  return (
    <div className="aic-home aic-community" aria-busy="true" aria-label="Loading community">
      <span className="aic-skeleton aic-community-cover is-page" />
      <div className="aic-community-head" aria-hidden="true">
        <div className="aic-community-head-text">
          <span className="aic-skeleton" style={{ width: '14rem', height: '2rem' }} />
          <span className="aic-skeleton" style={{ width: '20rem', maxWidth: '100%' }} />
        </div>
      </div>
    </div>
  );
}

/**
 * One community (FR-46). Source: Paper > AIConnect > "Communities — yeni yorum": the cover across
 * the page, the name with Join, then its posts or its members. Editing replaces the head.
 */
export function CommunityPage({ view = 'feed' }: { view?: 'feed' | 'members' | 'compose' }) {
  const { communityId = '' } = useParams();
  const { user } = useAuth();
  const q = useCommunity(communityId);
  const [editingId, setEditingId] = useState<string | null>(null);
  if (q.error instanceof ApiError && [404, 422].includes(q.error.status))
    return (
      <div className="aic-home">
        <EmptyState
          title="Not available"
          description="This community does not exist or is not open yet."
          action={<Link to="/communities">Back to communities</Link>}
        />
      </div>
    );
  if (q.error && !q.data) return <Problem error={q.error} retry={q.refetch} />;
  if (!q.data) return <HeadSkeleton />;
  const c = q.data;
  if (view === 'compose')
    return c.joined_by_me ? (
      <PostComposerPage key={communityId} community={{ id: c.id, name: c.name }} />
    ) : (
      <div className="aic-home">
        <EmptyState
          title={`Join ${c.name} first`}
          action={<Link to={pathFor(c.id)}>Join this community to post</Link>}
        />
      </div>
    );
  const canEdit = c.my_role === 'admin' || user?.role === 'admin';
  return (
    <div className="aic-home aic-community">
      {canEdit && editingId === c.id ? (
        <CommunityEditor community={c} onClose={() => setEditingId(null)} />
      ) : (
        <CommunityHead c={c} onEdit={canEdit ? () => setEditingId(c.id) : undefined} />
      )}
      <nav className="aic-community-nav" aria-label="Community sections">
        <NavLink to={pathFor(c.id)} end className="aic-chip">
          Posts
        </NavLink>
        <NavLink to={pathFor(c.id) + '/members'} className="aic-chip">
          Members <span>{c.member_count.toLocaleString('en')}</span>
        </NavLink>
      </nav>
      {view === 'members' ? (
        <Members key={communityId} c={c} />
      ) : (
        <CommunityFeed key={communityId} c={c} />
      )}
    </div>
  );
}
