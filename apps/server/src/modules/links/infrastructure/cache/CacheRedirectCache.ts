import type { Cache } from '../../../../core/cache/cache.js';
import type { RedirectCache, RedirectTarget } from '../../application/ports.js';

// Kept short so a code created on another instance becomes reachable quickly.
const MISSING_TTL_SECONDS = 30;

export class CacheRedirectCache implements RedirectCache {
  constructor(
    private readonly cache: Cache,
    private readonly ttlSeconds: number,
  ) {}

  get(code: string): Promise<RedirectTarget | null | undefined> {
    return this.cache.get<RedirectTarget | null>(this.key(code));
  }

  set(code: string, target: RedirectTarget | null): Promise<void> {
    return this.cache.set(this.key(code), target, target ? this.ttlSeconds : Math.min(MISSING_TTL_SECONDS, this.ttlSeconds));
  }

  delete(code: string): Promise<void> {
    return this.cache.delete(this.key(code));
  }

  private key(code: string): string {
    return `links:redirect:${code}`;
  }
}
