import type { TagResponse } from '@/types/article';
import type { MediaResponse, UserSummary } from '@/types/feed';

export type IssueStatus = 'open' | 'closed';

/** What a list of issues shows; `all` is both statuses. */
export type IssueListStatus = IssueStatus | 'all';

export interface IssueSummary {
  id: string;
  author: UserSummary;
  title: string;
  tags: TagResponse[];
  status: IssueStatus;
  created_at: string;
  edited_at: string | null;
  closed_at: string | null;
  reply_count: number;
  solution_count: number;
}

export interface SolutionResponse {
  id: string;
  issue_id: string;
  author: UserSummary;
  body_md: string;
  is_accepted: boolean;
  accepted_at: string | null;
  created_at: string;
  edited_at: string | null;
}

export interface IssueResponse extends IssueSummary {
  body_md: string;
  /** Uploaded images, written in the text as `![…](media:<id>)`; each url expires. */
  media: MediaResponse[];
  accepted_solution: SolutionResponse | null;
}

export interface AcceptedSolutionResponse {
  issue_id: string;
  accepted_solution: SolutionResponse | null;
}

export interface IssueReplyResponse {
  id: string;
  parent_id: string | null;
  author: UserSummary | null;
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  reply_count: number;
}

export interface IssueCreateRequest {
  title: string;
  body_md: string;
  tag_ids: string[];
}

export interface IssueUpdateRequest {
  title?: string;
  body_md?: string;
  tag_ids?: string[];
}

export interface IssueStatusUpdateRequest {
  status: IssueStatus;
}

export interface SolutionCreateRequest {
  body_md: string;
}

export interface SolutionUpdateRequest {
  body_md: string;
}

export interface AcceptedSolutionUpdateRequest {
  solution_id: string;
}

export interface IssueReplyCreateRequest {
  body: string;
  parent_id?: string | null;
}

export interface IssueReplyUpdateRequest {
  body: string;
}

export interface ListIssuesParams {
  tag_id?: string | null;
  status?: IssueStatus | null;
  cursor?: string | null;
  limit?: number;
}

export interface IssueCursorParams {
  cursor?: string | null;
  limit?: number;
}
