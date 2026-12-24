import { useId, type ReactNode, type Ref } from 'react';
import { ErrorAlert, SubmitActions } from '@/components/ui';
import { COMMENT_MAX_LENGTH } from '@/config/posts';
import { ApiError } from '@shared/api/client';
import { useTextForm, type TextFormErrors } from '@shared/hooks/useTextForm';
import { commentBodyLimitMessage, isCommentBodyTooLong } from '../utils/bodyLimit';
import { BodyCounter } from './BodyCounter';

export interface CommentFormProps {
  /** Accessible label for the textarea (e.g. "Add a comment", "Reply to Mira Chen", "Edit comment"). */
  label: string;
  /** Hide the visible label while keeping it accessible to screen readers. */
  hideLabel?: boolean;
  /** Visible placeholder inside the textarea. */
  placeholder?: string;
  /** Initial text (empty for create/reply; current comment text for edit). */
  initialValue?: string;
  /** Submit button label ("Comment", "Reply", "Save"). */
  submitLabel: string;
  /** Spinner label while submitting ("Commenting…", "Replying…", "Saving…"). */
  submittingLabel: string;
  /** When true, Save stays disabled until text differs from `initialValue`. */
  requireChange?: boolean;
  /** Optional Cancel callback (renders a Cancel button in inline reply / edit modes). */
  onCancel?: () => void;
  /** Called with the comment text on valid submit. Rejects to retain text and display feedback. */
  onSubmit: (body: string) => Promise<void>;
  /** Focus the textarea on mount (inline reply and edit). */
  autoFocus?: boolean;
  /** Optional ref forwarded to the textarea element. */
  textareaRef?: Ref<HTMLTextAreaElement>;
  /** Compact spacing for nested reply / edit forms. */
  compact?: boolean;
  /** Optional avatar rendered beside the root composer. */
  leading?: ReactNode;
  /** Clear the textarea after a successful submit (true for create/reply). */
  clearOnSuccess?: boolean;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) {
    return;
  }
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

function mapSubmitError(caught: unknown): TextFormErrors {
  if (caught instanceof ApiError && caught.fieldErrors.body) {
    return { fieldError: caught.fieldErrors.body, formError: null };
  }
  let formError = 'Could not save your comment. Your text is kept; try again.';
  if (caught instanceof ApiError) {
    if (caught.status === 409) {
      formError = caught.detail || 'This comment can no longer be modified.';
    } else if (caught.status === 404) {
      formError = 'This post or comment is no longer available.';
    } else if (caught.status === 0) {
      formError = 'We could not reach AI Connect. Your text is kept; try again.';
    } else {
      formError = caught.detail || formError;
    }
  }
  return { fieldError: null, formError };
}

/** Shared comment composer for root comments, inline replies and inline edits (FR-18, FR-19). */
export function CommentForm({
  label,
  hideLabel = false,
  placeholder = 'Write a comment…',
  initialValue = '',
  submitLabel,
  submittingLabel,
  requireChange = false,
  onCancel,
  onSubmit,
  autoFocus = false,
  textareaRef,
  compact = false,
  leading,
  clearOnSuccess = true,
}: CommentFormProps) {
  const fieldId = useId();
  const form = useTextForm({
    initialValue,
    isTooLong: isCommentBodyTooLong,
    requireChange,
    autoFocus,
    clearOnSuccess,
    onSubmit,
    mapError: mapSubmitError,
  });
  const { value: body, submitting, tooLong, fieldError, formError } = form;

  const counterId = `${fieldId}-counter`;
  const errorId = `${fieldId}-error`;
  const limitId = `${fieldId}-limit`;
  const describedBy = [fieldError ? errorId : null, tooLong ? limitId : null, counterId]
    .filter(Boolean)
    .join(' ');

  return (
    <form
      className={`aic-comment-form ${compact ? 'is-compact' : ''}`.trim()}
      onSubmit={form.handleSubmit}
      noValidate
    >
      {formError ? (
        <ErrorAlert message={formError} onDismiss={form.clearFormError} className="mb-2" />
      ) : null}

      <div className="aic-comment-form-row">
        {leading ? <div className="aic-comment-form-leading">{leading}</div> : null}

        <div className="aic-comment-form-body">
          <label
            htmlFor={fieldId}
            className={hideLabel ? 'visually-hidden' : 'aic-comment-form-label'}
          >
            {label}
          </label>

          <textarea
            ref={(node) => {
              form.textareaRef.current = node;
              assignRef(textareaRef, node);
            }}
            id={fieldId}
            className={`form-control aic-comment-textarea ${fieldError || tooLong ? 'is-invalid' : ''}`.trim()}
            rows={compact ? 2 : 3}
            value={body}
            onChange={(event) => form.change(event.target.value)}
            placeholder={placeholder}
            readOnly={submitting}
            aria-invalid={fieldError || tooLong ? true : undefined}
            aria-describedby={describedBy}
          />

          {fieldError ? (
            <div id={errorId} className="invalid-feedback d-block" role="alert">
              {fieldError}
            </div>
          ) : null}

          <div className="aic-comment-form-footer">
            <div className="aic-comment-form-meta">
              {tooLong ? (
                <span
                  id={limitId}
                  className="aic-editor-status is-error"
                  role="status"
                  aria-live="polite"
                >
                  {commentBodyLimitMessage(body)}
                </span>
              ) : null}
              <BodyCounter id={counterId} body={body} maxLength={COMMENT_MAX_LENGTH} />
            </div>

            <div className="d-flex gap-2">
              <SubmitActions
                small
                submitLabel={submitLabel}
                pendingLabel={submittingLabel}
                pending={submitting}
                submitDisabled={!form.canSubmit}
                onCancel={onCancel}
              />
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
