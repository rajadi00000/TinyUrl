const API_BASE = `${(import.meta.env.VITE_API_ORIGIN ?? '').replace(/\/+$/, '')}/api/v1`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

interface ErrorBody {
  error?: { code?: string; message?: string };
}

/** Typed JSON request against the platform API. Throws ApiError on any failure. */
export async function apiRequest<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError("Couldn't reach the server. Check your connection and try again.", 0, 'NETWORK_ERROR');
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (data as ErrorBody | null)?.error;
    if (!error) {
      // Not our API answering (static host, proxy error page, ...).
      throw new ApiError('The service is unavailable right now. Try again later.', res.status, 'UNAVAILABLE');
    }
    throw new ApiError(error.message ?? `Request failed with status ${res.status}.`, res.status, error.code ?? 'UNKNOWN');
  }
  return data as T;
}
