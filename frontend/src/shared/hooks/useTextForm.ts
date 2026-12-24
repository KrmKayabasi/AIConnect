import { useEffect, useRef, useState, type FormEvent } from 'react';

export interface TextFormErrors {
  fieldError: string | null;
  formError: string | null;
}

export interface UseTextFormOptions {
  initialValue: string;
  isTooLong: (value: string) => boolean;
  /** Submit stays disabled until the text differs from `initialValue`. */
  requireChange: boolean;
  autoFocus: boolean;
  clearOnSuccess: boolean;
  /** Resolves with `'handled'` when the caller shows the outcome itself, so the text is kept. */
  onSubmit: (value: string) => Promise<void | 'handled'>;
  mapError: (caught: unknown) => TextFormErrors;
}

/** State of a one-textarea form (comments, replies, solutions): limits, submit and errors. */
export function useTextForm({
  initialValue,
  isTooLong,
  requireChange,
  autoFocus,
  clearOnSuccess,
  onSubmit,
  mapError,
}: UseTextFormOptions) {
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

  const tooLong = isTooLong(value);
  const unchanged = requireChange && value.trim() === initialValue.trim();
  const canSubmit = value.trim().length > 0 && !tooLong && !unchanged && !submitting;

  const change = (next: string) => {
    setValue(next);
    setFieldError(null);
  };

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
      const mapped = mapError(caught);
      setFieldError(mapped.fieldError);
      setFormError(mapped.formError);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return {
    textareaRef,
    value,
    change,
    submitting,
    canSubmit,
    tooLong,
    fieldError,
    formError,
    clearFormError: () => setFormError(null),
    handleSubmit: (event: FormEvent<HTMLFormElement>) => void handleSubmit(event),
  };
}
