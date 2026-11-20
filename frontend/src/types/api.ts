export type UserRole = 'member' | 'admin';

export interface ApiFieldError {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  error?: string;
  code?: string;
  detail?: string | Record<string, unknown>[];
  errors?: ApiFieldError[] | null;
  request_id?: string | null;
  retry_after?: number;
  message?: string;
  error_code?: string;
}

export interface CursorPage<T> {
  items: T[];
  next_cursor: string | null;
}
