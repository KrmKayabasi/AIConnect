import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AI_MAX_MEDIA_PER_REQUEST,
  AI_MAX_VIDEOS_PER_REQUEST,
  AI_POLL_INTERVAL_MS,
  AI_PROMPT_MAX_LENGTH,
  AI_VIDEO_MAX_BYTES,
} from '@/config/ai';
import { ApiError } from '@shared/api/client';
import { codePointLength } from '@shared/utils/validators';
import type {
  AINoticeResponse,
  AIRequestCreate,
  AIRequestResponse,
  AISuggestionResponse,
} from '@/types/ai';
import type { MediaResponse } from '@/types/feed';
import {
  aiKeys,
  mapAiError,
  useAcknowledgeAiNotice,
  useAiNotice,
  useAiRequests,
  useAiSuggestions,
  useCancelAiRequest,
  useCreateAiRequest,
  useDecideAiSuggestion,
  type AiFieldErrors,
  type MappedAiError,
} from '../api';
import { getRequestInput, saveRequestInput } from './composerSessionStore';

const panelLimit = 5;

export interface MediaInferenceValidation {
  valid: boolean;
  mediaIds: string[];
  error: string | null;
}

/** Validate completed composer media against AI inference limits before admission. */
export function validateInferenceMedia(media: readonly MediaResponse[]): MediaInferenceValidation {
  if (media.length === 0) {
    return {
      valid: false,
      mediaIds: [],
      error: 'Upload 1–4 images or 1 MP4 video before requesting AI inference.',
    };
  }

  const images = media.filter((item) => item.kind === 'image');
  // A post can mix images and a video, but the models take one kind per request: with both
  // attached, the images are described and the video is left out.
  const videos = images.length > 0 ? [] : media.filter((item) => item.kind === 'video');

  if (videos.length > AI_MAX_VIDEOS_PER_REQUEST) {
    return {
      valid: false,
      mediaIds: [],
      error: `At most ${AI_MAX_VIDEOS_PER_REQUEST} video allowed per request.`,
    };
  }

  if (videos.length === 1 && videos[0].size_bytes > AI_VIDEO_MAX_BYTES) {
    const mib = Math.round(AI_VIDEO_MAX_BYTES / (1024 * 1024));
    return {
      valid: false,
      mediaIds: [],
      error: `Video exceeds the ${mib} MiB (${AI_VIDEO_MAX_BYTES} bytes) limit for AI inference.`,
    };
  }

  if (images.length > AI_MAX_MEDIA_PER_REQUEST) {
    return {
      valid: false,
      mediaIds: [],
      error: `At most ${AI_MAX_MEDIA_PER_REQUEST} images are allowed per request.`,
    };
  }

  return {
    valid: true,
    mediaIds: (images.length > 0 ? images : videos).map((item) => item.id),
    error: null,
  };
}

/** Validate an AI prompt against `AI_PROMPT_MAX_LENGTH`. */
export function validateAiPrompt(
  prompt: string,
  options: { required?: boolean } = {},
): string | null {
  if (options.required && prompt.trim().length === 0) {
    return 'A prompt is required for this request.';
  }
  if (codePointLength(prompt) > AI_PROMPT_MAX_LENGTH) {
    return `Prompt must be at most ${AI_PROMPT_MAX_LENGTH} characters.`;
  }
  return null;
}

export interface AiTextRequestInput {
  prompt: string;
  modelId?: string | null;
  provider?: string | null;
}

export interface AiInferenceRequestInput {
  prompt?: string | null;
  modelId?: string | null;
  provider?: string | null;
}

export interface ApplySuggestionOptions {
  /** Apply an edit suggestion even if the composer body changed since `source_text`. */
  forceReplace?: boolean;
}

export interface PendingOverwriteWarning {
  suggestionId: string;
  mode: 'accepted' | 'edited';
  editedContent?: string;
  sourceText: string;
  message: string;
}

/** Return true if applying an edit suggestion would overwrite manual composer edits made after `source_text`. */
export function hasUnsavedEditsSinceSource(
  body: string,
  suggestion: Pick<AISuggestionResponse, 'source_text'>,
): boolean {
  return suggestion.source_text !== null && body !== suggestion.source_text;
}

