import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type Query } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import { follow, unfollow } from '../api/feedApi';
import { feedKeys, PROFILES_QUERY_KEY } from '../api/queryKeys';
import { invalidateHomeFeeds } from '../utils/cacheHelpers';

export interface UseFollowToggleOptions {
  userId: string;
  displayName: string;
  followed: boolean;
  /** Follower count shown beside the button, when the screen shows one. */
  followerCount?: number;
  /** Optional callback invoked after the follow/unfollow request succeeds. */
  onSuccess?: (followed: boolean) => void;
}

export interface FollowToggleState {
  userId: string;
  displayName: string;
  followed: boolean;
  followerCount: number | undefined;
  pending: boolean;
  error: string | null;
  /** Follow when `next` is true, unfollow when false. Label and count change immediately. */
  setFollowed: (next: boolean) => Promise<void>;
  retry: () => void;
  dismissError: () => void;
}

/** Matches `feedKeys.follows(ownerId, kind)` for any owner. */
function isFollowListQuery(query: Query): boolean {
  const [scope, , kind] = query.queryKey;
  return (
    query.queryKey.length === 3 &&
    scope === 'users' &&
    (kind === 'followers' || kind === 'following')
  );
}

function followErrorMessage(error: unknown, next: boolean, displayName: string): string {
  const action = next ? 'follow' : 'unfollow';
  if (error instanceof ApiError && error.status === 404) {
    return `${displayName} is no longer available.`;
  }
  return `Couldn't ${action} ${displayName}. Check your connection and try again.`;
}

/**
 * Optimistic follow state (wireframe 04): the label and follower count flip on click, the server
 * counts from `FollowResponse` replace them on success, and both roll back if the request fails.
 */
export function useFollowToggle({
  userId,
  displayName,
  followed,
  followerCount,
  onSuccess,
}: UseFollowToggleOptions): FollowToggleState {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ followed, followerCount });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAttempt = useRef<boolean | null>(null);
  const inFlight = useRef(false);

  // Take server values again when the subject changes or a refetch brings new numbers.
  useEffect(() => {
    if (!inFlight.current) {
      setState({ followed, followerCount });
    }
  }, [userId, followed, followerCount]);

  const setFollowed = useCallback(
    async (next: boolean) => {
      if (inFlight.current) {
        return;
      }
      inFlight.current = true;
      lastAttempt.current = next;
      const previous = state;
      setError(null);
      setPending(true);
      setState({
        followed: next,
        followerCount:
          previous.followerCount === undefined
            ? undefined
            : Math.max(0, previous.followerCount + (next ? 1 : -1)),
      });

      try {
        const result = next ? await follow(userId) : await unfollow(userId);
        setState((current) => ({
          followed: result.followed_by_me,
          followerCount:
            current.followerCount === undefined ? undefined : result.followee_follower_count,
        }));
        void queryClient.invalidateQueries({ queryKey: PROFILES_QUERY_KEY });
        // Followee: follower count and followers list.
        void queryClient.invalidateQueries({ queryKey: feedKeys.user(userId) });
        // Viewer: their own following list and counts.
        void queryClient.invalidateQueries({ queryKey: feedKeys.user(result.follower_id) });
        // Any other open followers/following list (e.g. a third member's list the button sits
        // in) carries `followed_by_me` for this user, so refresh those too.
        void queryClient.invalidateQueries({ predicate: isFollowListQuery });
        // Following depends on the follow graph (FR-21); Latest shows who is followed.
        invalidateHomeFeeds(queryClient);
        onSuccess?.(result.followed_by_me);
      } catch (caught) {
        setState(previous);
        setError(followErrorMessage(caught, next, displayName));
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [displayName, onSuccess, queryClient, state, userId],
  );

  const retry = useCallback(() => {
    if (lastAttempt.current !== null) {
      void setFollowed(lastAttempt.current);
    }
  }, [setFollowed]);

  return {
    userId,
    displayName,
    followed: state.followed,
    followerCount: state.followerCount,
    pending,
    error,
    setFollowed,
    retry,
    dismissError: () => setError(null),
  };
}
