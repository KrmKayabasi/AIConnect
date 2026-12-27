import { useId } from 'react';
import { ErrorAlert, SubmitActions } from '@/components/ui';
import { ApiError } from '@shared/api/client';
import { useTextForm } from '@shared/hooks/useTextForm';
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
  /** A short note under the box; the counter takes its place near the limit. */
  hint?: string;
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
  hint,
}: IssueTextFormProps) {
  const fieldId = useId();
  const form = useTextForm({
    initialValue,
    isTooLong: (text) => codePointLength(text) > maxLength,
    requireChange,
    autoFocus,
    clearOnSuccess,
    onSubmit,
    mapError: (caught) => {
      if (!(caught instanceof ApiError)) {
        return {
          fieldError: null,
          formError: 'Could not save your changes. Your text is kept; try again.',
        };
      }
      const fieldError = caught.fieldErrors[fieldErrorKey] ?? caught.fieldErrors.body ?? null;
      return {
        fieldError,
        formError: fieldError
          ? null
          : formatIssueError(caught, 'Could not save your changes. Try again.'),
      };
    },
  });
  const { value, submitting, tooLong, fieldError, formError } = form;
  const charCount = codePointLength(value);
  const nearLimit = charCount > maxLength * 0.8;

  const counterId = `${fieldId}-counter`;
  const errorId = `${fieldId}-error`;
  const describedBy = [fieldError || tooLong ? errorId : null, counterId].filter(Boolean).join(' ');

  return (
    <form
      className={`aic-comment-form ${compact ? 'is-compact' : ''}`.trim()}
      onSubmit={form.handleSubmit}
      noValidate
    >
      <label
        htmlFor={fieldId}
        className={hideLabel ? 'visually-hidden' : 'aic-comment-form-label mb-1'}
      >
        {label}
      </label>

      <textarea
        ref={form.textareaRef}
        id={fieldId}
        name={fieldErrorKey}
        rows={rows}
        className={`form-control aic-comment-textarea ${fieldError || tooLong ? 'is-invalid' : ''}`.trim()}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          form.change(event.target.value);
          form.clearFormError();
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
        <ErrorAlert className="mt-2 mb-0" message={formError} onDismiss={form.clearFormError} />
      ) : null}

      <div className="aic-comment-form-footer mt-2">
        <span id={counterId} className={`aic-editor-counter ${tooLong ? 'is-over' : ''}`.trim()}>
          {nearLimit ? `${charCount} / ${maxLength}` : hint}
        </span>

        <div className="aic-comment-form-meta">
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
    </form>
  );
}
