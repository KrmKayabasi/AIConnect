import { apiFetch } from '@shared/api/client';
import type { CursorPage } from '@/types/api';
import type {
  AcceptedSolutionResponse,
  AcceptedSolutionUpdateRequest,
  IssueCreateRequest,
  IssueCursorParams,
  IssueReplyCreateRequest,
  IssueReplyResponse,
  IssueReplyUpdateRequest,
  IssueResponse,
  IssueStatus,
  IssueStatusUpdateRequest,
  IssueSummary,
  IssueUpdateRequest,
  ListIssuesParams,
  SolutionCreateRequest,
  SolutionResponse,
  SolutionUpdateRequest,
} from '@/types/issue';

function buildIssuesQuery(params?: ListIssuesParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.tag_id) {
    search.set('tag_id', params.tag_id);
  }
  if (params.status) {
    search.set('status', params.status);
  }
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function buildCursorQuery(params?: IssueCursorParams): string {
  if (!params) {
    return '';
  }
  const search = new URLSearchParams();
  if (params.cursor) {
    search.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** Issues ordered newest first, with optional tag and status intersection (FR-40). */
export async function listIssues(
  params?: ListIssuesParams,
  signal?: AbortSignal,
): Promise<CursorPage<IssueSummary>> {
  return apiFetch<CursorPage<IssueSummary>>(`/issues${buildIssuesQuery(params)}`, { signal });
}

/** Issues opened by one user, newest first (FR-05, FR-31). */
export async function listUserIssues(
  userId: string,
  params?: IssueCursorParams,
  signal?: AbortSignal,
): Promise<CursorPage<IssueSummary>> {
  return apiFetch<CursorPage<IssueSummary>>(
    `/users/${encodeURIComponent(userId)}/issues${buildCursorQuery(params)}`,
    { signal },
  );
}

/** Single issue detail with full Markdown description and accepted solution (FR-31). */
export async function getIssue(issueId: string, signal?: AbortSignal): Promise<IssueResponse> {
  return apiFetch<IssueResponse>(`/issues/${encodeURIComponent(issueId)}`, { signal });
}

/** Open a new issue (FR-30). */
export async function createIssue(payload: IssueCreateRequest): Promise<IssueResponse> {
  return apiFetch<IssueResponse>('/issues', { method: 'POST', body: payload });
}

/** Edit an open issue (author-only, FR-08, FR-36). */
export async function updateIssue(
  issueId: string,
  payload: IssueUpdateRequest,
): Promise<IssueResponse> {
  return apiFetch<IssueResponse>(`/issues/${encodeURIComponent(issueId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an issue along with its replies and solutions (author-only, FR-08, FR-37). */
export async function deleteIssue(issueId: string): Promise<void> {
  return apiFetch<void>(`/issues/${encodeURIComponent(issueId)}`, { method: 'DELETE' });
}

/** Close or reopen an issue (issue author-only, FR-35). */
export async function setIssueStatus(issueId: string, status: IssueStatus): Promise<IssueResponse> {
  const payload: IssueStatusUpdateRequest = { status };
  return apiFetch<IssueResponse>(`/issues/${encodeURIComponent(issueId)}/status`, {
    method: 'PUT',
    body: payload,
  });
}

/** Proposed solutions for an issue, newest first (FR-31, FR-33). */
export async function listSolutions(
  issueId: string,
  params?: IssueCursorParams,
  signal?: AbortSignal,
): Promise<CursorPage<SolutionResponse>> {
  return apiFetch<CursorPage<SolutionResponse>>(
    `/issues/${encodeURIComponent(issueId)}/solutions${buildCursorQuery(params)}`,
    { signal },
  );
}

/** Propose a solution to an open issue (FR-33). */
export async function createSolution(
  issueId: string,
  payload: SolutionCreateRequest,
): Promise<SolutionResponse> {
  return apiFetch<SolutionResponse>(`/issues/${encodeURIComponent(issueId)}/solutions`, {
    method: 'POST',
    body: payload,
  });
}

/** Edit an own solution on an open issue (author-only, FR-08, FR-36). */
export async function updateSolution(
  solutionId: string,
  payload: SolutionUpdateRequest,
): Promise<SolutionResponse> {
  return apiFetch<SolutionResponse>(`/issue-solutions/${encodeURIComponent(solutionId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an own solution (author-only, allowed while closed, FR-08, FR-39). */
export async function deleteSolution(solutionId: string): Promise<void> {
  return apiFetch<void>(`/issue-solutions/${encodeURIComponent(solutionId)}`, {
    method: 'DELETE',
  });
}

/** Accept or replace the accepted solution on an open issue (issue author-only, FR-34). */
export async function acceptSolution(
  issueId: string,
  solutionId: string,
): Promise<AcceptedSolutionResponse> {
  const payload: AcceptedSolutionUpdateRequest = { solution_id: solutionId };
  return apiFetch<AcceptedSolutionResponse>(
    `/issues/${encodeURIComponent(issueId)}/accepted-solution`,
    {
      method: 'PUT',
      body: payload,
    },
  );
}

/** Clear the accepted solution on an open issue (issue author-only, FR-34). */
export async function clearAcceptedSolution(issueId: string): Promise<AcceptedSolutionResponse> {
  return apiFetch<AcceptedSolutionResponse>(
    `/issues/${encodeURIComponent(issueId)}/accepted-solution`,
    {
      method: 'DELETE',
    },
  );
}

/** Root replies of an issue, newest first (FR-31, FR-32). */
export async function listReplies(
  issueId: string,
  params?: IssueCursorParams,
  signal?: AbortSignal,
): Promise<CursorPage<IssueReplyResponse>> {
  return apiFetch<CursorPage<IssueReplyResponse>>(
    `/issues/${encodeURIComponent(issueId)}/replies${buildCursorQuery(params)}`,
    { signal },
  );
}

/** Direct child replies of a reply, oldest first (FR-31, FR-32, FR-38). */
export async function listChildReplies(
  replyId: string,
  params?: IssueCursorParams,
  signal?: AbortSignal,
): Promise<CursorPage<IssueReplyResponse>> {
  return apiFetch<CursorPage<IssueReplyResponse>>(
    `/issue-replies/${encodeURIComponent(replyId)}/replies${buildCursorQuery(params)}`,
    { signal },
  );
}

/** Reply to an open issue or to one of its replies (FR-32). */
export async function createReply(
  issueId: string,
  payload: IssueReplyCreateRequest,
): Promise<IssueReplyResponse> {
  return apiFetch<IssueReplyResponse>(`/issues/${encodeURIComponent(issueId)}/replies`, {
    method: 'POST',
    body: payload,
  });
}

/** Edit an own reply on an open issue (author-only, FR-08, FR-36). */
export async function updateReply(
  replyId: string,
  payload: IssueReplyUpdateRequest,
): Promise<IssueReplyResponse> {
  return apiFetch<IssueReplyResponse>(`/issue-replies/${encodeURIComponent(replyId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

/** Delete an own reply or replace it with `[deleted]` when it has children (FR-08, FR-38). */
export async function deleteReply(replyId: string): Promise<void> {
  return apiFetch<void>(`/issue-replies/${encodeURIComponent(replyId)}`, { method: 'DELETE' });
}
