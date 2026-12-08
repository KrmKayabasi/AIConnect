import type { IssueStatus } from '@/types/issue';

export interface IssueListFilters {
  tagId?: string | null;
  status?: IssueStatus | null;
}

/** React Query keys for issues, solutions, and threaded replies. */
export const issueKeys = {
  all: ['issues'] as const,
  lists: () => ['issues', 'list'] as const,
  list: (filters: IssueListFilters) =>
    ['issues', 'list', filters.tagId ?? null, filters.status ?? null] as const,
  detail: (issueId: string) => ['issues', 'detail', issueId] as const,
  userIssues: (userId: string) => ['users', userId, 'issues'] as const,
  solutions: (issueId: string) => ['issues', 'detail', issueId, 'solutions'] as const,
  replies: (issueId: string) => ['issues', 'detail', issueId, 'replies'] as const,
  childReplies: (replyId: string) => ['issue-replies', replyId, 'replies'] as const,
  tags: ['tags'] as const,
};
