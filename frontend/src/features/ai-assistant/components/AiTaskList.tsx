import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { EditIcon, SendIcon, SparkleIcon, TextIcon, ViewsIcon } from '@/components/ui';
import { AI_PROMPT_MAX_LENGTH } from '@/config/ai';
import type { AIRequestResponse, AISuggestionResponse } from '@/types/ai';
import { codePointLength } from '@shared/utils/validators';
import {
  DESCRIBE_PROMPT,
  describeTaskDetail,
  NOTES_PROMPT_PREFIX,
  TASK_TITLES,
  taskForRequest,
  TIGHTEN_PROMPT,
  type AiTaskId,
} from '../aiTasks';
import { getRequestInput } from '../hooks/composerSessionStore';
import type { ComposerAiController } from '../hooks/useComposerAi';

const NOTES_MAX_LENGTH = AI_PROMPT_MAX_LENGTH - codePointLength(NOTES_PROMPT_PREFIX);
const NEAR_LIMIT_RATIO = 0.9;
const RECENT_MS = 24 * 60 * 60 * 1000;
const numberFormat = new Intl.NumberFormat('en-US');

const TASK_ICONS: Record<AiTaskId, ReactNode> = {
  tighten: <EditIcon size={18} />,
  notes: <TextIcon size={18} />,
  describe: <ViewsIcon size={18} />,
  custom: <SparkleIcon size={18} />,
};

function isActive(request: AIRequestResponse): boolean {
  return request.status === 'pending' || request.status === 'running';
}

export interface AiTaskListProps {
  ai: ComposerAiController;
  /** Pending suggestions that are not on screen, offered with "View" on their task's row. */
  closedSuggestions?: readonly AISuggestionResponse[];
  onView?: (suggestionId: string) => void;
}

/**
 * The "Ask AI" jobs that fit what is in the composer right now. A task's own row carries its
 * status: running with Cancel (FR-63), failed with the reason and Retry (FR-62), cancelled, or a
 * suggestion that is ready (FR-61).
 */
