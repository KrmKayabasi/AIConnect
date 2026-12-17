import { useId, useState } from 'react';
import { SparkleIcon } from '@/components/ui';
import { POST_LIMITS } from '@/config/posts';
import type { AISuggestionResponse } from '@/types/ai';
import { codePointLength } from '@shared/utils/validators';
import type { ComposerAiController } from '../hooks/useComposerAi';
import { AiDiffView } from './AiDiffView';

const NEAR_BODY_LIMIT_RATIO = 0.9;
const numberFormat = new Intl.NumberFormat('en-US');

export interface AiSuggestionCardProps {
  suggestion: AISuggestionResponse;
  ai: ComposerAiController;
}

/**
 * Pending AI suggestion review card with `"AI-generated"` label (FR-68), word-level diff
 * when available, Accept / inline Edit / Reject controls (FR-64–66), and overwrite confirmation.
 */
export function AiSuggestionCard({ suggestion, ai }: AiSuggestionCardProps) {
  const editFieldId = useId();
  const editCounterId = `${editFieldId}-counter`;
  const editErrorId = `${editFieldId}-error`;
  const [isEditing, setIsEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(suggestion.content);

  const hasDiff = Boolean(suggestion.diff && suggestion.diff.length > 0);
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
    }
  };

  const handleConfirmOverwrite = async () => {
    const decided = await ai.confirmOverwrite();
    if (decided !== null) {
      setIsEditing(false);
    }
  };

  return (
    <article
      className="aic-ai-suggestion-card"
      data-testid={`ai-suggestion-${suggestion.id}`}
      aria-label={hasDiff ? 'Edit suggestion' : 'Suggestion'}
    >
      <div className="aic-ai-suggestion-head">
        <h4 className="aic-ai-suggestion-title">{hasDiff ? 'Edit suggestion' : 'Suggestion'}</h4>
        <span className="aic-ai-badge">
          <SparkleIcon size={12} />
          AI-generated
        </span>
      </div>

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
              className="btn btn-primary btn-sm"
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
          {hasDiff && suggestion.diff ? (
            <AiDiffView diff={suggestion.diff} content={suggestion.content} />
          ) : (
            <p className="aic-ai-suggestion-text mb-0">{suggestion.content}</p>
          )}
          <div className="aic-ai-card-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={ai.isDecidingSuggestion}
              onClick={() => {
                void ai.acceptSuggestion(suggestion.id);
              }}
            >
              Use this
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
              className="btn btn-quiet btn-sm ms-auto"
              disabled={ai.isDecidingSuggestion}
              onClick={() => {
                void ai.rejectSuggestion(suggestion.id);
              }}
            >
              Discard
            </button>
          </div>
        </>
      )}

      {showOverwritePrompt && ai.pendingOverwrite ? (
        <div className="aic-ai-overwrite-box" role="status">
          <p className="mb-2">{ai.pendingOverwrite.message}</p>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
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
