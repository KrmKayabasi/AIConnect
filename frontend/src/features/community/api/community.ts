import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@features/account';
import { invalidateHomeFeeds } from '@features/feed';
import { apiFetch } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type { UserSummary } from '@/types/feed';
import type { CommunityRole } from '@/types/community';

export type Status = 'pending' | 'approved' | 'rejected' | 'archived';
interface CommunityInfo {
  id: string;
  name: string;
  description: string | null;
  status: Status;
}
export interface Community extends CommunityInfo {
  member_count: number;
  /** Signed link that expires; null shows the community's initials instead. */
  cover_image_url: string | null;
  joined_by_me: boolean;
  my_role: CommunityRole | null;
}
export interface RequestRow extends CommunityInfo {
  requester: UserSummary | null;
  created_at: string;
  rejection_reason: string | null;
}
export interface Member extends UserSummary {
  role: CommunityRole;
}
export const pathFor = (id: string) => '/communities/' + encodeURIComponent(id);
export function useCollection<T>(path: string, enabled = true) {
  const { user } = useAuth();
  return useInfiniteQuery({
    queryKey: ['communities', user?.id, path],
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiFetch<CursorPage<T>>(
        path + (pageParam ? '?cursor=' + encodeURIComponent(pageParam) : ''),
        { signal },
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}
export function useCommunity(id: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['communities', user?.id, 'detail', id],
    queryFn: ({ signal }) => apiFetch<Community>(pathFor(id), { signal }),
    retry: false,
  });
}
export function useQueue(status: Status, page: number) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['communities', user?.id, 'queue', status, page],
    queryFn: ({ signal }) =>
      apiFetch<{ items: RequestRow[]; total: number }>(
        '/admin/community-requests?status=' + status + '&size=20&page=' + page,
        { signal },
      ),
  });
}
export function useCommunityAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSettled: () => {
      invalidateHomeFeeds(client); // Following shows the communities the member joined
      return client.invalidateQueries({ queryKey: ['communities'] });
    },
  });
}
export const write = (path: string, method: string, body?: unknown) =>
  apiFetch(path, { method, body });

/** "1 member", "1,204 members". */
export function memberLabel(count: number) {
  return `${count.toLocaleString('en')} ${count === 1 ? 'member' : 'members'}`;
}
