import type { IssueStatus } from '@/types/issue';

export interface IssueStatusBadgeProps {
  status: IssueStatus;
}

/** Accessible Open / Closed status pill for issue cards and issue detail headers. */
export function IssueStatusBadge({ status }: IssueStatusBadgeProps) {
  const isOpen = status === 'open';
  return (
    <span className={`aic-issue-status ${isOpen ? 'is-open' : 'is-closed'}`}>
      {isOpen ? 'Open' : 'Closed'}
    </span>
  );
}
