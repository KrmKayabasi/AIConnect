import { useCallback, useMemo, useState } from 'react';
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
  mapAiError,
  useAcknowledgeAiNotice,
  useAiNotice,
  useAiRequests,
  useAiSuggestions,
  useCancelAiRequest,
  useCreateAiRequest,
  useDecideAiSuggestion,
  type MappedAiError,
} from '../api';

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
  const videos = media.filter((item) => item.kind === 'video');

  if (images.length > 0 && videos.length > 0) {
    return {
      valid: false,
      mediaIds: [],
      error: 'Cannot mix images and videos in the same media inference request.',
    };
  }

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
    mediaIds: media.map((item) => item.id),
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
  cancelRequest: (requestId: string) => Promise<AIRequestResponse | null>;
  acceptSuggestion: (suggestionId: string) => Promise<AISuggestionResponse | null>;
  editSuggestion: (
    suggestionId: string,
    editedContent: string,
  ) => Promise<AISuggestionResponse | null>;
  rejectSuggestion: (suggestionId: string) => Promise<AISuggestionResponse | null>;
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
  const [panelActive, setPanelActive] = useState(enabled);
  const [appliedSuggestionId, setAppliedSuggestionId] = useState<string | null>(null);
  const [noticeRequiredFromError, setNoticeRequiredFromError] = useState(false);
  const [error, setError] = useState<MappedAiError | null>(null);

  const queriesEnabled = enabled || panelActive;

  const noticeQuery = useAiNotice({ enabled: queriesEnabled });
  const acknowledgeMutation = useAcknowledgeAiNotice();
  const requestsQuery = useAiRequests({ enabled: queriesEnabled, pollIntervalMs });
  const createRequestMutation = useCreateAiRequest();
  const cancelRequestMutation = useCancelAiRequest();
  const suggestionsQuery = useAiSuggestions({ status: 'pending', enabled: queriesEnabled });
  const decideMutation = useDecideAiSuggestion();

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

  const requestDraft = useCallback(
    (input: AiTextRequestInput): Promise<AIRequestResponse | null> => {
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
    (input: AiTextRequestInput): Promise<AIRequestResponse | null> => {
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
      if (!validation.valid && validation.error) {
        setError({
          message: validation.error,
          fieldErrors: { media_ids: validation.error },
          status: 422,
          code: 'validation_error',
          requiresNotice: false,
          retryAfterSeconds: null,
          isAlreadyDecided: false,
          isUnavailable: false,
        });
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

  const acceptSuggestion = useCallback(
    async (suggestionId: string): Promise<AISuggestionResponse | null> => {
      setError(null);
      try {
        const decided = await decideMutation.mutateAsync({
          suggestionId,
          decision: { status: 'accepted' },
        });
        // Copy accepted text into composer without ever triggering post publication (NFR-28).
        setBody(decided.content);
        setAppliedSuggestionId(decided.id);
        return decided;
      } catch (caught) {
        setError(mapAiError(caught, { context: 'decision' }));
        return null;
      }
    },
    [decideMutation, setBody],
  );

  const editSuggestion = useCallback(
    async (suggestionId: string, editedContent: string): Promise<AISuggestionResponse | null> => {
      setError(null);
      try {
        const decided = await decideMutation.mutateAsync({
          suggestionId,
          decision: { status: 'edited', content: editedContent },
        });
        // Replace composer text with amended suggestion without autonomous publishing (NFR-28).
        setBody(decided.content);
        setAppliedSuggestionId(decided.id);
        return decided;
      } catch (caught) {
        setError(mapAiError(caught, { context: 'decision' }));
        return null;
      }
    },
    [decideMutation, setBody],
  );

  const rejectSuggestion = useCallback(
    async (suggestionId: string): Promise<AISuggestionResponse | null> => {
      setError(null);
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

  return {
    body,
    completedMedia,
    sourcePostId,
    appliedSuggestionId,
    needsNotice,
    notice: noticeQuery.data,
    isLoadingNotice: noticeQuery.isPending,
    isAcknowledgingNotice: acknowledgeMutation.isPending,
    requests: requestsQuery.items,
    hasActiveRequests: requestsQuery.hasActiveRequests,
    isPolling: requestsQuery.isPolling,
    pendingSuggestions: suggestionsQuery.items,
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
    cancelRequest,
    acceptSuggestion,
    editSuggestion,
    rejectSuggestion,
    clearAppliedSuggestion,
    clearError,
    setPanelActive,
  };
}
