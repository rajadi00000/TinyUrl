import type { CreateLinkRequest, DailyClicksDto, LinkDto, PageDto, ReportLinkRequest } from '@app/contracts';
import { apiRequest } from '../../shared/api/client';

export type ShortLink = LinkDto;

const path = (code: string) => `/links/${encodeURIComponent(code)}`;

export const linksApi = {
  create: (input: CreateLinkRequest) => apiRequest<ShortLink>('/links', { method: 'POST', body: input }),
  get: (code: string, signal?: AbortSignal) => apiRequest<ShortLink>(path(code), { signal }),
  listMine: (cursor?: string) =>
    apiRequest<PageDto<ShortLink>>(`/links?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  dailyClicks: (code: string, signal?: AbortSignal) => apiRequest<DailyClicksDto>(`${path(code)}/clicks`, { signal }),
  report: (code: string, input: ReportLinkRequest) =>
    apiRequest<{ status: string }>(`${path(code)}/reports`, { method: 'POST', body: input }),
};
