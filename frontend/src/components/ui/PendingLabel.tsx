import type { ReactNode } from 'react';
import { LoadingSpinner } from './LoadingSpinner';

export interface PendingLabelProps {
  pending: boolean;
  /** Shown beside the spinner while pending, e.g. "Saving…". */
  pendingLabel: string;
  children: ReactNode;
}

/** Button content that turns into a spinner with a label while its request is out. */
export function PendingLabel({ pending, pendingLabel, children }: PendingLabelProps) {
  return pending ? (
    <LoadingSpinner size="sm" variant="inherit" label={pendingLabel} showLabel inline />
  ) : (
    <>{children}</>
  );
}
