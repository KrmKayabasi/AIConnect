import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ActionBar,
  Avatar,
  EmptyState,
  ErrorAlert,
  LoadingSpinner,
  PostCard,
} from '@/components/ui';
import {
  getMockOwnProfile,
  getMockProfileByUsername,
  getMockProfilePosts,
  parseMockStateParam,
  type AccountMockState,
} from '../api/accountMocks';
import { useAuth } from '../hooks/useAuth';

export interface ProfilePageProps {
  /** Optional initial mock state for testing/preview ('default' | 'empty' | 'loading' | 'error'). */
  initialMockState?: AccountMockState;
}

interface ProfileLocationState {
  profileUpdated?: boolean;
  message?: string;
}

const MOCK_STATES: AccountMockState[] = ['default', 'empty', 'loading', 'error'];

export function ProfilePage({ initialMockState }: ProfilePageProps = {}) {
  const { username } = useParams<{ username: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const locationState = location.state as ProfileLocationState | null;

  const queryState = searchParams.get('state');
  const [mockState, setMockState] = useState<AccountMockState>(
    initialMockState ?? parseMockStateParam(queryState),
  );
  const [isSigningOut, setIsSigningOut] = useState(false);

  const ownMockProfile = getMockOwnProfile();
  const isOwnProfile =
    !username || Boolean(user && username.toLowerCase() === user.username.toLowerCase());

  const resolvedProfile = isOwnProfile
    ? {
        ...ownMockProfile,
        username: user?.username ?? ownMockProfile.username,
        display_name: user?.displayName ?? ownMockProfile.display_name,
        email: user?.email ?? ownMockProfile.email,
        avatar_url: user ? (user.avatarUrl ?? null) : ownMockProfile.avatar_url,
      }
    : getMockProfileByUsername(username);

  const handleStateChange = (nextState: AccountMockState) => {
    setMockState(nextState);
    const nextParams = new URLSearchParams(searchParams);
    if (nextState === 'default') {
      nextParams.delete('state');
    } else {
      nextParams.set('state', nextState);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleSignOut = async () => {
    if (isSigningOut) {
      return;
    }
    setIsSigningOut(true);
    try {
      await logout({
        onBeforeStateClear: () => {
          navigate('/login', { replace: true });
        },
      });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <section className="aic-reading-width mx-auto" aria-label="User profile">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <span className="small text-secondary">
          {isOwnProfile ? 'Your profile' : 'Member profile'}
        </span>

        <div
          className="btn-group btn-group-sm"
          role="group"
          aria-label="Profile mock state preview"
        >
          {MOCK_STATES.map((stateOption) => (
            <button
              key={stateOption}
              type="button"
              className={
                mockState === stateOption ? 'btn btn-secondary' : 'btn btn-outline-secondary'
              }
              aria-pressed={mockState === stateOption}
              onClick={() => handleStateChange(stateOption)}
            >
              {stateOption.charAt(0).toUpperCase() + stateOption.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {locationState?.profileUpdated ? (
        <div className="alert alert-success py-2 px-3 small mb-3" role="status">
          {locationState.message || 'Your profile changes have been saved.'}
        </div>
      ) : null}

      {mockState === 'loading' ? (
        <div className="card shadow-sm border-0 p-4">
          <LoadingSpinner size="lg" label="Loading profile..." />
        </div>
      ) : null}

      {mockState === 'error' ? (
        <ErrorAlert
          title="Could not load profile"
          message="We could not load this profile from the account service. Please try again."
          onRetry={() => handleStateChange('default')}
        />
      ) : null}

      {mockState !== 'loading' && mockState !== 'error' && !resolvedProfile ? (
        <EmptyState
          icon="@"
          title="Profile unavailable"
          description={
            <>
              No member profile matches <code>@{username}</code>. Try{' '}
              <Link to="/u/mira">@mira</Link>.
            </>
          }
          action={
            <Link to="/" className="btn btn-outline-secondary btn-sm">
              &larr; Back to feed
            </Link>
          }
        />
      ) : null}

      {mockState !== 'loading' && mockState !== 'error' && resolvedProfile ? (
        <>
          <div className="card shadow-sm border-0 overflow-hidden mb-4">
            <div className="aic-auth-aside" style={{ height: '72px' }} />
            <div className="card-body p-3 p-sm-4 pt-3">
              <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                <Avatar
                  name={resolvedProfile.display_name}
                  src={resolvedProfile.avatar_url}
                  size="lg"
                  className="border border-3 border-white"
                />

                {isOwnProfile ? (
                  <div className="d-flex flex-wrap gap-2">
                    <Link to="/profile/edit" className="btn btn-outline-secondary btn-sm">
                      Edit profile
                    </Link>
                    <Link to="/settings" className="btn btn-outline-secondary btn-sm">
                      Settings
                    </Link>
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm"
                      disabled={isSigningOut}
                      aria-busy={isSigningOut}
                      onClick={() => {
                        void handleSignOut();
                      }}
                    >
                      Sign out
                    </button>
                  </div>
                ) : (
                  <span className="badge bg-light text-secondary border fw-normal">
                    Member since {new Date(resolvedProfile.created_at).toLocaleDateString('en-US')}
                  </span>
                )}
              </div>

              <h1 className="h4 mb-0 text-break">{resolvedProfile.display_name}</h1>
              <p className="text-secondary small mb-3 text-break">@{resolvedProfile.username}</p>

              {mockState === 'empty' || !resolvedProfile.bio ? (
                <p className="text-secondary fst-italic mb-3">
                  {isOwnProfile
                    ? 'You have not added a bio yet. Edit your profile to introduce yourself.'
                    : 'This member has not added a bio yet.'}
                </p>
              ) : (
                <p className="mb-3 text-break">{resolvedProfile.bio}</p>
              )}

              <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
                <div className="d-flex flex-wrap gap-2" aria-label="Interests">
                  {mockState !== 'empty' && resolvedProfile.interests.length > 0 ? (
                    resolvedProfile.interests.map((tag) => (
                      <span key={tag} className="badge bg-light text-secondary border fw-normal">
                        {tag}
                      </span>
                    ))
                  ) : (
                    <span className="small text-secondary">No interest tags selected yet.</span>
                  )}
                </div>

                <div className="small text-secondary">
                  <strong>{mockState === 'empty' ? 0 : resolvedProfile.following_count}</strong>{' '}
                  following &middot;{' '}
                  <strong>{mockState === 'empty' ? 0 : resolvedProfile.followers_count}</strong>{' '}
                  followers
                </div>
              </div>
            </div>
          </div>

          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="h5 mb-0">Posts</h2>
            <span className="small text-secondary">Newest first</span>
          </div>

          {(() => {
            const postsPage = getMockProfilePosts(resolvedProfile.username, mockState);
            if (postsPage.items.length === 0) {
              return (
                <EmptyState
                  compact
                  title="No posts yet"
                  description={
                    isOwnProfile
                      ? 'When you publish posts in AI Connect, they will appear here.'
                      : `@${resolvedProfile.username} has not published any posts yet.`
                  }
                  action={
                    isOwnProfile ? (
                      <Link to="/posts/new" className="btn btn-primary btn-sm">
                        Create your first post
                      </Link>
                    ) : undefined
                  }
                />
              );
            }

            return (
              <div className="card shadow-sm border-0">
                <div className="card-body p-3 p-sm-4">
                  {postsPage.items.map((post) => (
                    <PostCard
                      key={post.id}
                      author={{
                        name: post.author_display_name || resolvedProfile.display_name,
                        handle: post.author_username || resolvedProfile.username,
                        avatarSrc: post.author_avatar_url ?? resolvedProfile.avatar_url,
                      }}
                      timestamp={post.relative_time}
                      dateTime={post.created_at}
                      community={post.community_name ?? undefined}
                      actions={
                        <ActionBar
                          replies={post.comment_count}
                          likes={post.like_count}
                          reposts={0}
                        />
                      }
                    >
                      <p className="mb-2">{post.body}</p>
                      <Link to={`/posts/${post.id}`} className="small text-primary fw-medium">
                        View post &rarr;
                      </Link>
                    </PostCard>
                  ))}
                </div>
              </div>
            );
          })()}
        </>
      ) : null}
    </section>
  );
}
