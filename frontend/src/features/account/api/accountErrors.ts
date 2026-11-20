import { extractFieldErrors } from '@shared/api/client';
import type { ApiErrorEnvelope, ApiFieldErrorItem } from '@/types/account';

export interface ParsedAccountError {
  code: string;
  status: number;
  detail: string;
  fieldErrors: Record<string, string>;
  retryAfterSeconds?: number;
}

const LOCATION_PREFIX = /^(?:body|query|path|header|cookie)\./;

function assignFieldError(target: Record<string, string>, rawKey: string, message: string): void {
  const withoutLocation = rawKey.trim().replace(LOCATION_PREFIX, '');
  if (!withoutLocation) {
    return;
  }
  if (!target[withoutLocation]) {
    target[withoutLocation] = message;
  }
  if (withoutLocation.includes('.')) {
    const rootField = withoutLocation.split('.')[0];
    if (rootField && !target[rootField]) {
      target[rootField] = message;
    }
  }
}

export function parseAccountApiError(error: unknown): ParsedAccountError {
  const fieldErrors: Record<string, string> = {};
  let status = 500;
  let code = 'service_unavailable';
  let detail = 'Service is temporarily unavailable. Please try again later.';
  let retryAfterSeconds: number | undefined;

  if (error && typeof error === 'object') {
    const errObj = error as {
      status?: number;
      code?: string;
      message?: string;
      detail?: string;
      errors?: ApiFieldErrorItem[] | null;
      fieldErrors?: Record<string, string>;
      retryAfter?: number;
      retryAfterSeconds?: number;
      retry_after?: number;
      rawBody?: unknown;
    };

    if (typeof errObj.status === 'number') {
      status = errObj.status;
    }
    if (typeof errObj.code === 'string' && errObj.code) {
      code = errObj.code.toLowerCase();
    }
    if (typeof errObj.retryAfterSeconds === 'number') {
      retryAfterSeconds = errObj.retryAfterSeconds;
    } else if (typeof errObj.retryAfter === 'number') {
      retryAfterSeconds = errObj.retryAfter;
    } else if (typeof errObj.retry_after === 'number') {
      retryAfterSeconds = errObj.retry_after;
    }

    if (errObj.fieldErrors && typeof errObj.fieldErrors === 'object') {
      for (const [key, value] of Object.entries(errObj.fieldErrors)) {
        if (typeof value === 'string' && value.trim()) {
          assignFieldError(fieldErrors, key, value);
        }
      }
    }

    const envelope: ApiErrorEnvelope | null =
      errObj.rawBody && typeof errObj.rawBody === 'object'
        ? (errObj.rawBody as ApiErrorEnvelope)
        : (errObj as ApiErrorEnvelope);

    if (envelope) {
      if (typeof envelope.code === 'string' && envelope.code) {
        code = envelope.code.toLowerCase();
      }
      if (typeof envelope.detail === 'string' && envelope.detail.trim()) {
        detail = envelope.detail.trim();
      } else if (typeof errObj.detail === 'string' && errObj.detail.trim()) {
        detail = errObj.detail.trim();
      } else if (typeof errObj.message === 'string' && errObj.message.trim()) {
        detail = errObj.message.trim();
      }
      if (typeof envelope.retry_after === 'number' && retryAfterSeconds === undefined) {
        retryAfterSeconds = envelope.retry_after;
      }

      const envelopeFields = extractFieldErrors(envelope.errors);
      for (const [key, value] of Object.entries(envelopeFields)) {
        assignFieldError(fieldErrors, key, value);
      }

      if (Object.keys(fieldErrors).length === 0 && (status === 409 || code === 'conflict')) {
        const lowerDetail = detail.toLowerCase();
        if (lowerDetail.includes('username')) {
          fieldErrors.username = detail;
        } else if (lowerDetail.includes('email') || lowerDetail.includes('e-mail')) {
          fieldErrors.email = detail;
        }
      }
    }
  }

  return {
    code,
    status,
    detail,
    fieldErrors,
    retryAfterSeconds,
  };
}
