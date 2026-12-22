import { z } from 'zod';

export const LINK_URL_MAX_LENGTH = 2048;

export const linkStatuses = ['active', 'disabled'] as const;
export type LinkStatus = (typeof linkStatuses)[number];

export const reportReasons = ['phishing', 'malware', 'spam', 'other'] as const;
export type ReportReason = (typeof reportReasons)[number];

export const createLinkRequestSchema = z.object({
  url: z.string().max(LINK_URL_MAX_LENGTH),
  alias: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  expiresInDays: z.number().int().min(1).max(365).optional(),
  captchaToken: z.string().max(4096).optional(),
});
export type CreateLinkRequest = z.input<typeof createLinkRequestSchema>;

export const reportLinkRequestSchema = z.object({
  reason: z.enum(reportReasons),
  details: z.string().trim().max(1000).optional(),
  captchaToken: z.string().max(4096).optional(),
});
export type ReportLinkRequest = z.input<typeof reportLinkRequestSchema>;

export const setLinkStatusRequestSchema = z.object({
  status: z.enum(linkStatuses),
  reason: z.string().trim().max(500).optional(),
});
export type SetLinkStatusRequest = z.input<typeof setLinkStatusRequestSchema>;

export const pageQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface LinkDto {
  code: string;
  shortUrl: string;
  originalUrl: string;
  createdAt: string;
  expiresAt: string | null;
  clicks: number;
  status: LinkStatus;
}

export interface DailyClicksDto {
  code: string;
  days: { date: string; clicks: number }[];
}

export interface LinkReportDto {
  id: string;
  reason: ReportReason;
  details: string | null;
  createdAt: string;
  link: LinkDto;
}