export function AiTaskList({ ai, closedSuggestions = [], onView }: AiTaskListProps) {
  const fieldId = useId();
  const [notes, setNotes] = useState('');
  const [instruction, setInstruction] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const hasText = ai.body.trim().length > 0;
  const hasMedia = ai.completedMedia.length > 0;
  const busy = ai.isSubmittingRequest;

  const taskOf = (request: AIRequestResponse) =>
    taskForRequest(request.kind, getRequestInput(request.id));

  // Per task: everything still running, or the newest request if it needs a word. Old failures
  // from earlier visits are left out.
  const statusRequests = (task: AiTaskId): AIRequestResponse[] => {
    const own = ai.requests.filter((request) => taskOf(request) === task);
    const running = own.filter(isActive);
    if (running.length > 0) {
      return running;
    }
    const newest = own[0];
    const needsWord =
      newest &&
      (newest.status === 'failed' || newest.status === 'cancelled') &&
      (ai.hasRetryInputs(newest.id) || Date.now() - Date.parse(newest.created_at) < RECENT_MS);
    return needsWord ? [newest] : [];
  };

  const closedFor = (task: AiTaskId) =>
    closedSuggestions.filter(
      (item) => taskForRequest(item.kind, getRequestInput(item.request_id)) === task,
    );

  const cancel = async (requestId: string) => {
    setCancellingId(requestId);
    await ai.cancelRequest(requestId);
    setCancellingId(null);
  };

  // Text and media may have changed since the request failed, so those run on what is there now.
  const retry = (request: AIRequestResponse) => {
    const input = getRequestInput(request.id);
    if (!input) {
      return;
    }
    if (input.kind === 'post_edit' && input.prompt && hasText) {
      void ai.requestEdit({ prompt: input.prompt });
    } else if (input.kind === 'media_inference' && hasMedia) {
      void ai.requestInference({ prompt: input.prompt });
    } else {
      void ai.retryRequest(request.id);
    }
  };

  const customDetail = (requestId: string) => getRequestInput(requestId)?.prompt ?? undefined;

  const statusRow = (task: AiTaskId, request: AIRequestResponse) => {
    const active = isActive(request);
    const failed = request.status === 'failed';
    return (
      <li
        key={request.id}
        className="aic-ai-task"
        data-testid={`ai-request-${request.id}`}
        aria-label={TASK_TITLES[task]}
      >
        <span className="aic-ai-task-tile" aria-hidden="true">
          {TASK_ICONS[task]}
        </span>
        <span className="aic-ai-task-text">
          <span className="aic-ai-task-title">{TASK_TITLES[task]}</span>
          {task === 'custom' && customDetail(request.id) ? (
            <span className="aic-ai-task-detail text-truncate">{customDetail(request.id)}</span>
          ) : null}
          <span
            className={`aic-ai-task-detail ${active ? 'is-running' : failed ? 'is-failed' : ''}`.trim()}
            role="status"
          >
            {active ? 'Writing a suggestion…' : failed ? 'This did not finish' : 'Cancelled'}
          </span>
          {failed && request.error_detail ? (
            <span className="aic-ai-task-detail">{request.error_detail}</span>
          ) : null}
        </span>
        {active ? (
          <button
            type="button"
            className="aic-ai-task-action"
            disabled={cancellingId === request.id}
            aria-label={`Cancel ${TASK_TITLES[task]}`}
            onClick={() => void cancel(request.id)}
          >
            Cancel
          </button>
        ) : ai.hasRetryInputs(request.id) ? (
          <button
            type="button"
            className="aic-ai-task-action"
            disabled={busy}
            aria-label={`Retry ${TASK_TITLES[task]}`}
            onClick={() => retry(request)}
          >
            Retry
          </button>
        ) : null}
      </li>
    );
  };

  const readyRow = (task: AiTaskId, suggestion: AISuggestionResponse) => (
    <li key={suggestion.id} className="aic-ai-task" aria-label={TASK_TITLES[task]}>
      <span className="aic-ai-task-tile" aria-hidden="true">
        {TASK_ICONS[task]}
      </span>
      <span className="aic-ai-task-text">
        <span className="aic-ai-task-title">{TASK_TITLES[task]}</span>
        {task === 'custom' && customDetail(suggestion.request_id) ? (
          <span className="aic-ai-task-detail text-truncate">
            {customDetail(suggestion.request_id)}
          </span>
        ) : null}
        <span className="aic-ai-task-detail is-running">Suggestion ready</span>
      </span>
      <button
        type="button"
        className="aic-ai-task-action"
        aria-label={`View ${TASK_TITLES[task]}`}
        onClick={() => onView?.(suggestion.id)}
      >
        View
      </button>
    </li>
  );

  /** One click runs the task; its status or waiting suggestion takes the row over. */
  const taskRow = (task: AiTaskId, detail: string, run: (() => void) | null) => {
    const status = statusRequests(task);
    if (status.length > 0) {
      return status.map((request) => statusRow(task, request));
    }
    const ready = closedFor(task);
    if (ready.length > 0) {
      return readyRow(task, ready[0]);
    }
    if (!run) {
      return null;
    }
    const detailId = `${fieldId}-${task}`;
    return (
      <li key={task}>
        <button
          type="button"
          className="aic-ai-task is-action"
          disabled={busy}
          aria-describedby={detailId}
          onClick={run}
        >
          <span className="aic-ai-task-tile" aria-hidden="true">
            {TASK_ICONS[task]}
          </span>
          <span className="aic-ai-task-text">
            <span className="aic-ai-task-title">{TASK_TITLES[task]}</span>
            {/* Out of the name so it stays the visible title (axe label-content-name-mismatch);
                screen readers hear it as the description. */}
            <span id={detailId} className="aic-ai-task-detail" aria-hidden="true">
              {detail}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const notesLength = codePointLength(notes);
  const notesTooLong = notesLength > NOTES_MAX_LENGTH;
  const canSendNotes = notes.trim().length > 0 && !notesTooLong && !busy;
  const notesStatus = statusRequests('notes');
  const notesReady = closedFor('notes');

  const sendNotes = async (event: FormEvent) => {
    event.preventDefault();
    if (canSendNotes && (await ai.requestDraft({ prompt: NOTES_PROMPT_PREFIX + notes }))) {
      setNotes('');
    }
  };

  const canSendInstruction = instruction.trim().length > 0 && !busy;
  const sendInstruction = async (event: FormEvent) => {
    event.preventDefault();
    if (canSendInstruction && (await ai.requestEdit({ prompt: instruction }))) {
      setInstruction('');
    }
  };

  return (
    <div className="aic-ai-tasks">
      <ul className="aic-ai-task-list" aria-label="AI tasks">
        {taskRow(
          'tighten',
          'Shorter, same meaning',
          hasText ? () => void ai.requestEdit({ prompt: TIGHTEN_PROMPT }) : null,
        )}
        {taskRow(
          'describe',
          describeTaskDetail(ai.completedMedia),
          hasMedia ? () => void ai.requestInference({ prompt: DESCRIBE_PROMPT }) : null,
        )}
        {taskRow('custom', '', null)}
        {notesStatus.length > 0 ? (
          notesStatus.map((request) => statusRow('notes', request))
        ) : notesReady.length > 0 ? (
          readyRow('notes', notesReady[0])
        ) : hasText ? null : (
          <li className="aic-ai-task">
            <span className="aic-ai-task-tile" aria-hidden="true">
              {TASK_ICONS.notes}
            </span>
            <span className="aic-ai-task-text">
              <span className="aic-ai-task-title">{TASK_TITLES.notes}</span>
              <span className="aic-ai-task-detail">From rough notes or a run log</span>
            </span>
          </li>
        )}
      </ul>

      {hasText ? (
        <form className="aic-ai-ask" onSubmit={(event) => void sendInstruction(event)}>
          <label htmlFor={`${fieldId}-ask`} className="visually-hidden">
            Tell AI what to do
          </label>
          <input
            id={`${fieldId}-ask`}
            type="text"
            value={instruction}
            maxLength={AI_PROMPT_MAX_LENGTH}
            placeholder="Or tell AI what to do"
            autoComplete="off"
            onChange={(event) => setInstruction(event.target.value)}
          />
          <button
            type="submit"
            className="aic-ai-send"
            disabled={!canSendInstruction}
            aria-label="Send"
          >
            <SendIcon size={18} />
          </button>
        </form>
      ) : (
        <form className="aic-ai-notes" onSubmit={(event) => void sendNotes(event)}>
          <label htmlFor={`${fieldId}-notes`} className="visually-hidden">
            Your notes
          </label>
          <textarea
            id={`${fieldId}-notes`}
            value={notes}
            placeholder="Paste your notes here"
            aria-invalid={notesTooLong || undefined}
            aria-describedby={`${fieldId}-notes-counter`}
            onChange={(event) => setNotes(event.target.value)}
          />
          <div className="aic-ai-notes-foot">
            <span
              id={`${fieldId}-notes-counter`}
              className={`aic-editor-counter ${notesTooLong ? 'is-over' : ''}`.trim()}
            >
              {notesLength >= NOTES_MAX_LENGTH * NEAR_LIMIT_RATIO
                ? `${numberFormat.format(notesLength)} / ${numberFormat.format(NOTES_MAX_LENGTH)}`
                : null}
            </span>
            <button
              type="submit"
              className="aic-ai-send"
              disabled={!canSendNotes}
              aria-label="Send"
            >
              <SendIcon size={18} />
            </button>
          </div>
        </form>
      )}

      <p className="aic-ai-note" role="status">
        {ai.requests.some(isActive)
          ? 'You can keep writing or post while AI works.'
          : ai.appliedSuggestionId
            ? 'You used a suggestion, so this post will get an “AI-assisted” label.'
            : 'Your post only changes when you use a suggestion. It then gets an “AI-assisted” label.'}
      </p>
    </div>
  );
}
