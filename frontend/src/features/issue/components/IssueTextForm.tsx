import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ErrorAlert, LoadingSpinner } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { codePointLength } from '@shared/utils/validators';
import { formatIssueError } from '../utils/issueFormat';

export interface IssueTextFormProps {
  label: string;
  hideLabel?: boolean;
  placeholder?: string;
  initialValue?: string;
  maxLength: number;
  fieldErrorKey?: 'body_md' | 'body';
  rows?: number;
  submitLabel: string;
  submittingLabel: string;
  requireChange?: boolean;
  onCancel?: () => void;
  /** Return `'handled'` when the caller preserves/renders conflict state externally. */
  onSubmit: (value: string) => Promise<void | 'handled'>;
  autoFocus?: boolean;
  compact?: boolean;
  clearOnSuccess?: boolean;
}

/** Shared Markdown composer for proposing/editing solutions and creating/editing issue replies. */
export function IssueTextForm({
  label,
  hideLabel = false,
  placeholder = 'Write in Markdown…',
  initialValue = '',
  maxLength,
  fieldErrorKey = 'body',
  rows = 3,
  submitLabel,
  submittingLabel,
  requireChange = false,
  onCancel,
  onSubmit,
  autoFocus = false,
  compact = false,
  clearOnSuccess = true,
}: IssueTextFormProps) {
  const fieldId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const submittingRef = useRef(false);

  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (autoFocus && textareaRef.current) {
      textareaRef.current.focus();
      const end = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(end, end);
    }
  }, [autoFocus]);

  const charCount = codePointLength(value);
  const isBlank = value.trim().length === 0;
  const tooLong = charCount > maxLength;
  const unchanged = Boolean(requireChange && value.trim() === initialValue.trim());
  const canSubmit = !isBlank && !tooLong && !unchanged && !submitting;

  const counterId = `${fieldId}-counter`;
  const errorId = `${fieldId}-error`;
  const describedBy = [fieldError || tooLong ? errorId : null, counterId].filter(Boolean).join(' ');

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
      const outcome = await onSubmit(value);
      if (outcome !== 'handled' && clearOnSuccess) {
        setValue('');
      }
    } catch (caught) {
      if (caught instanceof ApiError) {
        const apiFieldMessage = caught.fieldErrors[fieldErrorKey] ?? caught.fieldErrors.body;
        if (apiFieldMessage) {
          setFieldError(apiFieldMessage);
        } else {
          setFormError(formatIssueError(caught, 'Could not save your changes. Try again.'));
        }
      } else {
        setFormError('Could not save your changes. Your text is kept; try again.');
      }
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
      <label
        htmlFor={fieldId}
        className={hideLabel ? 'visually-hidden' : 'aic-comment-form-label mb-1'}
      >
        {label}
      </label>

      <textarea
        ref={textareaRef}
        id={fieldId}
        name={fieldErrorKey}
        rows={rows}
        className={`form-control aic-comment-textarea ${fieldError || tooLong ? 'is-invalid' : ''}`.trim()}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          if (fieldError) {
            setFieldError(null);
          }
          if (formError) {
            setFormError(null);
          }
        }}
        readOnly={submitting}
        aria-invalid={Boolean(fieldError || tooLong) || undefined}
        aria-describedby={describedBy}
      />

      {tooLong ? (
        <div id={errorId} className="invalid-feedback d-block" role="alert">
          Must be at most {maxLength} characters.
        </div>
      ) : fieldError ? (
        <div id={errorId} className="invalid-feedback d-block" role="alert">
          {fieldError}
        </div>
      ) : null}

      {formError ? (
        <ErrorAlert
          className="mt-2 mb-0"
          message={formError}
          onDismiss={() => setFormError(null)}
        />
      ) : null}

      <div className="aic-comment-form-footer mt-2">
        <span id={counterId} className={`aic-editor-counter ${tooLong ? 'is-over' : ''}`.trim()}>
          {charCount} / {maxLength}
        </span>

        <div className="aic-comment-form-meta">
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
            className="btn btn-primary btn-sm"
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
    </form>
  );
}
