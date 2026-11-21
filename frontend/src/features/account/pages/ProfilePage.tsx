import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Avatar, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import { PostCardSkeleton, ProfileCard, UserList, UserPostList } from '@features/feed';
import { ApiError } from '@shared/api/client';
import type { AuthUser, PublicProfileResponse } from '@/types/account';
import { useAuth } from '../hooks/useAuth';
import { useProfile } from '../hooks/useProfile';

export type ProfileSection = 'posts' | 'articles' | 'issues' | 'followers' | 'following';

export interface ProfilePageProps {
  /** Which list the page shows; set by the route (`/u/:username/followers` …). */
  section?: ProfileSection;
}

interface ProfileLocationState {
  profileUpdated?: boolean;
  message?: string;
}

/** A usable profile payload (guards against unexpected bodies from proxies or mocks). */
function isProfile(value: unknown): value is PublicProfileResponse {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as PublicProfileResponse).id === 'string' &&
    typeof (value as PublicProfileResponse).username === 'string',
  );
}

function OwnActions({ onSignOut, isSigningOut }: { onSignOut: () => void; isSigningOut: boolean }) {
  return (
    <div className="d-flex flex-column gap-2">
      <Link to="/profile/edit" className="btn btn-primary">
        Edit profile
      </Link>
      <div className="d-flex gap-2">
        <Link to="/settings" className="btn aic-btn-surface flex-fill">
          Settings
        </Link>
        <button
          type="button"
          className="btn aic-btn-surface flex-fill"
          disabled={isSigningOut}
          aria-busy={isSigningOut}
          onClick={onSignOut}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}

/** Own-profile rail card while the public profile is loading or unavailable. */
function OwnFallbackCard({ user, actions }: { user: AuthUser; actions: ReactNode }) {
  return (
    <section className="aic-card aic-profile-card" aria-label={`About ${user.displayName}`}>
      <div className="aic-profile-card-cover" aria-hidden="true" />
      <div className="aic-profile-card-body">
        <Avatar
          name={user.displayName}
          initials={user.initials}
          src={user.avatarUrl}
          size="lg"
          tone="accent"
          className="aic-profile-card-avatar"
          decorative
        />
        <div>
          <div className="aic-profile-card-name">{user.displayName}</div>
          <div className="aic-profile-card-handle">u/{user.username} · you</div>
        </div>
        {actions}
      </div>
    </section>
  );
}

/** Member profile (wireframes 03 / 04): identity, posts, articles, issues, followers and following. */
export function ProfilePage({ section = 'posts' }: ProfilePageProps) {
  const { username: routeUsername } = useParams<{ username: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const locationState = location.state as ProfileLocationState | null;

  const username = routeUsername ?? user?.username;
  const isOwn = Boolean(user && username && username.toLowerCase() === user.username.toLowerCase());
  const query = useProfile(username);
  const profile = isProfile(query.data) ? query.data : null;
  const notFound = query.error instanceof ApiError && query.error.status === 404;
  const loadFailed = query.isError || (query.isSuccess && !profile);
  // Skeletons only while the request is still out; after a failure the alert explains the gap.
  const isLoading = !profile && !loadFailed;

  const handleSignOut = async () => {
    if (isSigningOut) {
      return;
    }
    setIsSigningOut(true);
    try {
      await logout({ onBeforeStateClear: () => navigate('/login', { replace: true }) });
    } finally {
      setIsSigningOut(false);
    }
  };

  const ownActions = (
    <OwnActions onSignOut={() => void handleSignOut()} isSigningOut={isSigningOut} />
  );

  if (!username) {
    return null;
  }

  if (notFound && !isOwn) {
    return (
      <div className="aic-page-narrow">
        <div className="aic-card">
          <EmptyState
            title="Profile unavailable"
            description={
              <>
                No member matches <code>u/{username}</code>. They may have deleted their account.
              </>
            }
            action={
              <Link to="/" className="btn btn-primary btn-sm">
                Back to feed
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  const displayName = profile?.display_name || (isOwn ? user?.displayName : undefined) || username;
  const avatarUrl = profile ? profile.avatar_url : isOwn ? user?.avatarUrl : null;
  const base = `/u/${encodeURIComponent(profile?.username ?? username)}`;
  // Counts live on the profile card only, next to the Follow button they change with.
  const tabs: Array<{ id: ProfileSection; label: string; to: string }> = [
    { id: 'posts', label: 'Posts', to: routeUsername ? base : '/profile' },
    {
      id: 'articles',
      label: 'Articles',
      to: routeUsername ? `${base}/articles` : '/profile/articles',
    },
    {
      id: 'issues',
      label: 'Issues',
      to: routeUsername ? `${base}/issues` : '/profile/issues',
    },
    { id: 'followers', label: 'Followers', to: `${base}/followers` },
    { id: 'following', label: 'Following', to: `${base}/following` },
  ];

  return (
    <div className="aic-page-grid">
      <section className="aic-page-main" aria-label={isOwn ? 'Your profile' : 'Member profile'}>
        {locationState?.profileUpdated ? (
          <div className="alert alert-success py-2 px-3 small mb-0" role="status">
            {locationState.message || 'Your profile changes have been saved.'}
          </div>
        ) : null}

        <header className="aic-profile-head">
          {profile || isOwn || loadFailed ? (
            <>
              <Avatar name={displayName} src={avatarUrl} size="lg" tone="accent" />
              <div className="min-w-0">
                <h1 className="aic-profile-head-name">{displayName}</h1>
                <div className="aic-profile-head-handle">
                  u/{profile?.username ?? username}
                  <span className="visually-hidden">
                    {isOwn ? ' · Your profile' : ' · Member profile'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div
              className="d-flex align-items-center gap-3"
              aria-busy="true"
              aria-label="Loading profile"
            >
              <span className="aic-skeleton aic-skeleton-circle aic-skeleton-lg" />
              <span className="aic-skeleton" style={{ width: '200px', height: '24px' }} />
            </div>
          )}
        </header>

        <nav className="aic-tabs" aria-label="Profile sections">
          {tabs.map((tab) => (
            <Link
              key={tab.id}
              to={tab.to}
              className={`aic-tab ${section === tab.id ? 'is-active' : ''}`.trim()}
              aria-current={section === tab.id ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        {loadFailed ? (
          <ErrorAlert
            title="Could not load profile"
            message="We could not load this profile. Please try again."
            onRetry={() => void query.refetch()}
            isRetrying={query.isRefetching}
          />
        ) : null}

        {isLoading && section === 'posts' ? (
          <div className="d-flex flex-column gap-3" aria-busy="true" aria-label="Loading posts">
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : null}

        {isLoading && section !== 'posts' ? (
          <div className="aic-card py-4" aria-busy="true" aria-label={`Loading ${section}`}>
            <LoadingSpinner size="md" label={`Loading ${section}...`} showLabel />
          </div>
        ) : null}

        {profile ? (
          section === 'posts' ? (
            <UserPostList userId={profile.id} username={profile.username} isOwn={isOwn} />
          ) : section === 'articles' ? (
            <div className="aic-card">
              <EmptyState
                title="No articles yet"
                description={
                  isOwn
                    ? 'Your published technical articles will appear here once article authoring is available.'
                    : `u/${profile.username} has not published any articles yet.`
                }
              />
            </div>
          ) : section === 'issues' ? (
            <div className="aic-card">
              <EmptyState
                title="No issues yet"
                description={
                  isOwn
                    ? 'Technical issues you open will appear here once issue discussions are available.'
                    : `u/${profile.username} has not opened any issues yet.`
                }
              />
            </div>
          ) : (
            <UserList
              userId={profile.id}
              username={profile.username}
              kind={section}
              viewerId={user?.id ?? null}
            />
          )
        ) : null}
      </section>

      <aside className="aic-page-rail" aria-label="Profile details">
        {profile ? (
          <ProfileCard profile={profile} isOwn={isOwn} ownActions={ownActions} />
        ) : isOwn && user ? (
          <OwnFallbackCard user={user} actions={ownActions} />
        ) : isLoading ? (
          <div className="aic-card aic-skeleton-card" aria-hidden="true">
            <span className="aic-skeleton aic-skeleton-circle aic-skeleton-lg mb-3" />
            <span className="aic-skeleton mb-2" style={{ width: '60%' }} />
            <span className="aic-skeleton" style={{ width: '40%' }} />
          </div>
        ) : null}
      </aside>
    </div>
  );
}
