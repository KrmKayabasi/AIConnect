import { useQuery } from '@tanstack/react-query';
import { getTags } from '../api/accountApi';

export const tagsQueryKey = ['tags'] as const;

/** Complete alphabetical tag taxonomy for interest selection (`GET /tags`). */
export function useTags(enabled = true) {
  return useQuery({
    queryKey: tagsQueryKey,
    queryFn: ({ signal }) => getTags(signal),
    enabled,
  });
}