/**
 * Text read from media goes after what is already written; drafts and edits replace it. An empty
 * composer has nothing to add to.
 */
export function appendsToText(body: string, suggestion: Pick<AISuggestionResponse, 'kind'>) {
  return suggestion.kind === 'media_inference' && body.trim().length > 0;
}

/**
 * Return true when a suggestion can safely be shown and applied in the active composer
 * (`/posts/new` when `sourcePostId` is omitted, or `/posts/:id/edit` when provided).
 *
 * `post_draft` and `media_inference` suggestions are unbound and usable everywhere; `post_edit`
 * suggestions must match the target `source_post_id` (`null` for new posts).
 */
export function isSuggestionApplicableToComposer(
  suggestion: Pick<AISuggestionResponse, 'kind' | 'source_post_id' | 'source_text'>,
  sourcePostId?: string,
): boolean {
  const isEdit = suggestion.kind === 'post_edit' || suggestion.source_text !== null;
  if (!isEdit) {
    return true;
  }
  return (suggestion.source_post_id ?? null) === (sourcePostId ?? null);
}

function makeValidationError(fieldErrors: AiFieldErrors): MappedAiError {
  const message =
    fieldErrors.prompt ??
    fieldErrors.media_ids ??
    Object.values(fieldErrors)[0] ??
    'Check your inputs and try again.';
  return {
    message,
    fieldErrors,
    status: 422,
    code: 'validation_error',
    requiresNotice: false,
    retryAfterSeconds: null,
    isAlreadyDecided: false,
    isUnavailable: false,
  };
}

export interface UseComposerAiOptions {
  body: string;
  setBody: (nextBody: string) => void;
  completedMedia: readonly MediaResponse[];
  sourcePostId?: string;
  enabled?: boolean;
  pollIntervalMs?: number;
}

export interface ComposerAiController {
  body: string;
  completedMedia: readonly MediaResponse[];
  sourcePostId?: string;
  appliedSuggestionId: string | null;
  sessionRequestIds: readonly string[];
  pendingOverwrite: PendingOverwriteWarning | null;
  needsNotice: boolean;
  notice: AINoticeResponse | undefined;
  isLoadingNotice: boolean;
  isAcknowledgingNotice: boolean;
  requests: AIRequestResponse[];
  hasActiveRequests: boolean;
  isPolling: boolean;
  pendingSuggestions: AISuggestionResponse[];
  isLoadingRequests: boolean;
  isLoadingSuggestions: boolean;
  isSubmittingRequest: boolean;
  isCancellingRequest: boolean;
  isDecidingSuggestion: boolean;
  error: MappedAiError | null;
  noticeQuery: ReturnType<typeof useAiNotice>;
  requestsQuery: ReturnType<typeof useAiRequests>;
  suggestionsQuery: ReturnType<typeof useAiSuggestions>;
  acknowledgeNotice: () => Promise<AINoticeResponse | null>;
  requestDraft: (input: AiTextRequestInput) => Promise<AIRequestResponse | null>;
  requestEdit: (input: AiTextRequestInput) => Promise<AIRequestResponse | null>;
  requestInference: (input?: AiInferenceRequestInput) => Promise<AIRequestResponse | null>;
  retryRequest: (requestId: string) => Promise<AIRequestResponse | null>;
  hasRetryInputs: (requestId: string) => boolean;
  cancelRequest: (requestId: string) => Promise<AIRequestResponse | null>;
  acceptSuggestion: (
    suggestionId: string,
    options?: ApplySuggestionOptions,
  ) => Promise<AISuggestionResponse | null>;
  editSuggestion: (
    suggestionId: string,
    editedContent: string,
    options?: ApplySuggestionOptions,
  ) => Promise<AISuggestionResponse | null>;
  rejectSuggestion: (suggestionId: string) => Promise<AISuggestionResponse | null>;
  confirmOverwrite: () => Promise<AISuggestionResponse | null>;
  dismissOverwrite: () => void;
  clearAppliedSuggestion: () => void;
  clearError: () => void;
  setPanelActive: (active: boolean) => void;
}

