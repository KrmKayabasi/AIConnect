import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Avatar, EmptyState } from '@/components/ui';
import { useAuth } from '../hooks/useAuth';
import { STUB_DEFAULT_USER } from '../context/auth-context';

interface SamplePublicProfile {
  username: string;
  displayName: string;
  initials: string;
  bio: string;
  interests: string[];
  followingCount: number;
  followersCount: number;
}

const SAMPLE_PROFILES: Record<string, SamplePublicProfile> = {
  alperen: {
    username: 'alperen',
    displayName: 'Alperen KARA',
    initials: 'AK',
    bio: 'Exploring open models, thoughtful software and practical AI.',
    interests: ['Open models', 'Computer vision'],
    followingCount: 18,
    followersCount: 42,
  },
  mira: {
    username: 'mira',
    displayName: 'Mira Chen',
    initials: 'MC',
    bio: 'Exploring open models, thoughtful software and practical AI.',
    interests: ['Open models', 'Computer vision'],
    followingCount: 18,
    followersCount: 42,
  },
};

export function ProfilePage() {
  const { username } = useParams<{ username: string }>();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isFollowing, setIsFollowing] = useState(false);

  const activeOwnUser = user ?? STUB_DEFAULT_USER;
  const isOwnProfile = !username || username.toLowerCase() === activeOwnUser.username.toLowerCase();

  const resolvedProfile: SamplePublicProfile | null = isOwnProfile
    ? {
        username: activeOwnUser.username,
        displayName: activeOwnUser.displayName,
        initials: activeOwnUser.initials,
        bio: activeOwnUser.bio ?? 'No bio added yet.',
        interests: activeOwnUser.interests ?? [],
        followingCount: 18,
        followersCount: 42,
      }
    : (SAMPLE_PROFILES[username.toLowerCase()] ?? null);

  if (!resolvedProfile) {
    return (
      <section className="aic-reading-width mx-auto">
        <EmptyState
          icon="@"
          title="Profile unavailable"
          description={
            <>
              No community profile matches <code>@{username}</code> in the skeleton placeholder
              data. Try <Link to="/u/mira">/u/mira</Link>.
            </>
          }
          action={
            <Link to="/" className="btn btn-outline-secondary btn-sm">
              &larr; Back to feed
            </Link>
          }
        />
      </section>
    );
  }

  const followerCount = resolvedProfile.followersCount + (isFollowing ? 1 : 0);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <section className="aic-reading-width mx-auto">
      <div className="d-flex justify-content-between align-items-center mb-2">
        <span className="small text-secondary">
          {isOwnProfile
            ? 'Your profile (03 / Own profile)'
            : 'Community profile (04 / Other profile)'}
        </span>
        <span className="badge bg-secondary-subtle text-secondary-emphasis">
          D-05 · WBS-4.4 Placeholder
        </span>
      </div>

      <div className="card shadow-sm border-0 overflow-hidden mb-4">
        <div className="aic-auth-aside" style={{ height: '72px' }} />
        <div className="card-body p-4 pt-3">
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
            <Avatar
              name={resolvedProfile.displayName}
              initials={resolvedProfile.initials}
              size="lg"
              className="border border-3 border-white"
            />
            {isOwnProfile ? (
              <div className="d-flex gap-2">
                <Link to="/profile/edit" className="btn btn-outline-secondary btn-sm">
                  Edit profile
                </Link>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={handleLogout}
                >
                  Log out
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={
                  isFollowing ? 'btn btn-outline-secondary btn-sm' : 'btn btn-primary btn-sm'
                }
                onClick={() => setIsFollowing((prev) => !prev)}
              >
                {isFollowing ? 'Following' : '+ Follow'}
              </button>
            )}
          </div>

          <h1 className="h4 mb-0">{resolvedProfile.displayName}</h1>
          <p className="text-secondary small mb-3">@{resolvedProfile.username}</p>
          <p className="mb-3">{resolvedProfile.bio}</p>

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div className="d-flex flex-wrap gap-2">
              {resolvedProfile.interests.map((tag) => (
                <span key={tag} className="badge bg-light text-secondary border fw-normal">
                  {tag}
                </span>
              ))}
            </div>
            <div className="small text-secondary">
              {resolvedProfile.followingCount} following &middot; {followerCount} followers
            </div>
          </div>
        </div>
      </div>

      <div className="d-flex justify-content-between align-items-center mb-3">
        <h2 className="h5 mb-0">Posts</h2>
        <span className="small text-secondary">Newest first</span>
      </div>

      <div className="card shadow-sm border-0">
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-2 mb-2">
            <Avatar name={resolvedProfile.displayName} initials={resolvedProfile.initials} />
            <div>
              <div className="fw-semibold small">{resolvedProfile.displayName}</div>
              <div className="text-secondary small">
                @{resolvedProfile.username} &middot; 5 min ago
              </div>
            </div>
          </div>
          <h3 className="h6 mb-1">A small experiment with open models.</h3>
          <p className="text-secondary small mb-3">
            Sharing what I learned about evaluation and real-world use.
          </p>
          <div className="d-flex justify-content-between align-items-center pt-2 border-top small text-secondary">
            <span>Like 12 &middot; Comments 3</span>
            <Link to="/posts/1" className="text-primary fw-medium">
              View post &rarr;
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
