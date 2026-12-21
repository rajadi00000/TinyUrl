import type { ShortUrl } from '../../domain/ShortUrl.js';

/** Thrown by repositories when a code is already stored. */
export class DuplicateCodeError extends Error {
  constructor(readonly shortCode: string) {
    super(`Short code "${shortCode}" already exists.`);
    this.name = 'DuplicateCodeError';
  }
}

export interface ShortUrlRepository {
  /** @throws DuplicateCodeError if the code is already in use. */
  create(entry: ShortUrl): Promise<void>;
  findByCode(code: string): Promise<ShortUrl | null>;
  incrementClicks(code: string): Promise<void>;
}
