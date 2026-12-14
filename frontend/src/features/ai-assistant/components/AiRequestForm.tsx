import { useId, useState, type FormEvent, type RefObject } from 'react';
import { LoadingSpinner } from '@/components/ui';
import { AI_PROMPT_MAX_LENGTH } from '@/config/ai';
import type { AIRequestKind } from '@/types/ai';
import { codePointLength } from '@shared/utils/validators';
import type { ComposerAiController } from '../hooks/useComposerAi';

const NEAR_PROMPT_LIMIT_RATIO = 0.9;
const numberFormat = new Intl.NumberFormat('en-US');

interface RequestKindOption {
  kind: AIRequestKind;
  label: string;
}

const REQUEST_KIND_OPTIONS: readonly RequestKindOption[] = [
  { kind: 'media_inference', label: 'Describe my media' },
  { kind: 'post_draft', label: 'Draft a post' },
  { kind: 'post_edit', label: 'Improve my text' },
];

export interface AiRequestFormProps {
  ai: ComposerAiController;
  selectedKind: AIRequestKind;
  onSelectKind: (kind: AIRequestKind) => void;
  promptInputRef?: RefObject<HTMLTextAreaElement | null>;
  retryHint?: string | null;
  onClearRetryHint?: () => void;
}

/** Non-blocking request submission form supporting inference, post drafts, and edits (FR-57–60). */
export function AiRequestForm({
  ai,
  selectedKind,
  onSelectKind,
  promptInputRef,
  retryHint,
  onClearRetryHint,
}: AiRequestFormProps) {
  const promptId = useId();
  const counterId = `${promptId}-counter`;
  const errorId = `${promptId}-error`;
  const [prompt, setPrompt] = useState('');

  const hasMedia = ai.completedMedia.length > 0;
  const hasBody = ai.body.trim().length > 0;

  const effectiveKind: AIRequestKind =
    (selectedKind === 'media_inference' && !hasMedia) || (selectedKind === 'post_edit' && !hasBody)
      ? 'post_draft'
      : selectedKind;

  const promptLength = codePointLength(prompt);
  const promptTooLong = promptLength > AI_PROMPT_MAX_LENGTH;
  const localPromptError = promptTooLong
    ? `Prompt must be at most ${AI_PROMPT_MAX_LENGTH} characters.`
    : null;
  const promptFieldError = localPromptError ?? ai.error?.fieldErrors.prompt;
  const mediaFieldError = ai.error?.fieldErrors.media_ids;
  const modelFieldError = ai.error?.fieldErrors.model_id;

  const isBlankTextPrompt = effectiveKind !== 'media_inference' && prompt.trim().length === 0;
  const submitDisabled =
    ai.isSubmittingRequest ||
    promptTooLong ||
    isBlankTextPrompt ||
    (effectiveKind === 'media_inference' && !hasMedia);

  const counterTone = promptTooLong
    ? 'is-over'
    : promptLength >= AI_PROMPT_MAX_LENGTH * NEAR_PROMPT_LIMIT_RATIO
      ? 'is-near'
      : '';

  const availabilityHint =
    !hasMedia && !hasBody
      ? 'Attach media to describe it or add draft text to improve it.'
      : !hasMedia
        ? 'Attach images or a short video to enable Describe my media.'
        : !hasBody
          ? 'Write draft text in the composer to enable Improve my text.'
          : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitDisabled) {
      return;
    }

    const result =
      effectiveKind === 'media_inference'
        ? await ai.requestInference({ prompt })
        : effectiveKind === 'post_edit'
          ? await ai.requestEdit({ prompt })
          : await ai.requestDraft({ prompt });

    if (result !== null) {
      setPrompt('');
      onClearRetryHint?.();
    }
  };

  return (
    <form className="aic-ai-request-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="aic-ai-kind-group" role="group" aria-label="AI request type">
        {REQUEST_KIND_OPTIONS.map((option) => {
          const disabled =
            (option.kind === 'media_inference' && !hasMedia) ||
            (option.kind === 'post_edit' && !hasBody);
          const active = effectiveKind === option.kind;
          return (
            <button
              key={option.kind}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              className={`aic-ai-kind-btn ${active ? 'is-active' : ''}`.trim()}
              onClick={() => onSelectKind(option.kind)}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {availabilityHint ? <p className="aic-ai-hint mb-0">{availabilityHint}</p> : null}

      <div className="d-flex flex-column gap-1">
        <label htmlFor={promptId} className="aic-ai-field-label">
          {effectiveKind === 'media_inference' ? 'Prompt (optional)' : 'Prompt'}
        </label>
        <textarea
          ref={promptInputRef}
          id={promptId}
          rows={3}
          className={`form-control aic-ai-prompt-input ${promptFieldError ? 'is-invalid' : ''}`.trim()}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={
            effectiveKind === 'media_inference'
              ? 'Ask a question about your attached media, or leave blank for a caption'
              : effectiveKind === 'post_edit'
                ? 'How should AI improve your current draft?'
                : 'Describe the post you want AI to draft'
          }
          aria-invalid={promptFieldError ? true : undefined}
          aria-describedby={promptFieldError ? `${errorId} ${counterId}` : counterId}
        />
        {promptFieldError ? (
          <div id={errorId} className="invalid-feedback d-block">
            {promptFieldError}
          </div>
        ) : null}
        <span id={counterId} className={`aic-editor-counter ${counterTone}`.trim()}>
          {numberFormat.format(promptLength)} / {numberFormat.format(AI_PROMPT_MAX_LENGTH)}
          <span className="visually-hidden"> characters</span>
        </span>
      </div>

      {mediaFieldError ? (
        <div className="invalid-feedback d-block" role="status">
          {mediaFieldError}
        </div>
      ) : null}
      {modelFieldError ? (
        <div className="invalid-feedback d-block" role="status">
          {modelFieldError}
        </div>
      ) : null}
      {retryHint ? (
        <p className="aic-ai-hint mb-0" role="status">
          {retryHint}
        </p>
      ) : null}

      <div className="aic-ai-form-footer">
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={submitDisabled}
          aria-busy={ai.isSubmittingRequest || undefined}
        >
          {ai.isSubmittingRequest ? (
            <LoadingSpinner size="sm" variant="inherit" label="Sending…" showLabel inline />
          ) : (
            'Send'
          )}
        </button>
      </div>
    </form>
  );
}
