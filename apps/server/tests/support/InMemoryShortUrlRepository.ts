import {
  DuplicateCodeError,
  type ShortUrlRepository,
} from '../../src/modules/links/application/ports/ShortUrlRepository.js';
import type { ShortUrl } from '../../src/modules/links/domain/ShortUrl.js';

export class InMemoryShortUrlRepository implements ShortUrlRepository {
  private readonly entries = new Map<string, ShortUrl>();

  async create(entry: ShortUrl): Promise<void> {
    if (this.entries.has(entry.code)) throw new DuplicateCodeError(entry.code);
    this.entries.set(entry.code, entry);
  }

  async findByCode(code: string): Promise<ShortUrl | null> {
    return this.entries.get(code) ?? null;
  }

  async incrementClicks(code: string): Promise<void> {
    const entry = this.entries.get(code);
    if (entry) this.entries.set(code, { ...entry, clicks: entry.clicks + 1 });
  }
}
