import { ClosedIssueIcon, IssueIcon } from '@/components/ui';
import type { IssueStatus } from '@/types/issue';
import { formatDay } from '@shared/utils/date';

export interface IssueStatusBadgeProps {
  status: IssueStatus;
  /** On the issue's own page the pill has an icon and says when it was closed. */
  detailed?: boolean;
  closedAt?: string | null;
}

/** Accessible Open / Closed status pill for issue lists and issue detail headers. */
export function IssueStatusBadge({ status, detailed = false, closedAt }: IssueStatusBadgeProps) {
  const isOpen = status === 'open';
  const Icon = isOpen ? IssueIcon : ClosedIssueIcon;
  return (
    <span
      className={`aic-issue-status ${isOpen ? 'is-open' : 'is-closed'} ${detailed ? 'is-detailed' : ''}`.trim()}
    >
      {detailed ? <Icon size={isOpen ? 16 : 14} aria-hidden="true" /> : null}
      <span>
        {isOpen ? 'Open' : 'Closed'}
        {!isOpen && detailed && closedAt ? (
          <>
            {' '}
            <time dateTime={closedAt}>{formatDay(closedAt)}</time>
          </>
        ) : null}
      </span>
    </span>
  );
}
