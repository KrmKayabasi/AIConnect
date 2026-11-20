import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LoadingSpinner } from './LoadingSpinner';

export type ConfirmModalVariant = 'danger' | 'primary';

export interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmModalVariant;
  isConfirming?: boolean;
  inlinePreview?: boolean;
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConfirmModal({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  isConfirming = false,
  inlinePreview = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  const isConfirmingRef = useRef(isConfirming);

  useEffect(() => {
    onCancelRef.current = onCancel;
    isConfirmingRef.current = isConfirming;
  }, [onCancel, isConfirming]);

  useEffect(() => {
    if (!isOpen || inlinePreview) {
      return;
    }

    const previousActiveElement = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const initialTarget = cancelButtonRef.current ?? dialogRef.current;
    initialTarget?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!isConfirmingRef.current) {
          event.preventDefault();
          onCancelRef.current();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusableElements = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusableElements.length === 0) {
          event.preventDefault();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey && document.activeElement === firstElement) {
          event.preventDefault();
          lastElement?.focus();
        } else if (!event.shiftKey && document.activeElement === lastElement) {
          event.preventDefault();
          firstElement?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousActiveElement && previousActiveElement.isConnected) {
        previousActiveElement.focus();
      }
    };
  }, [isOpen, inlinePreview]);

  if (!isOpen) {
    return null;
  }

  const dialogCard = (
    <div
      ref={dialogRef}
      className={`aic-modal-dialog ${inlinePreview ? 'aic-modal-dialog-inline' : ''}`.trim()}
      role={inlinePreview ? 'region' : 'dialog'}
      aria-modal={inlinePreview ? undefined : 'true'}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      tabIndex={inlinePreview ? undefined : -1}
    >
      <div className="d-flex justify-content-between align-items-start gap-3 mb-2">
        <h2 id={titleId} className="h5 mb-0">
          {title}
        </h2>
        <button
          type="button"
          className="btn-close"
          aria-label="Close confirmation dialog"
          onClick={onCancel}
          disabled={isConfirming}
        />
      </div>

      <div
        id={descriptionId}
        className={`text-body-secondary small ${children ? 'mb-3' : 'mb-4'}`.trim()}
      >
        {description}
      </div>

      {children ? <div className="mb-4">{children}</div> : null}

      <div className="d-flex flex-wrap justify-content-end gap-2">
        <button
          ref={cancelButtonRef}
          type="button"
          className="btn btn-quiet"
          onClick={onCancel}
          disabled={isConfirming}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn btn-${variant}`}
          onClick={onConfirm}
          disabled={isConfirming}
        >
          {isConfirming ? (
            <LoadingSpinner
              size="sm"
              variant="inherit"
              label={`${confirmLabel}...`}
              showLabel
              inline
            />
          ) : (
            confirmLabel
          )}
        </button>
      </div>
    </div>
  );

  if (inlinePreview) {
    return dialogCard;
  }

  if (typeof document === 'undefined') {
    return null;
  }

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isConfirming) {
      onCancel();
    }
  };

  return createPortal(
    <div className="aic-modal-backdrop" onMouseDown={handleBackdropClick}>
      {dialogCard}
    </div>,
    document.body,
  );
}
