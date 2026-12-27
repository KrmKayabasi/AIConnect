import { PendingLabel } from './PendingLabel';

export interface SubmitActionsProps {
  submitLabel: string;
  /** Spinner label while submitting, e.g. "Saving…". */
  pendingLabel: string;
  pending: boolean;
  /** Blocks submit for reasons other than `pending`. */
  submitDisabled?: boolean;
  /** Omit to leave Cancel out. */
  onCancel?: () => void;
  cancelLabel?: string;
  small?: boolean;
}

/** Cancel and submit at the end of a form; the caller lays them out. */
export function SubmitActions({
  submitLabel,
  pendingLabel,
  pending,
  submitDisabled = false,
  onCancel,
  cancelLabel = 'Cancel',
  small = false,
}: SubmitActionsProps) {
  const size = small ? ' btn-sm' : '';
  return (
    <>
      {onCancel ? (
        <button
          type="button"
          className={`btn aic-btn-surface${size}`}
          onClick={onCancel}
          disabled={pending}
        >
          {cancelLabel}
        </button>
      ) : null}
      <button
        type="submit"
        className={`btn btn-primary${size}`}
        disabled={pending || submitDisabled}
        aria-busy={pending || undefined}
      >
        <PendingLabel pending={pending} pendingLabel={pendingLabel}>
          {submitLabel}
        </PendingLabel>
      </button>
    </>
  );
}
