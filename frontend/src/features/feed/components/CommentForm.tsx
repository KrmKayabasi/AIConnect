import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ErrorAlert, LoadingSpinner } from '@/components/ui';
import { COMMENT_MAX_LENGTH } from '@/config/posts';
import { ApiError } from '@shared/api/client';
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

function formatSubmitError(caught: unknown): {
  fieldError: string | null;
  formError: string | null;
} {
  if (caught instanceof ApiError) {
    if (caught.fieldErrors.body) {
      return { fieldError: caught.fieldErrors.body, formError: null };
    }
    if (caught.status === 409) {
      return {
        fieldError: null,
        formError: caught.detail || 'This comment can no longer be modified.',
      };
    }
    if (caught.status === 404) {
      return {
        fieldError: null,
        formError: 'This post or comment is no longer available.',
      };
    }
    if (caught.status === 0) {
      return {
        fieldError: null,
        formError: 'We could not reach AI Connect. Your text is kept; try again.',
      };
    }
    return {
      fieldError: null,
      formError: caught.detail || 'Could not save your comment. Your text is kept; try again.',
    };
  }
  return {
    fieldError: null,
    formError: 'Could not save your comment. Your text is kept; try again.',
  };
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
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);

  const [body, setBody] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (autoFocus && localRef.current) {
      localRef.current.focus();
      const end = localRef.current.value.length;
      localRef.current.setSelectionRange(end, end);
    }
  }, [autoFocus]);

  const isBlank = body.trim().length === 0;
  const tooLong = isCommentBodyTooLong(body);
  const unchanged = Boolean(requireChange && body.trim() === initialValue.trim());
  const canSubmit = !isBlank && !tooLong && !unchanged && !submitting;

  const counterId = `${fieldId}-counter`;
  const errorId = `${fieldId}-error`;
  const limitId = `${fieldId}-limit`;
  const describedBy = [fieldError ? errorId : null, tooLong ? limitId : null, counterId]
    .filter(Boolean)
    .join(' ');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setFieldError(null);

    try {
      await onSubmit(body);
      if (clearOnSuccess) {
        setBody('');
      }
    } catch (caught) {
      const mapped = formatSubmitError(caught);
      setFieldError(mapped.fieldError);
      setFormError(mapped.formError);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form
      className={`aic-comment-form ${compact ? 'is-compact' : ''}`.trim()}
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
    >
      {formError ? (
        <ErrorAlert message={formError} onDismiss={() => setFormError(null)} className="mb-2" />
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
              localRef.current = node;
              assignRef(textareaRef, node);
            }}
            id={fieldId}
            className={`form-control aic-comment-textarea ${fieldError || tooLong ? 'is-invalid' : ''}`.trim()}
            rows={compact ? 2 : 3}
            value={body}
            onChange={(event) => {
              setBody(event.target.value);
              if (fieldError) {
                setFieldError(null);
              }
            }}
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
              {onCancel ? (
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
                  onClick={onCancel}
                  disabled={submitting}
                >
                  Cancel
                </button>
              ) : null}
              <button
                type="submit"
                className="btn btn-primary btn-sm px-3"
                disabled={!canSubmit}
                aria-busy={submitting || undefined}
              >
                {submitting ? (
                  <LoadingSpinner
                    size="sm"
                    variant="inherit"
                    label={submittingLabel}
                    showLabel
                    inline
                  />
                ) : (
                  submitLabel
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
