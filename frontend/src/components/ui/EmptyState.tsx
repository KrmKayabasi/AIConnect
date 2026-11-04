import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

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
      <div className={`rounded-3 border bg-light p-4 text-center ${className ?? ''}`.trim()}>
        {icon ? (
          <div className="aic-empty-state-icon mx-auto mb-2" aria-hidden="true">
            {icon}
          </div>
        ) : null}
        <h3 className="h6 mb-1">{title}</h3>
        {description ? <p className="small text-secondary mb-0">{description}</p> : null}
        {action ? (
          <div className="d-flex flex-wrap justify-content-center gap-2 mt-3">{action}</div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`card shadow-sm border-0 text-center ${className ?? ''}`.trim()}>
      <div className="card-body p-4 p-md-5">
        {icon ? (
          <div className="aic-empty-state-icon mx-auto mb-3" aria-hidden="true">
            {icon}
          </div>
        ) : null}
        <h2 className="h5 mb-2">{title}</h2>
        {description ? (
          <p className="text-secondary mb-0 mx-auto" style={{ maxWidth: '460px' }}>
            {description}
          </p>
        ) : null}
        {action ? (
          <div className="d-flex flex-wrap justify-content-center gap-2 mt-4">{action}</div>
        ) : null}
      </div>
    </div>
  );
}
