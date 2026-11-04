import type { CSSProperties } from 'react';

export type SpinnerSize = 'sm' | 'md' | 'lg';
export type SpinnerVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'light' | 'dark';

export interface LoadingSpinnerProps {
  label?: string;
  showLabel?: boolean;
  size?: SpinnerSize;
  variant?: SpinnerVariant;
  inline?: boolean;
  className?: string;
}

const SPINNER_DIMENSIONS: Record<SpinnerSize, CSSProperties | undefined> = {
  sm: undefined,
  md: { width: '1.5rem', height: '1.5rem' },
  lg: { width: '2.25rem', height: '2.25rem' },
};

export function LoadingSpinner({
  label = 'Loading...',
  showLabel,
  size = 'md',
  variant = 'primary',
  inline = false,
  className,
}: LoadingSpinnerProps) {
  const isLabelVisible = showLabel ?? !inline;
  const spinnerClasses = [
    'spinner-border',
    size === 'sm' ? 'spinner-border-sm' : '',
    `text-${variant}`,
  ]
    .filter(Boolean)
    .join(' ');

  if (inline) {
    return (
      <span
        className={`d-inline-flex align-items-center gap-2 ${className ?? ''}`.trim()}
        role="status"
        aria-live="polite"
      >
        <span className={spinnerClasses} style={SPINNER_DIMENSIONS[size]} aria-hidden="true" />
        <span className={isLabelVisible ? 'small' : 'visually-hidden'}>{label}</span>
      </span>
    );
  }

  return (
    <div
      className={`d-flex flex-column align-items-center justify-content-center gap-2 py-4 text-center ${
        className ?? ''
      }`.trim()}
      role="status"
      aria-live="polite"
    >
      <span className={spinnerClasses} style={SPINNER_DIMENSIONS[size]} aria-hidden="true" />
      <span className={isLabelVisible ? 'small text-secondary' : 'visually-hidden'}>{label}</span>
    </div>
  );
}
