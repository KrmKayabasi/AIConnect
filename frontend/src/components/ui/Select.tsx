import type { ReactNode, SelectHTMLAttributes } from 'react';
import { ChevronDownIcon } from './icons';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Drawn inside the pill, before the value. */
  icon?: ReactNode;
  children: ReactNode;
}

/**
 * The pill-shaped select for filters and toolbars. The native select stays, with our own arrow:
 * the browser's arrow ignores the padding and sits on the border. Forms use `FormField`.
 */
export function Select({ icon, children, className, ...props }: SelectProps) {
  return (
    <span className={`aic-select ${icon ? 'has-icon' : ''} ${className ?? ''}`.trim()}>
      <select {...props}>{children}</select>
      {icon ? <span className="aic-select-icon">{icon}</span> : null}
      <span className="aic-select-arrow">
        <ChevronDownIcon size={16} aria-hidden="true" />
      </span>
    </span>
  );
}
