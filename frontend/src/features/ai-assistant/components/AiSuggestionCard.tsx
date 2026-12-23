import { useId, useState, type ReactNode } from 'react';
import { SparkleIcon } from '@/components/ui';
import { POST_LIMITS } from '@/config/posts';
import type { AISuggestionResponse } from '@/types/ai';
import { codePointLength } from '@shared/utils/validators';
import { appendsToText, type ComposerAiController } from '../hooks/useComposerAi';
import { AiDiffView } from './AiDiffView';

const NEAR_BODY_LIMIT_RATIO = 0.9;
const numberFormat = new Intl.NumberFormat('en-US');

export interface AiSuggestionCardProps {
  suggestion: AISuggestionResponse;
  ai: ComposerAiController;
  /** Replaces the card heading when the suggestion fills the pane beside the text. */
  heading?: ReactNode;
  /** Replaces the text and its diff, for the same reason. */
  text?: ReactNode;
  /** Extra action after Discard. */
  extraAction?: ReactNode;
  /** After the text was used or the suggestion discarded. */
  onDecided?: () => void;
}

/**
 * Pending AI suggestion review card with `"AI-generated"` label (FR-68), word-level diff
 * when available, Accept / inline Edit / Reject controls (FR-64–66), and overwrite confirmation.
 */
export function AiSuggestionCard({
  suggestion,
  ai,
  heading,
  text,
  extraAction,
  onDecided,
}: AiSuggestionCardProps) {
  const editFieldId = useId();
  const editCounterId = `${editFieldId}-counter`;
  const editErrorId = `${editFieldId}-error`;
  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(suggestion.content);

  const hasDiff = Boolean(suggestion.diff && suggestion.diff.length > 0);
  const useLabel = appendsToText(ai.body ?? '', suggestion) ? 'Add to my text' : 'Use this';
  const showOverwritePrompt = ai.pendingOverwrite?.suggestionId === suggestion.id;

  const maxBodyLength = POST_LIMITS.bodyMaxLength;
  const editedLength = codePointLength(editedContent);
  const isBlankEdit = editedContent.trim().length === 0;
  const isTooLongEdit = maxBodyLength !== null && editedLength > maxBodyLength;
  const editError = isTooLongEdit
    ? `Suggestion text must be at most ${maxBodyLength} characters.`
    : isBlankEdit
      ? 'Suggestion text cannot be blank.'
      : null;

  const counterTone = isTooLongEdit
    ? 'is-over'
    : maxBodyLength !== null && editedLength >= maxBodyLength * NEAR_BODY_LIMIT_RATIO
      ? 'is-near'
      : '';

  const openEditor = () => {
    setEditedContent(suggestion.content);
    setIsEditing(true);
  };

  const cancelEditor = () => {
    setIsEditing(false);
    setEditedContent(suggestion.content);
    if (showOverwritePrompt) {
      ai.dismissOverwrite();
    }
  };

  const handleConfirmEdit = async () => {
    if (editError || ai.isDecidingSuggestion) {
      return;
    }
    const decided = await ai.editSuggestion(suggestion.id, editedContent);
    if (decided !== null) {
      setIsEditing(false);
      onDecided?.();
    }
  };

  const handleConfirmOverwrite = async () => {
    const decided = await ai.confirmOverwrite();
    if (decided !== null) {
      setIsEditing(false);
      onDecided?.();
    }
  };

  const handleAccept = async () => {
    if ((await ai.acceptSuggestion(suggestion.id)) !== null) {
      onDecided?.();
    }
  };

  const handleReject = async () => {
    if ((await ai.rejectSuggestion(suggestion.id)) !== null) {
      onDecided?.();
    }
  };

  return (
    <article
      className="aic-ai-suggestion-card"
      data-testid={`ai-suggestion-${suggestion.id}`}
      aria-label={hasDiff ? 'Edit suggestion' : 'Suggestion'}
    >
      {heading ?? (
        <div className="aic-ai-suggestion-head">
          <h3 className="aic-ai-suggestion-title">{hasDiff ? 'Edit suggestion' : 'Suggestion'}</h3>
          <span className="aic-ai-badge">
            <SparkleIcon size={12} />
            AI-generated
          </span>
        </div>
      )}

      {isEditing ? (
        <div className="aic-ai-inline-editor">
          <label htmlFor={editFieldId} className="visually-hidden">
            Edit suggestion text
          </label>
          <textarea
            id={editFieldId}
            rows={4}
            className={`form-control aic-ai-prompt-input ${editError ? 'is-invalid' : ''}`.trim()}
            value={editedContent}
            onChange={(event) => setEditedContent(event.target.value)}
            aria-invalid={editError ? true : undefined}
            aria-describedby={
              [editError ? editErrorId : null, maxBodyLength !== null ? editCounterId : null]
                .filter(Boolean)
                .join(' ') || undefined
            }
          />
          {editError ? (
            <div id={editErrorId} className="invalid-feedback d-block">
              {editError}
            </div>
          ) : null}
          {maxBodyLength !== null ? (
            <span id={editCounterId} className={`aic-editor-counter ${counterTone}`.trim()}>
              {numberFormat.format(editedLength)} / {numberFormat.format(maxBodyLength)}
              <span className="visually-hidden"> characters</span>
            </span>
          ) : null}
          <div className="aic-ai-card-actions">
            <button
              type="button"
              className={`btn ${heading ? 'btn-ink' : 'btn-primary'} btn-sm`}
              disabled={Boolean(editError) || ai.isDecidingSuggestion}
              onClick={() => void handleConfirmEdit()}
            >
              Confirm
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={ai.isDecidingSuggestion}
              onClick={cancelEditor}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          {text ??
            (hasDiff && suggestion.diff ? (
              <AiDiffView diff={suggestion.diff} content={suggestion.content} />
            ) : (
              <p className="aic-ai-suggestion-text mb-0">{suggestion.content}</p>
            ))}
          <div className="aic-ai-card-actions">
            <button
              type="button"
              className={`btn ${heading ? 'btn-ink' : 'btn-primary'} btn-sm`}
              disabled={ai.isDecidingSuggestion}
              onClick={() => void handleAccept()}
            >
              {useLabel}
            </button>
            <button
              type="button"
              className="btn aic-btn-surface btn-sm"
              disabled={ai.isDecidingSuggestion}
              onClick={openEditor}
            >
              Edit first
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={ai.isDecidingSuggestion}
              onClick={() => void handleReject()}
            >
              Discard
            </button>
            {extraAction}
          </div>
        </>
      )}

      {showOverwritePrompt && ai.pendingOverwrite ? (
        <div className="aic-ai-overwrite-box" role="status">
          <p className="mb-2">{ai.pendingOverwrite.message}</p>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className={`btn ${heading ? 'btn-ink' : 'btn-primary'} btn-sm`}
              disabled={ai.isDecidingSuggestion}
              onClick={() => void handleConfirmOverwrite()}
            >
              Replace draft
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={ai.isDecidingSuggestion}
              onClick={ai.dismissOverwrite}
            >
              Keep my draft
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
