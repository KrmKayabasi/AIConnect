import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface BaseFormFieldProps {
  id?: string;
  label: string;
  error?: string | null;
  hint?: string;
  wrapperClassName?: string;
  hideLabel?: boolean;
}

export interface InputFormFieldProps
  extends BaseFormFieldProps, Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size'> {
  as?: 'input';
  controlSize?: 'sm' | 'md' | 'lg';
  enablePasswordToggle?: boolean;
}

export interface TextareaFormFieldProps
  extends BaseFormFieldProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  as: 'textarea';
}

export interface SelectFormFieldProps
  extends BaseFormFieldProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'size'> {
  as: 'select';
  controlSize?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}

export type FormFieldProps = InputFormFieldProps | TextareaFormFieldProps | SelectFormFieldProps;

function resolveControlSizeClass(
  prefix: 'form-control' | 'form-select',
  controlSize?: 'sm' | 'md' | 'lg',
): string {
  if (controlSize === 'sm') {
    return `${prefix}-sm`;
  }
  if (controlSize === 'lg') {
    return `${prefix}-lg`;
  }
  return '';
}

export function FormField(props: FormFieldProps) {
  const generatedId = useId();
  const fieldId = props.id ?? `aic-field-${generatedId}`;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const hasError = Boolean(props.error && props.error.trim().length > 0);
  const hasHint = Boolean(props.hint && props.hint.trim().length > 0);

  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const describedByIds = [hasHint ? hintId : null, hasError ? errorId : null]
    .filter(Boolean)
    .join(' ');
  const ariaDescribedBy = describedByIds.length > 0 ? describedByIds : undefined;

  const wrapperClass = props.wrapperClassName ?? 'mb-3';
  const labelClass = props.hideLabel
    ? 'visually-hidden'
    : 'form-label small fw-medium mb-1 d-inline-flex align-items-center gap-1';

  const renderControl = () => {
    if (props.as === 'textarea') {
      const {
        as: _as,
        id: _id,
        label: _label,
        error: _error,
        hint: _hint,
        wrapperClassName: _wrapperClassName,
        hideLabel: _hideLabel,
        className,
        ...textareaProps
      } = props;
      void _as;
      void _id;
      void _label;
      void _error;
      void _hint;
      void _wrapperClassName;
      void _hideLabel;

      const classes = ['form-control', hasError ? 'is-invalid' : '', className ?? '']
        .filter(Boolean)
        .join(' ');

      return (
        <textarea
          id={fieldId}
          className={classes}
          aria-invalid={hasError || undefined}
          aria-describedby={ariaDescribedBy}
          {...textareaProps}
        />
      );
    }

    if (props.as === 'select') {
      const {
        as: _as,
        id: _id,
        label: _label,
        error: _error,
        hint: _hint,
        wrapperClassName: _wrapperClassName,
        hideLabel: _hideLabel,
        controlSize,
        className,
        children,
        ...selectProps
      } = props;
      void _as;
      void _id;
      void _label;
      void _error;
      void _hint;
      void _wrapperClassName;
      void _hideLabel;

      const classes = [
        'form-select',
        resolveControlSizeClass('form-select', controlSize),
        hasError ? 'is-invalid' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ');

      return (
        <select
          id={fieldId}
          className={classes}
          aria-invalid={hasError || undefined}
          aria-describedby={ariaDescribedBy}
          {...selectProps}
        >
          {children}
        </select>
      );
    }

    const {
      as: _as,
      id: _id,
      label,
      error: _error,
      hint: _hint,
      wrapperClassName: _wrapperClassName,
      hideLabel: _hideLabel,
      controlSize,
      enablePasswordToggle,
      type = 'text',
      className,
      ...inputProps
    } = props;
    void _as;
    void _id;
    void _error;
    void _hint;
    void _wrapperClassName;
    void _hideLabel;

    const showToggle = type === 'password' && Boolean(enablePasswordToggle);
    const resolvedType = showToggle ? (isPasswordVisible ? 'text' : 'password') : type;

    const classes = [
      'form-control',
      resolveControlSizeClass('form-control', controlSize),
      hasError ? 'is-invalid' : '',
      className ?? '',
    ]
      .filter(Boolean)
      .join(' ');

    const inputElement = (
      <input
        id={fieldId}
        type={resolvedType}
        className={classes}
        aria-invalid={hasError || undefined}
        aria-describedby={ariaDescribedBy}
        {...inputProps}
      />
    );

    if (!showToggle) {
      return inputElement;
    }

    const toggleSizeClass = controlSize === 'sm' ? 'btn-sm' : controlSize === 'lg' ? 'btn-lg' : '';

    return (
      <div className="input-group has-validation">
        {inputElement}
        <button
          type="button"
          className={`btn btn-outline-secondary aic-password-toggle ${toggleSizeClass}`.trim()}
          onClick={() => setIsPasswordVisible((prev) => !prev)}
          aria-label={isPasswordVisible ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={isPasswordVisible}
          disabled={inputProps.disabled}
        >
          {isPasswordVisible ? 'Hide' : 'Show'}
        </button>
      </div>
    );
  };

  return (
    <div className={wrapperClass}>
      <label htmlFor={fieldId} className={labelClass}>
        <span>{props.label}</span>
        {props.required && !props.hideLabel ? (
          <span className="text-danger" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>

      {renderControl()}

      {hasHint ? (
        <div id={hintId} className="form-text">
          {props.hint}
        </div>
      ) : null}

      {hasError ? (
        <div id={errorId} className="invalid-feedback d-block">
          {props.error}
        </div>
      ) : null}
    </div>
  );
}
