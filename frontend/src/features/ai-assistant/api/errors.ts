import { ApiError } from '@shared/api/client';

export type AiErrorContext = 'request' | 'decision' | 'cancel' | 'notice' | 'publish';

export type AiFieldErrorKey =
  | 'prompt'
  | 'media_ids'
  | 'model_id'
  | 'source_text'
  | 'content'
  | 'ai_suggestion_id'
  | 'acknowledged';

export type AiFieldErrors = Partial<Record<AiFieldErrorKey, string>>;

export interface MappedAiError {
  message: string;
  fieldErrors: AiFieldErrors;
  status: number | null;
  code: string | null;
  requiresNotice: boolean;
  retryAfterSeconds: number | null;
  isAlreadyDecided: boolean;
  isUnavailable: boolean;
}

const KNOWN_FIELD_KEYS = new Set<AiFieldErrorKey>([
  'prompt',
  'media_ids',
  'model_id',
  'source_text',
  'content',
  'ai_suggestion_id',
  'acknowledged',
]);

/** Extract normalized AI validation errors keyed by base field name. */
export function extractAiFieldErrors(error: ApiError): AiFieldErrors {
  const mapped: AiFieldErrors = {};
  for (const [rawField, message] of Object.entries(error.fieldErrors)) {
    const baseField = rawField.split('.')[0] as AiFieldErrorKey;
    if (KNOWN_FIELD_KEYS.has(baseField) && !mapped[baseField]) {
      mapped[baseField] = message;
    }
  }
  return mapped;
}

/** Format `Retry-After` seconds per NFR-17 ("Try again in N seconds."). */
export function formatRetryAfterSeconds(seconds: number): string {
  const rounded = Math.max(1, Math.ceil(seconds));
  return `Try again in ${rounded} ${rounded === 1 ? 'second' : 'seconds'}.`;
}

export interface MapAiErrorOptions {
  context?: AiErrorContext;
  fallback?: string;
}

/**
 * Translate AI & post-provenance API errors into user-facing state and messages (NFR-17):
 * - 403 on request creation -> flag notice required again;
 * - 429 -> "Try again in N seconds." from `Retry-After`;
 * - 422 -> field errors for `prompt`, `media_ids`, `model_id`, `ai_suggestion_id`, etc.;
 * - 409 on decision -> mark already decided;
 * - 503 or network failure -> "AI is unavailable. Your draft is kept."
 */
export function mapAiError(caught: unknown, options: MapAiErrorOptions = {}): MappedAiError {
  const context = options.context ?? 'request';
  const defaultFallback = options.fallback ?? 'AI is unavailable. Your draft is kept.';

  if (!(caught instanceof ApiError)) {
    return {
      message: 'AI is unavailable. Your draft is kept.',
      fieldErrors: {},
      status: null,
      code: null,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: true,
    };
  }

  const fieldErrors = extractAiFieldErrors(caught);

  if (caught.status === 0 || caught.status === 503) {
    return {
      message: 'AI is unavailable. Your draft is kept.',
      fieldErrors,
      status: caught.status,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: true,
    };
  }

  if (caught.status === 403) {
    const requiresNotice = context === 'request';
    return {
      message:
        caught.detail ||
        (requiresNotice
          ? 'Acknowledge the AI usage notice before using AI features.'
          : 'You do not have permission to perform this action.'),
      fieldErrors,
      status: 403,
      code: caught.code,
      requiresNotice,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status === 429) {
    const retryAfterSeconds =
      typeof caught.retryAfterSeconds === 'number' && caught.retryAfterSeconds > 0
        ? Math.max(1, Math.ceil(caught.retryAfterSeconds))
        : null;
    return {
      message:
        retryAfterSeconds !== null
          ? formatRetryAfterSeconds(retryAfterSeconds)
          : caught.detail || 'Too many requests. Try again in a moment.',
      fieldErrors,
      status: 429,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status === 422) {
    const firstFieldMessage =
      fieldErrors.prompt ??
      fieldErrors.media_ids ??
      fieldErrors.model_id ??
      fieldErrors.ai_suggestion_id ??
      Object.values(fieldErrors)[0];
    return {
      message: firstFieldMessage || caught.detail || 'Check your inputs and try again.',
      fieldErrors,
      status: 422,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status === 409) {
    if (context === 'decision') {
      return {
        message: caught.detail || 'This suggestion was already decided.',
        fieldErrors,
        status: 409,
        code: caught.code,
        requiresNotice: false,
        retryAfterSeconds: null,
        isAlreadyDecided: true,
        isUnavailable: false,
      };
    }
    if (context === 'publish') {
      return {
        message:
          caught.detail ||
          fieldErrors.ai_suggestion_id ||
          'This AI suggestion has already been used to publish.',
        fieldErrors,
        status: 409,
        code: caught.code,
        requiresNotice: false,
        retryAfterSeconds: null,
        isAlreadyDecided: false,
        isUnavailable: false,
      };
    }
    if (context === 'cancel') {
      return {
        message: caught.detail || 'This AI request has already finished and cannot be cancelled.',
        fieldErrors,
        status: 409,
        code: caught.code,
        requiresNotice: false,
        retryAfterSeconds: null,
        isAlreadyDecided: false,
        isUnavailable: false,
      };
    }
    return {
      message: caught.detail || 'This AI item can no longer be modified.',
      fieldErrors,
      status: 409,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status === 401) {
    return {
      message: 'Your session expired. Sign in again to continue.',
      fieldErrors,
      status: 401,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status === 404) {
    return {
      message: caught.detail || 'This AI request or suggestion is no longer available.',
      fieldErrors,
      status: 404,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: false,
    };
  }

  if (caught.status >= 500) {
    return {
      message: defaultFallback,
      fieldErrors,
      status: caught.status,
      code: caught.code,
      requiresNotice: false,
      retryAfterSeconds: null,
      isAlreadyDecided: false,
      isUnavailable: true,
    };
  }

  return {
    message: caught.detail || defaultFallback,
    fieldErrors,
    status: caught.status,
    code: caught.code,
    requiresNotice: false,
    retryAfterSeconds: null,
    isAlreadyDecided: false,
    isUnavailable: false,
  };
}

/** Convenience formatter returning only the resolved message from `mapAiError`. */
export function formatAiError(caught: unknown, options: MapAiErrorOptions = {}): string {
  return mapAiError(caught, options).message;
}
