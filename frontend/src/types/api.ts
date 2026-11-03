export interface ApiErrorBody {
  code?: string;
  error_code?: string;
  message?: string;
  detail?: string | Record<string, unknown>[];
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}
