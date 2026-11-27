import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import { likePost, unlikePost } from '../api/feedApi';
import { patchPostInCaches } from '../utils/cacheHelpers';

export interface UseLikeToggleOptions {
  postId: string;
  liked: boolean;
  likeCount: number;
}

export interface LikeToggleState {
  liked: boolean;
  likeCount: number;
  pending: boolean;
  error: string | null;
  toggle: () => Promise<void>;
  dismissError: () => void;
}

function likeErrorMessage(error: unknown, nextLiked: boolean): string {
  if (error instanceof ApiError && error.status === 404) {
    return 'This post is no longer available.';
  }
  return nextLiked
    ? "Couldn't like this post. Check your connection and try again."
    : "Couldn't remove your like. Check your connection and try again.";
}

/**
 * Optimistic post like toggle (FR-17, wireframes 06 & 08):
 * flips state and count immediately, locks repeated clicks while pending, adopts the
 * authoritative count from `LikeResponse` on success, and rolls back with an error message on failure.
 */
export function useLikeToggle({ postId, liked, likeCount }: UseLikeToggleOptions): LikeToggleState {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ liked, likeCount });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef(state);
  const activePostIdRef = useRef(postId);
  const inFlightPostIdRef = useRef<string | null>(null);

  useEffect(() => {
    const postChanged = activePostIdRef.current !== postId;
    activePostIdRef.current = postId;
    if (postChanged) {
      const next = { liked, likeCount };
      stateRef.current = next;
      setState(next);
      setPending(inFlightPostIdRef.current === postId);
      setError(null);
      return;
    }
    if (inFlightPostIdRef.current !== postId) {
      const next = { liked, likeCount };
      stateRef.current = next;
      setState(next);
    }
  }, [postId, liked, likeCount]);

  const toggle = useCallback(async () => {
    const targetPostId = postId;
    if (inFlightPostIdRef.current === targetPostId) {
      return;
    }
    inFlightPostIdRef.current = targetPostId;
    const previous = stateRef.current;
    const nextLiked = !previous.liked;
    const optimistic = {
      liked: nextLiked,
      likeCount: Math.max(0, previous.likeCount + (nextLiked ? 1 : -1)),
    };

    stateRef.current = optimistic;
    setState(optimistic);
    setPending(true);
    setError(null);

    try {
      const result = nextLiked ? await likePost(targetPostId) : await unlikePost(targetPostId);
      patchPostInCaches(queryClient, targetPostId, (post) => ({
        ...post,
        liked_by_me: result.liked_by_me,
        like_count: result.like_count,
      }));
      if (activePostIdRef.current === targetPostId) {
        const confirmed = {
          liked: result.liked_by_me,
          likeCount: result.like_count,
        };
        stateRef.current = confirmed;
        setState(confirmed);
      }
    } catch (caught) {
      if (activePostIdRef.current === targetPostId) {
        stateRef.current = previous;
        setState(previous);
        setError(likeErrorMessage(caught, nextLiked));
      }
    } finally {
      if (inFlightPostIdRef.current === targetPostId) {
        inFlightPostIdRef.current = null;
      }
      if (activePostIdRef.current === targetPostId) {
        setPending(false);
      }
    }
  }, [postId, queryClient]);

  const dismissError = useCallback(() => setError(null), []);

  return {
    liked: state.liked,
    likeCount: state.likeCount,
    pending,
    error,
    toggle,
    dismissError,
  };
}
