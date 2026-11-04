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
  return (
    <div
      className={`alert alert-${variant} d-flex align-items-start justify-content-between gap-3 mb-0 ${
        className ?? ''
      }`.trim()}
      role="alert"
    >
      {/* Actions stay on the right at every width instead of wrapping onto their own row. */}
      <div className="flex-grow-1" style={{ minWidth: 0 }}>
        {title ? <div className="fw-semibold small mb-1">{title}</div> : null}
        <div className="small text-break">{message}</div>
      </div>

      {onRetry || onDismiss ? (
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          {onRetry ? (
            <button
              type="button"
              className="btn btn-sm aic-alert-action"
              onClick={onRetry}
              disabled={isRetrying}
            >
              {isRetrying ? (
                <LoadingSpinner size="sm" variant="inherit" label="Retrying..." showLabel inline />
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
