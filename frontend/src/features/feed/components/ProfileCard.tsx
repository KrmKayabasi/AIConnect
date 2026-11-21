import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '@/components/ui';
import type { PublicProfileResponse } from '@/types/account';
import { useFollowToggle } from '../hooks/useFollowToggle';
import { profilePath } from '../utils/postFormat';
import { FollowButton } from './FollowButton';

export interface ProfileCardProps {
  profile: PublicProfileResponse;
  isOwn: boolean;
  /** Buttons for the signed-in user's own card (Edit profile, Settings, Sign out). */
  ownActions?: ReactNode;
  /** Hide the bio and interests (post detail keeps the card short). */
  compact?: boolean;
}

/**
 * Right-rail identity card (v4): cover band, avatar, name, bio, counts and the Follow button.
 * The follower count belongs to the same optimistic state as the button, so both roll back together.
 */
// Exact counts (1,208), so a follow visibly adds one.
const formatCount = (value: number) => value.toLocaleString('en-US');

export function ProfileCard({ profile, isOwn, ownActions, compact = false }: ProfileCardProps) {
  const name = profile.display_name || profile.username;
  const follow = useFollowToggle({
    userId: profile.id,
    displayName: name,
    followed: profile.followed_by_me,
    followerCount: profile.follower_count,
  });
  const base = profilePath(profile.username);
  const followerCount = follow.followerCount ?? profile.follower_count;

  return (
    <section className="aic-card aic-profile-card" aria-label={`About ${name}`}>
      <div className="aic-profile-card-cover" aria-hidden="true" />
      <div className="aic-profile-card-body">
        <Avatar
          name={name}
          src={profile.avatar_url}
          size="lg"
          tone="accent"
          className="aic-profile-card-avatar"
          decorative
        />
        <div>
          <Link to={base} className="aic-profile-card-name">
            {name}
          </Link>
          <div className="aic-profile-card-handle">
            u/{profile.username}
            {isOwn ? ' · you' : ''}
          </div>
        </div>

        {!compact && profile.bio ? <p className="aic-profile-card-bio">{profile.bio}</p> : null}
        {!compact && profile.interest_tags.length > 0 ? (
          <ul className="aic-tag-list" aria-label="Interests">
            {profile.interest_tags.map((tag) => (
              <li key={tag.id} className="aic-tag">
                {tag.name}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="aic-profile-stats">
          <Link to={`${base}/followers`} className="aic-profile-stat">
            <strong aria-live="polite">{formatCount(followerCount)}</strong>
            <span>Followers</span>
          </Link>
          <Link to={`${base}/following`} className="aic-profile-stat">
            <strong>{formatCount(profile.following_count)}</strong>
            <span>Following</span>
          </Link>
        </div>

        {isOwn ? ownActions : <FollowButton follow={follow} block />}
      </div>
    </section>
  );
}
