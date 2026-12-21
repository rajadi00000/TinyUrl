import { z } from 'zod';
import { MAX_URL_LENGTH } from '../domain/url.js';

export const createShortUrlSchema = z.object({
  url: z.string().max(MAX_URL_LENGTH),
  alias: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export type CreateShortUrlBody = z.infer<typeof createShortUrlSchema>;
