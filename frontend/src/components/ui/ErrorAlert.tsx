import { LoadingSpinner } from './LoadingSpinner';

export type ErrorAlertVariant = 'danger' | 'warning';

export interface ErrorAlertProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  isRetrying?: boolean;
  onDismiss?: () => void;
  variant?: ErrorAlertVariant;
  className?: string;
}

export function ErrorAlert({
  title,
  message,
  onRetry,
  retryLabel = 'Retry',
  isRetrying = false,
  onDismiss,
  variant = 'danger',
  className,
}: ErrorAlertProps) {
  const retryButtonVariant = variant === 'danger' ? 'btn-outline-danger' : 'btn-outline-dark';

  return (
    <div
      className={`alert alert-${variant} d-flex flex-wrap align-items-center justify-content-between gap-3 mb-0 ${
        className ?? ''
      }`.trim()}
      role="alert"
    >
      <div className="flex-grow-1" style={{ minWidth: '180px' }}>
        {title ? <div className="fw-semibold small mb-1">{title}</div> : null}
        <div className="small text-break">{message}</div>
      </div>

      {onRetry || onDismiss ? (
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          {onRetry ? (
            <button
              type="button"
              className={`btn btn-sm ${retryButtonVariant}`}
              onClick={onRetry}
              disabled={isRetrying}
            >
              {isRetrying ? (
                <LoadingSpinner
                  size="sm"
                  variant={variant === 'danger' ? 'danger' : 'dark'}
                  label="Retrying..."
                  showLabel
                  inline
                />
              ) : (
                retryLabel
              )}
            </button>
          ) : null}

          {onDismiss ? (
            <button
              type="button"
              className="btn-close"
              aria-label="Dismiss alert"
              onClick={onDismiss}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
