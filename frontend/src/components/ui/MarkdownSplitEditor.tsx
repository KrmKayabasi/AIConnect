import { useId, useRef, type KeyboardEvent } from 'react';
import { codePointLength } from '@shared/utils/validators';
import { MarkdownContent } from './MarkdownContent';

export type MarkdownEditorTab = 'write' | 'preview';

export interface MarkdownSplitEditorProps {
  id?: string;
  name?: string;
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  previewPlaceholder?: string;
  error?: string | null;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  rows?: number;
  isDesktop: boolean;
  activeTab: MarkdownEditorTab;
  onTabChange: (tab: MarkdownEditorTab) => void;
}

/**
 * Shared Markdown editor with ARIA Write/Preview tabs below desktop width and
 * side-by-side live preview on desktop (`>= 1200px`), reused across articles and issues.
 */
export function MarkdownSplitEditor({
  id,
  name = 'body_md',
  label,
  value,
  maxLength,
  onChange,
  onBlur,
  placeholder = 'Write in Markdown...',
  previewPlaceholder = 'Nothing to preview yet.',
  error,
  disabled = false,
  readOnly = false,
  required = false,
  rows = 12,
  isDesktop,
  activeTab,
  onTabChange,
}: MarkdownSplitEditorProps) {
  const generatedId = useId();
  const bodyFieldId = id ?? generatedId;
  const bodyHintId = `${bodyFieldId}-hint`;
  const bodyErrorId = `${bodyFieldId}-error`;
  const writeTabId = `${bodyFieldId}-write-tab`;
  const previewTabId = `${bodyFieldId}-preview-tab`;

  const writeTabRef = useRef<HTMLButtonElement | null>(null);
  const previewTabRef = useRef<HTMLButtonElement | null>(null);

  const length = codePointLength(value);
  const isOver = length > maxLength;
  const describedBy = [bodyHintId, error ? bodyErrorId : null].filter(Boolean).join(' ');

  const selectTabWithFocus = (nextTab: MarkdownEditorTab) => {
    onTabChange(nextTab);
    if (nextTab === 'write') {
      writeTabRef.current?.focus();
    } else {
      previewTabRef.current?.focus();
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault();
      if (event.key === 'Home') {
        selectTabWithFocus('write');
      } else if (event.key === 'End') {
        selectTabWithFocus('preview');
      } else {
        selectTabWithFocus(activeTab === 'write' ? 'preview' : 'write');
      }
    }
  };

  return (
    <div className="mb-3">
      {!isDesktop ? (
        <div role="tablist" aria-label="Editor view" className="aic-editor-tablist mb-2">
          <button
            ref={writeTabRef}
            type="button"
            role="tab"
            id={writeTabId}
            aria-selected={activeTab === 'write'}
            tabIndex={activeTab === 'write' ? 0 : -1}
            className="aic-editor-tablist-tab"
            onClick={() => onTabChange('write')}
            onKeyDown={handleTabKeyDown}
          >
            Write
          </button>
          <button
            ref={previewTabRef}
            type="button"
            role="tab"
            id={previewTabId}
            aria-selected={activeTab === 'preview'}
            tabIndex={activeTab === 'preview' ? 0 : -1}
            className="aic-editor-tablist-tab"
            onClick={() => onTabChange('preview')}
            onKeyDown={handleTabKeyDown}
          >
            Preview
          </button>
        </div>
      ) : null}

      <div className={isDesktop ? 'aic-article-split' : 'aic-article-tabbed'}>
        <div
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? undefined : writeTabId}
          hidden={!isDesktop && activeTab !== 'write'}
          className="aic-article-pane"
        >
          <div className="d-flex align-items-baseline justify-content-between gap-2 mb-1">
            <label
              htmlFor={bodyFieldId}
              className="form-label small fw-medium mb-0 d-inline-flex align-items-center gap-1"
            >
              <span>{label}</span>
              {required ? (
                <span className="text-danger" aria-hidden="true">
                  *
                </span>
              ) : null}
            </label>
            <span
              id={bodyHintId}
              className={`aic-editor-counter ${isOver ? 'is-over' : ''}`.trim()}
            >
              {length} / {maxLength}
            </span>
          </div>

          <textarea
            id={bodyFieldId}
            name={name}
            rows={rows}
            className={`form-control aic-article-textarea ${error || isOver ? 'is-invalid' : ''}`.trim()}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            placeholder={placeholder}
            aria-invalid={Boolean(error || isOver) || undefined}
            aria-describedby={describedBy}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
          />

          {error ? (
            <div id={bodyErrorId} className="invalid-feedback d-block" role="alert">
              {error}
            </div>
          ) : null}
        </div>

        <div
          role={isDesktop ? undefined : 'tabpanel'}
          aria-labelledby={isDesktop ? undefined : previewTabId}
          tabIndex={!isDesktop && activeTab === 'preview' ? 0 : undefined}
          hidden={!isDesktop && activeTab !== 'preview'}
          className="aic-article-pane"
        >
          <div className="aic-article-preview-label">Live preview</div>
          <div className="aic-article-preview-box">
            <MarkdownContent content={value} emptyPlaceholder={previewPlaceholder} />
          </div>
        </div>
      </div>
    </div>
  );
}