/**
 * Composer AI orchestration hook for `/posts/new` and `/posts/:postId/edit` (WBS-10.4a).
 *
 * Manages AI notice state, request creation/polling/cancellation, pending suggestions,
 * Accept/Edit/Reject decisions, and active `appliedSuggestionId` provenance without
 * ever publishing a post automatically (FR-64 – FR-69, NFR-17, NFR-28).
 */
export function useComposerAi({
  body,
  setBody,
  completedMedia,
  sourcePostId,
  enabled = false,
  pollIntervalMs = AI_POLL_INTERVAL_MS,
}: UseComposerAiOptions): ComposerAiController {
  const queryClient = useQueryClient();
  const [panelActive, setPanelActive] = useState(enabled);
  const [appliedSuggestionId, setAppliedSuggestionId] = useState<string | null>(null);
  const [sessionRequestIds, setSessionRequestIds] = useState<string[]>([]);
  const [sessionStoreVersion, setSessionStoreVersion] = useState(0);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwriteWarning | null>(null);
  const [noticeRequiredFromError, setNoticeRequiredFromError] = useState(false);
  const [error, setError] = useState<MappedAiError | null>(null);

  // The text can change while a decision is on its way, so appending reads the latest one.
  const latestBodyRef = useRef(body);
  useEffect(() => {
    latestBodyRef.current = body;
  }, [body]);

  const queriesEnabled = enabled || panelActive;

  const noticeQuery = useAiNotice({ enabled: queriesEnabled });
  const acknowledgeMutation = useAcknowledgeAiNotice();
  const requestsQuery = useAiRequests({
    enabled: queriesEnabled,
    pollIntervalMs,
    limit: panelLimit,
  });
  const createRequestMutation = useCreateAiRequest();
  const cancelRequestMutation = useCancelAiRequest();
  const suggestionsQuery = useAiSuggestions({
    limit: panelLimit,
    status: 'pending',
    forPostId: sourcePostId ?? null,
    forNewPost: !sourcePostId,
    enabled: queriesEnabled,
  });
  const decideMutation = useDecideAiSuggestion();

  const pendingSuggestions = useMemo(
    () =>
      suggestionsQuery.items
        .filter(
          (item) =>
            item.status === 'pending' && isSuggestionApplicableToComposer(item, sourcePostId),
        )
        .slice(0, panelLimit),
    [suggestionsQuery.items, sourcePostId],
  );

  const needsNotice = useMemo(() => {
    if (noticeRequiredFromError) {
      return true;
    }
    return noticeQuery.data !== undefined && noticeQuery.data.acknowledged_at === null;
  }, [noticeRequiredFromError, noticeQuery.data]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const clearAppliedSuggestion = useCallback(() => {
    setAppliedSuggestionId(null);
  }, []);

  const acknowledgeNotice = useCallback(async (): Promise<AINoticeResponse | null> => {
    setError(null);
    try {
      const updated = await acknowledgeMutation.mutateAsync();
      setNoticeRequiredFromError(false);
      return updated;
    } catch (caught) {
      setError(mapAiError(caught, { context: 'notice' }));
      return null;
    }
  }, [acknowledgeMutation]);

  const submitRequest = useCallback(
    async (payload: AIRequestCreate): Promise<AIRequestResponse | null> => {
      setError(null);
      try {
        const created = await createRequestMutation.mutateAsync(payload);
        saveRequestInput(created.id, payload);
        setSessionRequestIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
        setSessionStoreVersion((prev) => prev + 1);
        setNoticeRequiredFromError(false);
        return created;
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 403) {
          setNoticeRequiredFromError(true);
        }
        setError(mapAiError(caught, { context: 'request' }));
        return null;
      }
    },
    [createRequestMutation],
  );

  const hasRetryInputs = useCallback(
    (requestId: string): boolean => {
      void sessionStoreVersion;
      return getRequestInput(requestId) !== null;
    },
    [sessionStoreVersion],
  );

  const retryRequest = useCallback(
    async (requestId: string): Promise<AIRequestResponse | null> => {
      const saved = getRequestInput(requestId);
      if (!saved) {
        return null;
      }
      return submitRequest(saved);
    },
    [submitRequest],
  );

  const requestDraft = useCallback(
    async (input: AiTextRequestInput): Promise<AIRequestResponse | null> => {
      const promptError = validateAiPrompt(input.prompt, { required: true });
      if (promptError) {
        setError(makeValidationError({ prompt: promptError }));
        return null;
      }

      const payload: AIRequestCreate = {
        kind: 'post_draft',
        prompt: input.prompt,
        ...(sourcePostId ? { source_post_id: sourcePostId } : {}),
        ...(input.modelId ? { model_id: input.modelId } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
      };
      return submitRequest(payload);
    },
    [sourcePostId, submitRequest],
  );

  const requestEdit = useCallback(
    async (input: AiTextRequestInput): Promise<AIRequestResponse | null> => {
      const promptError = validateAiPrompt(input.prompt, { required: true });
      if (promptError) {
        setError(makeValidationError({ prompt: promptError }));
        return null;
      }

      const payload: AIRequestCreate = {
        kind: 'post_edit',
        prompt: input.prompt,
        source_text: body,
        ...(sourcePostId ? { source_post_id: sourcePostId } : {}),
        ...(input.modelId ? { model_id: input.modelId } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
      };
      return submitRequest(payload);
    },
    [body, sourcePostId, submitRequest],
  );

  const requestInference = useCallback(
    async (input: AiInferenceRequestInput = {}): Promise<AIRequestResponse | null> => {
      const validation = validateInferenceMedia(completedMedia);
      const promptError =
        input.prompt !== undefined && input.prompt !== null
          ? validateAiPrompt(input.prompt, { required: false })
          : null;

      if ((!validation.valid && validation.error) || promptError) {
        const fieldErrors: AiFieldErrors = {};
        if (!validation.valid && validation.error) {
          fieldErrors.media_ids = validation.error;
        }
        if (promptError) {
          fieldErrors.prompt = promptError;
        }
        setError(makeValidationError(fieldErrors));
        return null;
      }

      const trimmedPrompt = input.prompt?.trim();
      const payload: AIRequestCreate = {
        kind: 'media_inference',
        media_ids: validation.mediaIds,
        ...(trimmedPrompt ? { prompt: input.prompt } : {}),
        ...(input.modelId ? { model_id: input.modelId } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
      };
      return submitRequest(payload);
    },
    [completedMedia, submitRequest],
  );

  const cancelRequest = useCallback(
    async (requestId: string): Promise<AIRequestResponse | null> => {
      setError(null);
      try {
        return await cancelRequestMutation.mutateAsync(requestId);
      } catch (caught) {
        setError(mapAiError(caught, { context: 'cancel' }));
        return null;
      }
    },
    [cancelRequestMutation],
  );

  const findCachedSuggestion = useCallback(
    (suggestionId: string): AISuggestionResponse | undefined =>
      suggestionsQuery.items.find((item) => item.id === suggestionId) ??
      queryClient.getQueryData<AISuggestionResponse>(aiKeys.suggestion(suggestionId)),
    [queryClient, suggestionsQuery.items],
  );

  const applySuggestionDecision = useCallback(
    async (
      suggestionId: string,
      mode: 'accepted' | 'edited',
      editedContent?: string,
      options: ApplySuggestionOptions = {},
    ): Promise<AISuggestionResponse | null> => {
      setError(null);
      const cached = findCachedSuggestion(suggestionId);
      if (cached && !isSuggestionApplicableToComposer(cached, sourcePostId)) {
        setPendingOverwrite(null);
        setError(
          makeValidationError({
            ai_suggestion_id: cached.source_post_id
              ? 'This edit suggestion belongs to another post and cannot be applied here.'
              : 'This edit suggestion is only valid when creating a new post.',
          }),
        );
        return null;
      }
      if (
        !options.forceReplace &&
        cached &&
        hasUnsavedEditsSinceSource(body, cached) &&
        cached.source_text !== null
      ) {
        setPendingOverwrite({
          suggestionId,
          mode,
          ...(mode === 'edited' ? { editedContent } : {}),
          sourceText: cached.source_text,
          message:
            'Your post text changed after this edit suggestion was requested. Applying it will overwrite your newer edits.',
        });
        return null;
      }
      setPendingOverwrite(null);
      try {
        const decision =
          mode === 'edited'
            ? ({ status: 'edited', content: editedContent ?? '' } as const)
            : ({ status: 'accepted' } as const);
        const decided = await decideMutation.mutateAsync({ suggestionId, decision });
        // Change the composer text without ever triggering post publication (NFR-28).
        const current = latestBodyRef.current;
        setBody(
          appendsToText(current, decided)
            ? `${current.trimEnd()}\n\n${decided.content}`
            : decided.content,
        );
        setAppliedSuggestionId(decided.id);
        return decided;
      } catch (caught) {
        setError(mapAiError(caught, { context: 'decision' }));
        return null;
      }
    },
    [body, decideMutation, findCachedSuggestion, setBody, sourcePostId],
  );

  const acceptSuggestion = useCallback(
    (suggestionId: string, options: ApplySuggestionOptions = {}) =>
      applySuggestionDecision(suggestionId, 'accepted', undefined, options),
    [applySuggestionDecision],
  );

  const editSuggestion = useCallback(
    (suggestionId: string, editedContent: string, options: ApplySuggestionOptions = {}) =>
      applySuggestionDecision(suggestionId, 'edited', editedContent, options),
    [applySuggestionDecision],
  );

  const rejectSuggestion = useCallback(
    async (suggestionId: string): Promise<AISuggestionResponse | null> => {
      setError(null);
      setPendingOverwrite((prev) => (prev?.suggestionId === suggestionId ? null : prev));
      try {
        // Reject leaves composer text and provenance untouched (FR-66).
        return await decideMutation.mutateAsync({
          suggestionId,
          decision: { status: 'rejected' },
        });
      } catch (caught) {
        setError(mapAiError(caught, { context: 'decision' }));
        return null;
      }
    },
    [decideMutation],
  );

  const dismissOverwrite = useCallback(() => {
    setPendingOverwrite(null);
  }, []);

  const confirmOverwrite = useCallback(async (): Promise<AISuggestionResponse | null> => {
    if (!pendingOverwrite) {
      return null;
    }
    const target = pendingOverwrite;
    setPendingOverwrite(null);
    if (target.mode === 'edited') {
      return editSuggestion(target.suggestionId, target.editedContent ?? '', {
        forceReplace: true,
      });
    }
    return acceptSuggestion(target.suggestionId, { forceReplace: true });
  }, [acceptSuggestion, editSuggestion, pendingOverwrite]);

  return {
    body,
    completedMedia,
    sourcePostId,
    appliedSuggestionId,
    sessionRequestIds,
    pendingOverwrite,
    needsNotice,
    notice: noticeQuery.data,
    isLoadingNotice: noticeQuery.isPending,
    isAcknowledgingNotice: acknowledgeMutation.isPending,
    requests: requestsQuery.items.slice(0, panelLimit),
    hasActiveRequests: requestsQuery.hasActiveRequests,
    isPolling: requestsQuery.isPolling,
    pendingSuggestions,
    isLoadingRequests: requestsQuery.isPending,
    isLoadingSuggestions: suggestionsQuery.isPending,
    isSubmittingRequest: createRequestMutation.isPending,
    isCancellingRequest: cancelRequestMutation.isPending,
    isDecidingSuggestion: decideMutation.isPending,
    error,
    noticeQuery,
    requestsQuery,
    suggestionsQuery,
    acknowledgeNotice,
    requestDraft,
    requestEdit,
    requestInference,
    retryRequest,
    hasRetryInputs,
    cancelRequest,
    acceptSuggestion,
    editSuggestion,
    rejectSuggestion,
    confirmOverwrite,
    dismissOverwrite,
    clearAppliedSuggestion,
    clearError,
    setPanelActive,
  };
}
