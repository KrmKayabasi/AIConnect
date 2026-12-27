import { useEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Accessible name: pass the id of a visible heading, or a label. */
  labelledBy?: string;
  label?: string;
  /** `dark` is the full-screen media viewer. */
  tone?: 'light' | 'dark';
  className?: string;
  /** Element focused on open; the dialog itself otherwise. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * A modal layer rendered into `document.body`: backdrop click (or one on an empty area marked
 * `data-backdrop`) and Escape close it, Tab stays inside, page scroll is locked, and focus goes back to where it was on close.
 */
export function Dialog({
  isOpen,
  onClose,
  labelledBy,
  label,
  tone = 'light',
  className,
  initialFocusRef,
  children,
}: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousActiveElement = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (initialFocusRef?.current ?? dialogRef.current)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousActiveElement?.isConnected) {
        previousActiveElement.focus();
      }
    };
  }, [isOpen, initialFocusRef]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const handleBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    // A full-screen dialog covers the backdrop, so its empty areas are marked `data-backdrop`.
    const target = event.target as Element;
    if (event.button === 0 && (target === event.currentTarget || target.matches('[data-backdrop]')))
      onClose();
  };

  return createPortal(
    <div
      className={`aic-modal-backdrop ${tone === 'dark' ? 'aic-modal-backdrop-dark' : ''}`.trim()}
      onMouseDown={handleBackdrop}
    >
      <div
        ref={dialogRef}
        className={className ?? 'aic-modal-dialog'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
