/** Shape of every error response from the API. */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface PageDto<T> {
  items: T[];
  nextCursor: string | null;
}
