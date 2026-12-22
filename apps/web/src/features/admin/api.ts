import type { LinkDto, LinkReportDto, LinkStatus, PageDto } from '@app/contracts';
import { apiRequest } from '../../shared/api/client';

const linkPath = (code: string) => `/links/${encodeURIComponent(code)}`;

export const adminApi = {
  openReports: (cursor?: string) =>
    apiRequest<PageDto<LinkReportDto>>(`/links/reports?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
  getLink: (code: string) => apiRequest<LinkDto>(linkPath(code)),
  setStatus: (code: string, status: LinkStatus, reason?: string) =>
    apiRequest<LinkDto>(`${linkPath(code)}/status`, { method: 'PATCH', body: { status, reason } }),
};
