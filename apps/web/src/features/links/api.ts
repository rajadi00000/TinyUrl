import { apiRequest } from '../../shared/api/client';

export interface ShortLink {
  code: string;
  shortUrl: string;
  originalUrl: string;
  createdAt: string;
  expiresAt: string | null;
  clicks: number;
}

export interface CreateLinkInput {
  url: string;
  alias?: string;
  expiresInDays?: number;
}

export const linksApi = {
  create: (input: CreateLinkInput) => apiRequest<ShortLink>('/links', { method: 'POST', body: input }),
  get: (code: string, signal?: AbortSignal) =>
    apiRequest<ShortLink>(`/links/${encodeURIComponent(code)}`, { signal }),
};
