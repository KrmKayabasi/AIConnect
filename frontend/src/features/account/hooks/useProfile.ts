import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@shared/api/client';
import { getProfileByUsername } from '../api/accountApi';

export const profileQueryKey = (username: string) =>
  ['profiles', username.trim().toLowerCase()] as const;

/** Public profile by username (FR-05). 404 is final, so it is not retried. */
export function useProfile(username: string | undefined) {
  return useQuery({
    queryKey: profileQueryKey(username ?? ''),
    queryFn: ({ signal }) => getProfileByUsername(username as string, signal),
    enabled: Boolean(username),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 1,
  });
}
