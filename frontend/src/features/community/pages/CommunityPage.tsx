import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@features/account';
import { FeedPostCard, PostComposerPage, deletePost, removePostFromCaches } from '@features/feed';
import type { PostResponse } from '@/types/feed';
import { EmptyState } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { Collection, CommunityForm, Action, ActionGroup, Problem, Panel } from '../components';
import {
  useCommunity,
  useCollection,
  pathFor,
  write,
  type Community,
  type Member,
} from '../api/community';

function CommunityFeed({ c }: { c: Community }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const path = pathFor(c.id);
  const feed = useCollection<PostResponse>(path + '/posts');
  const client = useQueryClient();
  return (
    <>
      <div className="aic-card p-4 mb-3 text-break">
        <Link to="/communities">Communities</Link>
        <h1 className="aic-page-title mt-3">{c.name}</h1>
        {c.description && <p>{c.description}</p>}
        <Link to={path + '/members'}>
          {c.member_count} {c.member_count === 1 ? 'member' : 'members'}
        </Link>
        <div className="mt-3">
          <ActionGroup>
            {c.joined_by_me ? (
              <Action
                label="Leave"
                confirm={'Leave ' + c.name + '? You can join again to post.'}
                run={() => write(path + '/members/me', 'DELETE')}
              />
            ) : (
              <Action label="Join" run={() => write(path + '/members/me', 'PUT')} />
            )}
            {(c.my_role === 'admin' || user?.role === 'admin') && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setEditing(!editing)}
              >
                {editing ? 'Cancel edit' : 'Edit community'}
              </button>
            )}
            {c.joined_by_me && (
              <Link className="btn btn-primary btn-sm" to={path + '/new'}>
                Create post
              </Link>
            )}
          </ActionGroup>
        </div>
      </div>
      {editing && (user?.role === 'admin' || c.my_role === 'admin') && (
        <Panel title="Edit community">
          <CommunityForm
            initial={c}
            label="Save changes"
            submit={(name, description) => write(path, 'PATCH', { name, description })}
          />
        </Panel>
      )}
      <h2 className="h5 mt-4">Community feed</h2>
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
    </>
  );
}
function Members({ c }: { c: Community }) {
  const path = pathFor(c.id);
  const members = useCollection<Member>(path + '/members');
  return (
    <>
      <Link to={path}>{c.name}</Link>
      <h1 className="aic-page-title my-3">Members</h1>
      <Panel title="Newest members">
        <Collection
          query={members}
          empty="No members yet."
          render={(m) => {
            const memberPath = path + '/members/' + encodeURIComponent(m.id);
            const admin = m.role === 'admin';
            return (
              <article
                key={m.id}
                className="border-top py-3 d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <div>
                  <Link to={'/u/' + encodeURIComponent(m.username)}>{m.display_name}</Link>{' '}
                  <small>@{m.username}</small> <span className="badge text-bg-light">{m.role}</span>
                </div>
                {c.my_role === 'admin' && (
                  <ActionGroup>
                    <Action
                      label={admin ? 'Demote' : 'Promote'}
                      run={() =>
                        write(memberPath + '/role', 'PUT', { role: admin ? 'member' : 'admin' })
                      }
                    />
                    <Action
                      label="Remove"
                      confirm={'Remove ' + m.display_name + ' from ' + c.name + '?'}
                      run={() => write(memberPath, 'DELETE')}
                    />
                  </ActionGroup>
                )}
              </article>
            );
          }}
        />
      </Panel>
    </>
  );
}
export function CommunityPage({ view = 'feed' }: { view?: 'feed' | 'members' | 'compose' }) {
  const { communityId = '' } = useParams();
  const q = useCommunity(communityId);
  if (q.error instanceof ApiError && [404, 422].includes(q.error.status))
    return (
      <EmptyState
        title="Not available"
        action={<Link to="/communities">Back to communities</Link>}
      />
    );
  if (q.error) return <Problem error={q.error} retry={q.refetch} />;
  if (!q.data) return <p role="status">Loading community…</p>;
  if (view === 'members') return <Members key={communityId} c={q.data} />;
  if (view === 'compose')
    return q.data.joined_by_me ? (
      <PostComposerPage key={communityId} community={{ id: q.data.id, name: q.data.name }} />
    ) : (
      <Link to={pathFor(q.data.id)}>Join this community to post</Link>
    );
  return <CommunityFeed key={communityId} c={q.data} />;
}
