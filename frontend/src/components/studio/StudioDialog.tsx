import { useRef, useEffect, type ReactNode } from 'react';
import { CloseIcon } from '@/components/ui';

export function StudioDialog({
  label,
  close,
  children,
  className,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  className: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`studio-dialog ${className}`}
      onCancel={(event) => {
        event.stopPropagation();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="studio-surface">
        <button type="button" onClick={close} className="studio-close" aria-label="Close">
          <CloseIcon />
        </button>
        {children}
      </div>
    </dialog>
  );
}
