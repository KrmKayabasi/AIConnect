import { Link } from 'react-router-dom';
import { ConfirmModal, EmptyState, LoadingSpinner } from '@/components/ui';

export interface DiscardChangesModalProps {
  /** What is being edited, e.g. "article". */
  noun: string;
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DiscardChangesModal({ noun, ...props }: DiscardChangesModalProps) {
  return (
    <ConfirmModal
      title="Discard unsaved changes?"
      description={`Your edits to this ${noun} have not been saved yet.`}
      confirmLabel="Discard changes"
      cancelLabel="Keep editing"
      variant="danger"
      {...props}
    />
  );
}

/** Shown while the document to edit loads. */
export function EditorLoading({ noun }: { noun: string }) {
  return (
    <div className="aic-page-main aic-article-editor-shell">
      <div className="aic-card py-4" aria-busy="true" aria-label={`Loading ${noun} editor`}>
        <LoadingSpinner size="md" label={`Loading ${noun}...`} showLabel />
      </div>
    </div>
  );
}

export interface EditorUnavailableProps {
  title: string;
  description: string;
  linkTo: string;
  linkLabel: string;
}

/** Shown in place of the editor when the document can't be edited, with one way back. */
export function EditorUnavailable({
  title,
  description,
  linkTo,
  linkLabel,
}: EditorUnavailableProps) {
  return (
    <div className="aic-page-main aic-reading-width">
      <div className="aic-card">
        <EmptyState
          title={title}
          description={description}
          action={
            <Link to={linkTo} className="btn btn-primary btn-sm">
              {linkLabel}
            </Link>
          }
        />
      </div>
    </div>
  );
}
