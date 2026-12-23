import { PilotBadge } from '@/components/motion/Mascot';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  /** Inline section variant on a panel surface (no comments yet, empty community list…). */
  compact?: boolean;
  className?: string;
}

/**
 * Zero-data state. Full variant sits directly on the page (no card, no border);
 * compact variant uses the tertiary panel surface.
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  if (compact) {
    return (
      <div className={`aic-empty-state aic-empty-state-compact ${className ?? ''}`.trim()}>
        {icon ? (
          <div className="aic-empty-state-icon mx-auto mb-2" aria-hidden="true">
            {icon}
          </div>
        ) : null}
        <h3 className="h6 mb-1">{title}</h3>
        {description ? <p className="small text-body-secondary mb-0">{description}</p> : null}
        {action ? (
          <div className="d-flex flex-wrap justify-content-center gap-2 mt-3">{action}</div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`aic-empty-state ${className ?? ''}`.trim()}>
      {icon ? (
        <div className="aic-empty-state-icon mx-auto mb-3" aria-hidden="true">
          {icon}
        </div>
      ) : (
        <PilotBadge />
      )}
      <h2 className="h5 mb-2">{title}</h2>
      {description ? (
        <p className="text-body-secondary mb-0 mx-auto" style={{ maxWidth: '460px' }}>
          {description}
        </p>
      ) : null}
      {action ? (
        <div className="d-flex flex-wrap justify-content-center gap-2 mt-4">{action}</div>
      ) : null}
    </div>
  );
}
